import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { PGlite } from '@electric-sql/pglite';

// Real registry and feedback functions over synthetic tables; no live database.
const db = new PGlite();
const one = '10000000-0000-0000-0000-000000000001';
const two = '20000000-0000-0000-0000-000000000002';
const request = '30000000-0000-0000-0000-000000000003';
const three = '40000000-0000-0000-0000-000000000004';
try {
  await db.exec(`
    create role authenticated; create role anon; create role service_role;
    create schema private; create schema auth;
    grant usage on schema private to authenticated;
    create function auth.uid() returns uuid language sql stable as
      'select nullif(current_setting(''test.actor'',true),'''')::uuid';
    create function auth.jwt() returns jsonb language sql stable as
      'select jsonb_build_object(''session_id'',nullif(current_setting(''test.session'',true),''''))';
    create table auth.sessions(id uuid primary key,user_id uuid,created_at timestamptz);
    create table public.workspaces(id uuid primary key, workspace_type text, access_status text);
    create table public.students(id uuid, workspace_id uuid, active boolean, display_name text);
    create table private.learning_parent_accounts(id uuid primary key, workspace_id uuid, activated_at timestamptz, revoked_at timestamptz, expires_at timestamptz);
    create table private.family_directory(id uuid, workspace_id uuid, account_id uuid, active boolean);
    create table private.family_khpos_links(workspace_id uuid, school_id uuid, parent_id uuid, khpos_parent_id uuid);
    create table private.learning_parent_links(parent_id uuid, learner_id uuid);
    create table private.khpos_imported_learners(student_id uuid, workspace_id uuid, school_id uuid, khpos_learner_id uuid);
  `);
  await db.exec(await readFile(new URL('../supabase/migrations/20261129190200_parent_registry_context.sql',import.meta.url),'utf8'));
  await db.query("insert into public.workspaces values ($1,'school','active'),($2,'school','active')",[one,two]);
  await db.query("insert into private.learning_parent_accounts values ($1,$1,now()-interval '1 minute',null,null),($3,$1,now()-interval '1 minute',null,null),($2,$2,now()-interval '1 minute',null,null)",[one,two,three]);
  await db.exec('insert into private.family_directory select id,workspace_id,id,true from private.learning_parent_accounts; insert into auth.sessions select id,id,now() from private.learning_parent_accounts');
  await db.exec(await readFile(new URL('../supabase/migrations/20261220130000_parent_feedback_intake.sql',import.meta.url),'utf8'));
  await db.exec(await readFile(new URL('../supabase/migrations/20261220130100_parent_feedback_bridge_source.sql',import.meta.url),'utf8'));
  await db.exec(await readFile(new URL('../supabase/migrations/20261220130400_parent_feedback_replies.sql',import.meta.url),'utf8'));
  await db.exec(await readFile(new URL('../supabase/migrations/20261224122612_verified_parent_portal_sessions.sql',import.meta.url),'utf8'));
  async function actor(id) {
    await db.query("select set_config('test.actor',$1,false),set_config('test.session',$1,false)",[id]);
  }
  async function submit(category = 'suggestion', body = 'A synthetic school suggestion.') {
    return (await db.query('select public.submit_my_parent_feedback($1,$2,$3) as result',[request,category,body])).rows[0].result;
  }
  async function list() {
    return (await db.query('select public.get_my_parent_feedback() as result')).rows[0].result;
  }
  await actor(one);
  await db.exec('set role authenticated');
  assert.deepEqual(await list(),{available:false});
  assert.equal((await submit()).status,'not_available');
  await db.exec('reset role');
  await assert.rejects(db.query('insert into private.parent_feedback_pilot(workspace_id,enabled,urgent_contact) values ($1,true,$2)',[one,'Synthetic safeguarding contact']),/check constraint/i);
  await db.query('insert into private.parent_feedback_pilot values ($1,true,$3,$4,now()),($2,true,$3,$4,now())',[one,two,'Synthetic safeguarding contact','Synthetic independent alternate']);

  await db.exec('set role authenticated');
  assert.deepEqual(await list(),{available:false});
  assert.equal((await submit()).status,'not_available');
  await db.exec('reset role; set role service_role');
  await assert.rejects(db.query('select public.parent_feedback_bridge_export($1,$1,$1)',[one]),/pairing unavailable/i);
  await db.exec('reset role');
  await db.query('insert into private.parent_feedback_bridge_pair values ($1,$1,$1,true),($2,$2,$2,true)',[one,two]);
  await db.exec('set role authenticated');
  assert.equal((await submit('urgent')).status,'invalid');
  const receipt = await submit();
  assert.equal(receipt.status,'received');
  assert.deepEqual(await submit(),receipt);
  assert.equal((await submit('praise')).status,'request_conflict');
  assert.equal((await list()).items.length,1);
  assert.equal((await list()).urgentContact,'Synthetic safeguarding contact');
  assert.equal((await list()).alternateUrgentContact,'Synthetic independent alternate');
  await actor(three);
  assert.deepEqual((await list()).items,[]);
  await actor(two);
  assert.deepEqual((await list()).items,[]);
  await db.exec("reset role");
  await db.query("update private.learning_parent_accounts set revoked_at=now() where id=$1",[one]);
  await actor(one);
  await db.exec("set role authenticated");
  assert.equal((await submit()).status,'not_available');
  assert.deepEqual(await list(),{available:false});
  await assert.rejects(db.query('select * from private.parent_feedback_intake'),/permission denied/i);
  await assert.rejects(db.query('select public.parent_feedback_bridge_export($1,$1,$1)',[one]),/permission denied/i);
  await db.exec('reset role; set role service_role');
  const pull = async (campus = one) => (await db.query('select public.parent_feedback_bridge_export($1,$1,$2) as result',[one,campus])).rows[0].result;
  const ack = async (ids) => (await db.query('select public.parent_feedback_bridge_acknowledge($1,$1,$1,$2) as result',[one,ids])).rows[0].result;
  await db.exec('reset role');
  await assert.rejects(db.query('update private.parent_feedback_bridge_pair set campus_id=$2 where workspace_id=$1',[one,three]),/destination cannot change/i);
  await assert.rejects(db.query('delete from private.parent_feedback_bridge_pair where workspace_id=$1',[one]),/destination cannot change/i);
  await db.query('update private.parent_feedback_bridge_pair set enabled=false where workspace_id=$1',[one]);
  await db.exec('set role service_role');
  await assert.rejects(pull(),/pairing unavailable/i);
  await db.exec('reset role');
  await db.query('update private.parent_feedback_bridge_pair set enabled=true where workspace_id=$1',[one]);
  await db.exec('set role service_role');
  await assert.rejects(pull(two),/pairing unavailable/i);
  const pending = await pull();
  assert.equal(pending.length,1);
  assert.deepEqual(Object.keys(pending[0]).sort(),['body','category','createdAt','id']);
  assert.deepEqual(await pull(),pending);
  await assert.rejects(ack([receipt.id,two]),/does not match/i);
  assert.deepEqual(await pull(),pending);
  assert.equal(await ack([receipt.id]),1);
  assert.equal(await ack([receipt.id]),0);
  assert.deepEqual(await pull(),[]);
  await db.exec('reset role');
  await db.query("insert into private.parent_feedback_intake (workspace_id,parent_id,request_id,category,body,created_at) values ($1,$1,$2,'praise','Synthetic late commit',now()-interval '1 hour')",[one,two]);
  await db.exec('set role service_role');
  assert.equal((await pull())[0].body,'Synthetic late commit');
  const sendReply=async (body,at=one)=>(await db.query('select public.parent_feedback_bridge_reply($1,$1,$2,$3,$4) as result',[one,at,receipt.id,body])).rows[0].result;
  await assert.rejects(sendReply('Revoked parent'),/not available/i);
  await db.exec('reset role');
  await db.query('update private.learning_parent_accounts set revoked_at=null where id=$1',[one]);
  await db.exec('set role service_role');
  await assert.rejects(sendReply('Wrong-campus reply',two),/pairing unavailable/i);
  const sent=await sendReply('Thank you for the suggestion.');
  assert.ok(sent.sentAt);
  assert.deepEqual(await sendReply('Thank you for the suggestion.'),sent);
  await assert.rejects(sendReply('Changed attempted reply'),/already been recorded/i);
  await db.exec('reset role; set role authenticated');
  await actor(one);
  assert.equal((await list()).items.find((item)=>item.id===receipt.id).reply,'Thank you for the suggestion.');
  await actor(three);
  assert.deepEqual((await list()).items,[]);
  await db.exec('reset role; set role anon');
  await assert.rejects(list(),/permission denied/i);
  console.log('Passed: default-off, durable receipt, replay, conflict, ordinary categories, parent and campus isolation, revocation, direct access, anonymous denial, exact bridge pairing, acknowledgement replay, late arrivals and parent-only reply delivery.');
} finally {
  await db.close();
}
