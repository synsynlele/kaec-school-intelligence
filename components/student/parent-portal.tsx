"use client";

import { SchoolPolicies } from "@/components/student/school-policies";

import { PortalAccessShell, PortalLoading } from "@/components/student/portal-access-shell";

import { PasswordInput } from "@/components/auth/password-input";

import { parentLoginDomain, resolveParentLogin } from "@/lib/learning/school-login";

import { useEffect, useState, type FormEvent } from "react";

import { LearningPortalHeader } from "@/components/student/learning-portal-header";
import { ParentFeedback } from "@/components/student/parent-feedback";
import { ParentMessages } from "@/components/student/parent-messages";
import { ParentAttendanceNotices } from "@/components/student/parent-attendance-notices";
import { ParentFeeSummary } from "@/components/student/parent-fee-summary";
import { LearningImprovementPlan } from "@/components/student/learning-improvement-plan";
import { LearningPublishedResults } from "@/components/student/learning-published-results";
import { getBrowserSupabaseClient } from "@/lib/supabase/client";

export function ParentPortal() {
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [replacement, setReplacement] = useState("");
  const [temporary, setTemporary] = useState(false);
  const [active, setActive] = useState(false);
  const [checkingSession, setCheckingSession] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");

  useEffect(() => {
    let cancelled = false;
    const client = getBrowserSupabaseClient();
    void (async () => {
      try {
        const { data, error: sessionError } = await client.auth.getSession();
        if (sessionError) throw sessionError;
        if (!data.session?.user.email?.endsWith("@parents.ksi.name.ng")) return;
        const { data: status, error: statusError } = await client.rpc("get_my_learning_parent_status");
        if (statusError) throw statusError;
        if (!cancelled && status === "active") setActive(true);
      } catch {
        if (!cancelled) setError("We could not confirm your previous session. Please sign in again.");
      } finally {
        if (!cancelled) setCheckingSession(false);
      }
    })();
    return () => { cancelled = true; };
  }, []);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const client = getBrowserSupabaseClient();
    const login = username.trim().toLowerCase();
    setBusy(true);
    setError("");
    setMessage("");
    try {
      if (temporary) {
        const response = await fetch("/api/learning/parent-account", {
          method: "POST", headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ action: "activate", username: login, temporaryPassword: password, newPassword: replacement }),
        });
        const result = await response.json();
        if (!response.ok) throw new Error(result.error);
        setTemporary(false);
        setPassword("");
        setReplacement("");
        setMessage("Password updated. Sign in with your new password.");
        return;
      }

      if (!resolveParentLogin(login).endsWith(`@${parentLoginDomain}`)) throw new Error("Enter the full username issued by your school.");
      const { error } = await client.auth.signInWithPassword({ email: resolveParentLogin(login), password });
      if (error) throw new Error("The username or password was not accepted.");
      const status = await client.rpc("get_my_learning_parent_status");
      if (status.data === "active" && !status.error) {
        setActive(true);
        setPassword("");
      } else {
        await client.auth.signOut({ scope: "local" });
        if (status.data !== "temporary") throw new Error("This parent login is unavailable. Contact your school.");
        setTemporary(true);
      }
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Could not sign in.");
    } finally {
      setBusy(false);
    }
  }

  if (checkingSession) return <PortalLoading viewer="parent" />;

  if (active) return (
    <main className="ksi-portal">
      <div className="ksi-portal-inner">
      <LearningPortalHeader viewer="parent" onSignOut={async () => {
        await getBrowserSupabaseClient().auth.signOut({ scope: "local" });
        setActive(false);
      }} />
      <div className="ksi-portal-grid">
        <div className="ksi-portal-column">
          <LearningPublishedResults viewer="parent" />
          <LearningImprovementPlan viewer="parent" />
        </div>
        <div className="ksi-portal-column">
          <ParentAttendanceNotices />
          <ParentFeeSummary />
          <SchoolPolicies viewer="parent" />
          <ParentMessages />
          <ParentFeedback />
        </div>
      </div>
      </div>
    </main>
  );

  return (
    <PortalAccessShell viewer="parent">
      <form onSubmit={submit} className="ksi-surface space-y-5 p-5 sm:p-8">
        <div>
          <h1 className="text-3xl font-semibold tracking-tight">Parent sign-in</h1>
          <p className="mt-2 text-sm leading-6 text-slate-600">Use the username and password issued by your school.</p>
        </div>
        {error && <p role="alert" className="text-red-900">{error}</p>}
        {message && <p role="status">{message}</p>}
        <label className="block font-medium">School-issued username
          <input required type="email" autoComplete="username" value={username} readOnly={temporary}
            onChange={(e) => setUsername(e.target.value)} className="mt-1 block w-full rounded-xl border border-slate-300 bg-white p-3" />
        </label>
        {temporary ? (
          <label className="block font-medium">Choose a new password
            <PasswordInput key="new-password" required autoComplete="new-password" minLength={12} maxLength={72}
              value={replacement} onChange={(e) => setReplacement(e.target.value)} className="mt-1 block w-full rounded-xl border border-slate-300 bg-white p-3" />
          </label>
        ) : (
          <label className="block font-medium">Password
            <PasswordInput key="current-password" required autoComplete="current-password" value={password}
              onChange={(e) => setPassword(e.target.value)} className="mt-1 block w-full rounded-xl border border-slate-300 bg-white p-3" />
          </label>
        )}
        <button type="submit" disabled={busy} className="w-full rounded-xl bg-[#0B3268] px-4 py-3 font-semibold text-white disabled:opacity-60">
          {busy ? "Please wait…" : temporary ? "Set new password" : "Sign in"}
        </button>
        {temporary && <button type="button" disabled={busy} className="ml-3 underline" onClick={() => {
          setTemporary(false);
          setPassword("");
          setReplacement("");
          setError("");
        }}>Use a different login</button>}
      </form>
    </PortalAccessShell>
  );
}
