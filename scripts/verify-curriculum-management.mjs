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

await db.close();
console.log("Curriculum management passed owner access, school isolation, batch atomicity and archive/restore checks.");
