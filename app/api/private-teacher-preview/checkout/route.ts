import { randomUUID } from "node:crypto";
import { createClient } from "@supabase/supabase-js";
import { getPrivateTeacherPreviewConfig } from "@/lib/auth/private-teacher-preview-config";
import { createFlutterwaveTestCheckout } from "@/lib/billing/flutterwave-test-checkout.mjs";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function reply(status: number, data: Record<string, unknown> = {}) {
  return Response.json(data, { status, headers: { "Cache-Control": "no-store" } });
}

function settings() {
  const config = getPrivateTeacherPreviewConfig();
  const secret = process.env.KSI_FLUTTERWAVE_TEST_SECRET;
  const planId = process.env.KSI_FLUTTERWAVE_TEST_PLAN_ID;
  const callback = process.env.KSI_FLUTTERWAVE_TEST_CALLBACK;
  if (!config || process.env.KSI_PRIVATE_TEACHER_SHOW_TEST_PLAN !== "true" ||
      !secret || !/^FLWSECK_TEST-[A-Za-z0-9-]+$/.test(secret) || !planId ||
      !/^[1-9][0-9]{0,15}$/.test(planId) || !callback) return null;
  try {
    const url = new URL(callback);
    if (url.protocol !== "http:" || !["localhost", "127.0.0.1", "[::1]"].includes(url.hostname) || !url.port ||
        url.pathname !== "/auth/private-teacher-preview" || url.search || url.hash || url.username || url.password) return null;
  } catch { return null; }
  return { config, secret, planId, callback };
}

async function context(request: Request) {
  const options = settings();
  if (!options) return { ok: false, response: reply(404, { status: "closed" }) } as const;
  const token = request.headers.get("authorization")?.match(/^Bearer (\S+)$/i)?.[1];
  if (!token) return { ok: false, response: reply(401, { status: "unauthenticated" }) } as const;
  const auth = { persistSession: false, autoRefreshToken: false };
  const { config } = options;
  const user = createClient(config.url, config.publishableKey, { auth, global: { headers: { Authorization: "Bearer " + token } } });
  const { data, error } = await user.auth.getUser(token);
  if (error || !data.user?.email_confirmed_at || !data.user.email) return { ok: false, response: reply(401, { status: "unauthenticated" }) } as const;
  const entitlement = await user.from("ksi_personal_entitlements").select("enabled").eq("user_id", data.user.id).maybeSingle();
  if (entitlement.error) return { ok: false, response: reply(503, { status: "unavailable" }) } as const;
  if (!entitlement.data?.enabled) return { ok: false, response: reply(403, { status: "ineligible" }) } as const;
  return { ok: true, options, identity: { id: data.user.id, email: data.user.email }, db: createClient(config.url, config.serviceKey, { auth }) } as const;
}

export async function GET(request: Request) {
  const ctx = await context(request);
  if (!ctx.ok) return ctx.response;
  return reply(200, { status: "ready" });
}

export async function POST(request: Request) {
  const ctx = await context(request);
  if (!ctx.ok) return ctx.response;
  const raw = await request.text();
  if (raw.length > 1024) return reply(413, { status: "invalid" });
  let body: Record<string, unknown>;
  try {
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return reply(400, { status: "invalid" });
    body = parsed;
  } catch { return reply(400, { status: "invalid" }); }
  const gateway = createFlutterwaveTestCheckout(ctx.options.secret);
  const orders = () => ctx.db.from("ksi_private_test_checkout");
  try {
    if (body.action === "start") {
      const plan = await ctx.db.from("ksi_private_plan_draft").select("amount_kobo").eq("singleton", true).maybeSingle();
      if (plan.error) return reply(503, { status: "unavailable" });
      if (!plan.data) return reply(409, { status: "no_plan" });
      if (plan.data.amount_kobo !== body.displayedAmount) return reply(409, { status: "plan_changed" });
      const order = { reference: "ksi-test-" + randomUUID(), planId: ctx.options.planId, amountKobo: plan.data.amount_kobo, email: ctx.identity.email };
      const saved = await orders().insert({ reference: order.reference, owner_id: ctx.identity.id, plan_id: order.planId, amount_kobo: order.amountKobo });
      if (saved.error) return reply(503, { status: "unavailable" });
      const url = await gateway.initialize(order, ctx.options.callback);
      return reply(200, { status: "checkout", url });
    }
    if (body.action !== "verify" || typeof body.reference !== "string" || !/^ksi-test-[a-f0-9-]{36}$/.test(body.reference) ||
        typeof body.transactionId !== "string" || !/^[1-9][0-9]{0,15}$/.test(body.transactionId)) return reply(400, { status: "invalid" });
    const row = await orders().select("reference,plan_id,amount_kobo,provider_transaction_id")
      .eq("reference", body.reference).eq("owner_id", ctx.identity.id).maybeSingle();
    if (row.error) return reply(503, { status: "unavailable" });
    if (!row.data) return reply(404, { status: "not_found" });
    if (row.data.provider_transaction_id) return reply(200, { status: row.data.provider_transaction_id === body.transactionId ? "test_payment_verified" : "mismatch" });
    const result = await gateway.verifyReturn({ reference: row.data.reference, planId: row.data.plan_id, amountKobo: row.data.amount_kobo, email: ctx.identity.email },
      { tx_ref: body.reference, transaction_id: body.transactionId });
    if (result !== "test_payment_verified") return reply(200, { status: result });
    const saved = await orders().update({ provider_transaction_id: body.transactionId }).eq("reference", body.reference)
      .eq("owner_id", ctx.identity.id).is("provider_transaction_id", null).select("provider_transaction_id").maybeSingle();
    if (saved.error || !saved.data) return reply(503, { status: "unavailable" });
    return reply(200, { status: result });
  } catch { return reply(503, { status: "unavailable" }); }
}
