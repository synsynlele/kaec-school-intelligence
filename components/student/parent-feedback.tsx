"use client";

import { RecordPages } from "@/components/shared/record-pages";

import { useEffect, useRef, useState, type FormEvent } from "react";
import { getBrowserSupabaseClient } from "@/lib/supabase/client";

type History = {
  available: boolean;
  urgentContact?: string;
  alternateUrgentContact?: string;
  items?: { id: string; category: string; body: string; created_at: string; reply?: string | null; repliedAt?: string | null }[];
};

export function ParentFeedback() {
  const [history, setHistory] = useState<History | null>(null);
  const [category, setCategory] = useState("suggestion");
  const [body, setBody] = useState("");
  const [status, setStatus] = useState("");
  const [busy, setBusy] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const attempt = useRef<{ id: string; payload: string } | null>(null);
  const submitting = useRef(false);

  useEffect(() => {
    let active = true;
    void (async () => {
      const { data, error } = await getBrowserSupabaseClient().rpc("get_my_parent_feedback");
      if (active && !error) setHistory(data as unknown as History);
    })().catch(() => undefined);
    return () => { active = false; };
  }, []);

  async function refresh() {
    if (refreshing || busy) return;
    setRefreshing(true);
    setStatus("");
    try {
      const { data, error } = await getBrowserSupabaseClient().rpc("get_my_parent_feedback");
      if (error) throw error;
      setHistory(data as unknown as History);
      setStatus("Feedback checked for school replies.");
    } catch {
      setStatus("We couldn’t check for school replies. Try again.");
    } finally {
      setRefreshing(false);
    }
  }

  async function send(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (submitting.current || refreshing) return;
    submitting.current = true;
    setBusy(true);
    setStatus("");
    try {
      const trimmed = body.trim();
      if (trimmed.length < 10 || trimmed.length > 2000) {
        setStatus("Write between 10 and 2,000 characters.");
        return;
      }
      const payload = JSON.stringify([category, trimmed]);
      if (attempt.current?.payload !== payload) {
        attempt.current = { id: crypto.randomUUID(), payload };
      }
      const client = getBrowserSupabaseClient();
      const { data, error } = await client.rpc("submit_my_parent_feedback", {
        p_request_id: attempt.current.id, p_category: category, p_body: trimmed,
      });
      if (error) throw error;
      const result = data && typeof data === "object" && !Array.isArray(data) ? data : null;
      if (result?.status !== "received" || typeof result.id !== "string" || typeof result.receivedAt !== "string") {
        if (result?.status === "not_available") {
          setHistory(null);
          setBody("");
          attempt.current = null;
        }
        setStatus(result?.status === "not_available"
          ? "Feedback is not available for this account right now."
          : "This feedback was not accepted. Check what you entered before trying again.");
        return;
      }
      const item = { id: result.id, category, body: trimmed, created_at: result.receivedAt };
      setHistory((previous) => previous ? {
        ...previous, items: [item, ...(previous.items ?? []).filter((old) => old.id !== item.id)].slice(0, 25),
      } : previous);
      attempt.current = null;
      setBody("");
      setStatus("Feedback received. It has not been reviewed yet.");
    } catch {
      setStatus("We couldn’t confirm receipt. Retry without changing your message to avoid sending twice.");
    } finally {
      submitting.current = false;
      setBusy(false);
    }
  }

  if (!history?.available || !history.urgentContact || !history.alternateUrgentContact) return null;
  return (
    <section aria-labelledby="parent-feedback-heading" className="space-y-4 rounded-2xl border p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 id="parent-feedback-heading" className="font-semibold">Give feedback</h2>
        <button type="button" onClick={() => void refresh()} disabled={busy || refreshing}
          className="min-h-11 rounded-md border px-3 py-2 text-sm font-medium">
          {refreshing ? "Checking…" : "Check for replies"}
        </button>
      </div>
      <aside className="space-y-1 rounded-lg border p-3" aria-label="Urgent and confidential concerns">
        <p className="font-semibold">Urgent or confidential safeguarding concern?</p>
        <p>Contact {history.urgentContact} directly. If that person is involved or unavailable, contact {history.alternateUrgentContact} instead.</p>
        <p>Do not put safeguarding details in this form or wait for a reply here.</p>
      </aside>
      <form onSubmit={send} className="space-y-3">
        <label className="block">
          Feedback type
          <select value={category} onChange={(event) => setCategory(event.target.value)} disabled={busy || refreshing}
            className="mt-1 block w-full rounded-md border bg-transparent p-2">
            <option value="suggestion">Suggestion</option>
            <option value="praise">Praise</option>
            <option value="concern">Non-urgent concern</option>
          </select>
        </label>
        <label className="block">
          Your feedback
          <textarea value={body} onChange={(event) => setBody(event.target.value)} disabled={busy || refreshing}
            required minLength={10} maxLength={2000} rows={4}
            className="mt-1 block w-full rounded-md border bg-transparent p-2" />
        </label>
        <button type="submit" disabled={busy || refreshing} className="min-h-11 rounded-md border px-4 py-2 font-medium">
          {busy ? "Sending…" : "Send feedback"}
        </button>
        <p role="status">{status}</p>
      </form>
      {!!history.items?.length && <div className="space-y-2">
        <h3 className="font-medium">My recent feedback</h3>
        <ul className="space-y-3">
          {<RecordPages items={history.items}  listItem render={(item) => <li key={item.id} className="rounded-md border p-3">
            <p className="capitalize">{item.category}</p>
            <p className="whitespace-pre-wrap break-words">{item.body}</p>
            <time dateTime={item.created_at}>{new Date(item.created_at).toLocaleDateString("en-NG")}</time>
            {item.reply && item.repliedAt && <div className="mt-2 border-t pt-2">
              <p className="font-medium">School reply</p>
              <p className="whitespace-pre-wrap break-words">{item.reply}</p>
              <time dateTime={item.repliedAt}>{new Date(item.repliedAt).toLocaleDateString("en-NG")}</time>
            </div>}
          </li>} />}
        </ul>
      </div>}
    </section>
  );
}
