import assert from "node:assert/strict";
import {spawn,execFileSync} from "node:child_process";
import {mkdtemp,readFile,rm} from "node:fs/promises";
import {tmpdir} from "node:os";
import {join} from "node:path";

const origin="http://127.0.0.1:3417";
const hqlsReaderFixture=JSON.parse(await readFile(new URL("./fixtures/hqls-reader-lessons.json",import.meta.url),"utf8"));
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
const profile=await mkdtemp(join(tmpdir(),"ksi-portal-browser-"));
const server=spawn("npm",["run","start","--","--hostname","127.0.0.1","--port","3417"],{stdio:"inherit",detached:true});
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
 // Entirely fictional sessions and data. No real school account or remote database is used.
 await call("Page.addScriptToEvaluateOnNewDocument",{source:`(()=>{
  if(location.origin!==${JSON.stringify(origin)})return;
  const mode=new URL(location.href).searchParams.get("fixture");
  const parent=location.pathname==="/parent";
  const schoolFixture=mode?.startsWith("hqls-")||mode==="manual-sync"||mode?.startsWith("term-");
  const active=mode==="active"||mode==="cbt-deadline"||mode==="no-logo"||mode==="invalid-logo"||mode==="broken-logo"||mode==="cbt-error"||mode==="revoked-learner"||mode==="identity-error"||mode==="feedback-pilot"||mode==="feedback-disabled"||mode==="fee-unlinked"||mode==="fee-partial"||mode==="attendance-unlinked"||mode==="attendance-legacy"||schoolFixture;
  localStorage.removeItem("sb-example-auth-token");
  const id="00000000-0000-4000-8000-000000000001";
  const name="Alex Example Learner With A Long Name";
  const schoolName="Example International Learning Academy";
  const user={id,aud:"authenticated",role:"authenticated",email:parent?"fixture@parents.ksi.name.ng":"fixture@example.invalid",app_metadata:{provider:"email"},user_metadata:{},created_at:"2026-01-01T00:00:00Z"};
  if(active){
   const exp=Math.floor(Date.now()/1000)+3600;
   const jwt=btoa(JSON.stringify({alg:"HS256",typ:"JWT"}))+"."+btoa(JSON.stringify({sub:id,exp,role:"authenticated",aud:"authenticated"}))+".fixture";
   localStorage.setItem("sb-example-auth-token",JSON.stringify({access_token:jwt,refresh_token:"fixture",expires_at:exp,expires_in:3600,token_type:"bearer",user}));
  }
  window.__ksiSawParentLogin=false;
  new MutationObserver(()=>{if(document.querySelector("h1")?.textContent==="Parent sign-in")window.__ksiSawParentLogin=true;}).observe(document,{childList:true,subtree:true,characterData:true});
  const original=window.fetch.bind(window);
  const json=(body,status=200)=>new Response(JSON.stringify(body),{status,headers:{"content-type":"application/json"}});
  const cbt={id,title:"Mathematics practice assessment",feedback:null,questions:null,opensAt:null,closesAt:null,availability:"open"};
  const past=new Date(Date.now()-60_000).toISOString();
  const future=new Date(Date.now()+3_600_000).toISOString();
  const completed=Array.from({length:12},(_,i)=>({...cbt,id:"done-"+i,title:"Completed practice "+(i+1),availability:"closed",closesAt:past,feedback:{earned:1,possible:1,awaitingMarking:0,review:[{id:"q1",prompt:"Example question",type:"objective",marks:1,correct:"90 degrees",answer:"90 degrees",earned:1}]}}));
  const expired={...cbt,id:"expired",title:"Expired unsubmitted assessment",availability:"closed",closesAt:past};
  const upcoming={...cbt,id:"upcoming",title:"Future scheduled assessment",availability:"scheduled",opensAt:future,closesAt:new Date(Date.now()+7_200_000).toISOString()};
  let deadline=null;
  window.__ksiCbtUnavailable=mode==="cbt-error";
  window.__ksiIdentityUnavailable=mode==="identity-error";
  window.__ksiRevoked=mode==="revoked-learner";
  window.__ksiPanelCalls=[];
  const classWork={id:"fixture-project",kind:"project",title:"Build a useful cardboard holder",subject:"Creative skills",due_on:future.slice(0,10),instructions:"Make and test a useful holder.",tasks:[{id:"task-1",prompt:"Show how your holder works.",marks:null,options:null,deliverable:"Working holder",constraints:null}]};
  const plan={learner_id:id,learner_name:name,priority:"Check your measurement",progress:"Measured the first version",action:"Test it twice"};
  const policy={id:"fixture-policy",school:schoolName,title:"Workshop safety",version:1,effectiveDate:null,purpose:"Protect learners",scope:"Workshop",principles:[],statements:[],rules:[],exceptions:[],acknowledgementRequired:false,acknowledgedAt:null};

  const schoolId=mode==="term-campus-b"?"00000000-0000-4000-8000-000000000190":"00000000-0000-4000-8000-000000000090";
  const lessonId="00000000-0000-4000-8000-000000000091";
  const role=mode==="term-teacher"?"teacher":mode==="manual-sync"||mode?.startsWith("term-")?"owner":mode==="hqls-legacy"?"leader":"teacher";
  const sample=${JSON.stringify(hqlsReaderFixture)};
  const lessonFixture=mode==="hqls-legacy"?sample.legacy:sample.current;
  const schoolLogo=mode==="hqls-untrusted-logo"?"https://example.invalid/untrusted-school-logo.png":mode==="hqls-legacy"?null:"data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jD1sAAAAASUVORK5CYII=";
  const school={id:schoolId,name:schoolName,workspace_type:"school",access_status:"active",logo_url:schoolLogo};
  const lesson={id:lessonId,workspace_id:schoolId,title:lessonFixture.title,topic:"Simple interest",objective:lessonFixture.lessonIntent,status:mode==="hqls-draft"?"draft":"validated",age_range:"12–13",duration_minutes:90,class_id:"00000000-0000-4000-8000-000000000092",subject_id:"00000000-0000-4000-8000-000000000093",source_context:[{kind:"hqls_pacing_notes",notes:["Check understanding before moving forward."]},{kind:"hqls_content_advice",reviewStatus:"available",attempts:1,teacherReview:mode==="hqls-draft"?null:{userId:id,reviewedAt:"2026-12-01T10:00:00Z"},suggestions:[{stageNumber:5,priority:"suggestion",correction:"Compare the teacher example with the learners’ first attempt."}],stale:false}],updated_at:"2026-12-01T10:00:00Z"};
  window.__ksiReaderRequests=[];
  window.__ksiTermRequests=[];window.__ksiConfirmations=[];
  window.__ksiPolicy=mode==="term-campus-b"?{school_id:schoolId,school_name:"Other synthetic campus",configured:true,progressing_at:70,revision:5,preset:"custom",can_configure:true}:{school_id:schoolId,school_name:schoolName,configured:false,progressing_at:60,revision:0,preset:"legacy",can_configure:mode!=="term-teacher"};
  window.__ksiPrintChecked=false;
  window.__ksiPrintRestored=false;
  if(schoolFixture){
    window.confirm=message=>{window.__ksiConfirmations.push(message);return true;};
    window.print=()=>{
      window.dispatchEvent(new Event("beforeprint"));
      window.__ksiPrintChecked=Array.from(document.querySelectorAll(".ksi-hqls-result-document details")).every(d=>d.open);
      window.dispatchEvent(new Event("afterprint"));
      window.__ksiPrintRestored=!!document.querySelector(".ksi-hqls-result-document details:not([open])");
    };
  }
  window.fetch=async(input,init)=>{
   const url=new URL(typeof input==="string"?input:input instanceof URL?input.href:input.url,location.href);
   if(url.hostname.endsWith(".supabase.co")){
    const rpc=url.pathname.split("/").pop();
    if(schoolFixture){
     const filter=url.searchParams;
     const deny=mode==="hqls-foreign"||mode==="hqls-other-teacher";
     if(rpc==="get_my_school_memberships")return json([{workspace_id:schoolId,workspace_name:schoolName,access_status:"active",member_role:role,member_status:"active"}]);
     if(rpc==="profiles")return json({id,display_name:"Example School Teacher",email:user.email,default_workspace_id:schoolId});
     if(rpc==="workspace_members")return json({role,status:"active"});
     if(rpc==="platform_access_admins")return json(null);
     if(rpc==="workspaces"){
       if(filter.get("select")?.includes("logo_url"))window.__ksiReaderRequests.push(["logo",filter.get("id"),filter.get("workspace_type"),filter.get("access_status")]);
       return json(filter.get("id")==="eq."+schoolId?school:null);
     }
     if(rpc==="lessons"){
       window.__ksiReaderRequests.push(["lesson",filter.get("workspace_id"),filter.get("id")]);
       if(deny||filter.get("id")!=="eq."+lessonId)return json(null);
       return json(filter.get("select")==="status"?{status:lesson.status}:lesson);
     }
     if(rpc==="lesson_stages")return json(deny?[]:lessonFixture.stages.map(stage=>({stage_number:stage.stageNumber,content:stage})));
     if(rpc==="hqls_fidelity_checks")return json({passed:true,score:100});
     if(mode==="term-delivery"&&rpc==="assessments")return json({id:lessonId,workspace_id:schoolId,title:"Synthetic English exam",assessment_mode:"mixed",status:"validated",source_lesson_id:null,class_id:"00000000-0000-4000-8000-000000000092",subject_id:"00000000-0000-4000-8000-000000000093",blueprint:{academicSession:"2026/2027",term:"Second Term"},source_context:[],updated_at:"2026-12-30T00:00:00Z"});
     if(mode==="term-delivery"&&rpc==="assessment_items")return json([{id:lessonId,position:1,item_type:"objective",marks:3,content:{prompt:"Choose B",options:["a","b"]},answer_key:{correctAnswer:"b"},marking_guide:{}}]);
     if(mode==="term-delivery"&&rpc==="get_learning_cbt_staff_status")return json({enabled:false,opensAt:null,closesAt:null,delivery:{confirmed:true,classCount:3,eligibleCount:1,unconfirmedCount:1}});
     if(mode==="term-delivery"&&rpc==="subjects")return json({name:"English"});
     if(mode==="term-delivery"&&rpc==="classes")return json({name:"JSS2"});
     if(rpc==="subjects")return json(mode==="manual-sync"?[]:mode?.startsWith("term-")?[{id:"00000000-0000-4000-8000-000000000093",name:"Mathematics"}]:{name:"Mathematics"});
     if(rpc==="classes")return json(mode==="manual-sync"||mode?.startsWith("term-")?[{id:"00000000-0000-4000-8000-000000000092",workspace_id:schoolId,name:"JSS 2",academic_session:"2026/2027",active:true}]:{name:"JSS 2"});
     if(rpc==="students"&&mode==="manual-sync")return json([]);
     if(mode?.startsWith("term-")&&rpc==="get_learning_school_mastery_policy"){
      const body=JSON.parse(init?.body??"{}");window.__ksiTermRequests.push([rpc,body]);return json(window.__ksiPolicy);
     }
     if(mode?.startsWith("term-")&&rpc==="set_learning_school_mastery_policy"){
       const body=JSON.parse(init?.body??"{}");window.__ksiTermRequests.push([rpc,body]);
       if(body.school_id!==schoolId||body.expected_revision!==window.__ksiPolicy.revision||!window.__ksiPolicy.can_configure)return json({code:"40001",message:"Grading policy changed."},409);
       window.__ksiPolicy={...window.__ksiPolicy,configured:true,preset:body.desired_preset,progressing_at:body.desired_cutoff,revision:window.__ksiPolicy.revision+1};
       return json(window.__ksiPolicy);
     }
     if(mode?.startsWith("term-")&&rpc==="get_learning_subject_gradebook"){
      const body=JSON.parse(init?.body??"{}");
      window.__ksiTermRequests.push([rpc,body]);
      if(body.school_id!==schoolId)return json({message:"Denied school scope"},403);
      const subject="00000000-0000-4000-8000-000000000093",learner="00000000-0000-4000-8000-000000000117";
      return json({can_publish:mode!=="term-teacher",subjects:[{id:subject,name:"Mathematics",sheet:{maxima:{objective:25,subjective:25,critical_thinking:25,project:25},marks:{[learner]:{objective:15,subjective:15,critical_thinking:15,project:15}}}}],learners:[{id:learner,name:"Synthetic learner",subjects:[subject]}]});
     }
     if(mode?.startsWith("term-")&&rpc==="approve_learning_subject_gradebook_with_policy"){
       const body=JSON.parse(init?.body??"{}");window.__ksiTermRequests.push([rpc,body]);
       if(mode==="term-campus-a"&&!window.__ksiPolicyConflict){window.__ksiPolicyConflict=true;window.__ksiPolicy={...window.__ksiPolicy,preset:"custom",progressing_at:55,revision:window.__ksiPolicy.revision+1};return json({code:"40001",message:"Grading policy changed. Reload and review the school policy before publishing."},409);}
       if(body.expected_revision!==window.__ksiPolicy.revision||body.expected_cutoff!==window.__ksiPolicy.progressing_at||body.school_id!==schoolId)return json({code:"40001",message:"Grading policy changed."},409);
       return json(1);
     }
     if(mode==="term-resource"&&rpc==="get_academic_resource_catalog"){
      const body=JSON.parse(init?.body??"{}");
      window.__ksiTermRequests.push([rpc,body]);
      const term=body.target_term;
      if(term==="First Term")await new Promise(r=>setTimeout(r,1600));
      const entries=term?[{id:"synthetic-"+term,document_id:"synthetic",filename:"Synthetic source",class_level:"JSS 2",term,week_label:"Week 1",week_number:1,subject:"Mathematics",component:null,topic:term+" synthetic topic",learning_objectives:["Practise"],learning_activities:[],embedded_core_skills:[],learning_resources:[],source_page:null,source_reference:null,review_status:"approved",promoted:true,provenance_status:"verified"}]:[];
      return json({classes:["JSS 2"],subjects:["Mathematics"],documents:[],entries,provenance_notice:"Synthetic reference"});
     }
    }
    if(rpc==="get_my_parent_feedback"){
      if(mode!=="feedback-pilot")return json({available:false});
      return json({available:true,urgentContact:"Synthetic safeguarding lead",alternateUrgentContact:"Synthetic independent alternate",items:window.__ksiFeedbackHistory??[]});
    }
    if(rpc==="submit_my_parent_feedback"&&mode==="feedback-pilot"){
      const body=JSON.parse(init?.body??"{}");
      window.__ksiFeedbackAttempts??=[];
      window.__ksiFeedbackAttempts.push(body);
      const receivedAt="2026-12-24T00:00:00Z",id="00000000-0000-4000-8000-000000000115";
      window.__ksiFeedbackHistory??=[{id,category:body.p_category,body:body.p_body,created_at:receivedAt}];
      if(window.__ksiFeedbackAttempts.length===1)return json({message:"Simulated lost response"},503);
      return json({status:"received",id,receivedAt});
    }
    if(rpc==="get_my_learning_parent_status"){await new Promise(r=>setTimeout(r,750));return json(active?"active":null);}
    if(rpc==="get_my_learning_portal_identity"){
     if(window.__ksiIdentityUnavailable)return json({message:"Identity temporarily unavailable"},503);
     if(window.__ksiRevoked)return json(null);
     return json({schoolName,learnerNames:[name],schoolLogoUrl:mode==="no-logo"?null:mode==="invalid-logo"?"https://example.invalid/untrusted-logo.png":mode==="broken-logo"?"data:image/png;base64,AAAA":"data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jD1sAAAAASUVORK5CYII="});
    }
    if(rpc==="get_learning_cbts"){
     if(window.__ksiRevoked)return json({message:"An active learner account is required."},400);
     if(window.__ksiCbtUnavailable)return json({message:"Temporary CBT failure"},503);
     let params={};try{params=JSON.parse(init?.body??"{}");}catch{}
     if(mode==="cbt-deadline"){
       if(!deadline)deadline=new Date(Date.now()+5000).toISOString();
       // Simulate a stale list: the browser must still remove the card at its deadline.
       return json([{...cbt,title:"Expires while dashboard is open",closesAt:deadline}]);
     }
     if(params.target_id){
       if(params.target_id===cbt.id)return json([{...cbt,questions:[{id:"q1",prompt:"Which of the following describes a right angle?",type:"objective",marks:1,options:["90 degrees","180 degrees"]}]}]);
       return json([...completed,expired,upcoming].filter(item=>item.id===params.target_id));
     }
     return json([cbt,expired,upcoming,...completed]);
    }
    if(rpc==="get_my_learning_class_work"){window.__ksiPanelCalls.push(rpc);return json([classWork]);}
    if(rpc==="get_my_learning_improvement_plans"){window.__ksiPanelCalls.push(rpc);return json([plan]);}
    if(rpc==="get_my_published_learning_results"){window.__ksiPanelCalls.push(rpc);return json([]);}
    if(rpc==="user")return json(user);
    return json([]);
   }
   if(mode==="term-assessment"&&url.pathname==="/api/assessment-v11"){
     window.__ksiTermRequests.push(["assessment-generate",JSON.parse(init?.body??"{}")]);
     return json({error:"Synthetic generation intentionally disabled"},403);
   }
   if(mode==="manual-sync"&&url.pathname==="/api/integrations/khpos/roster"){
    const input=JSON.parse(init?.body??"{}");
    const sourceClass="00000000-0000-4000-8000-000000000094",term="00000000-0000-4000-8000-000000000095",campus="00000000-0000-4000-8000-000000000096";
    const remoteSchool="00000000-0000-4000-8000-000000000097",cursor="00000000-0000-4000-8000-000000000098";
    const receiptKey="ksi-fixture-manual-receipt";
    let receipt=JSON.parse(sessionStorage.getItem(receiptKey)||"null");
    if(input.action==="khposClasses")return json({classes:[{id:sourceClass,term,campus,name:"Source JSS 2",termName:"Second Term",session:"2026/2027"}]});
    if(input.action==="manualRosterReceipt")return json({receipt});
    if(input.action==="manualRosterStart"){
      if(!receipt){receipt={runId:input.requestId,kind:"roster",scope:{campus,sourceClass,term,classId:input.classId,session:"2026/27"},after:null,complete:false,batches:0,processed:0,synced:0,review:0,updatedAt:"2026-12-24T00:00:00Z"};sessionStorage.setItem(receiptKey,JSON.stringify(receipt));}
      return json({receipt});
    }
    if(input.action==="manualRosterPage"){
      const calls=JSON.parse(sessionStorage.getItem("ksi-fixture-manual-calls")||"[]");
      calls.push({batch:input.batch,after:input.after,runId:input.runId,school:input.school});
      sessionStorage.setItem("ksi-fixture-manual-calls",JSON.stringify(calls));
      if(input.school!==remoteSchool||input.runId!==receipt?.runId||input.batch!==receipt.batches||input.after!==receipt.after)return json({error:"Receipt cursor mismatch"},409);
      if(input.batch===0){receipt={...receipt,batches:1,after:cursor,processed:50,synced:49,review:1,reviewCode:"NEEDS_REVIEW"};sessionStorage.setItem(receiptKey,JSON.stringify(receipt));return json({receipt});}
      if(!sessionStorage.getItem("ksi-fixture-manual-interrupted")){sessionStorage.setItem("ksi-fixture-manual-interrupted","yes");return json({error:"Synthetic connection interrupted"},503);}
      receipt={...receipt,batches:2,after:null,processed:51,synced:50,review:1,complete:true};
      sessionStorage.setItem(receiptKey,JSON.stringify(receipt));return json({receipt});
    }
    return json({enabled:false});
   }
   if(schoolFixture&&url.pathname==="/api/hqls"){
    const body=JSON.parse(init?.body??"{}");
    window.__ksiReaderRequests.push(["validate",body.lessonId,body.markReviewed,body.stages.length]);
    lesson.status="validated";
    return json({lesson});
   }
   if(schoolFixture&&url.pathname==="/api/hqls/pdf"){
    const body=JSON.parse(init?.body??"{}");
    window.__ksiReaderRequests.push(["pdf",body.lessonId]);
    return new Response("%PDF-1.4 fixture %%EOF",{status:200,headers:{"Content-Type":"application/pdf","Content-Disposition":"attachment; filename=fixture-lesson.pdf"}});
   }
   if(url.pathname==="/api/learning/parent-fees"){
     if(mode==="fee-unlinked")return json(null,404);
     if(mode==="fee-partial")return json(null,503);
     return json({fees:[{id,name,total:8000000,paid:5000000,outstanding:3000000}]});
   }
   if(url.pathname==="/api/learning/parent-messages")return json({messages:[]});
   if(url.pathname==="/api/learning/parent-attendance-history"){
      if(mode==="attendance-unlinked")return json({error:"Attendance records are not currently linked or available for this account. Contact your school."},404);
      if(mode==="attendance-legacy")return json({error:"Attendance history is temporarily unavailable."},503);
      return json({today:"2026-11-27",anchor:"2026-11-27",learners:[{id,name,history:{from:"2026-11-23",to:"2026-11-27",term:{name:"First Term",session:"2026/2027"},fallback:false,days:[{day:"2026-11-27",status:"present"},{day:"2026-11-26",status:"excused"}]}}]});
    }
   if(url.pathname==="/api/learning/timetable"){window.__ksiPanelCalls.push("timetable");return json({entries:[{id,kind:"lesson",subject:"Mathematics",weekday:1,start:"08:00",end:"09:30",status:"Published"}]});}
   if(url.pathname==="/api/learning/school-policies"){window.__ksiPanelCalls.push("policies");return json({policies:[policy]});}
   return original(input,init);
  };
 })();`});
 async function navigate(path){
  await call("Page.navigate",{url:origin+path});
  await until(()=>evaluate("document.readyState === 'complete'"),"Document loading");
 }
 async function size(width,height=900){
  await call("Emulation.setDeviceMetricsOverride",{width,height,deviceScaleFactor:1,mobile:false});
 }
 async function layout(width,label,grid=true){
  await size(width);await delay(100);
  const m=await evaluate(`(()=>{const main=document.querySelector("main");const grid=document.querySelector(".ksi-portal-grid");return {viewport:innerWidth,usable:document.documentElement.clientWidth,scroll:document.documentElement.scrollWidth,main:main?.getBoundingClientRect().width,columns:grid?getComputedStyle(grid).gridTemplateColumns.split(" ").length:0,padding:parseFloat(getComputedStyle(document.body).paddingLeft)}})()`);
  assert.equal(m.viewport,width,label+" viewport");
  assert(m.scroll<=m.usable+1,label+" horizontal overflow at "+width+": "+JSON.stringify(m));
  assert(m.main>=m.usable-2,label+" narrow main at "+width+": "+JSON.stringify(m));
  assert.equal(m.padding,0,label+" inherited staff sidebar padding");
  if(grid)assert.equal(m.columns,width>=1024?2:1,label+" column count at "+width);
 }
 async function setAppearance(selector,value){
  const found=await evaluate(`(()=>{const select=document.querySelector(${JSON.stringify(selector)});if(!select||!select.getBoundingClientRect().width)return false;select.value=${JSON.stringify(value)};select.dispatchEvent(new Event("change",{bubbles:true}));return true;})()`);
  assert(found,"Visible appearance control at "+selector);
  await until(()=>evaluate("document.documentElement.dataset.ksiAppearance==="+JSON.stringify(value)),"Appearance changed");
 }
 async function checkPortalAppearance(){
  for(const width of [320,390,1440]){
    await size(width);
    assert(await evaluate("!document.querySelector('.ksi-appearance-bar')&&getComputedStyle(document.querySelector('.ksi-appearance-fallback')).display==='none'&&!document.querySelector('.ksi-appearance-account').open"),"No standalone appearance bar; portal settings collapsed");
    await evaluate("document.querySelector('.ksi-appearance-account summary').click()");
    await setAppearance(".ksi-appearance-account select","dark");
    assert(await evaluate("document.documentElement.dataset.ksiTheme==='dark'&&document.documentElement.scrollWidth<=document.documentElement.clientWidth+1"),"Portal dark appearance fits at "+width);
    await setAppearance(".ksi-appearance-account select","light");
    await evaluate("document.querySelector('.ksi-appearance-account summary').click()");
  }
 }
 async function checkSchoolAppearance(role){
  await until(()=>evaluate("!!document.querySelector('.ksi-desktop-nav')"),"School navigation available");
  for(const width of [320,390,1440]){
   await size(width);await delay(100);
   assert(await evaluate("!document.querySelector('.ksi-appearance-bar')&&getComputedStyle(document.querySelector('.ksi-appearance-fallback')).display==='none'"),"No top or redundant footer for "+role);
   const selector=width>=1024?".ksi-appearance-menu-desktop select":".ksi-appearance-menu-mobile select";
   if(width<1024){await evaluate("document.querySelector('.ksi-mobile-menu-trigger').click()");await until(()=>evaluate("!!document.querySelector('.ksi-appearance-menu-mobile select')"),"Mobile menu appearance");}
   await setAppearance(selector,"dark");
   assert(await evaluate("document.documentElement.dataset.ksiTheme==='dark'&&document.documentElement.scrollWidth<=document.documentElement.clientWidth+1"),role+" dark fits at "+width);
   await setAppearance(selector,"light");
   if(width<1024){await evaluate("document.querySelector('#ksi-mobile-menu header button').click()");await until(()=>evaluate("!document.querySelector('#ksi-mobile-menu')"),"Menu closes");}
  }
 }
 async function checkSchoolLogo(assigned){
  await until(()=>evaluate(`(()=>{const img=document.querySelector(".ksi-portal-school-logo img");return !!img&&img.complete&&img.naturalWidth>0&&img.alt===${JSON.stringify(assigned?"Example International Learning Academy logo":"KSI fallback mark")};})()`),"School logo rendering");
  assert(await evaluate("!!document.querySelector('.ksi-portal-header > div:first-child img[alt=\\\"KSI product mark\\\"]')"),"KSI masthead must remain");
  assert(await evaluate("getComputedStyle(document.querySelector('.ksi-portal-shortcut')).cursor==='pointer'"),"Clickable portal shortcut uses hand");
  assert(await evaluate("getComputedStyle(document.querySelector('.ksi-portal-header button')).cursor==='pointer'"),"Sign-out uses hand");
  assert(await evaluate("getComputedStyle(document.querySelector('.ksi-portal-hero')).cursor!=='pointer'"),"Static hero is not a clickable card");
 }
 async function checkGlobalCursors(){
  const result=await evaluate(`(()=>{const host=document.createElement("div");host.innerHTML='<a href="#example">Link</a><button>Button</button><button disabled>Disabled</button><div role="button" tabindex="0">Card</div><div data-clickable="true">Custom card</div><div role="button" aria-disabled="true"><span>Disabled card</span></div><input type="text"><input type="checkbox"><label><input type="radio">Choice</label><select><option>Choice</option></select><textarea></textarea><details><summary>Expand</summary></details><div>Static</div>';document.body.append(host);const elements=Array.from(host.children);const values=elements.map(el=>getComputedStyle(el).cursor);values.push(getComputedStyle(host.querySelector('[aria-disabled] span')).cursor,getComputedStyle(host.querySelector('summary')).cursor);host.remove();return values;})()`);
  assert.deepEqual(result,["pointer","pointer","not-allowed","pointer","pointer","not-allowed","text","pointer","pointer","pointer","text","auto","auto","not-allowed","pointer"]);
 }
 await size(1440);
 await navigate("/?fixture=guest");
 await until(()=>evaluate("!!document.querySelector('.ksi-landing h1')"),"Public landing page");
 assert(await evaluate("document.querySelector('h1').textContent.includes('From better teaching to deeper learning')"));
 assert.equal(await evaluate("document.querySelectorAll('#platform article').length"),3);
 assert.equal(await evaluate("document.querySelectorAll('#hqls ol li').length"),6);
 assert.equal(await evaluate("document.querySelectorAll('#learning-management article').length"),8);
 assert.equal(await evaluate("document.querySelectorAll('#portals article').length"),4);
 assert.equal(await evaluate("document.querySelectorAll('#portals [data-ksi-role-icon]').length"),4);
 assert(await evaluate("['/sign-in','/learner-sign-in','/parent','/privacy','/delete-account'].every(path=>!!document.querySelector('.ksi-landing a[href='+JSON.stringify(path)+']'))"));
 assert(await evaluate("Array.from(document.querySelectorAll('.ksi-landing a[href^=\\\"#\\\"]')).every(a=>!!document.querySelector(a.getAttribute('href')))"));
 assert(await evaluate("document.title.includes('Teaching, Learning & School Intelligence')"));
 for(const width of [320,375,768,1024,1440,1920])await layout(width,"Public landing page",false);
 assert(await evaluate("!document.querySelector('.ksi-appearance-bar')&&!!document.querySelector('main.ksi-landing footer .ksi-appearance-public select')&&getComputedStyle(document.querySelector('.ksi-appearance-fallback')).display==='none'"),"Appearance belongs at public page footer");
 await setAppearance(".ksi-appearance-public select","dark");
 await navigate("/?fixture=guest");
 await until(()=>evaluate("document.documentElement.dataset.ksiTheme==='dark'&&document.querySelector('.ksi-appearance-public select').value==='dark'"),"Appearance persists after reload");
 await call("Emulation.setEmulatedMedia",{media:"print"});
 assert(await evaluate("getComputedStyle(document.querySelector('.ksi-appearance-public')).display==='none'"),"Appearance setting not printed");
 await call("Emulation.setEmulatedMedia",{media:"screen"});
 await setAppearance(".ksi-appearance-public select","light");
 await size(375);
 await navigate("/sign-in?fixture=guest");
 await until(()=>evaluate("!!document.querySelector('#ksi-role-choices')"),"Sign-in role chooser");
 for(const width of [320,375,768,1024,1440,1920])await layout(width,"School sign-in",false);
 await size(375,667);
 assert(await evaluate("getComputedStyle(document.querySelector('.ksi-sign-in-intro')).display==='none'"),"Mobile sign-in must prioritize access over marketing");
 assert.equal(await evaluate("document.querySelectorAll('#ksi-role-choices .ksi-role-card').length"),4);
 assert.deepEqual(await evaluate("Array.from(document.querySelectorAll('#ksi-role-choices [data-ksi-role-icon]')).map(el=>el.dataset.ksiRoleIcon)"),["owner","teacher","learner","parent"]);
 assert(await evaluate("Array.from(document.querySelectorAll('#ksi-role-choices [data-ksi-role-icon]')).every(el=>el.getAttribute('aria-hidden')==='true'&&el.getBoundingClientRect().width>=40)"));
 assert(await evaluate("document.querySelector('#ksi-role-choices').getBoundingClientRect().bottom<innerHeight"),"All role choices must fit a typical phone viewport");
 assert(await evaluate("!!document.querySelector('#ksi-role-choices a[href=\\\"/parent\\\"]')&&!!document.querySelector('#ksi-role-choices a[href=\\\"/learner-sign-in\\\"]')"));
 await evaluate("Array.from(document.querySelectorAll('#ksi-role-choices button')).find(b=>b.textContent.includes('School Owner')).click()");
 await until(()=>evaluate("!!document.querySelector('#ksi-auth-credentials form')"),"Owner login form");
 assert.equal(await evaluate("document.querySelector('.ksi-auth-form h1').textContent"),"School Owner");
 assert(await evaluate("!document.querySelector('#ksi-role-choices')"));
 assert(await evaluate("!!document.querySelector('input[autocomplete=username]')"));
 await evaluate("Array.from(document.querySelectorAll('#ksi-auth-credentials button')).find(b=>b.textContent==='Create account').click()");
 await until(()=>evaluate("!!document.querySelector('input[autocomplete=name]')"),"Owner signup form");
 await evaluate("Array.from(document.querySelectorAll('.ksi-auth-form button')).find(b=>b.textContent.includes('Change role')).click()");
 await until(()=>evaluate("!!document.querySelector('#ksi-role-choices')"),"Return to role choices");
 await evaluate("Array.from(document.querySelectorAll('#ksi-role-choices button')).find(b=>b.textContent.includes('Teacher / Staff')).click()");
 await until(()=>evaluate("document.querySelector('.ksi-auth-form h1')?.textContent==='Teacher / Staff'"),"Staff login form");
 assert(await evaluate("!!document.querySelector('input[autocomplete=username]')"));
 assert(await evaluate("!document.querySelector('input[autocomplete=name]')"));
 await layout(320,"Staff login",false);
 await size(1440);
 await navigate("/sign-in?notice=student-surface-retired&fixture=guest");
 await until(()=>evaluate("document.body.textContent.includes('The previous student workspace has been replaced by KSI Learning')"),"Legacy learner entry redirect guidance");
 assert(await evaluate("getComputedStyle(document.querySelector('.ksi-sign-in-intro')).display!=='none'"));
 await size(1440);
 await navigate("/parent?fixture=guest");
 await until(()=>evaluate("document.querySelector('h1')?.textContent==='Parent sign-in'"),"Parent sign-in");
 await layout(1440,"Parent sign-in",false);
 await layout(320,"Parent sign-in",false);
 await size(1440);await navigate("/parent?fixture=active");
 await until(()=>evaluate("!!document.querySelector('.ksi-portal-grid') && document.body.textContent.includes('Alex Example Learner')"),"Parent dashboard");
 await checkSchoolLogo(true);
 await checkPortalAppearance();
 assert.equal(await evaluate("document.querySelectorAll('.ksi-portal-shortcut [data-ksi-feature]').length"),5);
 assert(await evaluate("!!document.querySelector('#school-fees [data-ksi-feature=fees]')&&!!document.querySelector('#attendance [data-ksi-feature=attendance]')"));
 await checkGlobalCursors();
 assert.equal(await evaluate("window.__ksiSawParentLogin"),false,"Active parent must not render sign-in while session checks");
 await until(()=>evaluate("document.body.textContent.includes('Download fee summary receipt')"),"Fee data");
 for(const width of [320,375,768,1024,1440,1920])await layout(width,"Parent dashboard");
 await evaluate("document.querySelector('a[href=\"#school-fees\"]').click()");
 await until(()=>evaluate("location.hash === '#school-fees'"),"Fee shortcut navigation");
 assert(await evaluate("!!document.querySelector('#school-fees')"));
 assert(await evaluate("!!document.querySelector('#school-messages')"));
 await size(1440);await navigate("/learning?fixture=active");
 await until(()=>evaluate("!!document.querySelector('.ksi-portal-grid--learner')"),"Learner dashboard");
 await checkSchoolLogo(true);
 await checkPortalAppearance();
 assert.equal(await evaluate("document.querySelectorAll('.ksi-portal-shortcut [data-ksi-feature]').length"),5);
 assert(await evaluate("!!document.querySelector('#assessments [data-ksi-feature=cbt]')&&!!document.querySelector('#class-work [data-ksi-feature=assessment]')"));
 await until(()=>evaluate("document.querySelector('#assessments').textContent.includes('Future scheduled assessment')"),"Scheduled assessment visible");
 assert(await evaluate("!document.querySelector('#assessments').textContent.includes('Expired unsubmitted assessment')"),"Expired assessments must be removed from active list");
 assert(await evaluate("!document.querySelector('#assessments').textContent.includes('Completed practice')"),"Completed tests must not clutter active list");
 assert(await evaluate("!document.querySelector('#completed-assessments').open"),"Feedback history starts collapsed");
 await evaluate("document.querySelector('#completed-assessments summary').click()");
 assert(await evaluate("document.querySelector('#completed-assessments').open"),"Feedback history can expand");
 assert(await evaluate("document.querySelectorAll('#completed-assessments > div > button').length===10"),"History uses ten-record pages by default");
 assert(await evaluate("JSON.stringify(Array.from(document.querySelectorAll('#completed-assessments select option')).map(o=>o.value)) === JSON.stringify(['10','20','50'])"),"History offers all requested page sizes");
 await evaluate("Array.from(document.querySelectorAll('#completed-assessments button')).find(b=>b.textContent==='Next').click()");
 assert(await evaluate("document.querySelector('#completed-assessments').textContent.includes('Completed practice 12')"),"Older submissions remain accessible");
 await evaluate("Array.from(document.querySelectorAll('#completed-assessments button')).find(b=>b.textContent.includes('Completed practice 12')).click()");
 await until(()=>evaluate("document.body.textContent.includes('Objective score 1 / 1')"),"Historical score remains accessible");
 assert(await evaluate("document.body.textContent.includes('Correct answer: 90 degrees')"),"Historical feedback remains accessible");
 await evaluate("Array.from(document.querySelectorAll('button')).find(b=>b.textContent==='Back to assessments').click()");
 await until(()=>evaluate("!!document.querySelector('#assessments')"),"Return to active list");
 for(const width of [320,375,768,1024,1440,1920])await layout(width,"Learner dashboard");
 await evaluate("Array.from(document.querySelectorAll('#assessments button')).find(b=>b.textContent.includes('Mathematics practice')).click()");
 await until(()=>evaluate("!!document.querySelector('fieldset input[type=radio]')"),"Learner CBT");
 await layout(1440,"CBT examination",false);
 await layout(320,"CBT examination",false);
 await size(1440);await navigate("/learning?fixture=cbt-deadline");
 await until(()=>evaluate("document.querySelector('#assessments')?.textContent.includes('Expires while dashboard is open')"),"Active assessment before deadline");
 await until(()=>evaluate("document.querySelector('#assessments')?.textContent.includes('No open or upcoming assessments.')"),"Expired card disappears without reload",15000);
 // An unavailable CBT list is not a revoked learner. All independently authorised panels remain usable.
 await size(375,667);await navigate("/learning?fixture=cbt-error");
 await until(()=>evaluate("document.querySelector('#assessments')?.textContent.includes('Assessments are temporarily unavailable')"),"First CBT RPC failure");
 assert(await evaluate("['#class-work','#published-results','#my-timetable','#school-policies','#improvement-plan'].every(id=>!!document.querySelector(id))"));
 assert(await evaluate("!document.body.textContent.includes('No upcoming deadlines or scheduled CBTs.')"),"An unavailable CBT list must not masquerade as empty");
 assert(await evaluate("!document.querySelector('#assessments').textContent.includes('No open or upcoming assessments.')"));
 await until(()=>evaluate("document.querySelector('#class-work')?.textContent.includes('Build a useful cardboard holder') && document.querySelector('#school-policies')?.textContent.includes('Workshop safety') && document.querySelector('#improvement-plan')?.textContent.includes('Check your measurement')"),"Independent school panels render data");
 await evaluate("document.querySelector('#class-work button').click()");
 await until(()=>evaluate("document.querySelector('#class-work')?.textContent.includes('Show how your holder works.')"),"Open class project while CBT is unavailable");
 await evaluate("Array.from(document.querySelectorAll('#published-results button')).find(b=>b.textContent==='View published results').click()");
 await until(()=>evaluate("document.querySelector('#published-results')?.textContent.includes('No official results have been published')"),"Read published results separately");
 await evaluate("Array.from(document.querySelectorAll('#my-timetable button')).find(b=>b.textContent==='Show timetable').click()");
 await until(()=>evaluate("document.querySelector('#my-timetable')?.textContent.includes('Monday · 08:00')"),"Load timetable while CBT is unavailable");
 await evaluate("window.__ksiCbtUnavailable=false;Array.from(document.querySelectorAll('#assessments button')).find(b=>b.textContent==='Retry assessments').click()");
 await until(()=>evaluate("document.querySelector('#assessments')?.textContent.includes('Mathematics practice assessment')"),"Recover the assessment list without reloading");
 assert(await evaluate("document.querySelector('#class-work')?.textContent.includes('Show how your holder works.')"),"Retry must not reset opened project");
 await evaluate("window.__ksiRevoked=true;window.dispatchEvent(new Event('focus'))");
 await until(()=>evaluate("document.body.textContent.includes('Enter your school access code')"),"Revocation after dashboard load");
 assert(await evaluate("!document.querySelector('.ksi-portal-grid--learner')&&!document.body.textContent.includes('Build a useful cardboard holder')"),"Revocation removes protected panels and data");
 await navigate("/learning?fixture=revoked-learner");
 await until(()=>evaluate("document.body.textContent.includes('Enter your school access code')"),"Revoked identity cannot enter");
 assert(await evaluate("window.__ksiPanelCalls.length===0&&!document.querySelector('.ksi-portal-grid--learner')"),"Blocked identity must not request protected school panels");
 await navigate("/learning?fixture=identity-error");
 await until(()=>evaluate("document.body.textContent.includes('Could not verify your school access')"),"Identity transport error fails closed");
 assert(await evaluate("window.__ksiPanelCalls.length===0&&!document.querySelector('.ksi-portal-grid--learner')"));
 await evaluate("window.__ksiIdentityUnavailable=false;Array.from(document.querySelectorAll('button')).find(b=>b.textContent==='Retry school access').click()");
 await until(()=>evaluate("document.querySelector('#assessments')?.textContent.includes('Mathematics practice assessment')"),"Recover identity transport failure");
 for(const mode of ["no-logo","invalid-logo","broken-logo"]){
  await size(1440);await navigate("/parent?fixture="+mode);
  await until(()=>evaluate("document.body.textContent.includes(\"Alex Example Learner\")"),"Fallback identity");
  await checkSchoolLogo(false);
 }
 await size(1440);await navigate("/learner-sign-in?fixture=guest");
 await until(()=>evaluate("!!document.querySelector('.ksi-auth-content')"),"Learner sign-in");
 await layout(1440,"Learner sign-in",false);
 await layout(320,"Learner sign-in",false);
 // Real school lesson result route, synthetic tenant/roles and canonical current/legacy lesson data.
 const readerPath="/hqls/result?lesson=00000000-0000-4000-8000-000000000091&fixture=";
 await size(1440);await navigate(readerPath+"hqls-current");
 await until(()=>evaluate("document.querySelectorAll('.ksi-hqls-reader-stages article').length===6"),"Current HQLS reader");
 await checkSchoolAppearance("teacher");
 assert(await evaluate("document.querySelector('.ksi-hqls-reader-brand h1').textContent.includes('Simple interest')&&document.querySelector('.ksi-hqls-reader-brand').textContent.includes('Example International Learning Academy')"));
 await until(()=>evaluate("(()=>{const i=document.querySelector('.ksi-hqls-reader-brand img[alt*=logo]');return i?.complete&&i.naturalWidth>0})()"),"Assigned school logo");
 assert(await evaluate("window.__ksiReaderRequests.some(x=>x[0]==='logo'&&x[1]==='eq.00000000-0000-4000-8000-000000000090'&&x[2]==='eq.school'&&x[3]==='eq.active')"),"Only active assigned school logo requested");
 assert(await evaluate("window.__ksiReaderRequests.some(x=>x[0]==='lesson'&&x[1]==='eq.00000000-0000-4000-8000-000000000090')"),"Reader must scope lesson by workspace");
 assert(await evaluate("document.querySelectorAll('[aria-label=\"Jump to lesson stage\"] a').length===6"));
 assert(await evaluate("document.querySelectorAll('.ksi-hqls-reader-stages article h2')[5].textContent.includes('Integration')"));
 assert(await evaluate("document.querySelector('[data-stage-number=\"5\"]').textContent.includes('I = P × R × T')&&document.querySelector('[data-stage-number=\"6\"]').textContent.includes('Invent two fictional loan offers')"));
 assert(await evaluate("document.querySelector('[data-stage-number=\"5\"]').textContent.includes('Compare the teacher example')"));
 for(const width of [320,390,768,1440]){
   await size(width);await delay(100);
   assert(await evaluate("document.documentElement.scrollWidth<=document.documentElement.clientWidth+1"),"No HQLS reader horizontal overflow at "+width);
   assert(await evaluate("Array.from(document.querySelectorAll('[aria-label=\"Jump to lesson stage\"] a')).every(a=>a.getBoundingClientRect().height>=43)"),"Accessible stage-link touch targets");
 }
 assert(await evaluate("document.querySelector('[data-stage-number=\"5\"]').getBoundingClientRect().width>document.querySelector('[data-stage-number=\"1\"]').getBoundingClientRect().width*1.5"),"Full Illumination keeps full-width desktop treatment");
 await size(390,667);
 const stageLink=await evaluate("Array.from(document.querySelectorAll('[aria-label=\"Jump to lesson stage\"] a'))[5].getAttribute('href')");
 await evaluate("Array.from(document.querySelectorAll('[aria-label=\"Jump to lesson stage\"] a'))[5].click()");
 await until(()=>evaluate("location.hash==="+JSON.stringify(stageLink)),"Integration jump");
 assert(await evaluate("!!document.querySelector(location.hash+'[tabindex=\"-1\"]')"),"Stage target is keyboard-focusable");
 await until(()=>evaluate("Array.from(document.querySelectorAll('button')).some(b=>b.textContent==='Download Lesson PDF'&&!b.disabled)"),"Validated PDF action enabled");
 await evaluate("Array.from(document.querySelectorAll('button')).find(b=>b.textContent==='Print or save as PDF').click()");
 assert(await evaluate("window.__ksiPrintChecked&&window.__ksiPrintRestored"),"Print expands complete guidance and restores prior state");
 await call("Emulation.setEmulatedMedia",{media:"print"});
 assert(await evaluate("getComputedStyle(document.querySelector('[aria-label=\"Jump to lesson stage\"]')).display==='none'&&getComputedStyle(document.querySelector('.ksi-hqls-reader-stages')).display==='block'"),"Print hides navigation but keeps the reader");
 await call("Emulation.setEmulatedMedia",{media:"screen"});
 await size(390);await navigate(readerPath+"hqls-legacy");
 await until(()=>evaluate("document.querySelectorAll('.ksi-hqls-reader-stages article').length===7"),"Historical HQLS reader");
 await checkSchoolAppearance("leader");
 await size(390);
 assert(await evaluate("document.querySelector('[data-stage-number=\"6\"]').textContent.includes('Second attempt - improve the first work')&&document.querySelector('[data-stage-number=\"7\"]').textContent.includes('Reflection questions')"));
 assert(await evaluate("document.querySelector('.ksi-hqls-reader-brand img').alt==='KSI fallback mark'"),"Missing school logo uses bundled fallback");
 await navigate(readerPath+"hqls-untrusted-logo");
 await until(()=>evaluate("document.querySelectorAll('.ksi-hqls-reader-stages article').length===6"),"Untrusted logo fixture");
 assert(await evaluate("document.querySelector('.ksi-hqls-reader-brand img').alt==='KSI fallback mark'&&!document.querySelector('.ksi-hqls-reader-brand img').src.includes('example.invalid')"),"External school logo must not load");
 await navigate(readerPath+"hqls-draft");
 await until(()=>evaluate("document.querySelectorAll('.ksi-hqls-reader-stages article').length===6"),"Unvalidated HQLS draft reader");
 assert(await evaluate("!Array.from(document.querySelectorAll('button')).some(b=>b.textContent==='Print or save as PDF')&&Array.from(document.querySelectorAll('button')).find(b=>b.textContent==='Download Lesson PDF').disabled"),"Draft remains ineligible for official export or print action");
 await evaluate("Array.from(document.querySelectorAll('button')).find(b=>b.textContent==='Validate Lesson').click()");
 await until(()=>evaluate("Array.from(document.querySelectorAll('button')).some(b=>b.textContent==='Download Lesson PDF'&&!b.disabled)&&Array.from(document.querySelectorAll('button')).some(b=>b.textContent==='Print or save as PDF')"),"Manual teacher approval activates exports");
 assert(await evaluate("window.__ksiReaderRequests.some(x=>x[0]==='validate'&&x[2]===true&&x[3]===6)"),"Existing authenticated manual validation called with complete sequence");
 await evaluate("Array.from(document.querySelectorAll('button')).find(b=>b.textContent==='Download Lesson PDF').click()");
 await until(()=>evaluate("window.__ksiReaderRequests.some(x=>x[0]==='pdf'&&x[1]==='00000000-0000-4000-8000-000000000091')"),"Existing PDF download called");
 for(const mode of ["hqls-foreign","hqls-other-teacher"]){
   await navigate(readerPath+mode);
   await until(()=>evaluate("document.body.textContent.includes('This HQLS lesson is unavailable')"),"Denied lesson "+mode);
   assert(await evaluate("!document.querySelector('.ksi-hqls-reader-brand')&&!document.querySelector('.ksi-hqls-reader-stages')&&!document.body.textContent.includes('I = P × R × T')"),"Unauthorised lesson cannot render reader or school logo");
 }
 // Missing parent proof/partial historic fee context must never display a zero balance.
 for(const [mode,expected] of [["fee-unlinked","School fee records are not currently linked or available"],["fee-partial","Fees are temporarily unavailable. No balance can be confirmed"]]){
   await size(390,667);await navigate("/parent?fixture="+mode);
   await until(()=>evaluate("document.querySelector('#school-fees')?.textContent.includes("+JSON.stringify(expected)+")"),"Explicit fee unavailability "+mode);
   assert(await evaluate("!document.querySelector('#school-fees').textContent.includes('outstanding')&&!Array.from(document.querySelector('#school-fees').querySelectorAll('button')).some(b=>b.textContent.includes('Download fee summary receipt'))"),"No misleading amount or receipt while unverified");
 }
 // Unlinked or old unverified attendance must not show a false zero or prior rate.
 for(const [mode,expected] of [["attendance-unlinked","Attendance records are not currently linked or available"],["attendance-legacy","Attendance history is temporarily unavailable"]]){
   await size(390,667);await navigate("/parent?fixture="+mode);
   await until(()=>evaluate("document.querySelector('#attendance')?.textContent.includes("+JSON.stringify(expected)+")"),"Explicit guarded attendance unavailability "+mode);
   assert(await evaluate("!document.querySelector('#attendance').textContent.includes('Attendance rate')&&!document.querySelector('#attendance').textContent.includes('Days attended')"),"No misleading attendance statistics while unverified");
 }
 // Parent feedback is separate from school messages, and default-off until paired.
 await size(320,667);await navigate("/parent?fixture=feedback-disabled");
 await until(()=>evaluate("document.body.textContent.includes('Example International Learning Academy')"),"Active parent without enabled pilot");
 assert(await evaluate("!document.querySelector('#parent-feedback-heading')"),"No intake in unpaired pilot");
 await size(390,667);await navigate("/parent?fixture=feedback-pilot");
 await until(()=>evaluate("!!document.querySelector('#parent-feedback-heading')"),"Enabled paired parent feedback");
 const feedbackSection="document.querySelector('section[aria-labelledby=parent-feedback-heading]')";
 assert(await evaluate(`(${feedbackSection}).textContent.includes('Synthetic safeguarding lead')&&(${feedbackSection}).textContent.includes('Synthetic independent alternate')&&(${feedbackSection}).textContent.includes('Do not put safeguarding details')`));
 assert(await evaluate(`Array.from((${feedbackSection}).querySelectorAll('option')).map(o=>o.value).join(',')==='suggestion,praise,concern'`));
 await evaluate(`(()=>{const field=(${feedbackSection}).querySelector('textarea');Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype,'value').set.call(field,'Synthetic parent feedback on school operations.');field.dispatchEvent(new Event('input',{bubbles:true}));})()`);
 await evaluate(`(${feedbackSection}).querySelector('button[type=submit]').click()`);
 await until(()=>evaluate(`(${feedbackSection}).textContent.includes('couldn’t confirm receipt')`),"Parent receipt lost-response prompt");
 await evaluate(`(${feedbackSection}).querySelector('button[type=submit]').click()`);
 await until(()=>evaluate(`(${feedbackSection}).textContent.includes('Feedback received')`),"Parent receipt recovered");
 assert(await evaluate("window.__ksiFeedbackAttempts.length===2&&window.__ksiFeedbackAttempts[0].p_request_id===window.__ksiFeedbackAttempts[1].p_request_id"),"Retry retains same request ID");
 await evaluate("window.__ksiFeedbackHistory[0].reply='Synthetic school reply';window.__ksiFeedbackHistory[0].repliedAt='2026-12-24T01:00:00Z'");
 await evaluate(`Array.from((${feedbackSection}).querySelectorAll('button')).find(b=>b.textContent==='Check for replies').click()`);
 await until(()=>evaluate(`(${feedbackSection}).textContent.includes('Synthetic school reply')`),"Parent explicitly checks reply in KSI");
 assert(await evaluate("document.documentElement.scrollWidth<=window.innerWidth"),"Parent feedback fits phone");
 // Assessment creation starts without a term; no paid or real AI request is made.
 await size(390,667);await navigate("/assessment?fixture=term-assessment");
 await until(()=>evaluate("document.body.textContent.includes('Assessment Blueprint')"),"Actual new assessment form");
 const assessmentTerm="Array.from(document.querySelectorAll('label')).find(l=>l.textContent.startsWith('Academic term'))?.querySelector('select')";
 assert(await evaluate(`(${assessmentTerm}).value===''&&(${assessmentTerm}).required`),"New assessment requires explicit term");
 assert(await evaluate("Array.from(document.querySelectorAll('button')).find(b=>b.textContent.includes('Generate World-Class Assessment')).disabled"),"Unselected term prevents generation");
 assert(await evaluate("!window.__ksiTermRequests.some(c=>c[0]==='assessment-generate')"),"No generation API request while unselected");
 await evaluate(`(()=>{const sel=(${assessmentTerm});sel.value='Second Term';sel.dispatchEvent(new Event('change',{bubbles:true}));})()`);
 await until(()=>evaluate("!Array.from(document.querySelectorAll('button')).find(b=>b.textContent.includes('Generate World-Class Assessment')).disabled"),"Intentional second term unlocks assessment form");
 // Explicit term selection is required on actual gradebook; loaded scope is never silently reused.
 for(const mode of ["term-campus-a","term-campus-b"]){
   await size(390,667);await navigate("/assessment/class-results?fixture="+mode);
   await until(()=>evaluate("document.querySelector('select[name=class]')?.options.length>1"),"Academic gradebook class options "+mode);
   const form="document.querySelector('form')";
   assert(await evaluate(`(${form}).querySelector('select[name=term]').value===''&&(${form}).querySelector('select[name=term]').required`));
   await evaluate(`(()=>{const sel=(${form}).querySelector('select[name=class]');sel.selectedIndex=1;sel.dispatchEvent(new Event('change',{bubbles:true}));(${form}).querySelector('button').click();})()`);
   assert(await evaluate("!window.__ksiTermRequests.some(c=>c[0]==='get_learning_subject_gradebook')"),"Unselected term causes no gradebook RPC");
   await evaluate(`(()=>{const sel=(${form}).querySelector('select[name=term]');sel.value='Second Term';sel.dispatchEvent(new Event('change',{bubbles:true}));(${form}).querySelector('button').click();})()`);
   await until(()=>evaluate("document.body.textContent.includes('Review and publish class results')"),"Explicit second term gradebook");
   const expectedSchool=mode==="term-campus-b"?"00000000-0000-4000-8000-000000000190":"00000000-0000-4000-8000-000000000090";
   assert(await evaluate(`window.__ksiTermRequests.some(c=>c[0]==='get_learning_subject_gradebook'&&c[1].school_term==='Second Term'&&c[1].school_id==='${expectedSchool}')`),"Exact school/term scope");
   await until(()=>evaluate("document.body.textContent.includes('Current: Incomplete below')"),"School policy loaded");
   if(mode==="term-campus-a"){
     assert(await evaluate("document.body.textContent.includes('Legacy 60%')"),"Legacy 60 applies until explicit configuration");
     await evaluate("Array.from(document.querySelectorAll('details')).find(d=>d.querySelector('summary')?.textContent==='Change policy for this school').open=true;Array.from(document.querySelectorAll('button')).find(b=>b.textContent==='Use KNS preset (50%)').click()");
     await until(()=>evaluate("Array.from(document.querySelectorAll('button')).find(b=>b.textContent==='Approve and publish whole class').disabled"),"Unsaved setting cannot publish");
     await evaluate("Array.from(document.querySelectorAll('button')).find(b=>b.textContent==='Save school grading policy').click()");
     await until(()=>evaluate("document.body.textContent.includes('Current: Incomplete below 50%')"),"Explicit KNS setting saved");
     assert(await evaluate("window.__ksiTermRequests.some(c=>c[0]==='set_learning_school_mastery_policy'&&c[1].desired_cutoff===50&&c[1].desired_preset==='kns'&&c[1].expected_revision===0)"),"Explicit preset has expected revision");
   }else{
     assert(await evaluate("document.body.textContent.includes('Current: Incomplete below 70%')"),"Other campus retains its custom threshold");
   }
   await evaluate("Array.from(document.querySelectorAll('button')).find(b=>b.textContent==='Approve and publish whole class').click()");
   await until(()=>evaluate("window.__ksiConfirmations.some(c=>c.includes('JSS 2')&&c.includes('2026/2027')&&c.includes('Second Term')&&c.includes('Mid-Term')&&c.includes('Grading:'))"),"Official publish confirmation exact scope and policy");
   if(mode==="term-campus-a"){
     await until(()=>evaluate("document.body.textContent.includes('Nothing was published.')"),"Changed revision fails closed");
     assert(await evaluate("Array.from(document.querySelectorAll('button')).find(b=>b.textContent==='Approve and publish whole class').disabled"),"Conflict prevents stale retries");
     await evaluate("Array.from(document.querySelectorAll('button')).find(b=>b.textContent==='Reload school policy').click()");
     await until(()=>evaluate("document.body.textContent.includes('Current: Incomplete below 55%')"),"Reload authoritative changed policy");
     await evaluate("Array.from(document.querySelectorAll('details')).find(d=>d.querySelector('summary')?.textContent==='Change policy for this school').open=true;Array.from(document.querySelectorAll('button')).find(b=>b.textContent==='Use KNS preset (50%)').click()");
     await evaluate("Array.from(document.querySelectorAll('button')).find(b=>b.textContent==='Save school grading policy').click()");
     await until(()=>evaluate("document.body.textContent.includes('Current: Incomplete below 50%')"),"Review and restore authorized KNS preset");
     await evaluate("Array.from(document.querySelectorAll('button')).find(b=>b.textContent==='Approve and publish whole class').click()");
   }
   await until(()=>evaluate("document.body.textContent.includes('1 class reports published')"),"Second term release approved");
   const expectedRevision=mode==="term-campus-a"?3:5, expectedCutoff=mode==="term-campus-a"?50:70;
   assert(await evaluate("window.__ksiTermRequests.some(c=>c[0]==='approve_learning_subject_gradebook_with_policy'&&c[1].school_id==="+JSON.stringify(expectedSchool)+"&&c[1].expected_cutoff==="+expectedCutoff+"&&c[1].expected_revision==="+expectedRevision+")"),"Release binds exact school, cutoff and revision");
   await evaluate(`(()=>{const sel=(${form}).querySelector('select[name=term]');sel.value='First Term';sel.dispatchEvent(new Event('change',{bubbles:true}));})()`);
   assert(await evaluate("!document.body.textContent.includes('Approve and publish whole class')"),"Changing selector hides stale release controls");
 }
 await size(390,667);await navigate("/assessment/class-results?fixture=term-teacher");
 await until(()=>evaluate("document.body.textContent.includes('Current: Incomplete below 60%')"),"Authorized teacher can read mastery guide");
 assert(await evaluate("!Array.from(document.querySelectorAll('button')).some(b=>b.textContent==='Save school grading policy')"),"Teacher cannot configure policy");
 await size(390,667);await navigate("/teacher/resources?fixture=term-resource");
 await until(()=>evaluate("document.body.textContent.includes('Choose the term to see its weekly scheme')"),"Resource term starts unselected");
 assert(await evaluate("window.__ksiTermRequests.every(c=>c[1].target_subject==='__catalog_only__'&&c[1].target_term===null)"),"No automatic first-term resource data");
 const termSelector="Array.from(document.querySelectorAll('select')).find(s=>Array.from(s.options).some(o=>o.value==='Second Term'))";
 await evaluate(`(()=>{const s=(${termSelector});s.value='First Term';s.dispatchEvent(new Event('change',{bubbles:true}));})()`);
 await until(()=>evaluate("window.__ksiTermRequests.some(c=>c[1].target_term==='First Term')"),"First-term request in flight");
 await evaluate(`(()=>{const s=(${termSelector});s.value='Second Term';s.dispatchEvent(new Event('change',{bubbles:true}));})()`);
 await until(()=>evaluate("document.body.textContent.includes('Second Term synthetic topic')"),"Second term resources selected");
 await delay(1800);
 assert(await evaluate("!document.body.textContent.includes('First Term synthetic topic')&&document.body.textContent.includes('Second Term synthetic topic')"),"Late first-term response cannot overwrite selected resources");
 // Assessments clearly disclose who can participate before scheduling.
 await size(390,667);await navigate("/assessment/result?assessment=00000000-0000-4000-8000-000000000091&fixture=term-delivery");
 await until(()=>evaluate("document.body.textContent.includes('1 of 3')&&document.body.textContent.includes('Unconfirmed subject enrolment: 1 learner')"),"Actual class enrolment warning");
 assert(await evaluate("Array.from(document.querySelectorAll('a')).some(a=>a.textContent==='Class subjects and enrolment'&&a.getAttribute('href')==='/setup/teaching-map')"),"Management link for enrolment");
 assert(await evaluate("document.documentElement.scrollWidth<=innerWidth+1"),"Delivery readiness warning fits mobile width");
 // Exercise the actual Academic Setup owner UI against receipt-aware synthetic routes.
 await size(390,667);await navigate("/setup?fixture=manual-sync");
 await until(()=>evaluate("Array.from(document.querySelectorAll('section h2')).some(h=>h.textContent==='Import learners from KHP-OS')"),"Manual roster owner setup");
 const rosterSection="Array.from(document.querySelectorAll('section')).find(s=>s.querySelector('h2')?.textContent==='Import learners from KHP-OS')";
 const remoteSchool="00000000-0000-4000-8000-000000000097";
 async function chooseRoster(){
  await evaluate(`(()=>{const input=(${rosterSection}).querySelector('input');Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(input,"${remoteSchool}");input.dispatchEvent(new Event('input',{bubbles:true}));})()`);
  await evaluate(`Array.from((${rosterSection}).querySelectorAll('button')).find(b=>b.textContent.includes('Load shared classes')).click()`);
  await until(()=>evaluate(`(${rosterSection}).querySelectorAll('select').length===2`),"Source and destination choices");
  await evaluate(`(()=>{for(const select of (${rosterSection}).querySelectorAll('select')){select.selectedIndex=1;select.dispatchEvent(new Event('change',{bubbles:true}));}})()`);
 }
 await chooseRoster();
 await evaluate(`Array.from((${rosterSection}).querySelectorAll('button')).find(b=>b.textContent==='Import or resume').click()`);
 await until(()=>evaluate(`(${rosterSection}).textContent.includes('49 imported or matched')&&(${rosterSection}).textContent.includes('Synthetic connection interrupted')`),"Interrupted first-page receipt shown");
 assert(await evaluate(`(${rosterSection}).textContent.includes('50 records checked across 1 saved batches')`));
 // Refresh the page and select again; the receipt is fetched from storage by
 // the synthetic server, not recreated from the component's old local state.
 await navigate("/setup?fixture=manual-sync");
 await until(()=>evaluate("Array.from(document.querySelectorAll('section h2')).some(h=>h.textContent==='Import learners from KHP-OS')"),"Reopen academic setup");
 await chooseRoster();
 await evaluate(`Array.from((${rosterSection}).querySelectorAll('button')).find(b=>b.textContent==='Check last import').click()`);
 await until(()=>evaluate(`(${rosterSection}).textContent.includes('50 records checked across 1 saved batches')`),"Recover saved first page after navigation");
 await evaluate(`Array.from((${rosterSection}).querySelectorAll('button')).find(b=>b.textContent==='Resume import').click()`);
 await until(()=>evaluate(`(${rosterSection}).textContent.includes('51 records checked across 2 saved batches')&&(${rosterSection}).textContent.includes('Completed')`),"Resume remaining record using durable cursor");
 assert(await evaluate("JSON.parse(sessionStorage.getItem('ksi-fixture-manual-calls')).filter(c=>c.batch===0).length===1"),"Do not rerun committed first page");
 console.log("Browser checks passed: parent session flash, fee shortcut, parent and learner dashboards at 320–1920 px, CBT and sign-in layouts; isolated CBT failure/recovery, independent learner panels, revoked learner and identity transport retry; school-branded current/legacy HQLS reader, mobile layout, print, manual validation, denied access, and interrupted manual roster receipt/resume after reopening; paired parent feedback, fail-closed intake, receipt retry and explicit reply refresh; explicit academic term, per-campus gradebook scope, stale selection protection and resource request ordering; authorized KNS preset, campus-specific cutoff, revision conflict and teacher configuration denial; explicit unlinked/partial-history fee state without balance or receipt; unlinked or old unverified attendance without false stats.");
}finally{
 ws?.close();chrome?.kill("SIGTERM");
 try{process.kill(-server.pid,"SIGTERM");}catch{}
 await delay(300);await rm(profile,{recursive:true,force:true}).catch(()=>{});
}
