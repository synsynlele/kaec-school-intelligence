import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {PGlite} from "@electric-sql/pglite";
const db=new PGlite();
const id=n=>"00000000-0000-4000-8000-"+String(n).padStart(12,"0");
const actor=id(1),otherAdmin=id(2),foreignAdmin=id(3),teacher=id(4),staff=id(5);
const school=id(10),foreign=id(11),source=id(12),campus=id(13),otherCampus=id(14),sourceClass=id(15),destination=id(16),term=id(17),foreignClass=id(18),sameSchoolOtherClass=id(19);
const query=async(text,args=[]) => (await db.query(text,args)).rows[0]?.value;
const migration=name=>readFileSync(new URL("../supabase/migrations/"+name,import.meta.url),"utf8");
try{
 await db.exec(`
  create schema auth;create schema private;create role anon;create role authenticated;create role service_role;
  create table auth.users(id uuid primary key,email text,email_confirmed_at timestamptz);
  create function auth.uid() returns uuid language sql as 'select nullif(current_setting(''app.uid'', true), '''')::uuid';
  create table public.workspaces(id uuid primary key,workspace_type text,access_status text);
  create table public.workspace_members(user_id uuid,workspace_id uuid,status text,role text,primary key(user_id,workspace_id));
  create table public.profiles(id uuid primary key,display_name text);
  create table public.classes(id uuid primary key,workspace_id uuid,active boolean,academic_session text);
  create table public.students(id uuid primary key default gen_random_uuid(),workspace_id uuid,class_id uuid,active boolean,display_name text,external_reference text,created_by uuid);
  create table private.learning_parent_accounts(id uuid primary key, workspace_id uuid,display_name text,revoked_at timestamptz);
  create function private.has_workspace_role(p_scope uuid,p_roles text[]) returns boolean language sql stable security definer set search_path='' as $$
    select exists(select 1 from public.workspace_members where user_id=auth.uid() and workspace_id=p_scope and status='active' and role=any(p_roles))
  $$;
  insert into auth.users values
    ('${actor}','admin-a@example.invalid',now()),('${otherAdmin}','admin-b@example.invalid',now()),
    ('${foreignAdmin}','admin-c@example.invalid',now()),('${teacher}','teacher@example.invalid',now()),('${staff}','staff@example.invalid',now());
  insert into public.workspaces values ('${school}','school','active'),('${foreign}','school','active');
  insert into public.workspace_members values
    ('${actor}','${school}','active','owner'),('${otherAdmin}','${school}','active','admin'),
    ('${foreignAdmin}','${foreign}','active','owner'),('${teacher}','${school}','active','teacher'),('${staff}','${school}','active','teacher');
  insert into public.classes values ('${destination}','${school}',true,'2026/2027'),('${sameSchoolOtherClass}','${school}',true,'2026/2027'),('${foreignClass}','${foreign}',true,'2026/2027');
 `);
 // Apply actual historical import implementations, including the real family
 // tables and latest conflict/reconciliation logic, without production data.
 await db.exec(migration("20261128030000_import_khpos_roster.sql"));
 const familyDefinition=migration("20261129180000_family_directory.sql").split("-- Preserve all existing identities")[0];
 await db.exec(familyDefinition);
 for(const file of ["20261129180100_family_sync.sql","20261129180200_staff_exchange.sql","20261129190100_staff_identity_links.sql","20261129190300_family_profile_reconciliation.sql","20261224113542_ksi_manual_sync_receipts.sql"]) await db.exec(migration(file));

 const rosterScope={campus,sourceClass,term,classId:destination,session:"2026/2027"};
 const familyScope={parent:id(2000),target:null};
 const staffScope={after:null,selection:"a".repeat(64)};
 const start=(kind,scope,request,who=actor,workspace=school,sourceSchool=source)=>query("select ksi_manual_sync_start_server($1,$2,$3,$4,$5,$6) value",[who,workspace,sourceSchool,kind,JSON.stringify(scope),request]);
 const receipt=(kind,scope,run=null,who=actor,workspace=school,sourceSchool=source)=>query("select ksi_manual_sync_receipt_server($1,$2,$3,$4,$5,$6) value",[who,workspace,sourceSchool,kind,scope===null?null:JSON.stringify(scope),run]);
 const apply=(kind,scope,run,batch,cursor,rows,session=null,who=actor,workspace=school,sourceSchool=source)=>query("select ksi_manual_sync_apply_server($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) value",[who,workspace,sourceSchool,kind,JSON.stringify(scope),run,batch,cursor,rows===null?null:JSON.stringify(rows),session]);
 const rows=Array.from({length:51},(_,i)=>({id:id(1000+i),name:"Synthetic Learner "+i,admission:i===10?"":("SYN-"+i),linked:null}));
 const run=id(30);
 await db.exec("set role service_role");
 assert.equal(await receipt("roster",rosterScope),null);
 let result=await start("roster",rosterScope,run);
 assert.equal(result.runId,run);assert.equal(result.batches,0);
 assert.equal((await start("roster",rosterScope,run)).runId,run);
 // Exact scope and cursor checks: no cross-lane/class/term/session or actor.
 await assert.rejects(apply("roster",{...rosterScope,campus:otherCampus},run,0,null,rows.slice(0,50),"2026/2027"),/selection/);
 await assert.rejects(apply("roster",{...rosterScope,classId:sameSchoolOtherClass},run,0,null,rows.slice(0,50),"2026/2027"),/selection/);
 await assert.rejects(apply("roster",{...rosterScope,term:id(99)},run,0,null,rows.slice(0,50),"2026/2027"),/selection/);
 await assert.rejects(apply("roster",rosterScope,run,0,null,rows.slice(0,50),"2027/2028"),/session changed/);
 await assert.rejects(apply("roster",rosterScope,run,0,id(70),rows.slice(0,50),"2026/2027"),/cursor/);
 await assert.rejects(apply("roster",rosterScope,run,0,null,rows.slice(0,50),"2026/2027",teacher),/administrator access/);
 await assert.rejects(apply("roster",rosterScope,run,0,null,rows.slice(0,50),"2026/2027",otherAdmin),/selection/);
 await assert.rejects(apply("roster",rosterScope,run,0,null,rows.slice(0,50),"2026/2027",foreignAdmin,foreign),/same academic session/);
 assert.equal(await receipt("roster",rosterScope,run,otherAdmin),null);
 assert.equal((await receipt("roster",rosterScope,run)).processed,0);
 // Commit first page and deliberately discard the response, then recover after
 // a simulated browser interruption. It must count exactly once.
 await apply("roster",rosterScope,run,0,null,rows.slice(0,50),"2026/2027");
 result=await receipt("roster",rosterScope,run);
 assert.deepEqual([result.processed,result.synced,result.review,result.after,result.batches,result.complete],[50,49,1,rows[49].id,1,false]);
 assert.equal(result.reviewCode,"NEEDS_REVIEW");
 assert.equal((await start("roster",rosterScope,id(31))).runId,run);
 const replay=await apply("roster",rosterScope,run,0,null,null);
 assert.equal(replay.replayed,true);assert.equal(replay.processed,50);assert.equal(replay.batchResults,undefined);
 await assert.rejects(apply("roster",rosterScope,run,0,id(70),null),/cursor/);
 // Revocation after page 1 blocks both receipt and mutation.
 await db.exec(`reset role;update public.workspace_members set status='inactive' where user_id='${actor}';set role service_role;`);
 await assert.rejects(receipt("roster",rosterScope,run),/administrator access/);
 await assert.rejects(apply("roster",rosterScope,run,1,rows[49].id,rows.slice(50),"2026/2027"),/administrator access/);
 await db.exec(`reset role;update public.workspace_members set status='active' where user_id='${actor}';set role service_role;`);
 await assert.rejects(apply("roster",rosterScope,run,1,rows[49].id,[rows[48]],"2026/2027"),/cursor did not advance/);
 result=await apply("roster",rosterScope,run,1,rows[49].id,rows.slice(50),"2026/2027");
 assert.deepEqual([result.processed,result.synced,result.review,result.after,result.batches,result.complete],[51,50,1,null,2,true]);
 assert.equal((await apply("roster",rosterScope,run,1,rows[49].id,null)).synced,50);
 await db.exec("reset role");
 assert.equal(await query("select count(*)::int value from students where workspace_id=$1",[school]),50);
 assert.equal(await query("select count(*)::int value from private.ksi_manual_sync_batches where run_id=$1",[run]),2);
 assert.equal(await query("select count(*)::int value from students where created_by=$1",[actor]),50);
 // Actual existing family import: source references a previously imported
 // learner; creating directory relationship must not grant a portal account.
 const parent={id:familyScope.parent,name:"Synthetic Parent",email:"parent@example.invalid",phone:"+00000000000",alternatePhone:null,preferredChannel:"phone",linkedParentId:null,links:[{learnerId:rows[0].id,linkedLearnerId:null,relationship:"guardian",primaryContact:true,emergencyContact:false}]};
 await db.exec("set role service_role");
 const familyRun=id(40);
 await start("family",familyScope,familyRun);
 await assert.rejects(apply("family",familyScope,familyRun,0,familyScope.parent,[{...parent,id:id(9999)}]),/does not match/);
 result=await apply("family",familyScope,familyRun,0,familyScope.parent,[parent]);
 assert.deepEqual([result.processed,result.synced,result.review,result.complete],[1,1,0,true]);
 assert.equal((await apply("family",familyScope,familyRun,0,familyScope.parent,null)).replayed,true);
 const badFamily={parent:id(2001),target:null};await start("family",badFamily,id(41));
 result=await apply("family",badFamily,id(41),0,badFamily.parent,[{...parent,id:badFamily.parent,links:[{...parent.links[0],learnerId:id(9999)}]}]);
 assert.deepEqual([result.synced,result.review,result.complete],[0,1,true]);
 const familyHistory=await query("select ksi_manual_family_page_receipts_server($1,$2,$3,$4) value",[actor,school,source,[familyScope.parent,badFamily.parent]]);
 assert.equal(familyHistory.length,2);assert.equal(familyHistory.filter(r=>r.review===1).length,1);
 assert.deepEqual(await query("select ksi_manual_family_page_receipts_server($1,$2,$3,$4) value",[otherAdmin,school,source,[familyScope.parent]]),[]);
 // Existing staff linking applies only the selected page to verified local
 // identities, never creates an account or grants a role.
 const staffRun=id(50);await start("staff",staffScope,staffRun);
 const staffPage=[{id:id(3000),name:"Synthetic Staff",email:"staff@example.invalid"},{id:id(3001),name:"Unmatched",email:"unmatched@example.invalid"}];
 await assert.rejects(apply("staff",{...staffScope,selection:"b".repeat(64)},staffRun,0,null,staffPage),/selection/);
 result=await apply("staff",staffScope,staffRun,0,null,staffPage);
 assert.deepEqual([result.processed,result.synced,result.review,result.complete],[2,1,1,true]);
 assert.equal((await apply("staff",staffScope,staffRun,0,null,null)).replayed,true);
 await db.exec("reset role");
 assert.equal(await query("select count(*)::int value from private.family_directory"),1);
 assert.equal(await query("select count(*)::int value from private.learning_parent_accounts"),0);
 assert.equal(await query("select count(*)::int value from public.ksi_staff_identity_links"),1);
 // Durable receipt tables contain scope/cursors/counts, no raw source names,
 // email, phone, admission fields or payload.
 const persisted=JSON.stringify(await query("select jsonb_build_object('runs',(select jsonb_agg(to_jsonb(r)) from private.ksi_manual_sync_runs r),'batches',(select jsonb_agg(to_jsonb(b)) from private.ksi_manual_sync_batches b)) value"));
 for(const sensitive of ["Synthetic Learner","SYN-","Synthetic Parent","parent@example.invalid","+00000000000","staff@example.invalid","SQLERRM","batchResults"])assert(!persisted.includes(sensitive),sensitive);
 // Preserve legacy authenticated roster RPC and direct service-only receipt
 // isolation (no permission to raw receipt tables or trusted actor helper).
 await db.exec(`set app.uid='${actor}';set role authenticated;`);
 await assert.rejects(receipt("roster",rosterScope,run),/permission denied/);
 await assert.rejects(query("select private.ksi_import_khpos_roster_for_actor($1,$2,$3,$4,$5,$6) value",[actor,school,source,destination,"2026/2027","[]"]),/permission denied/);
 result=await query("select import_khpos_roster($1,$2,$3,$4,$5) value",[school,source,destination,"2026/2027",JSON.stringify([{id:id(4000),name:"Legacy synthetic learner",admission:"LEGACY",linked:null}])]);
 assert.equal(result[0].result,"synced");
 await db.exec("reset role;set role anon");
 await assert.rejects(receipt("roster",rosterScope,run),/permission denied/);
 await db.exec("reset role;set role service_role");
 await assert.rejects(query("select count(*) value from private.ksi_manual_sync_runs"),/permission denied/);
 console.log("KSI manual sync receipts passed: 51-row interruption, lost-response replay, precise scope/actor denial, revoked role, real roster/family/staff imports, contact-free receipts, and existing RPC compatibility.");
}finally{await db.close();}
