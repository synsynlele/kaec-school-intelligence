import { KsiFeatureIcon } from "@/components/shared/ksi-feature-icon";
import Link from "next/link";
import { Suspense } from "react";
import { redirect } from "next/navigation";

import { KsiBrand } from "@/components/branding/ksi-brand";
import { HqlsClient } from "@/components/hqls/hqls-client";
import { SchemePrefillBridge } from "@/components/hqls/scheme-prefill-bridge";
import { ArtifactResultRedirect } from "@/components/workflow/artifact-result-redirect";

export default async function HqlsPage({ searchParams }: { searchParams: Promise<{ lesson?: string; edit?: string }> }) {
  const { lesson, edit } = await searchParams;
  if (lesson && edit === "1") redirect(`/hqls/edit?lesson=${encodeURIComponent(lesson)}`);
  return (
    <>
      <Suspense fallback={null}>
        <ArtifactResultRedirect queryKey="lesson" resultPath="/hqls/result" />
      </Suspense>
      <SchemePrefillBridge />
      <div className="border-b border-zinc-200 bg-white">
        <div className="mx-auto flex ksi-workspace-width flex-col gap-3 px-5 py-3 sm:px-8 md:flex-row md:items-center md:justify-between">
          <KsiBrand compact />
          <div className="flex flex-wrap gap-2">
            <Link href="/teacher/resources" className="inline-flex w-fit items-center justify-center gap-2 rounded-xl border border-emerald-800 px-4 py-2 text-sm font-semibold text-emerald-900 transition hover:bg-emerald-50"><KsiFeatureIcon feature="resources" size="sm" /> Academic Resources</Link>
            <Link href="/saved-work" className="inline-flex w-fit items-center justify-center gap-2 rounded-xl border border-zinc-300 px-4 py-2 text-sm font-semibold text-zinc-800 transition hover:bg-stone-50"><KsiFeatureIcon feature="saved" size="sm" /> Manage Saved Work</Link>
            <Link href="/hqls/exports" className="inline-flex w-fit items-center justify-center gap-2 rounded-xl border border-zinc-300 px-4 py-2 text-sm font-semibold text-zinc-800 transition hover:bg-stone-50"><KsiFeatureIcon feature="download" size="sm" /> Lesson PDFs</Link>
          </div>
        </div>
      </div>
      <HqlsClient />
    </>
  );
}
