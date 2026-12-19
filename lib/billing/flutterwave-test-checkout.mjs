// Draft-only gateway, not mounted on a route. Does not create entitlements.
const api = "https://api.flutterwave.com/v3";
const id = (value) => /^[1-9][0-9]{0,15}$/.test(String(value ?? ""));
function kobo(value) {
  const amount = String(value ?? "");
  if (!/^\d+(?:\.\d{1,2})?$/.test(amount)) return null;
  const [naira, rest = ""] = amount.split(".");
  const result = Number(naira) * 100 + Number(rest.padEnd(2, "0"));
  return Number.isSafeInteger(result) ? result : null;
}
function assertOrder(order) {
  if (!order || !id(order.planId) || !Number.isSafeInteger(order.amountKobo) ||
      order.amountKobo < 1 || order.amountKobo > 100000000 ||
      !/^ksi-test-[A-Za-z0-9-]{12,80}$/.test(order.reference) ||
      !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(order.email)) throw new Error("Invalid test checkout order.");
}

export function createFlutterwaveTestCheckout(secret, transport = fetch) {
  if (!/^FLWSECK_TEST-[A-Za-z0-9-]+$/.test(secret ?? "")) throw new Error("A Flutterwave test secret is required.");
  async function request(path, body) {
    const result = await transport(api + path, {
      method: body ? "POST" : "GET", redirect: "error", cache: "no-store", signal: AbortSignal.timeout(10000),
      headers: { Authorization: "Bearer " + secret, "Content-Type": "application/json" },
      body: body ? JSON.stringify(body) : undefined,
    });
    if (!result.ok) throw new Error("Flutterwave test request failed.");
    const payload = await result.json();
    if (payload.status !== "success" || !payload.data) throw new Error("Flutterwave test request failed.");
    return payload.data;
  }
  return {
    async initialize(order, redirectUrl) {
      assertOrder(order);
      const redirect = new URL(redirectUrl);
      if (redirect.protocol !== "http:" || !["localhost", "127.0.0.1", "[::1]"].includes(redirect.hostname) ||
          !redirect.port || redirect.username || redirect.password || redirect.search || redirect.hash) throw new Error("Only a disposable local callback is allowed.");
      const plan = await request("/payment-plans/" + order.planId);
      if (String(plan.id) !== String(order.planId) || plan.currency !== "NGN" || plan.interval !== "monthly" ||
          plan.status !== "active" || kobo(plan.amount) !== order.amountKobo) throw new Error("Test plan does not match the KSI price.");
      const data = await request("/payments", {
        tx_ref: order.reference, currency: "NGN", amount: order.amountKobo / 100,
        redirect_url: redirect.href, payment_options: "card", payment_plan: Number(order.planId),
        customer: { email: order.email },
      });
      const checkout = new URL(data.link);
      if (checkout.origin !== "https://checkout.flutterwave.com" || !checkout.pathname.startsWith("/v3/hosted/pay/") ||
          checkout.username || checkout.password) throw new Error("Unexpected Flutterwave checkout link.");
      return checkout.href;
    },
    async verifyReturn(order, callback) {
      assertOrder(order);
      if (callback?.tx_ref !== order.reference) return "mismatch";
      if (!callback.transaction_id) return "not_verified";
      if (!id(callback.transaction_id)) return "mismatch";
      const paid = await request("/transactions/" + callback.transaction_id + "/verify");
      if (String(paid.id) !== String(callback.transaction_id) || paid.tx_ref !== order.reference) return "mismatch";
      if (paid.status !== "successful") return "not_verified";
      if (paid.currency !== "NGN" || kobo(paid.amount) !== order.amountKobo || paid.payment_type !== "card" ||
          paid.customer?.email?.toLowerCase() !== order.email.toLowerCase()) return "mismatch";
      return "test_payment_verified";
    },
  };
}
