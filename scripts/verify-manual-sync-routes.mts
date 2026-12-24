import assert from "node:assert/strict";
process.env.NEXT_PUBLIC_SUPABASE_URL="https://example.supabase.co";
process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY="sb_publishable_test_fixture";
process.env.KSI_SUPABASE_ADMIN_KEY="sb_secret_test_fixture";
process.env.KSI_ROSTER_BRIDGE_KEY="synthetic-bridge-key-only-for-test-do-not-use";
process.env.KHPOS_ROSTER_ORIGIN="https://example-khpos.invalid";
const id=(n:number)=>"00000000-0000-4000-8000-"+String(n).padStart(12,"0");
const workspace=id(1),school=id(2),campus=id(3),classId=id(4),sourceClass=id(5),term=id(6),actor=id(7),parent=id(8),runId=id(9);
const session="2026/27",scope={campus,sourceClass,term,classId,session};
const params={workspace,school,...scope};
const learners=Array.from({length:51},(_,i)=>({id:id(100+i),name:"Synthetic",admission:"SYN-"+i}));
const staffRows=[{id:id(300),name:"Synthetic Staff",email:"staff@example.invalid"}];
const parentRows=[{id:parent,name:"Synthetic Parent",links:[]}];
type Receipt={runId:string;kind:string;scope:Record<string,unknown>;after:string|null;complete:boolean;batches:number;processed:number;synced:number;review:number;updatedAt:string};
const receipts=new Map<string,Receipt>();
const calls:{kind:string;body:Record<string,unknown>}[]=[];
let revoked=false,sourceDenied=false,lostNext=false;
const json=(value:unknown,status=200)=>new Response(JSON.stringify(value),{status,headers:{"Content-Type":"application/json"}});
const same=(a:unknown,b:unknown)=>JSON.stringify(a)===JSON.stringify(b);
const fakeFetch:typeof fetch=async(input,init)=>{
 const url=new URL(typeof input==="string"?input:input instanceof URL?input.href:input.url);
 const body=JSON.parse(typeof init?.body==="string"?init.body:"{}") as Record<string,unknown>;
 if(url.hostname==="example.supabase.co"){
  if(url.pathname.endsWith("/auth/v1/user"))return json({id:actor,email:"synthetic@example.invalid",aud:"authenticated",role:"authenticated",app_metadata:{},user_metadata:{},created_at:"2026-01-01T00:00:00Z"});
  const kind=url.pathname.split("/").at(-1)!;
  calls.push({kind,body});
  assert.equal(body.p_actor,actor,"actor must be derived from getUser, not body");
  assert.equal(body.p_workspace,workspace);
  assert.equal(body.p_school,school);
  if(revoked)return json({code:"42501",message:"Access revoked"},403);
  if(kind==="ksi_family_sync_scope_server")return json(true);
  if(kind==="ksi_manual_family_page_receipts_server")return json([]);
  const selected=Array.from(receipts.values()).filter(r=>r.kind===body.p_kind&&same(r.scope,body.p_scope));
  if(kind==="ksi_manual_sync_receipt_server"){
   const result=body.p_run?receipts.get(String(body.p_run)):selected.at(-1);
   return json(result&&result.kind===body.p_kind&&same(result.scope,body.p_scope)?result:null);
  }
  if(kind==="ksi_manual_sync_start_server"){
   const existing=receipts.get(String(body.p_request))??selected.find(r=>!r.complete);
   if(existing)return json(existing);
   const r:Receipt={runId:String(body.p_request),kind:String(body.p_kind),scope:body.p_scope as Record<string,unknown>,
     after:body.p_kind==="family"?String((body.p_scope as Record<string,unknown>).parent):null,complete:false,batches:0,processed:0,synced:0,review:0,updatedAt:"2026-12-24T00:00:00Z"};
   receipts.set(r.runId,r);return json(r);
  }
  if(kind==="ksi_manual_sync_apply_server"){
   const r=receipts.get(String(body.p_run))!;
   if(Number(body.p_batch)<r.batches){assert.equal(body.p_rows,null,"Replay must not supply source data");return json({...r,replayed:true});}
   assert.equal(body.p_batch,r.batches);assert.equal(body.p_cursor,r.after);
   const rows=body.p_rows as {id:string}[];
   r.batches++;r.processed+=rows.length;r.synced+=rows.length;
   r.complete=r.kind!=="roster"||rows.length<50;r.after=r.complete?null:rows.at(-1)!.id;
   if(lostNext){lostNext=false;return json({message:"Simulated lost response"},503);}
   return json(r);
  }
  throw new Error("Unexpected synthetic RPC "+kind);
 }
 if(url.hostname==="example-khpos.invalid"){
  const kind=url.pathname.includes("learner-roster")?"rosterSource":"familySource";
  calls.push({kind,body});
  assert.equal(body.workspace,workspace);
  assert(url.pathname.endsWith(school));
  if(sourceDenied)return json({error:"Pair revoked"},403);
  if(kind==="rosterSource"){
   if(!body.classId)return json({rows:[{id:sourceClass,campus,term,session:"2026/2027"}]});
   assert.equal(body.classId,sourceClass);assert.equal(body.campus,campus);assert.equal(body.term,term);
   return json({rows:{session:"2026/2027",learners:body.after?learners.slice(50):learners.slice(0,50)}});
  }
  if(body.action==="pairCheck")return json({paired:true});
  if(body.action==="staffExport")return json({rows:staffRows});
  if(body.action==="export")return json({rows:parentRows});
  throw new Error("Unexpected synthetic source action");
 }
 throw new Error("Unexpected network target in isolated route test: "+url.origin);
};
const original=globalThis.fetch;
globalThis.fetch=fakeFetch;
try{
 const roster=(await import("../app/api/integrations/khpos/roster/route")).POST;
 const family=(await import("../app/api/integrations/khpos/family/route")).POST;
 const request=async(handler:typeof roster,body:Record<string,unknown>)=>{
   // Deliberately include an untrusted actor; every receipt RPC must derive
   // its actual actor independently from the verified token above.
   const result=await handler(new Request("http://localhost/test",{method:"POST",headers:{Authorization:"Bearer fixture-token","Content-Type":"application/json"},body:JSON.stringify({actor:id(999),...body})}));
   return {status:result.status,data:await result.json()};
 };
 let result=await request(roster,{...params,action:"manualRosterStart",requestId:runId});
 assert.equal(result.status,200);assert.equal(result.data.receipt.runId,runId);
 lostNext=true;
 result=await request(roster,{...params,action:"manualRosterPage",runId,batch:0,after:null});
 assert.equal(result.status,503,"Lost response should not masquerade as success");
 result=await request(roster,{...params,action:"manualRosterReceipt"});
 assert.equal(result.data.receipt.synced,50);
 const beforeReplay=calls.filter(c=>c.kind==="rosterSource").length;
 result=await request(roster,{...params,action:"manualRosterPage",runId,batch:0,after:null});
 assert.equal(result.data.receipt.replayed,true);assert.equal(result.data.receipt.processed,50);
 assert.equal(calls.filter(c=>c.kind==="rosterSource").length,beforeReplay,"Replay uses committed receipt, not the changed source");
 result=await request(roster,{...params,campus:id(77),action:"manualRosterPage",runId,batch:1,after:learners[49].id});
 assert.equal(result.status,403);
 assert.equal(calls.filter(c=>c.kind==="rosterSource").length,beforeReplay);
 revoked=true;
 result=await request(roster,{...params,action:"manualRosterPage",runId,batch:1,after:learners[49].id});
 assert.equal(result.status,403);revoked=false;
 sourceDenied=true;
 result=await request(roster,{...params,action:"manualRosterPage",runId,batch:1,after:learners[49].id});
 assert.equal(result.status,403);sourceDenied=false;
 result=await request(roster,{...params,action:"manualRosterPage",runId,batch:1,after:learners[49].id});
 assert.deepEqual([result.data.receipt.processed,result.data.receipt.complete],[51,true]);
 // The visible staff page is signed at preview; any changed selection must fail
 // before linking, then a fresh preview may be deliberately linked.
 result=await request(family,{workspace,school,action:"staffPreview",after:null});
 assert.equal(result.status,200);const selection=result.data.selection;
 staffRows[0].email="changed@example.invalid";
 const staffRequest=id(10),appliedBefore=calls.filter(c=>c.kind==="ksi_manual_sync_apply_server").length;
 result=await request(family,{workspace,school,action:"staffLink",after:null,requestId:staffRequest,selection});
 assert.equal(result.status,409);assert.equal(calls.filter(c=>c.kind==="ksi_manual_sync_apply_server").length,appliedBefore);
 result=await request(family,{workspace,school,action:"staffPreview",after:null});
 result=await request(family,{workspace,school,action:"staffLink",after:null,requestId:staffRequest,selection:result.data.selection});
 assert.equal(result.status,200);assert.equal(result.data.receipt.synced,1);
 const familyRequest=id(11);
 result=await request(family,{workspace,school,action:"import",parent,target:null,requestId:familyRequest});
 assert.equal(result.status,200);assert.equal(result.data.receipt.synced,1);
 const beforeFamilyReplay=calls.filter(c=>c.kind==="ksi_manual_sync_apply_server").length;
 result=await request(family,{workspace,school,action:"import",parent,target:null,requestId:familyRequest});
 assert.equal(result.status,200);assert.equal(calls.filter(c=>c.kind==="ksi_manual_sync_apply_server").length,beforeFamilyReplay);
 revoked=true;
 result=await request(family,{workspace,school,action:"import",parent,target:null,requestId:familyRequest});
 assert.equal(result.status,403);
 console.log("Manual sync route transport passed: verified actor, exact source scope, lost response recovery without re-fetch, revoked role, revoked source sharing, explicit staff-page signature and family replay.");
}finally{globalThis.fetch=original;}
