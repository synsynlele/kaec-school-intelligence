"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { FiBookOpen, FiClipboard, FiDownload, FiLogOut, FiCreditCard } from "react-icons/fi";

import { KsiBrand } from "@/components/branding/ksi-brand";
import { getBrowserSupabaseClient } from "@/lib/supabase/client";

type PortalIdentity = { schoolName: string; learnerNames: string[] };

export function LearningPortalHeader({ viewer, onSignOut }: {
  viewer: "parent" | "learner";
  onSignOut: () => Promise<void>;
}) {
  const parent = viewer === "parent";
  const [identity, setIdentity] = useState<PortalIdentity | null>(null);

  useEffect(() => {
    const controller = new AbortController();
    async function loadIdentity() {
      const { data, error } = await getBrowserSupabaseClient()
        .rpc("get_my_learning_portal_identity", { viewer })
        .abortSignal(controller.signal);
      if (controller.signal.aborted || error || !data || typeof data !== "object" || Array.isArray(data)) return;
      if (typeof data.schoolName !== "string" || !Array.isArray(data.learnerNames)) return;
      setIdentity({
        schoolName: data.schoolName,
        learnerNames: data.learnerNames.filter((name): name is string => typeof name === "string" && name.trim().length > 0),
      });
    }
    void loadIdentity();
    return () => controller.abort();
  }, [viewer]);
  return (
    <header className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <Link href="/" className="min-w-0"><KsiBrand compact /></Link>
        <button type="button" onClick={() => void onSignOut()}
          className="inline-flex min-h-11 items-center gap-2 rounded-xl border border-slate-200 bg-white px-4 text-sm font-semibold text-slate-800 hover:bg-slate-100">
          <FiLogOut aria-hidden="true" /> Sign out
        </button>
      </div>
      <div className={`relative isolate overflow-hidden rounded-3xl px-6 py-8 text-white shadow-lg shadow-slate-900/10 sm:px-9 sm:py-10 ${parent ? "bg-gradient-to-br from-slate-950 to-teal-900" : "bg-gradient-to-br from-indigo-950 to-indigo-700"}`}>
        <div aria-hidden="true" className="pointer-events-none absolute -right-20 -top-32 -z-10 h-80 w-80 rounded-full border border-white/20 bg-white/10 ring-[28px] ring-white/5" />
        <p className="text-sm font-semibold text-white/85">{parent ? "Family dashboard" : "My learning"}</p>
        {identity?.schoolName && (
          <p className="mt-1 text-base font-semibold [overflow-wrap:anywhere] sm:text-lg">{identity.schoolName}</p>
        )}
        <h1 className="mt-3 space-y-1 text-3xl font-bold tracking-tight [overflow-wrap:anywhere] sm:text-4xl">
          {identity?.learnerNames.length
            ? identity.learnerNames.map((name, index) => <span key={index} className="block">{name}</span>)
            : parent ? "School reports" : "Learning dashboard"}
        </h1>
        <nav aria-label={parent ? "Family dashboard shortcuts" : "Learning dashboard shortcuts"} className="mt-5 flex flex-wrap gap-2">
          {!parent && <a href="#assessments" className="inline-flex min-h-11 items-center gap-2 rounded-xl bg-white px-4 text-sm font-semibold text-indigo-950">
            <FiBookOpen aria-hidden="true" /> Assessments
          </a>}
          {!parent && <a href="#class-work" className="inline-flex min-h-11 items-center gap-2 rounded-xl border border-white/40 px-4 text-sm font-semibold text-white hover:bg-white/15">
            <FiClipboard aria-hidden="true" /> Assignments and projects
          </a>}
          <a href="#published-results" className="inline-flex min-h-11 items-center gap-2 rounded-xl border border-white/40 px-4 text-sm font-semibold text-white hover:bg-white/15">
            <FiDownload aria-hidden="true" /> {parent ? "School reports" : "Published results"}
          </a>
          {parent && <a href="#school-fees" className="inline-flex min-h-11 items-center gap-2 rounded-xl border border-white/40 px-4 text-sm font-semibold text-white hover:bg-white/15">
            <FiCreditCard aria-hidden="true" className="shrink-0" /> Fee Receipt
          </a>}
        </nav>
      </div>
    </header>
  );
}
