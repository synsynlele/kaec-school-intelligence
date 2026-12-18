import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { PGlite } from "@electric-sql/pglite";
import { HQLS_CURRENT_STAGES } from "../lib/domain/hqls";
import type { HqlsStageContent } from "../lib/hqls/engine";
import { generatePersonalHqls,personalHqlsInput } from "../lib/hqls/personal-generation";
import { runPersonalGeneration } from "../lib/auth/personal-generation-orchestrator";
const context={subject:"Mathematics",classLevel:"JSS 2",ageRange:"12–13",durationMinutes:90,topic:"Simple interest",objective:"Calculate interest on a loan and explain how the amount changes."};
const fixture=HQLS_CURRENT_STAGES.map((definition):HqlsStageContent=>({
 stageNumber:definition.index,stageKey:definition.key,title:definition.title,purpose:definition.purpose,
 experience:"Consider this situation and say what you notice.",teacherPrompts:["What do you notice?"],learnerActions:["Explain your observation."],guideGuardrails:["Do not give the answer."],evidenceToNotice:["Each learner explains a choice."],productiveStruggle:"",teachingContent:"",respondsToFirstAttempt:"",reflectionPrompt:"",transferTask:"",
}));
fixture[2]={...fixture[2],experience:"Notice what changes when the borrowed amount changes.",teacherPrompts:[],learnerActions:[]};
fixture[3]={...fixture[3],experience:"Work in pairs. Each partner explains a choice; both agree on one shared answer. A shopkeeper borrows ₦2,000 and pays ₦2,200 after a year. Decide what extra money was paid and explain why.",learnerActions:["Each partner calculates the extra amount.","Agree on one shared explanation."],productiveStruggle:"Learners may confuse the amount borrowed and the extra money repaid."};
fixture[4]={...fixture[4],teachingContent:"Simple interest is the extra amount charged on a principal at a fixed rate for a specified time. Calculate I = P × R × T when the rate is expressed as a decimal and time is in years. At 10% for one year on ₦2,000, the interest is ₦200. At 5% for one year on ₦3,000, it is ₦150.",experience:"",teacherPrompts:[],learnerActions:[],guideGuardrails:[],evidenceToNotice:[]};
fixture[5]={...fixture[5],experience:"Ask each learner to solve independently: A borrower takes ₦3,000 at 5% for one year. Calculate the extra amount paid. Remind learners that they are becoming careful financial decision-makers.",teacherPrompts:["Show your own working."],learnerActions:["Independently calculate the interest and explain the difference from the original amount."],evidenceToNotice:["Look for ₦150 with correct use of the rate."],respondsToFirstAttempt:"Check whether learners now separate the principal from interest and apply the rate correctly.",reflectionPrompt:"What did you misunderstand before the explanation, and what changed?",transferTask:"Invent two fictional loan offers and compare the interest amounts for one year. Explain which costs less."};
fixture[0]={...fixture[0],experience:"Imagine a trader borrows ₦2,000 for stock and later returns ₦2,200.",teacherPrompts:["Why might the trader return more than was borrowed?"],learnerActions:["Imagine the situation and offer an initial thought if invited."]};
fixture[5]={...fixture[5],transferTask:"Compare two fictional one-year offers for ₦5,000: Offer A at 8% and Offer B at 6%. Calculate the extra amount and total repayment for each, then explain your choice."};
let calls = 0;
let usage: { input_tokens?: number; output_tokens?: number } | undefined;
const providerTest = process.argv.includes("--one-provider-call");
const testKey = process.env.KSI_ISOLATED_HQLS_TEST_KEY?.trim();
if (providerTest && (process.env.CI || process.env.VERCEL || process.env.NODE_ENV === "production" || !testKey)) {
  throw new Error("Provider mode requires a local, dedicated KSI_ISOLATED_HQLS_TEST_KEY. It is disabled in CI and production.");
}
// Never fall back to a standard or production credential.
process.env.OPENAI_API_KEY = providerTest ? testKey : "test-only-offline";
const originalFetch = globalThis.fetch;
globalThis.fetch=async (request, options)=>{
 assert.equal(String(request),"https://api.openai.com/v1/responses");
 assert.equal(JSON.parse(String(options?.body)).text.format.name,"ksi_hqls_lesson");
 assert.equal(calls, 0, "A second provider request is blocked");
 calls++;
 if (providerTest) {
   const response = await originalFetch(request, options);
   if (response.ok) {
     const meta = await response.clone().json();
     usage = { input_tokens: meta.usage?.input_tokens, output_tokens: meta.usage?.output_tokens };
   }
   return response;
 }
 return Response.json({status:"completed",output:[{type:"message",content:[{type:"output_text",text:JSON.stringify({title:context.topic,lessonIntent:context.objective,stages:fixture})}]}]});
};
const db=new PGlite();
const a="00000000-0000-4000-8000-000000000001", b="00000000-0000-4000-8000-000000000002", requestId="00000000-0000-4000-8000-000000000003";
(async()=>{try{
 await db.exec(`create role anon; create role authenticated; create role service_role bypassrls;
 create schema auth; create table auth.users(id uuid primary key);
 create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid $$;
 grant usage on schema auth to authenticated;
 insert into auth.users values ('${a}'), ('${b}');`);
 await db.exec(readFileSync(new URL("../docs/sql/independent-teacher-storage.sql", import.meta.url),"utf8"));
 await db.exec(`insert into public.ksi_personal_entitlements(user_id,enabled) values ('${a}',true), ('${b}',true);
 set role service_role; update public.ksi_personal_pilot_limits set enabled=true, monthly_hqls_cap=1;`);
 const req={kind:"hqls",requestId,input:context};
 const deps: Parameters<typeof runPersonalGeneration>[1] = {
  getVerifiedIdentity:async()=>({userId:a,emailVerified:true}),
  prepare: (_kind, input) => {
   const parsed = personalHqlsInput(input);
   return async () => ({ title: parsed.topic, content: await generatePersonalHqls(parsed) });
  },
  reserve: async (u,k,r) => (await db.query<{ status: Awaited<ReturnType<Parameters<typeof runPersonalGeneration>[1]["reserve"]>> }>("select public.ksi_reserve_personal_generation($1,$2,$3) as status",[u,k,r])).rows[0].status,
  save:async(d)=>(await db.query<{id:string}>("select public.ksi_save_personal_generation($1,$2,$3,$4,$5) as id",[d.userId,d.kind,d.requestId,d.title,JSON.stringify(d.content)])).rows[0].id
 };
 const started = Date.now();
 assert.equal((await runPersonalGeneration(req,deps)).status,"saved");
 const durationMs = Date.now() - started;
 assert.equal((await runPersonalGeneration(req,deps)).status,"duplicate");
 assert.equal((await runPersonalGeneration({...req,requestId:"00000000-0000-4000-8000-000000000004"},deps)).status,"pilot_limit");
 assert.equal(calls,1);
 await db.exec(`reset role; set role authenticated; set request.jwt.claim.sub = '${a}';`);
 const saved=(await db.query<{ title: string; content: Awaited<ReturnType<typeof generatePersonalHqls>> }>("select title,content from public.ksi_personal_resources")).rows[0];
 assert.equal(saved.title,context.topic);
 assert.equal(saved.content.validation.passed,true,JSON.stringify(saved.content.validation.violations));
 assert.equal(saved.content.lesson.stages.length,6);
 await db.exec(`set request.jwt.claim.sub = '${b}';`);
 assert.deepEqual((await db.query("select title from public.ksi_personal_resources")).rows,[]);
 console.log("Actual adapter and HQLS validator passed six stages; owner saved/reopened; second teacher denied.");
 console.log(JSON.stringify({ mode: providerTest ? "provider" : "simulated", durationMs, calls, usage }));
}finally{await db.close();}})().catch(e=>{console.error(e);process.exitCode=1});
