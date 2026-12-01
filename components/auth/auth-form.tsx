"use client";

import Link from "next/link";
import { FiArrowLeft, FiArrowRight, FiBookOpen, FiBriefcase, FiGrid, FiShield, FiUsers } from "react-icons/fi";

import { PasswordInput } from "@/components/auth/password-input";
import type { SupabaseClient } from "@supabase/supabase-js";
import { FormEvent, useMemo, useState } from "react";

import { getBrowserSupabaseClient } from "@/lib/supabase/client";

type Mode = "sign_in" | "sign_up";
import { learnerLoginDomain, resolveLearnerLogin } from "@/lib/learning/learner-login";

type EntryRole = "owner" | "teacher" | "learner";

const AUTH_RETURN_KEY = "ksi:auth:returnTo";
const AUTH_ENTRY_KEY = "ksi:auth:entryRole";
const SUPPORT_EMAIL = "kaecng@gmail.com";

type PendingConfirmation = {
  email: string;
  role: EntryRole;
};

function authErrorMessage(caught: unknown, fallback: string) {
  const message = caught instanceof Error ? caught.message : fallback;
  const lower = message.toLowerCase();
  if (lower.includes("email address not authorized")) {
    return "KSI's email provider cannot deliver confirmation messages to this address. Please contact " + SUPPORT_EMAIL + ".";
  }
  if (lower.includes("rate limit") || lower.includes("too many requests")) {
    return "Too many email attempts were made. Please wait before retrying. If the issue continues, contact KSI support.";
  }
  if (lower.includes("error sending") || lower.includes("smtp") || lower.includes("mail provider")) {
    return "KSI could not request a confirmation email. Please contact " + SUPPORT_EMAIL + " so the email delivery settings can be checked.";
  }
  return message || fallback;
}

const ROLE_CONFIG: Record<
  EntryRole,
  {
    label: string;
    shortLabel: string;
    description: string;
    signUpHelp: string;
    signInHelp: string;
    destination: string;
    icon: string;
  }
> = {
  owner: {
    label: "School Owner",
    shortLabel: "Owner",
    description: "Manage your school and approve access.",
    signUpHelp:
      "Create your KSI identity, then request school access. KAEC reviews and activates the school before school-level KSI opens.",
    signInHelp:
      "Sign in to your school leadership workspace or continue a school-access request already under review.",
    destination: "/auth/resolve?entry=owner",
    icon: "🏫",
  },
  teacher: {
    label: "Teacher / Staff",
    shortLabel: "Staff",
    description: "Teach, assess and lead learning.",
    signUpHelp:
      "Create your KSI identity, then enter the Staff Access Code sent to your school email by the owner or administrator.",
    signInHelp:
      "Sign in to your existing Teacher or Leadership workspace, or connect your account with a Staff Access Code.",
    destination: "/auth/resolve?entry=teacher",
    icon: "🧑🏾‍🏫",
  },
  learner: {
    label: "Learner",
    shortLabel: "Learner",
    description: "Classwork, CBT, timetables and results.",
    signUpHelp: "Create your learner account, then enter your school-issued access code.",
    signInHelp: "Use the username and password issued by your school. Existing learners can still use their linked account.",
    destination: "/learning",
    icon: "📘",
  },
};

function safePath(path: string) {
  return path.startsWith("/") && !path.startsWith("//") ? path : "/auth/resolve";
}

export function AuthForm({ learnerOnly = false }: { learnerOnly?: boolean }) {
  const [role, setRole] = useState<EntryRole | null>(learnerOnly ? "learner" : null);
  const [mode, setMode] = useState<Mode>("sign_in");
  const [displayName, setDisplayName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [activation, setActivation] = useState(false);
  const [newPassword, setNewPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [googleBusy, setGoogleBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pendingConfirmation, setPendingConfirmation] = useState<PendingConfirmation | null>(null);
  const [resendingConfirmation, setResendingConfirmation] = useState(false);

  const roleConfig = role ? ROLE_CONFIG[role] : null;
  const destination = useMemo(
    () => safePath(roleConfig?.destination ?? "/auth/resolve"),
    [roleConfig?.destination],
  );

  function storeEntryIntent() {
    if (role) window.sessionStorage.setItem(AUTH_ENTRY_KEY, role);
    window.sessionStorage.setItem(AUTH_RETURN_KEY, destination);
  }

  function prepareReturnPath() {
    storeEntryIntent();
    return `${window.location.origin}/auth/callback?next=${encodeURIComponent(destination)}`;
  }

  async function handleGoogleSignIn() {
    if (!roleConfig || !role) {
      setError("Choose School Owner or Teacher / Staff first.");
      return;
    }

    setGoogleBusy(true);
    setError(null);
    setMessage(null);

    try {
      const { error: oauthError } = await getBrowserSupabaseClient().auth.signInWithOAuth({
        provider: "google",
        options: { redirectTo: prepareReturnPath() },
      });
      if (oauthError) throw oauthError;
    } catch (caught) {
      setError(
        caught instanceof Error
          ? caught.message
          : "Google authentication could not be started.",
      );
      setGoogleBusy(false);
    }
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!roleConfig || !role) {
      setError("Choose how you are entering KSI first.");
      return;
    }

    setBusy(true);
    setError(null);
    setMessage(null);
    setPendingConfirmation(null);

    try {
      const supabase: SupabaseClient = getBrowserSupabaseClient();
      storeEntryIntent();

      if (mode === "sign_in") {
        const enteredEmail = email.trim();
        const loginEmail = role === "learner" ? resolveLearnerLogin(enteredEmail) : enteredEmail;
        let signIn = await supabase.auth.signInWithPassword({ email: loginEmail, password });
        if (role === "learner" && signIn.error?.code === "invalid_credentials" &&
          enteredEmail.includes("@") && enteredEmail !== loginEmail) {
          signIn = await supabase.auth.signInWithPassword({ email: enteredEmail, password });
        }
        if (signIn.error) throw signIn.error;
        const signedIn = signIn.data;
        const schoolLearnerId = signedIn.user?.app_metadata.ksi_school_learner;
        if (signedIn.user?.email?.endsWith(`@${learnerLoginDomain}`) && typeof schoolLearnerId === "string") {
          const { data: account, error: accountError } = await supabase.from("student_accounts")
            .select("password_change_pending,active").eq("user_id", signedIn.user.id)
            .eq("student_id", schoolLearnerId).maybeSingle();
          if (accountError || !account?.active || account.password_change_pending) {
            await supabase.auth.signOut({ scope: "local" });
            if (account?.password_change_pending) {
              setActivation(true);
              return;
            }
            throw new Error("Your school login is unavailable. Contact your school.");
          }
          window.location.replace("/learning");
          return;
        }

        window.location.replace(destination);
        return;
      }

      const { data, error: signUpError } = await supabase.auth.signUp({
        email: email.trim(),
        password,
        options: {
          data: {
            full_name: displayName.trim() || undefined,
            ksi_entry_role: role,
          },
          emailRedirectTo:
            typeof window === "undefined" ? undefined : prepareReturnPath(),
        },
      });
      if (signUpError) throw signUpError;

      if (data.session) {
        window.location.replace(destination);
      } else {
        // Supabase can return an obscured signup response for an existing account.
        // A successful signup response does not prove an email was delivered.
        setPendingConfirmation({ email: email.trim(), role });
        setMessage(
          "KSI received the request, but that does not establish a new account or email delivery. If you previously used Google, choose Continue with Google in Sign in. Otherwise check your inbox and spam folder, or request another confirmation email below.",
        );
      }
    } catch (caught) {
      setError(authErrorMessage(caught, "Authentication could not be completed."));
    } finally {
      setBusy(false);
    }
  }

  async function resendConfirmation() {
    if (!pendingConfirmation || resendingConfirmation || busy) return;
    setResendingConfirmation(true);
    setError(null);
    setMessage(null);

    try {
      const { email: confirmationEmail, role: confirmationRole } = pendingConfirmation;
      const returnPath = ROLE_CONFIG[confirmationRole].destination;
      const redirectUrl = window.location.origin + "/auth/callback?next=" + encodeURIComponent(returnPath);
      const { error: resendError } = await getBrowserSupabaseClient().auth.resend({
        type: "signup",
        email: confirmationEmail,
        options: { emailRedirectTo: redirectUrl },
      });
      if (resendError) throw resendError;
      setMessage(
        "Another confirmation was requested, but delivery is not guaranteed. Check your inbox and spam folder. If you already registered with Google, sign in using Google; if no message arrives for a new account, contact KSI support.",
      );
    } catch (caught) {
      setError(authErrorMessage(caught, "KSI could not request another confirmation email."));
    } finally {
      setResendingConfirmation(false);
    }
  }

  function chooseRole(nextRole: EntryRole) {
    setRole(nextRole);
    setError(null);
    setMessage(null);
    setPendingConfirmation(null);
  }

  function changeMode(nextMode: Mode) {
    setMode(nextMode);
    setError(null);
    setMessage(null);
    setPendingConfirmation(null);
  }

  async function activateLearner(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const response = await fetch("/api/learning/student-account", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "activate", username: email, temporaryPassword: password, newPassword }),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error ?? "Could not change the password.");
      setActivation(false);
      setPassword("");
      setNewPassword("");
      setMessage("Password changed. Sign in with your new password.");
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Could not change the password.");
    } finally {
      setBusy(false);
    }
  }

  if (activation) return (
    <form onSubmit={activateLearner} className="mx-auto max-w-md space-y-4 rounded-2xl border border-zinc-200 bg-white p-6">
      <h2 className="text-xl font-bold">Change your temporary password</h2>
      <p className="text-sm text-zinc-700">Choose a new password with at least 12 characters before opening KSI Learning.</p>
      <label className="block text-sm font-semibold">New password
        <PasswordInput autoComplete="new-password" required minLength={12} maxLength={72}
          value={newPassword} onChange={(event) => setNewPassword(event.target.value)}
          className="mt-1 block w-full rounded-xl border border-zinc-300 p-3" />
      </label>
      {error && <p role="alert" className="text-sm text-red-800">{error}</p>}
      <button type="submit" disabled={busy} className="rounded-xl bg-emerald-900 px-4 py-3 font-semibold text-white disabled:opacity-60">
        {busy ? "Changing password…" : "Change password"}
      </button>
      <button type="button" disabled={busy} onClick={() => {
        setActivation(false);
        setPassword("");
        setNewPassword("");
        setError(null);
      }} className="ml-3 text-sm font-semibold underline">Back to sign in</button>
    </form>
  );

  return (
    <div className="ksi-auth-form mx-auto w-full max-w-xl min-w-0 rounded-3xl border border-slate-200 bg-white p-4 shadow-sm sm:p-7">
      {!learnerOnly && roleConfig && (
        <button type="button" disabled={busy || googleBusy} onClick={() => {
          setRole(null);
          setMode("sign_in");
          setEmail("");
          setPassword("");
          setDisplayName("");
          setError(null);
          setMessage(null);
          setPendingConfirmation(null);
        }} className="mb-3 inline-flex min-h-11 items-center gap-2 text-sm font-semibold text-[#0B3268] hover:underline">
          <FiArrowLeft aria-hidden="true" /> Change role
        </button>
      )}
      <div className="border-b border-slate-200 pb-4">
        <p className="text-xs font-bold uppercase tracking-wider text-teal-700">Welcome to KSI</p>
        <h1 className="mt-2 text-2xl font-bold tracking-tight text-[#0B3268] sm:text-3xl">{learnerOnly ? "Learner sign-in" : roleConfig ? roleConfig.label : "Choose your workspace"}</h1>
        <p className="mt-2 text-sm leading-6 text-slate-600">
          {learnerOnly ? "Use the username and password issued by your school." : roleConfig ? "Access your school workspace securely." : "Select your role to sign in or get started."}
        </p>
      </div>

      {!learnerOnly && !roleConfig && <div id="ksi-role-choices" className="mt-4 grid grid-cols-2 gap-2.5 sm:gap-3">
        {(["owner", "teacher"] as const).map((entryRole) => {
          const config = ROLE_CONFIG[entryRole];
          const Icon = entryRole === "owner" ? FiGrid : FiBriefcase;
          return (
            <button
              key={entryRole}
              type="button"
              onClick={() => chooseRole(entryRole)}
              className="ksi-role-card flex min-w-0 flex-col items-start gap-2 rounded-2xl border border-slate-200 bg-white p-3 text-left transition hover:border-[#0B3268] hover:bg-slate-50 sm:p-4"
            >
              <span className="grid size-10 shrink-0 place-items-center rounded-lg bg-blue-50 text-[#0B3268]"><Icon aria-hidden="true" className="size-5" /></span>
              <span className="text-sm font-bold leading-5 text-slate-950 sm:text-base">{config.label}</span>
              <span className="flex-1 text-xs leading-5 text-slate-600">{config.description}</span>
              <span className="inline-flex items-center gap-1 text-xs font-semibold text-[#0B3268]">Continue <FiArrowRight aria-hidden="true" /></span>
            </button>
          );
        })}
        {[
          { href: "/learner-sign-in", icon: FiBookOpen, label: ROLE_CONFIG.learner.label, description: ROLE_CONFIG.learner.description },
          { href: "/parent", icon: FiUsers, label: "Parent", description: "Reports, progress and school updates." },
        ].map(({ href, icon: Icon, label, description }) => (
          <Link key={href} href={href} className="ksi-role-card flex min-w-0 flex-col items-start gap-2 rounded-2xl border border-slate-200 bg-white p-3 text-left transition hover:border-[#0B3268] hover:bg-slate-50 sm:p-4">
            <span className="grid size-10 shrink-0 place-items-center rounded-lg bg-teal-50 text-teal-800"><Icon aria-hidden="true" className="size-5" /></span>
            <span className="text-sm font-bold leading-5 text-slate-950 sm:text-base">{label}</span>
            <span className="flex-1 text-xs leading-5 text-slate-600">{description}</span>
            <span className="inline-flex items-center gap-1 text-xs font-semibold text-[#0B3268]">Continue <FiArrowRight aria-hidden="true" /></span>
          </Link>
        ))}
      </div>}

      {roleConfig ? (
        <div id="ksi-auth-credentials" className="mt-4">
          <div className="grid grid-cols-2 rounded-xl bg-zinc-100 p-1 text-sm font-semibold">
            <button
              type="button"
              onClick={() => changeMode("sign_in")}
              className={`rounded-lg px-3 py-2.5 transition ${
                mode === "sign_in" ? "bg-white text-zinc-950 shadow-sm" : "text-zinc-500 hover:text-zinc-800"
              }`}
            >
              Sign in
            </button>
            <button
              type="button"
              onClick={() => changeMode("sign_up")}
              className={`rounded-lg px-3 py-2.5 transition ${
                mode === "sign_up" ? "bg-white text-zinc-950 shadow-sm" : "text-zinc-500 hover:text-zinc-800"
              }`}
            >
              Create account
            </button>
          </div>

          <div className="mt-4 rounded-xl bg-slate-50 px-3 py-3">
            <p className="text-sm font-bold text-emerald-950">
              {mode === "sign_in" ? `Sign in as ${roleConfig.label}` : `Create ${roleConfig.label} account`}
            </p>
            <p className="mt-1 text-xs leading-5 text-emerald-900">
              {mode === "sign_in" ? roleConfig.signInHelp : roleConfig.signUpHelp}
            </p>
          </div>

          <button
            type="button"
            onClick={() => void handleGoogleSignIn()}
            disabled={googleBusy || busy}
            className="mt-4 flex min-h-12 w-full items-center justify-center gap-3 rounded-xl border border-slate-300 bg-white px-3 py-3 text-sm font-bold text-slate-900 transition hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-60"
          >
            <GoogleMark />
            {googleBusy
              ? "Connecting to Google…"
              : mode === "sign_in"
                ? `Continue with Google as ${roleConfig.shortLabel}`
                : `Create ${roleConfig.shortLabel} account with Google`}
          </button>

          <div className="my-5 flex items-center gap-3" aria-hidden="true">
            <div className="h-px flex-1 bg-zinc-200" />
            <span className="text-xs font-semibold uppercase tracking-[0.12em] text-zinc-400">{role === "learner" && mode === "sign_in" ? "or use your school login" : "or use email"}</span>
            <div className="h-px flex-1 bg-zinc-200" />
          </div>

          <form onSubmit={handleSubmit} className="space-y-4">
            {mode === "sign_up" ? (
              <label className="block">
                <span className="mb-1.5 block text-sm font-semibold text-zinc-800">Your name</span>
                <input
                  value={displayName}
                  onChange={(event) => setDisplayName(event.target.value)}
                  autoComplete="name"
                  required
                  className="w-full rounded-xl border border-zinc-300 px-3.5 py-3 text-zinc-950 outline-none transition focus:border-emerald-700 focus:ring-2 focus:ring-emerald-700/10"
                  placeholder="e.g. Tola Adebayo"
                />
              </label>
            ) : null}

            <label className="block">
              <span className="mb-1.5 block text-sm font-semibold text-zinc-800">{role === "learner" && mode === "sign_in" ? "School username or email" : "Email"}</span>
              <input
                type={role === "learner" && mode === "sign_in" ? "text" : "email"}
                autoCapitalize="none"
                spellCheck={false}
                required
                value={email}
                onChange={(event) => setEmail(event.target.value)}
                autoComplete={mode === "sign_in" ? "username" : "email"}
                className="w-full rounded-xl border border-zinc-300 px-3.5 py-3 text-zinc-950 outline-none transition focus:border-emerald-700 focus:ring-2 focus:ring-emerald-700/10"
                placeholder={role === "learner" && mode === "sign_in" ? "School username or email" : "you@example.com"}
              />
            </label>

            <label className="block">
              <span className="mb-1.5 block text-sm font-semibold text-zinc-800">Password</span>
              <PasswordInput key={mode}
                required
                minLength={6}
                value={password}
                onChange={(event) => setPassword(event.target.value)}
                autoComplete={mode === "sign_in" ? "current-password" : "new-password"}
                className="w-full rounded-xl border border-zinc-300 px-3.5 py-3 text-zinc-950 outline-none transition focus:border-emerald-700 focus:ring-2 focus:ring-emerald-700/10"
                placeholder="At least 6 characters"
              />
            </label>

            {error ? (
              <p className="rounded-xl border border-red-200 bg-red-50 px-3.5 py-3 text-sm text-red-700">{error}</p>
            ) : null}
            {message ? (
              <p role="status" className="rounded-xl border border-emerald-200 bg-emerald-50 px-3.5 py-3 text-sm text-emerald-800">{message}</p>
            ) : null}
            {pendingConfirmation && mode === "sign_up" ? (
              <div className="rounded-xl border border-zinc-200 bg-zinc-50 p-4">
                <p className="text-sm font-semibold text-zinc-900">
                  Waiting for email confirmation: {pendingConfirmation.email}
                </p>
                <p className="mt-1 text-xs leading-5 text-zinc-600">
                  Already registered? Switch to Sign in and use your original method (Google or password). If this is a new email account, try requesting the confirmation again.
                </p>
                <button
                  type="button"
                  onClick={() => changeMode("sign_in")}
                  className="mt-3 mr-2 rounded-lg bg-emerald-950 px-3.5 py-2.5 text-sm font-semibold text-white"
                >
                  I already have an account — Sign in
                </button>
                <button
                  type="button"
                  onClick={() => void resendConfirmation()}
                  disabled={resendingConfirmation || busy || googleBusy}
                  className="mt-3 rounded-lg border border-emerald-800 px-3.5 py-2.5 text-sm font-semibold text-emerald-950 disabled:cursor-not-allowed disabled:opacity-60"
                >
                  {resendingConfirmation ? "Requesting email…" : "Resend confirmation email"}
                </button>
                <p className="mt-3 text-xs text-zinc-600">
                  Still stuck? <a href={"mailto:" + SUPPORT_EMAIL + "?subject=KSI%20sign-up%20email%20not%20received"} className="font-semibold text-emerald-900 underline">Contact KSI support</a>.
                </p>
              </div>
            ) : null}

            <button
              type="submit"
              disabled={busy || googleBusy}
              className="min-h-12 w-full rounded-xl bg-[#0B3268] px-4 py-3 font-bold text-white transition hover:bg-[#164b8d] disabled:cursor-not-allowed disabled:opacity-60"
            >
              {busy
                ? "Please wait…"
                : mode === "sign_in"
                  ? `Sign in as ${roleConfig.shortLabel}`
                  : `Create ${roleConfig.shortLabel} account`}
            </button>
          </form>
        </div>
      ) : null}

      <p className="mt-4 flex items-start gap-2 text-xs leading-5 text-slate-600"><FiShield aria-hidden="true" className="mt-0.5 shrink-0 text-teal-700" /><span>{learnerOnly ? "Your school controls your learner access." : "Choosing an entry path never grants authority. School owners require KAEC approval; staff access is issued by your school."}</span></p>
    </div>
  );
}

function GoogleMark() {
  return (
    <svg aria-hidden="true" viewBox="0 0 24 24" className="h-5 w-5 rounded-full bg-white p-0.5">
      <path fill="#4285F4" d="M21.6 12.23c0-.71-.06-1.39-.18-2.05H12v3.87h5.38a4.6 4.6 0 0 1-2 3.02v2.51h3.24c1.9-1.75 2.98-4.33 2.98-7.35Z" />
      <path fill="#34A853" d="M12 22c2.7 0 4.97-.9 6.63-2.42l-3.24-2.51c-.9.6-2.05.96-3.39.96-2.61 0-4.82-1.76-5.61-4.13H3.04v2.59A10 10 0 0 0 12 22Z" />
      <path fill="#FBBC05" d="M6.39 13.9A6 6 0 0 1 6.08 12c0-.66.11-1.3.31-1.9V7.51H3.04A10 10 0 0 0 2 12c0 1.61.39 3.13 1.04 4.49l3.35-2.59Z" />
      <path fill="#EA4335" d="M12 5.97c1.47 0 2.79.5 3.83 1.49l2.87-2.87A9.64 9.64 0 0 0 12 2a10 10 0 0 0-8.96 5.51l3.35 2.59C7.18 7.73 9.39 5.97 12 5.97Z" />
    </svg>
  );
}
