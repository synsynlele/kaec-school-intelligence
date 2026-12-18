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

for (const [kind,title] of [["hqls","Fractions lesson"],["assessment","Fractions assessment"]]) {
  const id = randomUUID();
  assert.equal(expectStatus(await reserve(teacher.id,kind,id),200,"first reservation"), "reserved");
  const saveArgs = {p_user:teacher.id,p_kind:kind,p_request_id:id,p_title:title,p_content:{fixture:true}};
  const saved = expectStatus(await rpc("ksi_save_personal_generation",saveArgs),200,"save fixed test output");
  assert.ok(saved);
  assert.equal(expectStatus(await reserve(teacher.id,kind,id),200,"retry reservation"),"duplicate");
  assert.equal(expectStatus(await rpc("ksi_save_personal_generation",{...saveArgs,p_title:"Must not overwrite"}),200,"retry save"),saved);
  assert.equal(expectStatus(await reserve(other.id,kind,randomUUID()),200,"other account cannot reserve"),"ineligible");
}
assert.deepEqual(expectStatus(await list(token),200,"Teacher reads own drafts"),[
  { title:"Fractions assessment",kind:"assessment" },{ title:"Fractions lesson",kind:"hqls" },
]);
assert.deepEqual(expectStatus(await list(await signIn(teacher)),200,"Re-sign-in retains both drafts"),expectStatus(await list(token),200,"Original view"));
assert.deepEqual(expectStatus(await list(otherToken),200,"Second signed-in user sees no drafts"),[]);
const browserWrite = await rpc("ksi_reserve_personal_generation",{p_user:teacher.id,p_kind:"hqls",p_request_id:randomUUID()},token,anon);
assert.ok(browserWrite.status >= 400 && browserWrite.status < 500, "Browser cannot reserve directly");
console.log("Real local Supabase Auth/REST: verified sign-in, both private saves, retry, re-entry, and account isolation passed.");
