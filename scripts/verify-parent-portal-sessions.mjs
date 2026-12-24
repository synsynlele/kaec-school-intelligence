import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {PGlite} from '@electric-sql/pglite';
const root=new URL('../supabase/migrations/',import.meta.url);
const db=new PGlite();const id=n=>'00000000-0000-4000-8000-'+String(n).padStart(12,'0');
const [school,foreign,parent,other,student,foreignStudent,remoteSchool,remoteLearner,stale,fresh,otherSession,campus,request]=Array.from({length:13},(_,i)=>id(i+1));
const value=async(sql,params=[]) => (await db.query(sql,params)).rows[0].value;
try{
 await db.exec(`
  create role authenticated;create role anon;create role service_role;create schema auth;create schema private;
  create function auth.uid() returns uuid language sql stable as 'select nullif(current_setting(''app.uid'',true),'''')::uuid';
  create function auth.jwt() returns jsonb language sql stable as 'select jsonb_build_object(''session_id'',nullif(current_setting(''app.session'',true),''''))';
  create table auth.sessions(id uuid primary key,user_id uuid,created_at timestamptz);
  create table public.workspaces(id uuid primary key,workspace_type text,access_status text);
  create table public.students(id uuid primary key,workspace_id uuid,active boolean,display_name text);
  create table private.learning_parent_accounts(id uuid primary key,workspace_id uuid,activated_at timestamptz,revoked_at timestamptz,expires_at timestamptz);
  create table private.family_directory(id uuid,workspace_id uuid,account_id uuid,active boolean);
  create table private.family_khpos_links(workspace_id uuid,school_id uuid,parent_id uuid,khpos_parent_id uuid);
  create table private.learning_parent_links(parent_id uuid,learner_id uuid);
  create table private.khpos_imported_learners(student_id uuid,workspace_id uuid,school_id uuid,khpos_learner_id uuid);
  insert into public.workspaces values ('${school}','school','active'),('${foreign}','school','active');
  insert into public.students values ('${student}','${school}',true,'Synthetic learner'),('${foreignStudent}','${foreign}',true,'Synthetic foreign learner');
  insert into private.learning_parent_accounts values ('${parent}','${school}',now()-interval '1 minute',null,now()+interval '1 day'),('${other}','${foreign}',now()-interval '1 minute',null,now()+interval '1 day');
  insert into private.family_directory select id,workspace_id,id,true from private.learning_parent_accounts;
  insert into private.learning_parent_links values ('${parent}','${student}'),('${parent}','${foreignStudent}'),('${other}','${foreignStudent}');
  insert into private.khpos_imported_learners values ('${student}','${school}','${remoteSchool}','${remoteLearner}');
  insert into auth.sessions values ('${stale}','${parent}',now()-interval '2 minutes'),('${fresh}','${parent}',now()),('${otherSession}','${other}',now());
 `);
 const status=readFileSync(new URL('20261122153000_learning_family_access.sql',root),'utf8').match(/create function public\.get_my_learning_parent_status\(\)[\s\S]*?\$\$;/)[0];
 await db.exec(status);
 await db.exec('revoke all on function public.get_my_learning_parent_status() from public,anon;grant execute on function public.get_my_learning_parent_status() to authenticated');
 for(const name of ['20261128050000_parent_fee_links','20261129190200_parent_registry_context','20261220130000_parent_feedback_intake','20261220130100_parent_feedback_bridge_source','20261220130400_parent_feedback_replies'])await db.exec(readFileSync(new URL(name+'.sql',root),'utf8'));
 await db.query('insert into private.parent_feedback_pilot values($1,true,$2,$3,now())',[school,'Synthetic lead','Synthetic backup']);
 await db.query('insert into private.parent_feedback_bridge_pair values($1,$2,$3,true)',[school,remoteSchool,campus]);
 const login=async(actor,session)=>db.exec(`reset role;set app.uid='${actor}';set app.session='${session}';set role authenticated;`);
 const fee=()=>value('select public.get_my_parent_fee_links() as value');
 const registry=()=>value('select public.get_my_parent_registry_context() as value');
 const feedback=()=>value('select public.get_my_parent_feedback() as value');
 const statusNow=()=>value('select public.get_my_learning_parent_status() as value');
 const submission=()=>value('select public.submit_my_parent_feedback($1,$2,$3) as value',[request,'suggestion','Synthetic stale-session feedback.']);
 await login(parent,fresh);
 assert.equal((await fee()).learners.length,1);assert.equal((await fee()).learners[0].id,student);assert.equal((await registry()).learners.length,1);assert.equal((await feedback()).available,true);
 await login(parent,stale);
 const staleFee=await fee(),staleRegistry=await registry(),staleFeedback=await feedback(),staleSubmission=await submission(),staleStatus=await statusNow();
 assert.equal(staleFee.learners.length,1);assert.equal(staleRegistry.learners.length,1);assert.equal(staleFeedback.available,true);assert.equal(staleSubmission.status,'received');assert.equal(staleStatus,'active');
 await login(parent,otherSession);
 assert.equal((await fee()).learners.length,1);assert.equal((await registry()).learners.length,1);
 await db.exec(`reset role;delete from auth.sessions where id='${stale}';`);
 await login(parent,stale);
 assert.equal((await fee()).learners.length,1);assert.equal((await registry()).learners.length,1);
 await db.exec(`reset role;update private.learning_parent_accounts set revoked_at=now() where id='${parent}';`);
 await login(parent,fresh);
 assert.equal(await fee(),null);assert.equal(await registry(),null);assert.equal((await feedback()).available,false);

 // Exact old source behavior reproduced above. Apply only the additive fix.
 await db.exec(`reset role;update private.learning_parent_accounts set revoked_at=null where id='${parent}';insert into auth.sessions values ('${stale}','${parent}',now()-interval '2 minutes');`);
 await db.exec(readFileSync(new URL('20261224122612_verified_parent_portal_sessions.sql',root),'utf8'));
 await login(parent,fresh);
 assert.equal((await fee()).learners[0].id,student);assert.equal((await registry()).learners.length,1);assert.equal((await feedback()).available,true);assert.equal(await statusNow(),'active');
 for(const session of [stale,otherSession,id(99)]){
   await login(parent,session);
   assert.equal(await fee(),null);assert.equal(await registry(),null);assert.equal((await feedback()).available,false);
   assert.equal((await submission()).status,'not_available');assert.equal(await statusNow(),'unavailable');
 }
 await db.exec(`reset role; delete from auth.sessions where id='${fresh}';`);
 await login(parent,fresh);assert.equal(await fee(),null);assert.equal(await registry(),null);
 // Temporary activation/reset remains usable for a valid signed-in session.
 const family=readFileSync(new URL('20261122153000_learning_family_access.sql',root),'utf8');
 const activation=family.match(/create function public.activate_learning_parent\(account_id uuid\)[\s\S]*?\$\$;/)[0];
 await db.exec('reset role');await db.exec(activation);
 await db.exec(readFileSync(new URL('20261123132000_learning_parent_password_reset.sql',root),'utf8'));
 await db.exec('revoke all on function public.activate_learning_parent(uuid) from public,anon,authenticated;grant execute on function public.activate_learning_parent(uuid) to service_role;set role service_role');
 assert.equal(await value('select public.restart_learning_parent_activation($1,$2) as value',[school,parent]),true);
 const temporary=id(98),afterActivation=id(97);
 await db.exec(`reset role;insert into auth.sessions values ('${temporary}','${parent}',now()-interval '1 second');`);
 await login(parent,temporary);
 assert.equal(await statusNow(),'temporary');assert.equal(await fee(),null);assert.equal((await submission()).status,'not_available');
 await db.exec('reset role;set role service_role');
 assert.equal(await value('select public.activate_learning_parent($1) as value',[parent]),true);
 await login(parent,temporary);
 assert.equal(await statusNow(),'unavailable');assert.equal(await fee(),null);assert.equal(await registry(),null);
 await db.exec(`reset role;insert into auth.sessions values ('${afterActivation}','${parent}',now()+interval '1 second');`);
 await login(parent,afterActivation);assert.equal(await statusNow(),'active');assert.equal((await fee()).learners[0].id,student);assert.equal((await submission()).status,'received');
 // Foreign parent remains scoped to its own school and cannot see this feedback.
 await login(other,otherSession);assert.equal((await fee()).learners[0].id,foreignStudent);assert.equal((await feedback()).available,false);
 await db.exec(`reset role;update private.learning_parent_accounts set revoked_at=now() where id='${parent}';`);
 await login(parent,afterActivation);assert.equal(await fee(),null);assert.equal(await registry(),null);assert.equal((await feedback()).available,false);
 await db.exec('reset role;set role anon');await assert.rejects(fee(),/permission denied/i);
 console.log("Parent session safety PASS: old stale exposure reproduced; fresh session, cross-campus, deleted/wrong/pre-activation sessions, actual reset/temporary activation, revoked account and feedback fail-closed verified.");

}finally{await db.close();}
