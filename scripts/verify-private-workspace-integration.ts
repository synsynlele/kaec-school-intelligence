import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { PGlite } from "@electric-sql/pglite";
import { generateForPrivateWorkspace } from "../lib/auth/private-workspace-generation";

const a = "00000000-0000-4000-8000-000000000001";
const b = "00000000-0000-4000-8000-000000000002";
const key = (n: number) => "11111111-0000-4000-8000-" + String(n).padStart(12, "0");
type Deps = Parameters<typeof generateForPrivateWorkspace>[2];
type Engines = NonNullable<Parameters<typeof generateForPrivateWorkspace>[3]>;
async function verify() {
  const db = new PGlite();
  let calls = 0;
  const engines: Engines = {
    generatePersonalHqls: async () => { calls++; return { fixture: "six-stage lesson" } as unknown as Awaited<ReturnType<Engines["generatePersonalHqls"]>>; },
    generatePersonalAssessment: async () => { calls++; return { fixture: "assessment" } as unknown as Awaited<ReturnType<Engines["generatePersonalAssessment"]>>; },
  };
  const server: Deps = {
    auth: { getUser: async token => ({data:{user:token === "teacher-a" || token === "teacher-b" ? {id: token === "teacher-a" ? a : b, email_confirmed_at:"confirmed"} : null},error:null}) },
    rpc: async (name, args) => {
      try {
        if (name === "ksi_reserve_personal_generation") {
          const {rows} = await db.query<{ value: string }>("select public.ksi_reserve_personal_generation($1,$2,$3) as value",[args.p_user,args.p_kind,args.p_request_id]);
          return {data: rows[0].value, error:null};
        }
        const {rows} = await db.query<{ value: string | null }>("select public.ksi_save_personal_generation($1,$2,$3,$4,$5::jsonb) as value",[args.p_user,args.p_kind,args.p_request_id,args.p_title,JSON.stringify(args.p_content)]);
        return {data:rows[0].value,error:null};
      } catch(error) { return {error,data:null}; }
    },
  };
  const common = {subject:"Mathematics",classLevel:"JSS 2",ageRange:"12–14",topic:"Fractions",objective:"Compare three fractions using a number line"};
  const lesson = {kind:"hqls",requestId:key(1),input:{...common,durationMinutes:90}};
  const assessment = {kind:"assessment",requestId:key(2),input:{...common,title:"Fractions practice",assessmentMode:"objective",totalItems:5}};
  try {
    await db.exec(`create role anon; create role authenticated; create role service_role bypassrls;
      create schema auth; create table auth.users(id uuid primary key);
      create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid $$;
      grant usage on schema auth to authenticated;
      insert into auth.users values ('${a}'),('${b}');`);
    await db.exec(await readFile(new URL("../docs/sql/independent-teacher-storage.sql",import.meta.url),"utf8"));
    await db.exec(`insert into public.ksi_personal_entitlements(user_id,enabled) values ('${a}',true),('${b}',false);
      update public.ksi_personal_pilot_limits set enabled=true,monthly_hqls_cap=4,monthly_assessment_cap=4;
      set role service_role;`);
    assert.equal((await generateForPrivateWorkspace("not-verified",lesson,server,engines)).status,"unauthenticated");
    assert.equal((await generateForPrivateWorkspace("teacher-b",lesson,server,engines)).status,"ineligible");
    assert.equal(calls,0);
    assert.equal((await generateForPrivateWorkspace("teacher-a",lesson,server,engines)).status,"saved");
    assert.equal((await generateForPrivateWorkspace("teacher-a",assessment,server,engines)).status,"saved");
    assert.equal((await generateForPrivateWorkspace("teacher-a",assessment,server,engines)).status,"duplicate");
    assert.equal(calls,2);
    await db.exec(`reset role; set role authenticated; set request.jwt.claim.sub = '${a}';`);
    assert.deepEqual((await db.query("select title from public.ksi_personal_resources order by title")).rows,[{title:"Fractions"},{title:"Fractions practice"}]);
    await db.exec(`set request.jwt.claim.sub = '${b}';`);
    assert.deepEqual((await db.query("select title from public.ksi_personal_resources")).rows,[]);
    console.log("Private workspace: both draft types saved, retry deduplicated, second account denied.");
  } finally { await db.close(); }
}
void verify().catch(error=>{console.error(error);process.exitCode=1;});
