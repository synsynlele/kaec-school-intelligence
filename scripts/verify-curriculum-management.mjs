import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { PGlite } from "@electric-sql/pglite";

const db = new PGlite();
const migrations = new URL("../supabase/migrations/", import.meta.url);
async function migrate(prefix) {
  const filename = readdirSync(migrations).find((name) => name.startsWith(prefix));
  await db.exec(readFileSync(new URL(filename, migrations), "utf8"));
}

const admin = "00000000-0000-0000-0000-000000000001";
const owner = "00000000-0000-0000-0000-000000000002";
const school = "00000000-0000-0000-0000-000000000003";
const otherSchool = "00000000-0000-0000-0000-000000000004";
await db.exec(`
  create role anon;
  create role authenticated;
  create schema auth;
  create schema private;
  create schema storage;
  create table storage.buckets(id text primary key, name text, public boolean, file_size_limit int, allowed_mime_types text[]);
  create table storage.objects(bucket_id text, name text);
  alter table storage.objects enable row level security;
  grant usage on schema storage to authenticated;
  grant insert, select on storage.objects to authenticated;
  create table auth.users(id uuid primary key);
  create function auth.uid() returns uuid language sql stable as
    $$ select current_setting('test.actor', true)::uuid $$;
  create table public.workspaces(id uuid primary key, workspace_type text, access_status text);
  create table public.learning_objective_nodes(id uuid primary key, workspace_id uuid);
  create table public.classes(id uuid, name text, workspace_id uuid, active boolean);
  create table public.subjects(id uuid, name text, workspace_id uuid, active boolean);
  create function private.is_platform_access_admin() returns boolean language sql stable as
    $$ select coalesce(auth.uid() = '${admin}',false) $$;
  create function private.has_workspace_role(target uuid, roles text[]) returns boolean language sql stable as
    $$ select coalesce(auth.uid() in ('${admin}','${owner}') and target = '${school}' and 'owner'=any(roles),false) $$;
  create function private.normalize_scheme_class_label(value text) returns text language sql immutable as
    $$ select lower(regexp_replace(value,'[^a-zA-Z0-9]+','','g')) $$;
  insert into auth.users values ('${admin}'), ('${owner}');
  insert into workspaces values ('${school}','school','active'), ('${otherSchool}','school','active');
`);
await migrate("050_");
await migrate("052_");
await migrate("055_");
await migrate("056_");
const governanceFilename = readdirSync(migrations).find((name) => name.startsWith("068_"));
const governance = readFileSync(new URL(governanceFilename, migrations), "utf8");
await db.exec(governance.slice(
  governance.indexOf("CREATE OR REPLACE FUNCTION private.guard_scheme_entry_governance()"),
  governance.indexOf("REVOKE ALL ON FUNCTION private.guard_scheme_entry_governance()"),
));
await migrate("20261202090000_");
await migrate("20261202100000_");
const schemeFilename = readdirSync(migrations).find((name) => name.startsWith("074_"));
const schemeMigration = readFileSync(new URL(schemeFilename, migrations), "utf8");
await db.exec(schemeMigration.slice(
  schemeMigration.indexOf("ALTER TABLE public.scheme_entries"),
  schemeMigration.indexOf("CREATE OR REPLACE FUNCTION private.normalize_scheme_class_label"),
));
await db.exec(schemeMigration.slice(
  schemeMigration.indexOf("CREATE OR REPLACE FUNCTION public.replace_scheme_class_extraction("),
  schemeMigration.indexOf("COMMENT ON FUNCTION public.get_academic_resource_catalog"),
));

const result = await db.query(`
  insert into scheme_documents(source_id,framework_id,original_filename,subject_name,education_level,class_scope,extraction_status)
  select source_id,id,'test.pdf','Mathematics',education_level,array['JSS1'],'staged'
  from curriculum_frameworks where name like 'Lagos%Junior Secondary'
  returning id,framework_id
`);
const { id: document, framework_id: framework } = result.rows[0];
const entries = await db.query(`
  insert into scheme_entries(document_id,class_level,term,week_label,week_number,subject_name,topic,
    learning_objectives,normalized_key,review_status,reviewed_by,reviewed_at,review_note)
  select $1,'JSS1','First Term','Week '||n,n,'Mathematics','Topic '||n,'["Explain the example"]'::jsonb,
    'key'||n,case when n<3 then 'approved' else 'pending' end,$2,now(),'Checked against source'
  from generate_series(1,3) n returning id
`, [document, admin]);
const [first, second, pending] = entries.rows.map((row) => row.id);

async function actAs(id) {
  await db.exec(`set role authenticated; set test.actor='${id}'`);
}
async function browse(workspace = school, classLevel = null, term = null) {
  const { rows } = await db.query("select public.browse_promoted_schemes($1,$2,$3,$4) data", [workspace, document, classLevel, term]);
  return rows[0].data;
}
async function archive(id, kind, value) {
  await db.query("select public.set_curriculum_archive($1,$2,$3)", [id, kind, value]);
}
async function promote(ids) {
  const { rows } = await db.query("select public.promote_scheme_entries_bulk($1::uuid[]) data", [ids]);
  return rows[0].data.promoted;
}

await actAs(owner);
assert.equal((await browse()).entries.length, 0);
await assert.rejects(browse(otherSchool), /Active school access/);
await assert.rejects(archive(document, "scheme", true), /Platform curriculum admin/);
await assert.rejects(promote([first]), /Platform curriculum admin/);

await actAs(admin);
await assert.rejects(promote([first, pending]), /Only approved scheme entries/);
assert.equal((await browse()).entries.length, 0);
assert.equal(await promote([first, second]), 2);
assert.equal(await promote([first, second]), 0);
await archive(document, "scheme", true);
assert.equal((await browse()).documents.length, 0);
await actAs(owner);
const { rows: catalog } = await db.query("select public.get_academic_resource_catalog($1,null,null,null) data", [school]);
assert.ok(catalog[0].data.documents.every((item) => item.id !== document));
await actAs(admin);
await archive(document, "scheme", false);
await archive(framework, "framework", true);
assert.equal((await browse()).entries.length, 0);
await archive(framework, "framework", false);
await actAs(owner);
assert.equal((await browse(school,"JSS1","First Term")).entries.length, 2);
assert.equal((await browse(school,"JSS1","Second Term")).entries.length, 0);

const key = "a".repeat(64) + ".pdf";
const metadata = {
  name: "Test curriculum", authority: "Test issuer", jurisdiction: "Test jurisdiction",
  version: "2027 edition", year: "2027", education_level: "Primary", classes: ["Primary 1"],
  subject: "Mathematics", filename: "new-edition.pdf", source_key: key,
};
async function register(details = metadata) {
  const { rows } = await db.query("select public.register_curriculum_pdf($1,$2::jsonb) id", [school, JSON.stringify(details)]);
  return rows[0].id;
}

await assert.rejects(register(), /platform curriculum admin access/);
await assert.rejects(db.query("insert into storage.objects values ('ksi-curriculum-sources',$1)", [key]), /row-level security/);
await actAs(admin);
await assert.rejects(register(), /Upload the source PDF before registering/);
await db.query("insert into storage.objects values ('ksi-curriculum-sources',$1)", [key]);
const newDocument = await register();
assert.equal(await register(), newDocument);
await assert.rejects(register({ ...metadata, subject: "Science" }), /different or archived PDF/);
await assert.rejects(register({ ...metadata, classes: ["Primary 1", "Primary1"] }), /distinct class names/);
const draftRows = [{
  class_level: "Primary 1", term: "First Term", week_label: "Week 1", week_number: 1,
  topic: "Number patterns", learning_objectives: ["Extend a number pattern"], source_page: 1,
}];
await db.query("select public.replace_scheme_class_extraction($1,$2,$3::jsonb,$4)",
  [newDocument, "Primary 1", JSON.stringify(draftRows), "Source PDF extraction"]);
await db.exec("reset role");
const { rows: staged } = await db.query("select id,review_status,promoted_at from scheme_entries where document_id=$1", [newDocument]);
assert.equal(staged[0].review_status, "pending");
assert.equal(staged[0].promoted_at, null);
async function newScheme() {
  const { rows } = await db.query("select public.browse_promoted_schemes($1,$2) data", [school, newDocument]);
  return rows[0].data;
}
await actAs(owner);
assert.equal((await newScheme()).entries.length, 0);
assert.equal((await db.query("select name from storage.objects where bucket_id='ksi-curriculum-sources'")).rows.length, 0);
const { rows: beforePublication } = await db.query("select public.get_academic_resource_catalog($1,null,null,null) data", [school]);
assert.ok(beforePublication[0].data.documents.every((item) => item.id !== newDocument));

await actAs(admin);
await db.query("select public.review_scheme_entry($1,'approved','Confirmed against PDF')", [staged[0].id]);
assert.equal((await newScheme()).entries.length, 0);
assert.equal(await promote([staged[0].id]), 1);
await actAs(owner);
const published = await newScheme();
assert.equal(published.entries[0].topic, "Number patterns");
assert.deepEqual(published.entries[0].learning_objectives, ["Extend a number pattern"]);
assert.equal(published.documents.find((item) => item.id === newDocument).version_label, "2027 edition");

await db.close();
console.log("Curriculum checks passed for upload registration, school visibility, batch promotion, and archive and restore.");
