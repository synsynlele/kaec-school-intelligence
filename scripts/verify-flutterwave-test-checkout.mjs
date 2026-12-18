import assert from "node:assert/strict";
import { createFlutterwaveTestCheckout } from "../lib/billing/flutterwave-test-checkout.mjs";

const order = { planId: 123, amountKobo: 76543, reference: "ksi-test-123456789012", email: "teacher@example.test" };
const good = { id: 456, tx_ref: order.reference, status: "successful", payment_type: "card", amount: 765.43, currency: "NGN", customer: { email: order.email } };
let payment = good, plan = { id: 123, status:"active", amount:765.43, currency:"NGN", interval:"monthly" };
let requestCount = 0;
let link = "https://checkout.flutterwave.com/v3/hosted/pay/example";
const transport = async (url, init) => {
  requestCount++;
  if (url.endsWith("/payment-plans/123")) return Response.json({status:"success",data:plan});
  if (url.endsWith("/payments")) {
    assert.deepEqual(JSON.parse(init.body), {tx_ref:order.reference,currency:"NGN",amount:765.43,
      redirect_url:"http://127.0.0.1:3000/return",payment_options:"card",payment_plan:123,customer:{email:order.email}});
    return Response.json({status:"success",data:{link}});
  }
  assert.ok(url.endsWith("/transactions/456/verify"));
  return Response.json({status:"success",data:payment});
};
const adapter = createFlutterwaveTestCheckout("FLWSECK_TEST-MOCK-X", transport);
const redirect = "http://127.0.0.1:3000/return";
assert.equal(await adapter.initialize(order, redirect),link);
const before = requestCount;
assert.equal(await adapter.verifyReturn(order,{tx_ref:order.reference,status:"successful"}),"not_verified");
assert.equal(requestCount,before);
for (const [record, expected] of [[good,"test_payment_verified"],[{...good,status:"failed"},"not_verified"],
  [{...good,amount:766},"mismatch"],[{...good,currency:"USD"},"mismatch"],
  [{...good,tx_ref:"not-this-order"},"mismatch"],[{...good,customer:{email:"other@example.test"}},"mismatch"]]) {
  payment=record;
  assert.equal(await adapter.verifyReturn(order,{transaction_id:"456",tx_ref:order.reference,status:"successful"}),expected);
}
await assert.rejects(adapter.initialize(order,"https://example.com/return"),/local callback/);
assert.throws(()=>createFlutterwaveTestCheckout("FLWSECK-LIVE-X",transport),/test secret/);
plan={...plan,amount:333}; await assert.rejects(adapter.initialize(order,redirect),/does not match/);
plan={...plan,amount:765.43}; link="https://example.com/v3/hosted/pay/example";
await assert.rejects(adapter.initialize(order,redirect),/Unexpected/);
console.log("Flutterwave mocked checkout, verification and negative cases passed.");
