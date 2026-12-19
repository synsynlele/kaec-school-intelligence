import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";

const url = new URL(process.env.API_URL ?? "");
assert.equal(url.protocol, "http:");
assert.ok(["127.0.0.1", "localhost"].includes(url.hostname) && url.port);
const anon = process.env.ANON_KEY;
const service = process.env.SERVICE_ROLE_KEY;
assert.ok(anon && service && anon !== service, "Disposable local keys are required");

async function request(path, { key = anon, token = key, method = "GET", body } = {}) {
  const response = await fetch(new URL(path, url), {
    method,
    headers: { apikey: key, Authorization: "Bearer " + token, "Content-Type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const raw = await response.text();
  return { status: response.status, value: raw ? JSON.parse(raw) : null };
}

function expectStatus(response, expected, label) {
  assert.equal(response.status, expected, label + (response.value?.code ? " (" + response.value.code + ")" : ""));
  return response.value;
}

const salt = randomUUID();
async function account(label) {
  const email = label + "-" + salt + "@example.com";
  const password = randomUUID() + "#Aa9";
  const created = await request("/auth/v1/admin/users", {
    key: service, method: "POST", body: { email, password, email_confirm: true },
  });
  assert.ok([200, 201].includes(created.status), "Admin creates disposable account");
  return { id: created.value.id, email, password };
}
async function signIn(account) {
  const data = expectStatus(await request("/auth/v1/token?grant_type=password", {
    method: "POST", body: { email: account.email, password: account.password },
  }), 200, "GoTrue password sign-in");
  assert.equal(data.user.id, account.id);
  assert.ok(data.access_token);
  const verified = expectStatus(await request("/auth/v1/user", { token: data.access_token }), 200, "Token resolves in Supabase Auth");
  assert.equal(verified.id, account.id);
  assert.ok(verified.email_confirmed_at);
  return data.access_token;
}

const rpc = (name, data, token = service, key = service) => request("/rest/v1/rpc/" + name, { key, token, method:"POST", body:data });
const reserve = (owner, kind, id) => rpc("ksi_reserve_personal_generation",{p_user:owner,p_kind:kind,p_request_id:id});
const list = token => request("/rest/v1/ksi_personal_resources?select=title,kind&order=title", { token });
const teacher = await account("teacher");
const other = await account("other");
const wrong = await request("/auth/v1/token?grant_type=password", { method:"POST",body:{email:teacher.email,password:"intentionally-wrong-password"} });
assert.ok(wrong.status >= 400 && wrong.status < 500, "Invalid password is rejected");
const token = await signIn(teacher);
const otherToken = await signIn(other);
expectStatus(await request("/rest/v1/ksi_personal_entitlements", {
  key: service, method:"POST",body:[{user_id:teacher.id,enabled:true},{user_id:other.id,enabled:false}],
}), 201, "Fixture entitlements");
expectStatus(await request("/rest/v1/ksi_personal_pilot_limits?singleton=eq.true", {
  key: service, method:"PATCH",body:{enabled:true,monthly_hqls_cap:2,monthly_assessment_cap:2},
}), 204, "Open isolated pilot only");

const savedByKind = {};
for (const [kind,title] of [["hqls","Fractions lesson"],["assessment","Fractions assessment"]]) {
  const id = randomUUID();
  assert.equal(expectStatus(await reserve(teacher.id,kind,id),200,"first reservation"), "reserved");
  const content = kind === "hqls" ? { lesson: { stages: [{ title: "Awakening" }] } } :
    { assessment: { items: [{ prompt: "Which fraction equals one half?", correctAnswer: "2/4" }] } };
  const saveArgs = {p_user:teacher.id,p_kind:kind,p_request_id:id,p_title:title,p_content:content};
  const saved = expectStatus(await rpc("ksi_save_personal_generation",saveArgs),200,"save fixed test output");
  assert.ok(saved);
  savedByKind[kind] = { id: saved, content };
  assert.equal(expectStatus(await reserve(teacher.id,kind,id),200,"retry reservation"),"duplicate");
  assert.equal(expectStatus(await rpc("ksi_save_personal_generation",{...saveArgs,p_title:"Must not overwrite"}),200,"retry save"),saved);
  assert.equal(expectStatus(await reserve(other.id,kind,randomUUID()),200,"other account cannot reserve"),"ineligible");
}
assert.deepEqual(expectStatus(await list(token),200,"Teacher reads own drafts"),[
  { title:"Fractions assessment",kind:"assessment" },{ title:"Fractions lesson",kind:"hqls" },
]);
assert.deepEqual(expectStatus(await list(await signIn(teacher)),200,"Re-sign-in retains both drafts"),expectStatus(await list(token),200,"Original view"));
assert.deepEqual(expectStatus(await list(otherToken),200,"Second signed-in user sees no drafts"),[]);
// Second teacher has their own entitlement, but that only opens their own records.
expectStatus(await request("/rest/v1/ksi_personal_entitlements?user_id=eq." + other.id, {
  key:service, method:"PATCH", body:{enabled:true},
}), 204, "Enable second disposable teacher");
const secondRequestId = randomUUID();
assert.equal(expectStatus(await reserve(other.id,"hqls",secondRequestId),200,"second teacher reserves own draft"),"reserved");
const otherContent = {lesson:{title:"Second teacher private fixture"}};
const otherSavedId = expectStatus(await rpc("ksi_save_personal_generation",{
  p_user:other.id,p_kind:"hqls",p_request_id:secondRequestId,p_title:"Second teacher draft",p_content:otherContent,
}),200,"Second teacher saves own fixture");
assert.ok(otherSavedId);
const readDraft = (token, id) => request("/rest/v1/ksi_personal_resources?select=id,content&id=eq." + id, {token});
const reentered = await signIn(teacher);
for (const { id, content } of Object.values(savedByKind)) {
  assert.deepEqual(expectStatus(await readDraft(reentered,id),200,"Owner reopens full draft"),[{id,content}]);
  assert.deepEqual(expectStatus(await readDraft(otherToken,id),200,"Second entitled teacher cannot read draft"),[]);
}
assert.deepEqual(expectStatus(await readDraft(otherToken,otherSavedId),200,"Second teacher reopens own draft"),[{id:otherSavedId,content:otherContent}]);
assert.deepEqual(expectStatus(await readDraft(reentered,otherSavedId),200,"First teacher cannot read other draft"),[]);
const browserWrite = await rpc("ksi_reserve_personal_generation",{p_user:teacher.id,p_kind:"hqls",p_request_id:randomUUID()},token,anon);
assert.ok(browserWrite.status >= 400 && browserWrite.status < 500, "Browser cannot reserve directly");
console.log("Real local Supabase Auth/REST: verified sign-in, private saves, retry, full content after re-entry, and mutual isolation for two entitled teachers passed.");

const sharePath = "/rest/v1/ksi_private_share_drafts";
const share = {user_id:teacher.id,title:"Fraction strips",kind:"activity",body:"Compare strips cut into halves, quarters and eighths."};
expectStatus(await request(sharePath,{key:service,method:"POST",body:share}),201,"Store a disposable teacher sharing draft");
const ownShares=expectStatus(await request(sharePath+"?select=title,body",{token:reentered}),200,"Owner reopens sharing copy");
assert.deepEqual(ownShares,[{title:share.title,body:share.body}]);
assert.deepEqual(expectStatus(await request(sharePath+"?select=title,body",{token:otherToken}),200,"Other teacher cannot see sharing copy"),[]);
const anonymousShare=await request(sharePath+"?select=title");
assert.ok(anonymousShare.status>=400 && anonymousShare.status<500,"Guest cannot read sharing drafts");
const bypass=await request(sharePath,{token:reentered,method:"POST",body:share});
assert.ok(bypass.status>=400 && bypass.status<500,"Browser cannot bypass owner-authorized save");
console.log("Private sharing drafts: owner readback, other-teacher denial, guest denial, and browser write denial passed.");

const draftWithId = expectStatus(await request(sharePath+"?select=id",{token:reentered}),200,"Owner can choose their sharing draft")[0];
const shareArgs={p_actor:teacher.id,p_draft:draftWithId.id,p_recipient:other.id};
assert.equal(expectStatus(await rpc("ksi_share_private_copy",{...shareArgs,p_actor:other.id}),200,"Non-owner cannot share that draft"),null);
const denied=await rpc("ksi_share_private_copy",shareArgs,reentered,anon);
assert.ok(denied.status>=400 && denied.status<500,"Browser cannot impersonate the server");
const copyId=expectStatus(await rpc("ksi_share_private_copy",shareArgs),200,"Server shares with chosen colleague");
assert.ok(copyId);
const receivedArgs={p_actor:other.id,p_sent:false};
const received=expectStatus(await rpc("ksi_list_private_copies",receivedArgs),200,"Colleague opens received copy");
assert.deepEqual(received.map(({id,title,body})=>({id,title,body})),[{id:copyId,title:share.title,body:share.body}]);
const directRead=await rpc("ksi_list_private_copies",receivedArgs,otherToken,anon);
assert.ok(directRead.status>=400 && directRead.status<500,"Browser cannot call the privileged read");
assert.deepEqual(expectStatus(await rpc("ksi_list_private_copies",{p_actor:teacher.id,p_sent:false}),200,"No received copy for a non-recipient"),[]);
assert.equal(expectStatus(await rpc("ksi_revoke_private_copy",{p_actor:other.id,p_copy:copyId}),200,"Recipient cannot revoke as owner"),null);
assert.equal(expectStatus(await rpc("ksi_revoke_private_copy",{p_actor:teacher.id,p_copy:copyId}),200,"Owner removes access"),copyId);
assert.deepEqual(expectStatus(await rpc("ksi_list_private_copies",receivedArgs),200,"Recipient can no longer read revoked copy"),[]);
console.log("Local Supabase REST: private copy visible to named colleague, direct browser calls denied, owner revocation removes access.");
