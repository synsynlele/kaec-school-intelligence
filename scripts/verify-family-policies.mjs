import {PGlite} from "@electric-sql/pglite";
import {readFileSync} from "node:fs";
import assert from "node:assert/strict";
const db=new PGlite();
const id=n=>"00000000-0000-4000-8000-"+String(n).padStart(12,"0");
const [school,other,parent,learnerAccount,outsider,learner,otherLearner,remoteSchool,remoteLearner,parentSession,learnerSession,outsiderSession]=Array.from({length:12},(_,i)=>id(i+1));
await db.exec(`
 create role anon;create role authenticated;
 create schema private;create schema auth;
 create function auth.uid() returns uuid language sql as 'select nullif(current_setting(''app.uid'',true),'''')::uuid';
 create function auth.jwt() returns jsonb language sql as 'select jsonb_build_object(''session_id'',nullif(current_setting(''app.session'',true),''''))';
 create table auth.sessions(id uuid primary key,user_id uuid,created_at timestamptz);
 create table workspaces(id uuid primary key,workspace_type text,access_status text);
 create table students(id uuid primary key,workspace_id uuid,class_id uuid,active boolean,display_name text);
 create table student_accounts(user_id uuid,student_id uuid,workspace_id uuid,active boolean);
 create table workspace_members(user_id uuid,workspace_id uuid,status text,role text);
 create table private.learning_parent_accounts(id uuid primary key,workspace_id uuid,activated_at timestamptz,revoked_at timestamptz);
 create table private.learning_parent_links(parent_id uuid,learner_id uuid);
 create table private.khpos_imported_learners(workspace_id uuid,student_id uuid,school_id uuid,khpos_learner_id uuid);
 create function private.learning_cbt_student() returns public.students language sql stable security definer set search_path='' as $$
  select s.* from public.student_accounts sa
  join public.students s on s.id=sa.student_id and s.workspace_id=sa.workspace_id
  join public.workspaces w on w.id=sa.workspace_id
  join public.workspace_members m on m.workspace_id=w.id and m.user_id=sa.user_id
  where sa.user_id=auth.uid() and sa.active and s.active and w.workspace_type='school' and w.access_status='active'
    and m.status='active' and m.role='student';
 $$;
 insert into workspaces values ('${school}','school','active'),('${other}','school','active');
 insert into students values ('${learner}','${school}',null,true,'Learner'),('${otherLearner}','${other}',null,true,'Foreign learner');
 insert into student_accounts values ('${learnerAccount}','${learner}','${school}',true);
 insert into workspace_members values ('${learnerAccount}','${school}','active','student');
 insert into private.learning_parent_accounts values ('${parent}','${school}',now()-interval '1 day',null);
 insert into private.learning_parent_links values ('${parent}','${learner}'),('${parent}','${otherLearner}');
 insert into private.khpos_imported_learners values ('${school}','${learner}','${remoteSchool}','${remoteLearner}');
 insert into auth.sessions values ('${parentSession}','${parent}',now()),('${learnerSession}','${learnerAccount}',now()),('${outsiderSession}','${outsider}',now());
`);
await db.exec(readFileSync(new URL("../supabase/migrations/20261202180000_family_policy_context.sql",import.meta.url),"utf8"));
const context=async(viewer)=>(await db.query("select get_my_family_policy_context($1) as value",[viewer])).rows[0].value;
const login=async(actor,session)=>db.exec(`reset role;set app.uid='${actor}';set app.session='${session}';set role authenticated;`);
await login(parent,parentSession);
assert.deepEqual(await context("parent"),{workspace:school,viewer:"parent",actor:parent,learners:[{id:learner,school:remoteSchool,learner:remoteLearner}]});
assert.equal(await context("learner"),null);
await login(parent,outsiderSession);
assert.equal(await context("parent"),null);
await login(learnerAccount,learnerSession);
assert.deepEqual(await context("learner"),{workspace:school,viewer:"learner",actor:learnerAccount,learners:[{id:learner,school:remoteSchool,learner:remoteLearner}]});
assert.equal(await context("parent"),null);
await login(outsider,outsiderSession);
assert.equal(await context("parent"),null);
assert.equal(await context("learner"),null);
await db.exec(`reset role;update private.learning_parent_accounts set revoked_at=now();update workspace_members set status='inactive';`);
await login(parent,parentSession);
assert.equal(await context("parent"),null);
await login(learnerAccount,learnerSession);
assert.equal(await context("learner"),null);
await db.exec("reset role;set role anon");
await assert.rejects(context("parent"),/permission denied/);
await db.exec("reset role");
await db.close();
const route=readFileSync(new URL("../app/api/learning/school-policies/route.ts",import.meta.url),"utf8");
assert.match(route,/get_my_family_policy_context/);
assert.match(route,/JSON\.stringify\(\{\.\.\.data/);
assert.match(route,/KSI_ROSTER_BRIDGE_KEY/);
for(const [path,viewer] of [["../components/student/parent-portal.tsx","parent"],["../components/student/learning-cbt-client.tsx","learner"]]){
 const source=readFileSync(new URL(path,import.meta.url),"utf8");
 assert(source.includes('<SchoolPolicies viewer="'+viewer+'" />'));
}
console.log("KSI family policy context passed: verified sessions, active family identities, school-scoped learner links and revoked access.");
