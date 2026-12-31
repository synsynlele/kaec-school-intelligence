import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { PGlite } from "@electric-sql/pglite";
import { enrolmentReadiness, learnerLoginReadiness, familyLoginCoverage } from "@/lib/learning/setup-readiness";

assert.equal(enrolmentReadiness([], new Set(["a"])), "Missing");
assert.equal(enrolmentReadiness(null, new Set(["a"])), "Missing");
assert.equal(enrolmentReadiness(["a"], new Set(["a"])), "Current");
assert.equal(enrolmentReadiness(["a", "b"], new Set(["a"])), "Review");
assert.deepEqual(learnerLoginReadiness(["1", "2", "3", "4"], [
  {student_id:"1", active:true, password_change_pending:false},
  {student_id:"2", active:false, password_change_pending:true},
  {student_id:"3", active:false, password_change_pending:false},
  {student_id:"foreign", active:true, password_change_pending:false},
]), {activated:1,pending:1,review:1,noAccount:1});
assert.equal(familyLoginCoverage(["1","2"], [
  {status:"Active", learner_ids:["1","foreign"]},
  {status:"Active", learner_ids:["1"]},
  {status:"Awaiting activation", learner_ids:["2"]},
]), 1);
assert.equal(familyLoginCoverage(["1"], [{status:"Active"}]), null);

// Old cron registrations must return without any database or external request.
process.env.CRON_SECRET = "synthetic-secret";
globalThis.fetch = async () => { throw new Error("Disabled scheduler attempted network access"); };
const {GET} = await import("../app/api/integrations/khpos/roster/cron/route");
const request=(key?:string)=>new Request("https://fixture.invalid/api/cron", {headers:key?{Authorization:"Bearer "+key}:{}});
assert.equal((await GET(request())).status,401);
assert.equal((await GET(request("wrong"))).status,401);
assert.deepEqual(await (await GET(request("synthetic-secret"))).json(), {automaticSync:false,message:"Automatic sync is disabled. Import manually."});

const db=new PGlite();
const id=(n:number)=>"00000000-0000-4000-8000-"+String(n).padStart(12,"0");
const actor=id(1),workspace=id(2),school=id(3),job=id(4),revision=id(5);
await db.exec(`
  create role anon; create role authenticated; create role service_role;
  create table public.ksi_registry_jobs (id uuid, workspace_id uuid, school_id uuid, enabled boolean, revision uuid, last_run timestamptz, last_status text, review_count int);
  create function public.ksi_family_sync_scope_server(uuid,uuid,uuid,boolean) returns boolean language plpgsql as $$
  begin if $1 <> '${actor}' or $2 <> '${workspace}' or $3 <> '${school}' then raise exception 'Denied' using errcode='42501'; end if; return true; end $$;
  insert into public.ksi_registry_jobs values ('${job}','${workspace}','${school}',true,'${revision}','2026-12-01','Completed',7);
`);
await db.exec(readFileSync("supabase/migrations/20261231074000_manual_only_registry_and_roster.sql","utf8"));
const schedule=(who=actor,enabled:string="null")=>db.query<{schedule:{enabled:boolean}}>(`select public.ksi_registry_schedule_server('${who}','${workspace}','${school}',${enabled}) as schedule`);
await db.exec("set role service_role;");
await assert.rejects(db.query(`select public.run_khpos_roster_sync_page('${job}','${revision}','2026/27','[]')`), /permission denied/);
await assert.rejects(db.query(`select public.ksi_registry_run_page_server('${job}','${revision}','[]')`), /permission denied/);
await assert.rejects(schedule(id(7),"false"), /Denied/);
await assert.rejects(schedule(actor,"true"), /Automatic sync is disabled/);
assert.equal((await schedule()).rows[0].schedule.enabled,true);
assert.deepEqual((await schedule(actor,"false")).rows[0].schedule, {enabled:false,lastRun:"2026-12-01T00:00:00+00:00",status:"Completed",reviewCount:7});
await db.exec("reset role; set role authenticated;");
await assert.rejects(schedule(actor,"false"), /permission denied/);
await db.close();
console.log("Setup readiness, disabled cron, legacy worker permissions and preserved history passed.");
