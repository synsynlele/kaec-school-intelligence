import assert from "node:assert/strict";
import { runPersonalGeneration } from "../lib/auth/personal-generation-orchestrator";

const userId = "bbbbbbbb-0000-4000-8000-000000000001";
const requestId = "aaaaaaaa-0000-4000-8000-000000000001";
const input = { requestId, kind: "assessment", input: { topic: "Fractions" }, userId: "wrong-owner" };
const events: string[] = [];
type Deps = Parameters<typeof runPersonalGeneration>[1];
const deps: Deps = {
  getVerifiedIdentity: async () => ({userId, emailVerified:true}),
  prepare: (kind, data) => {
    assert.equal(kind,"assessment");
    assert.deepEqual(data,input.input);
    events.push("prepare");
    return async () => {
      events.push("generate");
      return {title:" Fractions ", content:{userId:"untrusted"}};
    };
  },
  reserve: async (owner, kind, id) => {
    assert.deepEqual([owner,kind,id],[userId,"assessment",requestId]);
    events.push("reserve");
    return "reserved";
  },
  save: async (draft) => {
    assert.equal(draft.userId,userId);
    assert.equal(draft.requestId,requestId);
    assert.equal(draft.title,"Fractions");
    events.push("save");
    return "private-resource";
  }
};
async function run() {
  assert.deepEqual(await runPersonalGeneration(input,deps),{status:"saved",resourceId:"private-resource"});
  assert.deepEqual(events.splice(0),["prepare","reserve","generate","save"]);
  for (const status of ["duplicate","closed","ineligible","user_limit","pilot_limit","invalid"] as const) {
    assert.deepEqual(await runPersonalGeneration(input,{...deps,reserve:async()=>status}),{status});
    assert.deepEqual(events.splice(0),["prepare"]);
  }
  assert.deepEqual(await runPersonalGeneration(input,{...deps,getVerifiedIdentity:async()=>null}),{status:"unauthenticated"});
  assert.deepEqual(await runPersonalGeneration({...input,requestId:"bad"},deps),{status:"invalid"});
  assert.deepEqual(await runPersonalGeneration(input,{...deps,prepare:()=>{throw Error("invalid");}}),{status:"invalid"});
  assert.deepEqual(events.splice(0),[]);
  assert.deepEqual(await runPersonalGeneration(input,{...deps,save:async()=>{throw Error("private backend detail");}}),{status:"unavailable"});
  assert.deepEqual(events.splice(0),["prepare","reserve","generate"]);
  console.log("Draft generation authorization, quota ordering and private save checks passed.");
}
void run().catch((error) => { console.error(error); process.exitCode = 1; });
