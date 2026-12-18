// Internal test-mode adapter. No app route or access/entitlement writes.
const base = "https://api.paystack.co";

function valid(order) {
  return order && Number.isSafeInteger(order.amountKobo) && order.amountKobo > 0 &&
    /^PLN_[A-Za-z0-9]+$/.test(order.planCode) &&
    /^ksi-test-[A-Za-z0-9.-]{12,80}$/.test(order.reference) &&
    /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(order.email);
}

export function createPaystackTestCheckout(secret, transport = fetch) {
  if (!/^sk_test_[A-Za-z0-9]+$/.test(secret ?? "")) throw new Error("Only a Paystack test key is allowed.");
  async function request(path, body) {
    const response = await transport(base + path, {
      method: body ? "POST" : "GET",
      headers: { Authorization: "Bearer " + secret, "Content-Type": "application/json" },
      body: body ? JSON.stringify(body) : undefined,
      cache: "no-store", redirect: "error", signal: AbortSignal.timeout(10000),
    });
    if (!response.ok) throw new Error("Paystack test request failed.");
    const result = await response.json();
    if (result.status !== true || !result.data) throw new Error("Paystack test request failed.");
    return result.data;
  }
  return {
    // The caller must supply a previously persisted order from a server-selected plan,
    // never pass through a plan, price or reference from the browser.
    async initialize(order, callbackUrl) {
      if (!valid(order)) throw new Error("A valid test order is required.");
      let callback;
      if (callbackUrl) {
        const url = new URL(callbackUrl);
        if (url.protocol !== "http:" || !["localhost", "127.0.0.1", "[::1]"].includes(url.hostname) || !url.port ||
            url.pathname !== "/auth/private-teacher-preview" || url.search || url.hash || url.username || url.password) throw new Error("Only a local preview callback is allowed.");
        callback = url.href;
        const plan = await request("/plan/" + order.planCode);
        if (plan.plan_code !== order.planCode || plan.currency !== "NGN" || plan.interval !== "monthly" ||
            plan.amount !== order.amountKobo || plan.is_archived === true || plan.is_deleted === true) throw new Error("Test plan does not match the KSI price.");
      }
      const data = await request("/transaction/initialize", {
        amount: String(order.amountKobo), currency: "NGN", email: order.email,
        plan: order.planCode, reference: order.reference, channels: ["card"], ...(callback ? { callback_url: callback } : {}),
      });
      const checkout = new URL(data.authorization_url);
      if (data.reference !== order.reference || checkout.origin !== "https://checkout.paystack.com" ||
          checkout.username || checkout.password) throw new Error("Unexpected test checkout response.");
      return checkout.href;
    },
    // Read-only. Never grants access. An eventual caller must additionally reconcile
    // subscription events to the versioned plan, and record each payment once.
    async verifyPayment(order) {
      if (!valid(order)) throw new Error("A valid test order is required.");
      const data = await request("/transaction/verify/" + encodeURIComponent(order.reference));
      if (data.domain !== "test" || data.reference !== order.reference) return "mismatch";
      if (data.status !== "success") return "not_paid";
      if (data.currency !== "NGN" || data.amount !== order.amountKobo ||
          data.channel !== "card" || data.customer?.email?.toLowerCase() !== order.email.toLowerCase()) return "mismatch";
      return "test_payment_verified";
    },
  };
}
