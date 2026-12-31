import assert from "node:assert/strict";
import {spawn,execFileSync} from "node:child_process";
import {mkdtemp,readFile,rm} from "node:fs/promises";
import {tmpdir} from "node:os";
import {join} from "node:path";

const origin="http://127.0.0.1:3431";
const delay=ms=>new Promise(resolve=>setTimeout(resolve,ms));
async function until(fn,label,timeout=30000){
 const end=Date.now()+timeout;
 let last;
 while(Date.now()<end){try{const v=await fn();if(v)return v;}catch(e){last=e;}await delay(100);}
 throw new Error(label+" timed out"+(last?": "+last.message:""));
}
function browserPath(){
 for(const name of ["google-chrome","chromium","chromium-browser"]){
  try{return execFileSync("which",[name],{encoding:"utf8"}).trim();}catch{}
 }
 throw new Error("Chrome/Chromium is required for the responsive portal browser test.");
}
const profile=await mkdtemp(join(tmpdir(),"ksi-record-pagination-browser-"));
const server=spawn("npm",["run","start","--","--hostname","127.0.0.1","--port","3431"],{stdio:"inherit",detached:true});
let chrome,ws;
try{
 await until(async()=>{const r=await fetch(origin+"/parent");return r.ok;},"Next server startup");
 chrome=spawn(browserPath(),["--headless=new","--no-sandbox","--disable-dev-shm-usage","--disable-background-networking","--no-first-run","--no-default-browser-check","--remote-debugging-port=0","--user-data-dir="+profile,"about:blank"],{stdio:"ignore"});
 const port=await until(async()=>Number((await readFile(join(profile,"DevToolsActivePort"),"utf8")).split("\n")[0]),"Chrome startup");
 const tabs=await (await fetch("http://127.0.0.1:"+port+"/json/list")).json();
 const tab=tabs.find(t=>t.type==="page");
 assert(tab?.webSocketDebuggerUrl);
 ws=new WebSocket(tab.webSocketDebuggerUrl);
 await new Promise((resolve,reject)=>{ws.addEventListener("open",resolve,{once:true});ws.addEventListener("error",reject,{once:true});});
 let seq=0;
 const pending=new Map();
 ws.addEventListener("message",ev=>{
  const msg=JSON.parse(ev.data);
  if(msg.id&&pending.has(msg.id)){
   const {resolve,reject,timer}=pending.get(msg.id);
   clearTimeout(timer);pending.delete(msg.id);
   if(msg.error)reject(new Error(JSON.stringify(msg.error)));else resolve(msg.result);
  }
 });
 function call(method,params={}){
  return new Promise((resolve,reject)=>{
   const id=++seq;
   const timer=setTimeout(()=>{pending.delete(id);reject(new Error(method+" timed out"));},15000);
   pending.set(id,{resolve,reject,timer});
   ws.send(JSON.stringify({id,method,params}));
  });
 }
 async function evaluate(expression){
  const result=await call("Runtime.evaluate",{expression,returnByValue:true,awaitPromise:true});
  if(result.exceptionDetails)throw new Error(result.exceptionDetails.text);
  return result.result.value;
 }
 await call("Page.enable");await call("Runtime.enable");

 // Synthetic school only. All network calls to the fictional Supabase host are intercepted.
 await call("Page.addScriptToEvaluateOnNewDocument",{source:`(()=>{
  if(location.origin!==${JSON.stringify(origin)})return;
  const id=n=>"00000000-0000-4000-8000-"+String(n).padStart(12,"0");
  const userId=id(1),schoolId=id(90),classId=id(92),subjectId=id(93),assessmentId=id(94);
  const user={id:userId,aud:"authenticated",role:"authenticated",email:"fixture@example.invalid",app_metadata:{provider:"email"},user_metadata:{},created_at:"2026-01-01T00:00:00Z"};
  const exp=Math.floor(Date.now()/1000)+3600;
  const jwt=btoa(JSON.stringify({alg:"HS256",typ:"JWT"}))+"."+btoa(JSON.stringify({sub:userId,exp,role:"authenticated",aud:"authenticated"}))+".fixture";
  localStorage.setItem("sb-example-auth-token",JSON.stringify({access_token:jwt,refresh_token:"fixture",expires_at:exp,expires_in:3600,token_type:"bearer",user}));
  const name="Synthetic School",school={id:schoolId,name,workspace_type:"school",access_status:"active",logo_url:null};
  const subject={id:subjectId,name:"Mathematics"};
  const learners=Array.from({length:53},(_,i)=>({id:id(1000+i),name:"Synthetic learner "+String(i+1).padStart(2,"0"),subjects:[subjectId]}));
  window.__paginationWrites=[];window.__paginationReads=[];window.confirm=()=>true;
  const original=window.fetch.bind(window);
  const json=(body,status=200)=>new Response(JSON.stringify(body),{status,headers:{"content-type":"application/json"}});
  window.fetch=async(input,init)=>{
   const url=new URL(typeof input==="string"?input:input instanceof URL?input.href:input.url,location.href);
   if(url.hostname.endsWith(".supabase.co")){
    const rpc=url.pathname.split("/").pop(),body=JSON.parse(init?.body??"{}");
    if(rpc==="user")return json(user);
    if(rpc==="get_my_school_memberships")return json([{workspace_id:schoolId,workspace_name:name,access_status:"active",member_role:"owner",member_status:"active"}]);
    if(rpc==="profiles")return json({id:userId,display_name:"Synthetic Teacher",email:user.email,default_workspace_id:schoolId});
    if(rpc==="workspace_members")return json({role:"owner",status:"active"});
    if(rpc==="platform_access_admins")return json(null);
    if(rpc==="workspaces")return json(school);
    if(rpc==="classes")return json([{id:classId,workspace_id:schoolId,name:"JSS 2",academic_session:"2026/2027",active:true}]);
    if(rpc==="subjects")return json([subject]);
    if(rpc==="get_teaching_map")return json({workspace_id:schoolId,role:"owner",assignments:[],teachers:[]});
    if(rpc==="get_learning_subject_enrolments"){
      window.__paginationReads.push([rpc,body]);
      return json({subjects:[subject],learners});
    }
    if(rpc==="save_learning_subject_enrolment"){
      window.__paginationWrites.push([rpc,body]);
      if(body.school_id!==schoolId||body.target_class!==classId||body.school_session!=="2026/2027")return json({message:"Wrong scope"},403);
      return json(true);
    }
    if(rpc==="get_learning_result_review")return json({title:"Synthetic scores",maxima:{objective:25,subjective:25,critical_thinking:25,project:25},writable:true,cbt_enabled:false,roster:learners.map(l=>({id:l.id,name:l.name,objective:12,subjective:10,critical_thinking:10,project:10,revision:1,editable:true,excused:[]})),status:"draft",revision:1,note:null,recorded_at:null,can_review:false});
    if(rpc==="get_learning_cbt_item_insights")return json([]);
    return json([]);
   }
   return original(input,init);
  };
 })();`});
 async function navigate(path){await call("Page.navigate",{url:origin+path});await until(()=>evaluate("document.readyState === 'complete'"),"Document loading");}
 const learnerField='Array.from(document.querySelectorAll("fieldset")).find(f=>f.querySelector("legend")?.textContent==="Learners")';
 const visibleCheckboxes=()=>evaluate(`Array.from((${learnerField}).querySelectorAll('input[type=checkbox]')).length`);
 const click=(text,scope="document")=>evaluate(`Array.from((${scope}).querySelectorAll('button')).find(b=>b.textContent.trim()===${JSON.stringify(text)}).click()`);
 const pageSize=(n,scope)=>evaluate(`(()=>{const el=(${scope}).querySelector('[aria-label="Records per page"]');el.value="${n}";el.dispatchEvent(new Event("change",{bubbles:true}));})()`);
 for(const width of [390,1440]){
  await call("Emulation.setDeviceMetricsOverride",{width,height:667,deviceScaleFactor:1,mobile:false});
  await navigate("/setup/teaching-map?class=00000000-0000-4000-8000-000000000092");
  await until(()=>evaluate("Array.from(document.querySelectorAll('button')).some(b=>b.textContent==='Load class roster')"),"Enrolment visible");
  await evaluate(`(()=>{const button=Array.from(document.querySelectorAll('button')).find(b=>b.textContent==="Load class roster");button.closest("details").open=true;button.click()})()`);
  await until(()=>evaluate("document.body.textContent.includes('53 of 53 learners')"),"Synthetic 53-learner roster");
  assert.equal(await visibleCheckboxes(),20);
  await evaluate(`(${learnerField}).querySelector('input[type=checkbox]').click()`);
  await click("Next",learnerField);
  assert.equal(await visibleCheckboxes(),20);
  await evaluate(`(${learnerField}).querySelector('input[type=checkbox]').click()`);
  await click("Previous",learnerField);
  assert.equal(await evaluate(`(${learnerField}).querySelector('input[type=checkbox]').checked`),true);
  assert(await evaluate("document.body.textContent.includes('Save subjects for 2 learner(s)')"));
  // Select all means all 53 loaded learners, not only the visible 20.
  await click("Select all learners",learnerField);
  assert(await evaluate("document.body.textContent.includes('Save subjects for 53 learner(s)')"));
  await pageSize(10,learnerField);assert.equal(await visibleCheckboxes(),10);
  await click("Next",learnerField);
  assert.equal(await evaluate(`Array.from((${learnerField}).querySelectorAll('input[type=checkbox]')).filter(e=>e.checked).length`),10);
  await pageSize(50,learnerField);assert.equal(await visibleCheckboxes(),50);
  await click("Next",learnerField);assert.equal(await visibleCheckboxes(),3);
  assert.equal(await evaluate(`Array.from((${learnerField}).querySelectorAll('input[type=checkbox]')).every(e=>e.checked)`),true);
  await evaluate(`Array.from(document.querySelectorAll("fieldset")).find(f=>f.querySelector("legend")?.textContent==="Subjects").querySelector('input[type=checkbox]').click()`);
  assert.equal(await evaluate("window.__paginationReads.length"),1,"Paging must not issue extra requests");
  assert.equal(await evaluate("window.__paginationWrites.length"),0,"Paging must not change records");
  await click("Save subjects for 53 learner(s)");
  await until(()=>evaluate("window.__paginationWrites.length===1"),"Synthetic selected roster write");
  const saved=await evaluate("window.__paginationWrites[0][1]");
  assert.equal(saved.learner_ids.length,53);assert.equal(new Set(saved.learner_ids).size,53);assert.equal(saved.selected_subject_ids.length,1);
  assert(await evaluate("document.documentElement.scrollWidth<=window.innerWidth+1"),"Enrolment fits viewport");
  // Unsaved score-entry drafts stay mounted and publication stays guarded across page changes.
  await navigate("/assessment/score-sheet?assessment=00000000-0000-4000-8000-000000000094");
  await until(()=>evaluate("document.querySelector('input[data-score-input]')!==null"),"Score-sheet loaded");
  const scoreTable="document.querySelector('table')";
  const shown=()=>evaluate("Array.from(document.querySelectorAll('input[data-score-input]')).filter(e=>e.offsetParent!==null).length");
  assert.equal(await shown(),60);
  await evaluate(`(()=>{const el=document.querySelector('input[data-score-input]');Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,"value").set.call(el,"19");el.dispatchEvent(new Event("input",{bubbles:true}));})()`);
  await until(()=>evaluate("document.body.textContent.includes('Unsaved')"),"Unsaved score draft");
  await click("Next",scoreTable);assert.equal(await shown(),60);
  await click("Previous",scoreTable);assert.equal(await evaluate("document.querySelector('input[data-score-input]').value"),"19");
 }
 console.log("KSI pagination browser: 10/20/50, next/previous, 53-row select-all, cross-page selections, no extra reads/writes and preserved unsaved score drafts passed at 390/1440px.");
}finally{
 ws?.close();chrome?.kill("SIGTERM");
 try{process.kill(-server.pid,"SIGTERM");}catch{}
 await delay(300);await rm(profile,{recursive:true,force:true}).catch(()=>{});
}
