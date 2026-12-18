import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { PGlite } from "@electric-sql/pglite";

const db = new PGlite();
const owner = "00000000-0000-4000-8000-000000000001";
const recipient = "00000000-0000-4000-8000-000000000002";
const other = "00000000-0000-4000-8000-000000000003";
const draft = "00000000-0000-4000-8000-000000000004";
try {
  await db.exec(`
    create role anon;
    create role authenticated;
    create role service_role bypassrls;
    create schema auth;
    create function auth.uid() returns uuid language sql as $$ select null::uuid $$;
    create table public.ksi_personal_entitlements (user_id uuid primary key, enabled boolean not null);
    grant select on public.ksi_personal_entitlements to service_role;
  `);
  for (const name of ["private-teacher-share-drafts.sql", "private-teacher-resource-copies.sql"]) {
    await db.exec(await readFile(new URL("../docs/sql/" + name, import.meta.url), "utf8"));
  }
  await db.query("insert into public.ksi_personal_entitlements values ($1,true),($2,true),($3,true)", [owner, recipient, other]);
  await db.query(
    "insert into public.ksi_private_share_drafts(id,user_id,title,kind,body) values ($1,$2,'A project','activity','Shared text')",
    [draft, owner],
  );
  const share = async (actor, target) => (await db.query("select public.ksi_share_private_copy($1,$2,$3) as id", [actor,draft,target])).rows[0].id;
  const list = async (actor, sent = false) => (await db.query("select * from public.ksi_list_private_copies($1,$2)", [actor,sent])).rows;
  const revoke = async (actor, id) => (await db.query("select public.ksi_revoke_private_copy($1,$2) as id", [actor,id])).rows[0].id;
  await db.exec("set role service_role");
  assert.deepEqual(await list(recipient), []);
  assert.equal(await share(other, recipient), null);
  assert.equal(await share(owner, owner), null);
  const id = await share(owner, recipient);
  assert.ok(id);
  assert.equal(await share(owner, recipient), null);
  assert.equal((await list(recipient))[0]?.body, "Shared text");
  assert.equal((await list(owner, true))[0]?.id, id);
  assert.deepEqual(await list(other), []);
  assert.equal(await revoke(recipient, id), null);
  await db.exec("reset role");
  await db.query("update public.ksi_personal_entitlements set enabled=false where user_id=$1", [recipient]);
  await db.exec("set role service_role");
  assert.deepEqual(await list(recipient), []);
  assert.equal(await revoke(owner, id), id);
  await db.exec("reset role");
  await db.query("update public.ksi_personal_entitlements set enabled=true where user_id=$1", [recipient]);
  await db.exec("set role service_role");
  assert.deepEqual(await list(recipient), []);
  await db.exec("reset role");
  await db.query(`
    with drafts as (
      insert into public.ksi_private_share_drafts(user_id,title,kind,body)
      select $1, 'Extra ' || i, 'activity', 'Synthetic text' from generate_series(1,23) i
      returning id,title,kind,body
    )
    insert into public.ksi_private_resource_copies(draft_id,owner_id,recipient_id,title,kind,body,shared_at)
    select id,$1,$2,title,kind,body,'2026-12-01T12:00:00Z' from drafts
  `, [owner, recipient]);
  await db.exec("set role service_role");
  const first = (await list(owner, true)).slice(0,20);
  assert.equal(first.length,20);
  const boundary = first[19];
  const nextPage = async (actor, sent) => (await db.query(
    "select * from public.ksi_list_private_copies($1,$2,$3,$4)",
    [actor,sent,boundary.shared_at,boundary.id],
  )).rows;
  const older = await nextPage(owner,true);
  assert.equal(older.length,3);
  assert.equal(new Set([...first,...older].map(copy => copy.id)).size,23);
  assert.deepEqual(await nextPage(other,false),[]);
  assert.deepEqual((await nextPage(recipient,false)).map(copy => copy.id),older.map(copy => copy.id));
  const oldest = older.at(-1).id;
  assert.equal(await revoke(owner,oldest),oldest);
  assert.equal((await nextPage(recipient,false)).length,2);
  console.log("Sharing history: paging through 23 tied timestamps has no duplicates; oldest copy can be revoked.");
  for (const role of ["anon","authenticated"]) {
    await db.exec("reset role; set role " + role);
    await assert.rejects(db.query("select * from public.ksi_private_resource_copies"), { code: "42501" });
    await assert.rejects(list(recipient), { code: "42501" });
    await assert.rejects(share(owner, recipient), { code: "42501" });
    await assert.rejects(revoke(owner, id), { code: "42501" });
  }
  console.log("Private resource copies: named-recipient access, owner-only revocation, suspended access and direct client denial passed.");
} finally {
  await db.close();
}
