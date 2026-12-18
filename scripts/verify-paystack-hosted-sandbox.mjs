import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { createServer } from "node:http";
import { createRequire } from "node:module";
import { createPaystackTestCheckout } from "../lib/billing/paystack-test-checkout.mjs";

const key = process.env.TEST_KEY;
const planCode = process.env.PLAN_CODE;
assert.match(key ?? "", /^sk_test_[A-Za-z0-9]+$/, "A test key must be configured.");
assert.match(planCode ?? "", /^PLN_[A-Za-z0-9]+$/, "A test plan must be configured.");
const load = createRequire(process.env.PLAYWRIGHT_PACKAGE);
const { chromium } = load("playwright");
const bin = load("@sparticuz/chromium").default;
const uid = randomUUID();
const order = { reference: "ksi-test-" + uid, amountKobo: 500000, email: "ksi-sandbox-" + uid + "@example.com", planCode };
const callbackPath = "/auth/private-teacher-preview";
let returned;
const listener = createServer((req, res) => {
  const url = new URL(req.url, "http://localhost");
  if (url.pathname === callbackPath) returned = url.searchParams.get("reference") ?? url.searchParams.get("trxref");
  res.writeHead(200, {"Content-Type":"text/plain"}).end("KSI isolated callback fixture");
});
await new Promise(resolve => listener.listen(0, "127.0.0.1", resolve));
const callback = "http://127.0.0.1:" + listener.address().port + callbackPath;
const browser = await chromium.launch({ headless: true, executablePath: await bin.executablePath(), args: bin.args });
const page = await browser.newPage();
const gateway = createPaystackTestCheckout(key);
async function visible(selectors, timeout = 15000) {
  const deadline = Date.now() + timeout;
  do {
    for (const frame of page.frames()) {
      for (const selector of selectors) {
        const target = frame.locator(selector).first();
        if (await target.isVisible().catch(() => false)) return target;
      }
    }
    await page.waitForTimeout(300);
  } while (Date.now() < deadline);
  throw Error("Expected Paystack test control wasn't visible.");
}
try {
  const checkout = await gateway.initialize(order, callback);
  console.log("KSI adapter initialized Paystack test checkout.");
  await page.goto(checkout, { waitUntil: "domcontentloaded", timeout: 30000 });
  const numberSelectors = ["input[autocomplete=cc-number]", "input[name*=cardNumber i]", "input[id*=cardNumber i]", "input[placeholder*='0000 0000']", "input[placeholder*='Card number' i]", "input[data-testid*=card-number i]"];
  let number;
  try { number = await visible(numberSelectors, 5000); }
  catch {
    const cardTab = await visible(["role=button[name=/^card$/i]", "text=/^pay with card$/i", "text=/^card$/i"], 8000);
    await cardTab.click();
    number = await visible(numberSelectors);
  }
  // Official Paystack success/no-validation sandbox fixture, never a real card.
  await number.fill("4084084084084081");
  await (await visible(["input[autocomplete=cc-exp]","input[name*=expiry i]","input[id*=expiry i]","input[placeholder*='MM' i]"])).fill("1230");
  await (await visible(["input[autocomplete=cc-csc]","input[name*=cvv i]","input[id*=cvv i]","input[placeholder*=cvv i]"])).fill("408");
  await (await visible(["role=button[name=/^pay/i]", "button[type=submit]"])).click();
  console.log("Submitted official Paystack test card.");
  const deadline = Date.now() + 40000;
  while (!returned && Date.now() < deadline) await page.waitForTimeout(500);
  assert.equal(returned, order.reference, "Hosted checkout did not return the expected reference.");
  assert.equal(await gateway.verifyPayment(order), "test_payment_verified");
  console.log("Hosted Paystack test card, local callback and verified payment passed; no real money moved.");
} catch (error) {
  console.error("Paystack checkout fixture stopped:", error.name);
  for (const frame of page.frames()) {
    const fields = await frame.locator("input").evaluateAll(nodes => nodes.map(n => ({name:n.name,id:n.id,placeholder:n.placeholder,autocomplete:n.autocomplete}))).catch(() => []);
    if (fields.length) console.error("Visible form field descriptors:", JSON.stringify(fields));
  }
  process.exitCode = 1;
} finally {
  await browser.close();
  await new Promise(resolve => listener.close(resolve));
}
