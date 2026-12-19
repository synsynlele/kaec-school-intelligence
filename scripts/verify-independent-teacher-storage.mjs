import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { PGlite } from "@electric-sql/pglite";

const db = new PGlite();
const a = "00000000-0000-4000-8000-000000000001";
const b = "00000000-0000-4000-8000-000000000002";
const key = n => "11111111-0000-4000-8000-" + String(n).padStart(12,"0");
async function reserve(user, kind, request) {
  const {rows} = await db.query("select public.ksi_reserve_personal_generation($1,$2,$3) as status",[user,kind,request]);
  return rows[0].status;
}
async function save(user,kind,request,title) {
  const {rows} = await db.query("select public.ksi_save_personal_generation($1,$2,$3,$4,'{}') as id",[user,kind,request,title]);
  return rows[0].id;
}
try {
  await db.exec(`create role anon; create role authenticated; create role service_role bypassrls;
  create schema auth; create table auth.users(id uuid primary key);
  create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid $$;
  grant usage on schema auth to authenticated;
  insert into auth.users values ('${a}'), ('${b}');`);
  await db.exec(await readFile(new URL("../docs/sql/independent-teacher-storage.sql",import.meta.url),"utf8"));
  await db.exec(`insert into public.ksi_personal_entitlements(user_id,enabled) values ('${a}',true), ('${b}',false);
    set role service_role;`);
  assert.equal(await reserve(a,"assessment",key(1)), "closed");
  await db.exec("update public.ksi_personal_pilot_limits set enabled=true, monthly_hqls_cap=2, monthly_assessment_cap=3");
  assert.equal(await reserve(b,"assessment",key(1)), "ineligible");
  assert.equal(await reserve(a,"assessment",key(1)), "reserved");
  assert.equal(await reserve(a,"assessment",key(1)), "duplicate");
  assert.equal(await reserve(a,"hqls",key(1)), "invalid");
  assert.equal(await save(a,"hqls",key(1),"Wrong kind"), null);
  assert.equal(await save(a,"assessment",key(2),"No reservation"), null);
  assert.equal(await save(b,"assessment",key(1),"Wrong owner"), null);
  const first = await save(a,"assessment",key(1),"Private A");
  assert.ok(first);
  assert.equal(await save(a,"assessment",key(1),"Must not overwrite"), first);
  assert.equal(await reserve(a,"assessment",key(2)), "reserved");
  assert.equal(await reserve(a,"assessment",key(3)), "user_limit");
  await db.exec("reset role");
  await db.query("update public.ksi_personal_entitlements set enabled=true where user_id=$1",[b]);
  await db.exec("set role service_role");
  assert.equal(await reserve(b,"assessment",key(1)), "reserved");
  assert.ok(await save(b,"assessment",key(1),"Private B"));
  assert.equal(await reserve(b,"assessment",key(2)), "pilot_limit");
  await db.exec(`reset role; set role authenticated; set request.jwt.claim.sub = '${a}';`);
  const {rows} = await db.query("select title from public.ksi_personal_resources");
  assert.deepEqual(rows, [{title:"Private A"}]);
  await assert.rejects(reserve(a,"hqls",key(99)), /permission denied/);
  await assert.rejects(save(a,"assessment",key(1),"Blocked"), /permission denied/);
  await assert.rejects(db.exec("delete from public.ksi_personal_resources"), /permission denied/);
  console.log("Personal pilot gates, attempt limits and cross-account isolation passed.");
} finally {
  await db.close();
}
