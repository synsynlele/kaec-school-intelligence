import assert from "node:assert/strict";
import { createPaystackTestCheckout } from "../lib/billing/paystack-test-checkout.mjs";

const order={reference:"ksi-test-123456789012",planCode:"PLN_example",amountKobo:12300,email:"teacher@example.test"};
const verified={domain:"test",reference:order.reference,status:"success",currency:"NGN",amount:12300,channel:"card",customer:{email:order.email}};
let result={reference:order.reference,authorization_url:"https://checkout.paystack.com/example"}, call;
const adapter=createPaystackTestCheckout("sk_test_mock",async (url,init)=>{
  call={url,init};
  return new Response(JSON.stringify({status:true,data:result}));
});
assert.equal(await adapter.initialize(order),result.authorization_url);
assert.equal(call.url,"https://api.paystack.co/transaction/initialize");
assert.deepEqual(JSON.parse(call.init.body),{amount:"12300",currency:"NGN",email:order.email,plan:order.planCode,reference:order.reference,channels:["card"]});
for(const [data,expected] of [
  [verified,"test_payment_verified"],[{...verified,amount:1200},"mismatch"],[{...verified,domain:"live"},"mismatch"],
  [{...verified,status:"pending"},"not_paid"],[{...verified,currency:"USD"},"mismatch"],
  [{...verified,reference:"different"},"mismatch"],[{...verified,channel:"bank"},"mismatch"],
  [{...verified,customer:{email:"different@example.test"}},"mismatch"],
]){
  result=data;
  assert.equal(await adapter.verifyPayment(order),expected);
}
assert.throws(()=>createPaystackTestCheckout("sk_live_mock"),/test key/);
result={reference:order.reference,authorization_url:"https://checkout.paystack.com.example.org/"};
await assert.rejects(adapter.initialize(order),/Unexpected test checkout/);
await assert.rejects(adapter.initialize({...order,amountKobo:0}),/valid test order/);
console.log("Mock checkout checks passed without network calls or changes to accounts.");
