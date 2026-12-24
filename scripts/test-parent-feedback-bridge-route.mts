import assert from "node:assert/strict";
process.env.NEXT_PUBLIC_SUPABASE_URL="https://example.supabase.co";
process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY="sb_publishable_fixture";
process.env.KSI_SUPABASE_ADMIN_KEY="sb_secret_fixture";
const key="synthetic-bridge-key-only-for-test-do-not-use";
process.env.KSI_PARENT_FEEDBACK_BRIDGE_KEY=key;
const uid=(n:number)=>"00000000-0000-4000-8000-"+String(n).padStart(12,"0");
const scope={workspace:uid(1),school:uid(2),campus:uid(3)};
const feedback=uid(4);
const calls:string[]=[];
let deny=false,repeatConflict=false;
const json=(data:unknown,status=200)=>new Response(JSON.stringify(data),{status,headers:{"Content-Type":"application/json"}});
globalThis.fetch=async(input,init)=>{
  const url=new URL(typeof input==="string"?input:input instanceof URL?input.href:input.url);
  assert.equal(url.hostname,"example.supabase.co");
  const name=url.pathname.split("/").at(-1)!;
  calls.push(name);
  const body=JSON.parse(String(init?.body));
  assert.equal(body.p_workspace,scope.workspace);assert.equal(body.p_school,scope.school);assert.equal(body.p_campus,scope.campus);
  assert.equal(body.p_actor,undefined);assert.equal(body.p_parent,undefined);
  if(deny)return json({code:"42501",message:"synthetic pairing unavailable"},403);
  if(name==="parent_feedback_bridge_export")return json([{id:feedback,category:"suggestion",body:"Synthetic suggestion",createdAt:"2026-12-24T00:00:00Z"}]);
  if(name==="parent_feedback_bridge_acknowledge"){assert.deepEqual(body.p_ids,[feedback]);return json(1);}
  if(name==="parent_feedback_bridge_reply"){
    assert.equal(body.p_feedback,feedback);assert.equal(body.p_body,"Synthetic reply");
    return repeatConflict?json({code:"22023",message:"synthetic conflict"},400):json({sentAt:"2026-12-24T00:00:00Z"});
  }
  throw Error("Unexpected RPC "+name);
};
const {POST}=await import("../app/api/integrations/khpos/parent-feedback/route");
const invoke=(payload:object,token=key)=>POST(new Request("http://localhost/api/integrations/khpos/parent-feedback",{method:"POST",headers:{Authorization:"Bearer "+token,"Content-Type":"application/json"},body:JSON.stringify({...scope,...payload})}));
assert.equal((await invoke({action:"export"},"wrong key")).status,403);
assert.equal(calls.length,0);
assert.equal((await invoke({action:"export",campus:"invalid"})).status,400);
assert.equal((await invoke({action:"ack",ids:Array(26).fill(feedback)})).status,400);
assert.equal((await invoke({action:"reply",feedback,reply:"x"})).status,400);
assert.equal(calls.length,0);
const exported=await invoke({action:"export",parent:uid(9),actor:uid(9)});
assert.equal(exported.status,200);assert.equal(exported.headers.get("cache-control"),"private, no-store");
assert.deepEqual(Object.keys((await exported.json()).rows[0]).sort(),["body","category","createdAt","id"]);
assert.equal((await invoke({action:"ack",ids:[feedback]})).status,200);
assert.equal((await invoke({action:"reply",feedback,reply:" Synthetic reply ",parent:uid(9)})).status,200);
deny=true;
for(const payload of [{action:"export"},{action:"ack",ids:[feedback]},{action:"reply",feedback,reply:"Synthetic reply"}])assert.equal((await invoke(payload)).status,403);
deny=false;repeatConflict=true;
assert.equal((await invoke({action:"reply",feedback,reply:"Synthetic reply"})).status,409);
delete process.env.KSI_PARENT_FEEDBACK_BRIDGE_KEY;
const prior=calls.length;assert.equal((await invoke({action:"export"})).status,503);assert.equal(calls.length,prior);
console.log("Parent feedback endpoint passed: unavailable/invalid key, bounded request, exact three-ID pairing, no supplied parent/actor, safe replay/conflict, no-store and revoked pair.");
