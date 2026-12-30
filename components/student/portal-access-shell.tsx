import Link from "next/link";
import type { ReactNode } from "react";
import { KsiRoleIcon } from "@/components/shared/ksi-feature-icon";
import { KsiAppearance } from "@/components/appearance/ksi-appearance";
import { KsiBrand } from "@/components/branding/ksi-brand";

export function PortalAccessShell({ viewer, children }: { viewer: "parent" | "learner"; children: ReactNode }) {
  const parent = viewer === "parent";
  return (
    <main className="ksi-portal-auth">
      <div className="mx-auto flex max-w-[88rem] flex-wrap items-center justify-between gap-4">
        <Link href="/" className="min-w-0"><KsiBrand compact /></Link>
        <Link href="/sign-in" className="min-h-11 inline-flex items-center text-sm font-semibold text-[#0B3268]">Back to KSI sign-in</Link>
      </div>
      <div className="ksi-auth-grid py-6">
        <section className="ksi-auth-intro">
          <KsiRoleIcon role={viewer} />
          <p className="mt-4 text-sm font-semibold text-sky-100">{parent ? "KSI Family portal" : "KSI Learner portal"}</p>
          <h2 className="mt-5 text-3xl font-semibold leading-tight tracking-tight xl:text-5xl">{parent ? "Stay connected to your child's learning." : "Your learning, all in one place."}</h2>
          <p className="mt-5 max-w-md text-base leading-7 text-slate-100">{parent ? "Access published reports, attendance, school fees and school updates through your secure school-issued account." : "Find your timetable, assessments, assignments, projects and published results in your school workspace."}</p>
          <p className="mt-8 border-t border-white/25 pt-5 text-sm text-sky-100">KAEC School Intelligence</p>
        </section>
        <div className="ksi-auth-content">{children}<footer className="ksi-appearance-public mt-4 flex justify-end"><KsiAppearance /></footer></div>
      </div>
    </main>
  );
}

export function PortalLoading({ viewer }: { viewer: "parent" | "learner" }) {
  return (
    <main className="ksi-portal" aria-busy="true">
      <div className="ksi-portal-inner">
        <KsiBrand compact />
        <section className="ksi-portal-status ksi-surface">
          <div role="status">
            <span aria-hidden="true" className="mx-auto mb-4 block size-8 animate-spin rounded-full border-2 border-slate-200 border-t-[#0B3268]" />
            <p className="font-semibold text-slate-900">Opening your {viewer === "parent" ? "family" : "learning"} dashboard…</p>
            <p className="mt-1 text-sm text-slate-600">Checking your school access.</p>
          </div>
        </section>
      </div>
    </main>
  );
}
