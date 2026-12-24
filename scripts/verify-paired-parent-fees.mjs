import assert from "node:assert/strict";
import fs from "node:fs";
import {resolve} from "node:path";
const khpDirectory=process.argv[2];
if(!khpDirectory) throw new Error("Pass the isolated KHP-OS draft checkout path.");
const khpMigrations=resolve(khpDirectory,"supabase/migrations");
import {PGlite} from "@electric-sql/pglite";
const ksi=new PGlite();const db=new PGlite(),sql=fs.readFileSync(resolve(khpMigrations,"20261129111000_learner_fee_summary_receipts.sql"),"utf8");
const fn=(needle)=>{const start=sql.indexOf(needle);assert.ok(start>=0);return sql.slice(start,sql.indexOf('$$;',start)+3)};
const id=n=>"20000000-0000-4000-8000-"+String(n).padStart(12,"0");
const [school,workspace,campus,historic,learner,ksiId,bill,parent,ksiParent,other,otherLearner,,otherBill,otherSchool,otherWorkspace,otherCampus,,oldBill]=Array.from({length:18},(_,i)=>id(i+1));
const q=(sql,args=[])=>db.query(sql,args);
const value=async(sql,args=[]) => (await q(sql,args)).rows[0].v;
const localLink={id:ksiId,school,learner},links=[localLink],parents=[{school,parent}];
const fee=(remote=parents,list=links,p=ksiParent,w=workspace)=>value('select public.khpos_parent_fee_totals_guarded($1,$2,$3,$4) v',[w,p,JSON.stringify(remote),JSON.stringify(list)]);
const deny=(...args)=>assert.rejects(fee(...args),/Parent fee access unavailable/);
try{
 await db.exec(`create schema khpos_private; create role service_role; create role anon; create role authenticated;
 create table public.organisations(id uuid,name text,status text,partner_status text,partner_entitlements text[]);
 create table public.khpos_integrations(organisation_id uuid,external_tenant_id text,provider text,status text);
 create table public.khpos_ops_campuses(id uuid,organisation_id uuid,status text);
 create table public.khpos_ops_learner_anchors(id uuid,organisation_id uuid,campus_id uuid,status text,display_name text,external_learner_reference text);
 create table public.khpos_finance_learners(school_id uuid,learner_id uuid,admission_number text,academic_term_id uuid);
 create table public.khpos_finance_periods(id uuid,school_id uuid,campus_id uuid,term_id uuid);
 create table public.khpos_ops_academic_terms(id uuid primary key,organisation_id uuid,campus_id uuid,term_name text,session_label text,start_date date);
 create table public.khpos_finance_invoices(id uuid,school_id uuid,campus_id uuid,learner_id uuid,amount bigint,issued date,period_id uuid);
 create table public.khpos_finance_entries(id uuid,school_id uuid,campus_id uuid,learner_id uuid,kind text,amount bigint,posted date,original_id uuid);
 create table public.khpos_finance_allocations(invoice_id uuid,entry_id uuid,amount bigint);
 create table public.khpos_ksi_learner_links(school_id uuid,workspace_id uuid,ksi_learner_id uuid,learner_id uuid);
 create table public.khpos_family_ksi_links(school_id uuid,workspace_id uuid,ksi_parent_id uuid,parent_id uuid);
 create table public.khpos_family_shares(school_id uuid,workspace_id uuid,campus_id uuid,enabled boolean);
 create table public.khpos_family_parents(id uuid,organisation_id uuid,campus_id uuid,active boolean);
 create table public.khpos_family_links(organisation_id uuid,parent_id uuid,learner_id uuid);
 `);
 await db.exec(fn('create function khpos_private.learner_fee_summary'));
 await db.exec(fs.readFileSync(resolve(khpMigrations,'20261129112000_receipt_term_session.sql'),'utf8'));
 await db.exec(fn('create or replace function public.khpos_parent_fee_totals'));
 await db.exec('revoke all on function public.khpos_parent_fee_totals(uuid,jsonb) from public,anon,authenticated; grant execute on function public.khpos_parent_fee_totals(uuid,jsonb) to service_role');
 await q("insert into organisations values($1,'Synthetic School','inactive','inactive',array[]::text[]),($2,'Another School','active','active',array['khpos_core'])",[school,otherSchool]);
 await q("insert into khpos_integrations values($1,$2::text,'ksi','active'),($3,$4::text,'ksi','active')",[school,workspace,otherSchool,otherWorkspace]);
 await q("insert into khpos_ops_campuses values($1,$4,'inactive'),($2,$4,'inactive'),($3,$5,'active')",[campus,historic,otherCampus,school,otherSchool]);
 await q("insert into khpos_ops_learner_anchors values($1,$3,$4,'inactive','Synthetic Learner','SYN-1'),($2,$3,$4,'active','Other Learner','SYN-2')",[learner,otherLearner,school,campus]);
 const [currentTerm,priorTerm,currentPeriod,priorPeriod]=[19,20,21,22].map(id);
 await q("insert into khpos_ops_academic_terms values($1,$3,$4,'Second Term','2026/2027','2027-01-11'),($2,$3,$5,'First Term','2026/2027','2026-09-07')",[currentTerm,priorTerm,school,campus,historic]);
 await q("insert into khpos_finance_periods values($1,$3,$4,$5),($2,$3,$6,$7)",[currentPeriod,priorPeriod,school,campus,currentTerm,historic,priorTerm]);
 await q("insert into khpos_finance_learners values($1,$2,'SYN-1',$3)",[school,learner,currentTerm]);
 await q("insert into khpos_finance_invoices values($1,$4,$5,$6,100000,current_date-1,$9),($2,$4,$7,$6,50000,current_date-1,$10),($3,$4,$5,$8,200000,current_date-1,$9)",[bill,oldBill,otherBill,school,campus,learner,historic,otherLearner,currentPeriod,priorPeriod]);
 await q("insert into khpos_family_shares values($1,$2,$3,false),($1,$2,$4,false)",[school,workspace,campus,historic]);
 await db.exec('set role service_role');
 const before=await value('select public.khpos_parent_fee_totals($1,$2) v',[workspace,JSON.stringify(links)]);
 assert.equal(before[0].outstanding,150000,'Proofless historic SQL exposes fees even while school/campus/learner/share are inactive');
 await db.exec('reset role');
 await db.exec(fs.readFileSync(resolve(khpMigrations,"20261224170000_parent_fee_bridge_scope.sql"),"utf8"));
 // Additive install does not change the old endpoint until the explicit
 // revocation gate. The new KSI route requires guarded-response marker.
 await db.exec(fs.readFileSync(resolve(khpMigrations,"20261224170100_revoke_legacy_parent_fee_bridge.sql"),"utf8"));
 await db.exec('set role service_role');
 await assert.rejects(value('select public.khpos_parent_fee_totals($1,$2) v',[workspace,JSON.stringify(links)]),/permission denied/);
 await deny();
 await db.exec('reset role');
 await q("update organisations set status='active',partner_status='active',partner_entitlements=array['khpos_core'] where id=$1",[school]);
 await q("update khpos_ops_campuses set status='active' where organisation_id=$1",[school]);await q("update khpos_ops_learner_anchors set status='active' where id=$1",[learner]);
 await q("insert into khpos_family_parents values($1,$3,$4,true),($2,$3,$4,true)",[parent,other,school,campus]);
 await q("insert into khpos_family_links values($1,$2,$3),($1,$4,$5)",[school,parent,learner,other,otherLearner]);
 await db.exec('set role service_role');await deny();await db.exec('reset role');
 await q("update khpos_family_shares set enabled=true where campus_id=$1",[campus]);
 await db.exec('set role service_role');await deny(); // partial history, do not understate outstanding balance
 await db.exec('reset role');await q("update khpos_family_shares set enabled=true where campus_id=$1",[historic]);
 await db.exec('set role service_role');
 const actual=await fee();assert.equal(actual[0].outstanding,150000);
 assert.deepEqual(actual[0].terms.map(t=>[t.term,t.session,t.outstanding]),[["First Term","2026/2027",50000],["Second Term","2026/2027",100000]]);
 assert.equal(actual[0].enrolledTerm,"Second Term");

 // Pair the exact KSI current session/registry migrations with the actual KHP
 // guarded fee functions. Transport is synthetic; no real network endpoints.
 await db.exec('reset role');
 await db.exec(`
  create table public.khpos_learner_attendance_settings(campus_id uuid,closes_at time);
  create table public.khpos_learner_attendance_events(id integer,organisation_id uuid,campus_id uuid,learner_id uuid,school_day date,phase text,mark text);
  create table public.khpos_school_plan_entries(organisation_id uuid,campus_id uuid,published boolean,start_day date,end_day date,kind text);
  alter table public.khpos_ops_academic_terms add column end_date date,add column status text,add column removed_at timestamptz;
  alter table public.khpos_finance_learners add column admitted_on date;
  insert into public.khpos_learner_attendance_settings values ('${campus}','15:00');
 `);
 const day=await value("select max(d::date)::text v from generate_series(current_date-6,current_date-1,'1 day'::interval)d where extract(isodow from d)<6");
 await q("insert into khpos_learner_attendance_events values(1,$1,$2,$3,$4,'morning','absent'),(2,$1,$2,$5,$4,'morning','present')",[school,campus,learner,day,otherLearner]);
 const extract=(file,marker)=>{const text=fs.readFileSync(resolve(khpMigrations,file),"utf8"),start=text.indexOf(marker);assert.ok(start>=0);return text.slice(start,text.indexOf('$$;',start)+3)};
 await db.exec(extract("20261106120000_school_calendar_planner.sql","create function khpos_private.school_plan_blocks"));
 await db.exec(extract("20261129200000_parent_attendance_history.sql","create function public.khpos_parent_attendance_history_server"));
 await db.exec(extract("20261129200000_parent_attendance_history.sql","create or replace function public.khpos_parent_attendance_server"));
 await db.exec("grant execute on function public.khpos_parent_attendance_server(uuid,jsonb),public.khpos_parent_attendance_history_server(uuid,jsonb,text,date) to service_role");
 for(const migration of ["20261224180000_parent_portal_exact_links.sql","20261224180100_parent_attendance_bridge_scope.sql","20261224180200_revoke_legacy_parent_attendance_bridge.sql"]){
   await db.exec(fs.readFileSync(resolve(khpMigrations,migration),"utf8"));
 }
 await db.exec("set role service_role");
 await assert.rejects(value("select public.khpos_parent_attendance_server($1,$2) v",[workspace,JSON.stringify(links)]),/permission denied/);
 await assert.rejects(value("select public.khpos_parent_attendance_history_server($1,$2,$3,$4) v",[workspace,JSON.stringify(links),"day",day]),/permission denied/);
 await db.exec("reset role");
 const parentAccount=id(41),staleSession=id(42),freshSession=id(43),otherAccount=id(44),otherDirectory=id(45),otherSession=id(46),foreignAccount=id(47),foreignDirectory=id(48),foreignSession=id(49),foreignStudent=id(50);
 await ksi.exec(`
 create role authenticated;create role anon;create role service_role;create schema private;create schema auth;
 create function auth.uid() returns uuid language sql stable as 'select nullif(current_setting(''app.uid'',true),'''')::uuid';
 create function auth.jwt() returns jsonb language sql stable as 'select jsonb_build_object(''session_id'',nullif(current_setting(''app.session'',true),''''))';
 create table auth.sessions(id uuid primary key,user_id uuid,created_at timestamptz);
 create table public.workspaces(id uuid primary key,workspace_type text,access_status text);
 create table public.students(id uuid,workspace_id uuid,active boolean,display_name text);
 create table private.learning_parent_accounts(id uuid primary key,workspace_id uuid,activated_at timestamptz,revoked_at timestamptz,expires_at timestamptz);
 create table private.family_directory(id uuid,workspace_id uuid,account_id uuid,active boolean);
 create table private.family_khpos_links(workspace_id uuid,school_id uuid,parent_id uuid,khpos_parent_id uuid);
 create table private.learning_parent_links(parent_id uuid,learner_id uuid);
 create table private.khpos_imported_learners(student_id uuid,workspace_id uuid,school_id uuid,khpos_learner_id uuid);
 insert into public.workspaces values ('${workspace}','school','active'),('${otherWorkspace}','school','active');
 insert into public.students values ('${ksiId}','${workspace}',true,'Synthetic KSI pupil'),('${foreignStudent}','${otherWorkspace}',true,'Synthetic other campus pupil');
 insert into private.learning_parent_accounts values ('${parentAccount}','${workspace}',now()-interval '1 minute',null,null),('${otherAccount}','${workspace}',now()-interval '1 minute',null,null),('${foreignAccount}','${otherWorkspace}',now()-interval '1 minute',null,null);
 insert into private.family_directory values ('${ksiParent}','${workspace}','${parentAccount}',true),('${otherDirectory}','${workspace}','${otherAccount}',true),('${foreignDirectory}','${otherWorkspace}','${foreignAccount}',true);
 insert into private.family_khpos_links values ('${workspace}','${school}','${ksiParent}','${parent}'),('${workspace}','${school}','${otherDirectory}','${other}');
 -- Synthetic stale KSI relationship for second parent is deliberately
 -- wrong on the KHP side; guarded KHP must refuse it.
 insert into private.learning_parent_links values ('${parentAccount}','${ksiId}'),('${parentAccount}','${foreignStudent}'),('${otherAccount}','${ksiId}'),('${foreignAccount}','${foreignStudent}');
 insert into private.khpos_imported_learners values ('${ksiId}','${workspace}','${school}','${learner}');
 insert into auth.sessions values ('${staleSession}','${parentAccount}',now()-interval '2 minutes'),('${freshSession}','${parentAccount}',now()),('${otherSession}','${otherAccount}',now()),('${foreignSession}','${foreignAccount}',now());
 `);
 await ksi.exec(fs.readFileSync(new URL("../supabase/migrations/20261224122612_verified_parent_portal_sessions.sql",import.meta.url),"utf8"));
 const auths={fresh:[parentAccount,freshSession],stale:[parentAccount,staleSession],other:[otherAccount,otherSession],foreign:[foreignAccount,foreignSession]};
 process.env.NEXT_PUBLIC_SUPABASE_URL="https://example.supabase.co";process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY="sb_publishable_fixture";
 process.env.KHPOS_ROSTER_ORIGIN="https://example-khpos.invalid";process.env.KSI_ROSTER_BRIDGE_KEY="synthetic-bridge-key-only-for-test-do-not-use";
 let remoteCalls=0,legacy=false;
 const response=(data,status=200,extra={})=>new Response(JSON.stringify(data),{status,headers:{"Content-Type":"application/json",...extra}});
 globalThis.fetch=async(input,init)=>{
  const url=new URL(typeof input==="string"?input:input instanceof URL?input.href:input.url),name=url.pathname.split("/").pop(),params=JSON.parse(init?.body??"{}"),bearer=new Headers(init?.headers).get("authorization");
  if(url.hostname==="example.supabase.co"){
   const pair=auths[bearer?.replace("Bearer ","")];assert.ok(pair);
   // Both parallel RPCs have exactly the same auth scope in each request.
   await ksi.exec(`reset role;set app.uid='${pair[0]}';set app.session='${pair[1]}';set role authenticated`);
   assert(["get_my_parent_fee_links","get_my_parent_registry_context"].includes(name));
   return response((await ksi.query("select public."+name+"() as value")).rows[0].value);
  }
  assert.equal(url.hostname,"example-khpos.invalid");remoteCalls++;
  assert.equal(bearer,"Bearer "+process.env.KSI_ROSTER_BRIDGE_KEY);
  await db.exec("reset role;set role service_role");
  try{
   if(name==="parent-fees"){
     assert.equal(new Headers(init?.headers).get("x-khpos-fee-scope"),"parent-learner-v1");
     const rows=await value("select public.khpos_parent_fee_totals_guarded($1,$2,$3,$4) v",[params.workspace,params.parentId,JSON.stringify(params.parents),JSON.stringify(params.learners)]);
     return response({fees:rows},200,legacy?{}:{"X-KHPOS-Fee-Scope":"parent-learner-v1"});
   }
   if(name==="parent-attendance"||name==="parent-attendance-history"){
      assert.equal(new Headers(init?.headers).get("x-khpos-attendance-scope"),"parent-learner-v1");
      const scope=[params.workspace,params.parentId,JSON.stringify(params.parents),JSON.stringify(params.learners)];
      const marker=legacy?{}:{"X-KHPOS-Attendance-Scope":"parent-learner-v1"};
      if(name==="parent-attendance")return response({notices:await value("select public.khpos_parent_attendance_guarded($1,$2,$3,$4) v",scope)},200,marker);
      return response(await value("select public.khpos_parent_attendance_history_guarded($1,$2,$3,$4,$5,$6) v",[...scope,params.period,params.day]),200,marker);
   }
   throw new Error("Unexpected source.");
  }catch(err){return response(null,err.code==="42501"?403:503);}
 };
 const {GET:fees}=await import("../app/api/learning/parent-fees/route.ts");
 const {GET:attendance}=await import("../app/api/learning/parent-attendance/route.ts");
 const {GET:history}=await import("../app/api/learning/parent-attendance-history/route.ts");
 const req=(path,token="fresh")=>new Request("http://localhost/api/learning/"+path,{headers:{Authorization:"Bearer "+token}});
 let got=await fees(req("parent-fees"));assert.equal(got.status,200);
 assert.deepEqual((await got.json()).fees,[{id:ksiId,name:"Synthetic KSI pupil",paid:0,total:150000,outstanding:150000}]);
 let beforeCalls=remoteCalls;assert.equal((await fees(req("parent-fees","stale"))).status,403);assert.equal(remoteCalls,beforeCalls);
 assert.equal((await fees(req("parent-fees","other"))).status,404);
 assert.equal((await fees(req("parent-fees","foreign"))).status,404);
 beforeCalls=remoteCalls;assert.equal((await fees(req("parent-fees?receipt="+foreignStudent))).status,404);assert.equal(remoteCalls,beforeCalls);
 legacy=true;assert.equal((await fees(req("parent-fees"))).status,503);
 assert.equal((await attendance(req("parent-attendance"))).status,503);
 assert.equal((await history(req("parent-attendance-history?period=day&day="+day))).status,503);legacy=false;
 assert.equal((await attendance(req("parent-attendance","other"))).status,404);
 assert.equal((await history(req("parent-attendance-history?period=day&day="+day,"other"))).status,404);
 assert.equal((await history(req("parent-attendance-history?period=day&day="+day,"foreign"))).status,404);
 await db.exec("reset role");await q("update khpos_family_shares set enabled=false where campus_id=$1",[historic]);
 got=await fees(req("parent-fees"));assert.equal(got.status,404);assert.equal(await got.json(),null);
 assert.equal((await attendance(req("parent-attendance"))).status,200); // hidden historic fees need not block current-campus attendance
 await db.exec("reset role");await q("update khpos_family_shares set enabled=true where campus_id=$1",[historic]);
 await q("delete from khpos_family_links where parent_id=$1 and learner_id=$2",[parent,learner]);
 assert.equal((await fees(req("parent-fees"))).status,404);
 assert.equal((await attendance(req("parent-attendance"))).status,404);
 assert.equal((await history(req("parent-attendance-history?period=day&day="+day))).status,404);
 await db.exec("reset role");await q("insert into khpos_family_links values($1,$2,$3)",[school,parent,learner]);
 assert.equal((await fees(req("parent-fees"))).status,200);
 // Actual KHP attendance SQL, KSI route and current linked name: only its
 // own absent record is returned; cross-campus KSI link is excluded.
 let notices=await (await attendance(req("parent-attendance"))).json();
 assert.deepEqual(notices.notices,[{id:ksiId,name:"Synthetic KSI pupil",day,status:"absent"}]);
 const hist=await (await history(req("parent-attendance-history?period=day&day="+day))).json();
 assert.equal(hist.learners.length,1);assert.equal(hist.learners[0].id,ksiId);assert.equal(hist.learners[0].history.days[0].status,"absent");
 await db.exec("reset role");await q("update khpos_family_shares set enabled=false where campus_id=$1",[campus]);
 assert.equal((await attendance(req("parent-attendance"))).status,404);
 assert.equal((await history(req("parent-attendance-history?period=day&day="+day))).status,404);
 await db.exec("reset role");await q("update khpos_family_shares set enabled=true where campus_id=$1",[campus]);
 await q("insert into khpos_learner_attendance_events values(3,$1,$2,$3,$4,'morning','present')",[school,campus,learner,day]);
 notices=await (await attendance(req("parent-attendance"))).json();assert.deepEqual(notices.notices,[]);
 const present=await (await history(req("parent-attendance-history?period=day&day="+day))).json();
 assert.equal(present.learners[0].history.days[0].status,"present");
 beforeCalls=remoteCalls;assert.equal((await attendance(req("parent-attendance","stale"))).status,403);assert.equal(remoteCalls,beforeCalls);
 console.log("PAIRED PASS: actual KSI session and registry SQL + HTTP fee/attendance routes → synthetic transport → actual KHP guarded fee/attendance SQL. Authorized full historical balance, stale/foreign/cross-parent/removed relationship/partial history/old source marker denied, verified current-campus attendance, deleted KHP family relationship, cross-parent, old marker, revoked share denied; genuine no-absence/present retained.");
}finally{await db.close();await ksi.close();}
