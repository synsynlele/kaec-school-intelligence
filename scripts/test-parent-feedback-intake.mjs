import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { PGlite } from '@electric-sql/pglite';

// Contract fixtures, not the full deployed parent registry or a live database.
const db = new PGlite();
const one = '10000000-0000-0000-0000-000000000001';
const two = '20000000-0000-0000-0000-000000000002';
const request = '30000000-0000-0000-0000-000000000003';
const three = '40000000-0000-0000-0000-000000000004';
try {
  await db.exec(`
    create role authenticated; create role anon;
    create schema private; create schema auth;
    grant usage on schema private to authenticated;
    create function auth.uid() returns uuid language sql stable as
      'select nullif(current_setting(''test.actor'',true),'''')::uuid';
    create function public.get_my_parent_registry_context() returns jsonb language sql stable as $$
      select case when auth.uid() is not null and current_setting('test.revoked',true) is distinct from 'true'
        then jsonb_build_object('workspace',current_setting('test.school',true),'parentId',auth.uid()) end
    $$;
  `);
  await db.exec(await readFile(new URL('../supabase/migrations/20261220130000_parent_feedback_intake.sql',import.meta.url),'utf8'));
  async function actor(id, school = one) {
    await db.query("select set_config('test.actor',$1,false),set_config('test.school',$2,false)",[id,school]);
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
  await db.query('insert into private.parent_feedback_pilot values ($1,true,$3),($2,true,$3)',[one,two,'Synthetic safeguarding contact']);
  await db.exec('set role authenticated');
  assert.equal((await submit('urgent')).status,'invalid');
  const receipt = await submit();
  assert.equal(receipt.status,'received');
  assert.deepEqual(await submit(),receipt);
  assert.equal((await submit('praise')).status,'request_conflict');
  assert.equal((await list()).items.length,1);
  await actor(three);
  assert.deepEqual((await list()).items,[]);
  await actor(one,two);
  assert.deepEqual((await list()).items,[]);
  await db.exec("select set_config('test.revoked','true',false)");
  assert.equal((await submit()).status,'not_available');
  assert.deepEqual(await list(),{available:false});
  await assert.rejects(db.query('select * from private.parent_feedback_intake'),/permission denied/i);
  await db.exec('reset role; set role anon');
  await assert.rejects(list(),/permission denied/i);
  console.log('Passed: default-off, durable receipt, replay, conflict, ordinary categories, parent and campus isolation, revocation, direct access and anonymous denial.');
} finally {
  await db.close();
}
