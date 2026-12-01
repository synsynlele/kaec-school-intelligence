import Link from "next/link";

import { KsiBrand } from "@/components/branding/ksi-brand";
import { SavedWorkClient } from "@/components/saved-work/saved-work-client";

export default function SavedWorkPage() {
  return (
    <div className="ksi-saved-work-shell min-h-screen bg-stone-50">
      <div className="border-b border-emerald-900/10 bg-white">
        <div className="mx-auto flex ksi-workspace-width flex-col gap-3 px-5 py-4 sm:px-8 md:flex-row md:items-center md:justify-between">
          <KsiBrand compact />
          <nav className="flex flex-wrap gap-2 text-sm font-semibold">
            <Link
              href="/dashboard"
              className="rounded-xl border border-zinc-200 px-3 py-2 text-zinc-700 transition hover:bg-stone-50"
            >
              Dashboard
            </Link>
            <Link
              href="/hqls"
              className="rounded-xl border border-zinc-200 px-3 py-2 text-zinc-700 transition hover:bg-stone-50"
            >
              HQLS Lessons
            </Link>
            <Link
              href="/hqls/exports"
              className="rounded-xl border border-emerald-800 px-3 py-2 text-emerald-900 transition hover:bg-emerald-50"
            >
              Download Lesson PDFs
            </Link>
            <Link
              href="/assessment"
              className="rounded-xl border border-zinc-200 px-3 py-2 text-zinc-700 transition hover:bg-stone-50"
            >
              Assessments
            </Link>
          </nav>
        </div>
      </div>
      <SavedWorkClient />
    </div>
  );
}
