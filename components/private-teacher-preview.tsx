"use client";

import { createClient } from "@supabase/supabase-js";
import { useState, type ComponentProps, type FormEvent } from "react";
import { PrivateTeacherWorkspace } from "@/components/private-teacher-workspace";

type WorkspaceProps = ComponentProps<typeof PrivateTeacherWorkspace>;
const endpoint = "/api/private-teacher-preview";

export function PrivateTeacherPreview({ url, publishableKey }: { url: string; publishableKey: string }) {
  const [client] = useState(() => createClient(url, publishableKey, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
  }));
  const [session, setSession] = useState<{ token: string; drafts: WorkspaceProps["drafts"] } | null>(null);
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);

  async function signIn(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    const form = new FormData(event.currentTarget);
    setBusy(true);
    setMessage("");
    try {
      const { data, error } = await client.auth.signInWithPassword({
        email: String(form.get("email") ?? ""), password: String(form.get("password") ?? ""),
      });
      if (error || !data.session) {
        setMessage("Could not sign in with those local test credentials.");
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
      setSession({ token, drafts: state.drafts });
    } catch {
      setMessage("The local preview could not be reached.");
    } finally {
      setBusy(false);
    }
  }

  if (session) return (
    <>
      <div className="mx-auto max-w-5xl px-4 pt-3">
        <button type="button" className="min-h-11 underline" onClick={() => {
          setSession(null);
          void client.auth.signOut({ scope: "local" });
        }}>Sign out of preview</button>
      </div>
      <PrivateTeacherWorkspace drafts={session.drafts} generate={async (request) => {
        const response = await fetch(endpoint, { method: "POST", headers: {
          Authorization: "Bearer " + session.token, "Content-Type": "application/json",
        }, body: JSON.stringify(request) });
        return response.json();
      }} />
    </>
  );
  return (
    <main className="mx-auto max-w-lg px-4 py-8 text-slate-950">
      <h1 className="text-2xl font-semibold">Independent Teacher Workspace preview</h1>
      <p className="my-3">Use an existing local test account. Do not enter real school credentials.</p>
      <form className="grid gap-3" onSubmit={signIn}>
        <label>Email<input className="mt-1 block w-full rounded border px-3 py-2" name="email" type="email" autoComplete="username" required /></label>
        <label>Password<input className="mt-1 block w-full rounded border px-3 py-2" name="password" type="password" autoComplete="current-password" required /></label>
        <button type="submit" disabled={busy} className="min-h-11 rounded bg-[#0B3268] px-4 text-white">{busy ? "Signing in…" : "Sign in to preview"}</button>
      </form>
      <p role="status" className="mt-3">{message}</p>
    </main>
  );
}
