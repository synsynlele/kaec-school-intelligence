"use client";

import { createClient } from "@supabase/supabase-js";
import { useEffect, useState, type ComponentProps, type FormEvent } from "react";
import { PrivateTeacherWorkspace } from "@/components/private-teacher-workspace";

type WorkspaceProps = ComponentProps<typeof PrivateTeacherWorkspace>;
const endpoint = "/api/private-teacher-preview";

const invitationExamples = {
  colleague: "I’ve been trying KSI for lesson planning. Would you like to try drafting an HQLS lesson for one of your own classes? You would have your own workspace, separate from mine.",
  school: "I’ve been trying KSI for lesson planning. Could we look together at how an HQLS lesson might fit our school? A conversation doesn’t give anyone access to our school records or my private drafts.",
};

function PrivateInvitationPreview() {
  const [audience, setAudience] = useState<keyof typeof invitationExamples>("colleague");
  return (
    <details className="mx-4 my-8 rounded-xl border border-slate-200 bg-white p-4 text-slate-950 sm:mx-auto sm:max-w-3xl">
      <summary className="cursor-pointer font-semibold text-[#0B3268]">Preview an invitation</summary>
      <p className="mt-3 text-sm text-slate-700">These are sample messages. Inviting is not open yet. Nothing is sent, and nobody gains access to your drafts.</p>
      <fieldset className="mt-4">
        <legend className="font-semibold">Who would you invite?</legend>
        <div className="mt-2 flex flex-wrap gap-x-5 gap-y-2">
          <label className="flex min-h-11 items-center gap-2">
            <input type="radio" name="invitation-audience" checked={audience === "colleague"} onChange={() => setAudience("colleague")} />
            A colleague
          </label>
          <label className="flex min-h-11 items-center gap-2">
            <input type="radio" name="invitation-audience" checked={audience === "school"} onChange={() => setAudience("school")} />
            A school leader
          </label>
        </div>
      </fieldset>
      <p aria-live="polite" className="mt-3 rounded-lg bg-slate-50 p-3 text-sm text-slate-800">{invitationExamples[audience]}</p>
    </details>
  );
}

function PrivateSubscriptionPreview({ token }: { token: string }) {
  const [offer, setOffer] = useState<PlanDraft | null>(null);
  const [canCheckout, setCanCheckout] = useState(false);
  const [returnParams, setReturnParams] = useState<{ reference: string } | null>(null);
  const [paymentMessage, setPaymentMessage] = useState("");
  const [processing, setProcessing] = useState(false);
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const reference = params.get("reference") ?? params.get("trxref");
    const abort = new AbortController();
    void fetch(endpoint + "/checkout", { signal: abort.signal, headers: { Authorization: "Bearer " + token }, cache: "no-store" })
      .then((r) => {
        if (abort.signal.aborted || !r.ok) return;
        setCanCheckout(true);
        if (reference) setReturnParams({ reference });
      }).catch(() => undefined);
    return () => abort.abort();
  }, [token]);

  async function payment(action: "start" | "verify") {
    if (processing) return;
    setProcessing(true);
    setPaymentMessage("");
    try {
      const response = await fetch(endpoint + "/checkout", { method: "POST",
        headers: { Authorization: "Bearer " + token, "Content-Type": "application/json" },
        body: JSON.stringify(action === "start" ? { action, displayedAmount: offer?.amount_kobo } : { action, ...returnParams }),
      });
      const data = await response.json();
      if (response.ok && data.status === "checkout") {
        const url = new URL(data.url);
        if (url.origin !== "https://checkout.paystack.com" || url.username || url.password) throw new Error("Invalid checkout origin");
        window.location.assign(url.href);
        return;
      }
      setPaymentMessage(data.status === "test_payment_verified" ? "Test payment verified. No account limits changed." :
        data.status === "plan_changed" ? "The test price changed. Reload the preview and review it again." :
        "Test payment could not be verified. No account limits changed.");
    } catch { setPaymentMessage("The test checkout is unavailable."); }
    finally { setProcessing(false); }
  }
  useEffect(() => {
    const abort = new AbortController();
    void fetch(endpoint + "/offer", { cache: "no-store", signal: abort.signal, headers: { Authorization: "Bearer " + token } })
      .then(async (response) => {
        if (!response.ok) return;
        const { offer } = await response.json();
        if (!abort.signal.aborted) setOffer(offer ?? null);
      }).catch(() => undefined);
    return () => abort.abort();
  }, [token]);
  const [step, setStep] = useState<"overview" | "review" | "active" | "confirm-cancel" | "ends-this-cycle">("overview");
  const button = "min-h-11 rounded-lg bg-[#0B3268] px-4 py-2 font-semibold text-white";
  return (
    <details className="mx-4 my-8 rounded-xl border border-slate-200 bg-white p-4 text-slate-950 sm:mx-auto sm:max-w-3xl">
      <summary className="cursor-pointer font-semibold text-[#0B3268]">Preview teacher subscription</summary>
      <p className="mt-3 text-sm text-slate-700">Test only. KSI does not collect card details or change your account limits.</p>
      {canCheckout && returnParams && <button type="button" className={button} disabled={processing} onClick={() => void payment("verify")}>Verify returned test payment</button>}
      <p role="status" className="mt-2">{paymentMessage}</p>
      {step === "overview" && <div className="mt-4 space-y-3">
        <h2 className="text-lg font-semibold">Stay on free or review an upgrade</h2>
        <p className="text-sm text-slate-700">The free workspace stays available. School access is separate.</p>
        {offer ? <button type="button" className={button} onClick={() => setStep("review")}>Review simulated upgrade</button> :
          <p className="text-sm text-slate-700">No monthly plan is available to test yet.</p>}
      </div>}
      {step === "review" && offer && <div className="mt-4 space-y-3">
        <h2 className="text-lg font-semibold">Review the monthly plan</h2>
        <p className="font-semibold">{new Intl.NumberFormat("en-NG", { style: "currency", currency: "NGN" }).format(offer.amount_kobo / 100)} per month</p>
        <p className="text-sm text-slate-700">{offer.lesson_limit} lesson drafts and {offer.assessment_limit} assessment drafts per month.</p>
        <p className="text-sm text-slate-700">The monthly plan would renew until cancelled. This preview will not charge or change your account.</p>
        <div className="flex flex-wrap gap-2">
          {canCheckout ? <button type="button" className={button} disabled={processing} onClick={() => void payment("start")}>Open Paystack test checkout</button> :
            <button type="button" className={button} onClick={() => setStep("active")}>Simulate starting plan</button>}
          <button type="button" className="min-h-11 px-3 underline" onClick={() => setStep("overview")}>Stay on free</button>
        </div>
      </div>}
      {step === "active" && <div className="mt-4 space-y-3">
        <p role="status" className="font-semibold">Simulated plan is active</p>
        <button type="button" className={button} onClick={() => setStep("confirm-cancel")}>Review cancellation</button>
      </div>}
      {step === "confirm-cancel" && <div className="mt-4 space-y-3">
        <h2 className="text-lg font-semibold">Cancel at the end of the cycle?</h2>
        <p className="text-sm text-slate-700">The plan would stop renewing. Your drafts would stay private and available.</p>
        <div className="flex flex-wrap gap-2">
          <button type="button" className={button} onClick={() => setStep("ends-this-cycle")}>Simulate cancellation</button>
          <button type="button" className="min-h-11 px-3 underline" onClick={() => setStep("active")}>Keep plan</button>
        </div>
      </div>}
      {step === "ends-this-cycle" && <div className="mt-4 space-y-3">
        <p role="status" className="font-semibold">Simulated renewal is off</p>
        <p className="text-sm text-slate-700">Your plan would end after the current cycle. Your drafts stay in your workspace.</p>
        <button type="button" className={button} onClick={() => setStep("overview")}>Reset preview</button>
      </div>}
    </details>
  );
}

const growthExamples = {
  "7 days": { joined: 8, firstDraft: 5, eligibleToReturn: 4, returned: 2, schoolIntroductions: 1 },
  "30 days": { joined: 24, firstDraft: 16, eligibleToReturn: 14, returned: 8, schoolIntroductions: 3 },
} as const;

function PrivateGrowthPreview() {
  const [window, setWindow] = useState<keyof typeof growthExamples>("7 days");
  const data = growthExamples[window];
  const percentage = (value: number, denominator: number) => denominator ? Math.round(value / denominator * 100) + "%" : "Not enough data";
  return (
    <details className="mx-4 my-8 rounded-xl border border-slate-200 bg-white p-4 text-slate-950 sm:mx-auto sm:max-w-3xl">
      <summary className="cursor-pointer font-semibold text-[#0B3268]">Preview growth dashboard</summary>
      <p className="mt-3 text-sm text-slate-700">Sample data only. These are not live KSI results. The preview collects no activity.</p>
      <label className="mt-4 block text-sm font-semibold">Example period
        <select className="ml-2 min-h-11 rounded border border-slate-400 px-2" value={window}
          onChange={(event) => setWindow(event.target.value === "30 days" ? "30 days" : "7 days")}>
          <option>7 days</option><option>30 days</option>
        </select>
      </label>
      <dl className="mt-4 grid gap-3 sm:grid-cols-2" aria-live="polite">
        <div className="rounded-lg bg-slate-50 p-3"><dt>Independent teachers joined</dt><dd className="font-bold">{data.joined}</dd></div>
        <div className="rounded-lg bg-slate-50 p-3"><dt>Saved a first draft</dt><dd className="font-bold">{data.firstDraft} of {data.joined} · {percentage(data.firstDraft, data.joined)}</dd></div>
        <div className="rounded-lg bg-slate-50 p-3"><dt>Returned after a first draft</dt><dd className="font-bold">{data.returned} of {data.eligibleToReturn} · {percentage(data.returned, data.eligibleToReturn)}</dd>
          <p className="mt-1 text-xs text-slate-700">Counts teachers who opened or saved a draft on another day within seven days. Excludes teachers whose seven days aren’t up.</p></div>
        <div className="rounded-lg bg-slate-50 p-3"><dt>School introductions confirmed</dt><dd className="font-bold">{data.schoolIntroductions}</dd></div>
      </dl>
      <p className="mt-4 text-sm text-slate-700">Classroom use and generation cost aren’t measured in this preview. A saved draft doesn’t prove it was used in class.</p>
    </details>
  );
}

type PlanDraft = { amount_kobo: number; lesson_limit: number; assessment_limit: number };
function PrivatePlanAdmin({ token }: { token: string }) {
  const [plan, setPlan] = useState<PlanDraft | null>(null);
  const [available, setAvailable] = useState(false);
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    const abort = new AbortController();
    void fetch(endpoint + "/plan", { cache: "no-store", signal: abort.signal, headers: { Authorization: "Bearer " + token } })
      .then(async (response) => {
        if (!response.ok) return;
        const { plan } = await response.json();
        if (!abort.signal.aborted) { setPlan(plan); setAvailable(true); }
      }).catch(() => undefined);
    return () => abort.abort();
  }, [token]);

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    const fields = new FormData(event.currentTarget);
    const price = String(fields.get("price") ?? "").trim();
    if (!/^\d+(?:\.\d{1,2})?$/.test(price)) { setMessage("Enter a naira amount with up to two decimal places."); return; }
    const [naira, kobo = ""] = price.split(".");
    const draft = { amount_kobo: Number(naira) * 100 + Number(kobo.padEnd(2, "0")),
      lesson_limit: Number(fields.get("lessons")), assessment_limit: Number(fields.get("assessments")) };
    setBusy(true);
    setMessage("");
    try {
      const response = await fetch(endpoint + "/plan", {
        method: "PUT", headers: { Authorization: "Bearer " + token, "Content-Type": "application/json" },
        body: JSON.stringify(draft),
      });
      if (!response.ok) { setMessage("Couldn’t save the draft. Check the values and try again."); return; }
      const data = await response.json();
      setPlan(data.plan);
      setMessage("Draft saved. Payments are still off.");
    } catch {
      setMessage("Couldn’t reach the preview. Try again.");
    } finally { setBusy(false); }
  }

  if (!available) return null;
  const field = "block w-full rounded-lg border border-slate-400 px-3 py-2";
  return <details className="mx-4 my-8 rounded-xl border border-slate-200 bg-white p-4 text-slate-950 sm:mx-auto sm:max-w-3xl">
    <summary className="cursor-pointer font-semibold text-[#0B3268]">KSI Admin: Subscriptions</summary>
    <p className="mt-3 text-sm text-slate-700">Local draft only. This doesn’t publish a plan or connect payments.</p>
    <form className="mt-4 grid gap-3" onSubmit={save}>
      <p>Currency: NGN · Billing cycle: Monthly</p>
      <label>Monthly price in naira<input className={field} name="price" type="number" inputMode="decimal" min="0.01" max="1000000" step="0.01" required defaultValue={plan ? (plan.amount_kobo / 100).toFixed(2) : ""} /></label>
      <label>Lessons per month<input className={field} name="lessons" type="number" min="1" max="1000" step="1" required defaultValue={plan?.lesson_limit} /></label>
      <label>Assessments per month<input className={field} name="assessments" type="number" min="1" max="1000" step="1" required defaultValue={plan?.assessment_limit} /></label>
      <button className="min-h-11 rounded-lg bg-[#0B3268] px-4 py-2 text-white" type="submit" disabled={busy}>Save plan draft</button>
    </form>
    <p className="mt-3" role="status">{message}</p>
  </details>;
}

type ResourceShareDraft = { id: string; title: string; kind: "lesson" | "assessment" | "activity"; body: string };

type SharedCopy = ResourceShareDraft & { shared_at: string };

function PrivateSharedCopies({ token, userId, drafts }: { token: string; userId: string; drafts: ResourceShareDraft[] }) {
  const [copies, setCopies] = useState<Record<"sent" | "received", { rows: SharedCopy[]; hasMore: boolean }> | null>(null);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState("");
  const [revokeId, setRevokeId] = useState<string | null>(null);
  const path = endpoint + "/sharing/copies";
  const headers = { Authorization: "Bearer " + token, "Content-Type": "application/json" };
  const field = "block w-full rounded-lg border border-slate-400 px-3 py-2";
  const button = "min-h-11 rounded-lg border border-slate-400 px-3 py-2 font-semibold disabled:opacity-50";

  async function read(direction: "sent" | "received", before?: SharedCopy) {
    const query = new URLSearchParams({ direction });
    if (before) {
      query.set("beforeAt", before.shared_at);
      query.set("beforeId", before.id);
    }
    const response = await fetch(path + "?" + query, { headers, cache: "no-store" });
    if (!response.ok) throw new Error("Copies unavailable");
    const data = await response.json();
    if (!Array.isArray(data.copies)) throw new Error("Invalid copies");
    return { rows: data.copies as SharedCopy[], hasMore: data.hasMore === true };
  }

  async function refresh() {
    try {
      const [sent, received] = await Promise.all([read("sent"), read("received")]);
      setCopies({ sent, received });
      return true;
    } catch {
      setCopies(null);
      return false;
    }
  }

  async function loadOlder(direction: "sent" | "received") {
    const rows = copies?.[direction].rows;
    const before = rows?.[rows.length - 1];
    if (busy || !before) return;
    setBusy(true);
    setNotice("");
    try {
      const next = await read(direction, before);
      setCopies(previous => {
        if (!previous) return previous;
        const rows = previous[direction].rows;
        const ids = new Set(rows.map(row => row.id));
        return { ...previous, [direction]: { rows: [...rows, ...next.rows.filter(row => !ids.has(row.id))], hasMore: next.hasMore } };
      });
    } catch {
      setNotice("Couldn’t load older copies. Try again.");
    } finally {
      setBusy(false);
    }
  }

  async function run(action?: () => Promise<string>) {
    if (busy) return;
    setBusy(true);
    setNotice("");
    try {
      const result = action ? await action() : "";
      const refreshed = await refresh();
      setNotice([result, refreshed ? "" : "Couldn’t load shared copies. Try refreshing."].filter(Boolean).join(" "));
    } catch {
      setNotice("Couldn’t complete that request. Refresh the list before trying again.");
    } finally {
      setBusy(false);
    }
  }

  function share(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const fields = new FormData(form);
    void run(async () => {
      const response = await fetch(path, { method: "POST", headers, body: JSON.stringify({
        draftId: fields.get("draftId"), recipientId: String(fields.get("recipientId") ?? "").trim(),
        confirm: fields.has("confirmed"),
      }) });
      if (response.status === 409) return "Couldn’t share. Check the colleague’s code or whether you already shared this copy.";
      if (response.status === 400) return "Enter the complete colleague code and confirm the share.";
      if (!response.ok) throw new Error("Share unavailable");
      form.reset();
      return "Copy shared with that colleague only.";
    });
  }

  function revoke(id: string) {
    void run(async () => {
      const response = await fetch(path + "?id=" + encodeURIComponent(id), { method: "DELETE", headers });
      if (!response.ok && response.status !== 404) throw new Error("Revoke unavailable");
      setRevokeId(null);
      return response.ok ? "Access removed. Your private draft is unchanged." : "That shared copy is no longer available.";
    });
  }

  return <section className="mt-6 border-t border-slate-200 pt-5" aria-label="Private resource sharing">
    <h2 className="font-semibold text-[#0B3268]">Share with one colleague</h2>
    <p className="mt-2 text-sm text-slate-700">Ask your colleague for their code. No email or public link is sent.</p>
    <details className="my-3">
      <summary className="cursor-pointer font-semibold">My colleague code</summary>
      <label className="mt-2 block text-sm">Give this only to the colleague you want to receive copies from.
        <input className={field + " font-mono text-sm"} aria-label="Your colleague code" readOnly value={userId} onFocus={event => event.currentTarget.select()} />
      </label>
    </details>
    {drafts.length > 0 && <form onSubmit={share}>
      <fieldset disabled={busy} className="grid gap-3">
        <label>Private draft<select className={field} name="draftId" defaultValue="" required>
          <option value="" disabled>Choose a draft</option>
          {drafts.map(draft => <option key={draft.id} value={draft.id}>{draft.title}</option>)}
        </select></label>
        <label>Colleague’s code<input className={field} name="recipientId" autoCapitalize="none" autoComplete="off" spellCheck={false} maxLength={60} required /></label>
        <label className="flex items-start gap-2 text-sm"><input type="checkbox" className="mt-1" name="confirmed" required />This copy contains no learner, answer-key or private school information.</label>
        <button type="submit" className={button}>Share this copy</button>
      </fieldset>
    </form>}
    <button type="button" className={button + " mt-3"} onClick={() => void run()} disabled={busy}>{copies ? "Refresh shared copies" : "Load shared copies"}</button>
    <p className="mt-2 text-sm" role="status">{busy ? "Working…" : notice}</p>
    {copies && (["received", "sent"] as const).map(direction => <section key={direction} className="mt-4">
      <h3 className="font-semibold">{direction === "received" ? "Received copies" : "Copies I shared"}</h3>
      {copies[direction].rows.length === 0 ? <p className="text-sm text-slate-600">No copies yet.</p> :
        <ul className="mt-2 space-y-2">{copies[direction].rows.map(copy => <li className="rounded-lg bg-slate-50 p-3" key={copy.id}>
          <details><summary className="cursor-pointer font-semibold">{copy.title}</summary>
            <p className="mt-2 whitespace-pre-wrap break-words">{copy.body}</p>
          </details>
          {direction === "sent" && (revokeId === copy.id ? <div className="mt-2 flex flex-wrap gap-2">
            <p className="w-full text-sm">This removes access in KSI, not any copy the recipient already made.</p>
            <button type="button" className={button} disabled={busy} onClick={() => revoke(copy.id)}>Confirm removal</button>
            <button type="button" className={button} disabled={busy} onClick={() => setRevokeId(null)}>Cancel</button>
          </div> : <button type="button" className={button + " mt-2"} disabled={busy} onClick={() => setRevokeId(copy.id)}>Remove access</button>)}
        </li>)}</ul>}
      {copies[direction].hasMore && <button type="button" className={button + " mt-2"} disabled={busy}
        onClick={() => void loadOlder(direction)}>Load older {direction} copies</button>}
    </section>)}
  </section>;
}

function PrivateResourceSharing({ token, userId }: { token: string; userId: string }) {
  const [drafts, setDrafts] = useState<ResourceShareDraft[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState("");
  const path = endpoint + "/sharing";
  useEffect(() => {
    const abort = new AbortController();
    void fetch(path, { cache: "no-store", signal: abort.signal, headers: { Authorization: "Bearer " + token } })
      .then(async (response) => {
        if (!response.ok) return;
        const data = await response.json();
        if (!abort.signal.aborted && Array.isArray(data.drafts)) setDrafts(data.drafts);
      }).catch(() => undefined);
    return () => abort.abort();
  }, [token, path]);

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    const form = event.currentTarget;
    const values = new FormData(form);
    setBusy(true);
    setNotice("");
    try {
      const result = await fetch(path, { method: "POST", headers: { Authorization: "Bearer " + token, "Content-Type": "application/json" },
        body: JSON.stringify({ title: values.get("title"), kind: values.get("kind"), body: values.get("body"), confirm: values.has("confirmed") }) });
      if (!result.ok) { setNotice("Couldn’t save this sharing draft."); return; }
      const { draft } = await result.json();
      setDrafts(previous => [draft, ...(previous ?? [])].slice(0, 20));
      form.reset();
      setNotice("Saved privately. Nothing has been shared.");
    } catch { setNotice("Couldn’t reach the draft workspace."); }
    finally { setBusy(false); }
  }

  if (drafts === null) return null;
  const field = "block w-full rounded-lg border border-slate-400 px-3 py-2";
  return <details className="mx-4 my-8 rounded-xl border border-slate-200 bg-white p-4 text-slate-950 sm:mx-auto sm:max-w-3xl">
    <summary className="cursor-pointer font-semibold text-[#0B3268]">Prepare a resource to share</summary>
    <p className="mt-3 text-sm text-slate-700">Choose what another teacher would find useful. This copy stays private. KSI doesn’t copy your original drafts, answer keys or school records into it.</p>
    <form className="mt-4 grid gap-3" onSubmit={save}>
      <fieldset className="grid gap-3" disabled={busy}>
        <label>Resource title<input className={field} name="title" maxLength={160} required /></label>
        <label>Resource type<select className={field} name="kind"><option value="lesson">Lesson</option><option value="assessment">Assessment</option><option value="activity">Classroom activity</option></select></label>
        <label>Content to include<textarea className={field} name="body" rows={5} maxLength={6000} required /></label>
        <label className="flex items-start gap-2 text-sm"><input className="mt-1" type="checkbox" name="confirmed" required />I removed learner names, grades and other private details from this copy.</label>
        <button type="submit" className="min-h-11 rounded-lg bg-[#0B3268] px-4 py-2 text-white">Save private sharing draft</button>
      </fieldset>
    </form>
    <p className="mt-3" role="status">{notice}</p>
    {drafts.length > 0 && <ul className="mt-3 space-y-2">{drafts.map(draft => <li key={draft.id}>
      <details className="rounded-lg bg-slate-50 p-3"><summary className="cursor-pointer font-semibold">{draft.title}</summary>
        <p className="mt-2 whitespace-pre-wrap break-words">{draft.body}</p>
      </details>
    </li>)}</ul>}
    <PrivateSharedCopies token={token} userId={userId} drafts={drafts} />
  </details>;
}

export function PrivateTeacherPreview({ url, publishableKey, hostedPilot = false }: { url: string; publishableKey: string; hostedPilot?: boolean }) {
  const [client] = useState(() => createClient(url, publishableKey, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
  }));
  const [session, setSession] = useState<{ token: string; userId: string; drafts: WorkspaceProps["drafts"] } | null>(null);
  const [showWelcome, setShowWelcome] = useState(false);
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);

  const [showPassword, setShowPassword] = useState(false);
  const [recoveryToken, setRecoveryToken] = useState<string | null>(null);

  useEffect(() => {
    if (!hostedPilot) return;
    const hash = new URLSearchParams(window.location.hash.slice(1));
    if (hash.get("type") !== "recovery") return;
    const accessToken = hash.get("access_token");
    const refreshToken = hash.get("refresh_token");
    window.history.replaceState(null, "", window.location.pathname + window.location.search);
    if (!accessToken || !refreshToken) {
      setMessage("This recovery link is incomplete or expired.");
      return;
    }
    let active = true;
    void (async () => {
      try {
        const response = await fetch(endpoint, { headers: { Authorization: "Bearer " + accessToken }, cache: "no-store" });
        if (!active) return;
        if (!response.ok) {
          setMessage("This recovery link cannot open the private preview. Ask for a new link.");
          return;
        }
        const { error } = await client.auth.setSession({ access_token: accessToken, refresh_token: refreshToken });
        if (!active) return;
        if (error) {
          setMessage("This recovery link has expired. Ask for a new link.");
          return;
        }
        setRecoveryToken(accessToken);
      } catch {
        if (active) setMessage("The recovery link could not be checked. Ask for a new link.");
      }
    })();
    return () => { active = false; };
  }, [client, hostedPilot]);

  async function changePilotPassword(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!recoveryToken || busy) return;
    const data = new FormData(event.currentTarget);
    const password = String(data.get("new-password") ?? "");
    if (password.length < 12 || password !== data.get("confirm-password")) {
      setMessage("Use at least 12 characters and make sure both entries match.");
      return;
    }
    setBusy(true);
    setMessage("");
    try {
      const { error } = await client.auth.updateUser({ password });
      if (error) {
        setMessage("Could not save the new password. Try a different password or ask for a fresh recovery link.");
        return;
      }
      await client.auth.signOut({ scope: "local" });
      setRecoveryToken(null);
      setMessage("Password changed. Sign in with your new KSI pilot password.");
    } catch {
      setMessage("The password change couldn’t be confirmed. Try signing in with the new password before requesting another link.");
    } finally {
      setBusy(false);
    }
  }


  async function signIn(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    const form = new FormData(event.currentTarget);
    setBusy(true);
    setMessage("");
    try {
      const { data, error } = await client.auth.signInWithPassword({
        email: String(form.get("email") ?? "").trim().toLowerCase(), password: String(form.get("password") ?? ""),
      });
      if (error || !data.session) {
        setMessage("Sign-in didn’t work. Check the email and password you set up for this KSI preview.");
        return;
      }
      const token = data.session.access_token;
      const response = await fetch(endpoint, { headers: { Authorization: "Bearer " + token }, cache: "no-store" });
      const state = await response.json();
      if (!response.ok || state.status !== "ready" || !Array.isArray(state.drafts)) {
        await client.auth.signOut({ scope: "local" });
        setMessage("This test account does not have access to the private workspace.");
        return;
      }
      setShowWelcome(state.drafts.length === 0);
      setSession({ token, userId: data.session.user.id, drafts: state.drafts });
    } catch {
      setMessage("The local preview could not be reached.");
    } finally {
      setBusy(false);
    }
  }

  if (recoveryToken) return (
    <main className="mx-auto max-w-md px-4 py-8 text-slate-950">
      <h1 className="text-2xl font-bold">Set a new KSI pilot password</h1>
      <form className="mt-4 grid gap-4" onSubmit={changePilotPassword}>
        <label>New password<input name="new-password" type="password" autoComplete="new-password" minLength={12} required className="mt-1 block w-full rounded border border-slate-400 p-2" /></label>
        <label>Confirm new password<input name="confirm-password" type="password" autoComplete="new-password" minLength={12} required className="mt-1 block w-full rounded border border-slate-400 p-2" /></label>
        <button type="submit" disabled={busy} className="min-h-11 rounded-lg bg-[#0B3268] px-4 font-semibold text-white">{busy ? "Saving…" : "Save new password"}</button>
      </form>
      <p role="status" className="mt-3 text-sm">{message}</p>
    </main>
  );

  if (session) return (
    <>
      <div className="mx-auto max-w-5xl px-4 pt-3">
        <button type="button" className="min-h-11 underline" onClick={() => {
          setSession(null);
          void client.auth.signOut({ scope: "local" });
        }}>Sign out of preview</button>
      </div>
      {showWelcome ? (
        <main className="mx-auto max-w-2xl px-4 py-8 text-slate-950">
          <p className="text-sm font-semibold text-[#0B3268]">Independent Teacher Workspace</p>
          <h1 className="mt-2 text-3xl font-bold">Plan your first lesson</h1>
          <p className="mt-3 text-slate-700">Start with a topic you’ll teach soon. Tell KSI the class level and what learners should be able to do, then review the draft before you use it.</p>
          <ul className="mt-5 list-disc space-y-2 pl-5 text-slate-700">
            <li>Start with an HQLS lesson or choose an assessment in the workspace.</li>
            <li>Use a class level, not pupil names or learner records.</li>
            <li>Drafts stay in your private workspace. No school code is needed for this test.</li>
          </ul>
          <button type="button" className="mt-6 min-h-11 rounded-lg bg-[#0B3268] px-5 font-semibold text-white" onClick={() => setShowWelcome(false)}>
            Open my workspace
          </button>
        </main>
      ) : <><PrivateTeacherWorkspace drafts={session.drafts} openDraft={async (id, signal) => {
        const response = await fetch(endpoint + "?draft=" + encodeURIComponent(id), {
          headers: { Authorization: "Bearer " + session.token }, cache: "no-store", signal,
        });
        if (!response.ok) throw new Error("Draft unavailable");
        const state = await response.json();
        if (state.status !== "ready" || state.draft?.id !== id) throw new Error("Draft unavailable");
        return state.draft.content;
      }} generate={async (request) => {
        const response = await fetch(endpoint, { method: "POST", headers: {
          Authorization: "Bearer " + session.token, "Content-Type": "application/json",
        }, body: JSON.stringify(request) });
        return response.json();
      }} />{!hostedPilot && <><PrivateInvitationPreview /><PrivateSubscriptionPreview token={session.token} /><PrivateGrowthPreview /><PrivatePlanAdmin token={session.token} /><PrivateResourceSharing key={session.userId} token={session.token} userId={session.userId} /></>}</>}
    </>
  );
  return (
    <main className="mx-auto grid max-w-5xl gap-8 px-4 py-8 text-slate-950 md:grid-cols-2 md:items-start md:py-14">
      <section aria-labelledby="teacher-landing-title">
        <p className="text-sm font-semibold text-[#0B3268]">KSI · Independent Teacher Workspace</p>
        <h1 id="teacher-landing-title" className="mt-2 text-3xl font-bold md:text-4xl">Plan tomorrow’s lesson with KSI</h1>
        <p className="mt-4 text-slate-700">Turn a topic into an HQLS lesson or draft an assessment. Review the result, then come back to your saved drafts when you need them.</p>
        <p className="mt-3 text-slate-700">Your workspace is private and separate from school records.</p>
        <p className="mt-5 rounded-lg bg-blue-50 p-3 text-sm text-[#0B3268]"><strong>Test preview only.</strong> New registrations are closed. Use the email and password you created for the KSI preview, not your school or Vercel credentials.</p>
      </section>
      <section aria-labelledby="teacher-sign-in-title" className="rounded-xl border border-slate-200 bg-white p-4 sm:p-6">
        <h2 id="teacher-sign-in-title" className="text-xl font-semibold">Sign in with a test account</h2>
        <form className="mt-4 grid gap-3" onSubmit={signIn}>
          <label>Email<input className="mt-1 block w-full rounded border border-slate-400 px-3 py-2" name="email" type="email" autoComplete="username" required /></label>
          <div>
            <label htmlFor="teacher-preview-password">Password</label>
            <div className="relative mt-1">
              <input id="teacher-preview-password" className="block w-full rounded border border-slate-400 py-2 pl-3 pr-36" name="password" type={showPassword ? "text" : "password"} autoComplete="current-password" required />
              <button type="button" aria-controls="teacher-preview-password" className="absolute inset-y-0 right-0 min-h-11 px-3 text-sm font-semibold text-[#0B3268] focus-visible:outline focus-visible:outline-2" onClick={() => setShowPassword((shown) => !shown)}>
                {showPassword ? "Hide password" : "Show password"}
              </button>
            </div>
          </div>
          <button type="submit" disabled={busy} className="min-h-11 rounded-lg bg-[#0B3268] px-4 font-semibold text-white">{busy ? "Signing in…" : "Sign in to preview"}</button>
        </form>
        <p role="status" className="mt-3 text-sm text-slate-800">{message}</p>
      </section>
    </main>
  );
}
