"use client";

import { useEffect, useState } from "react";
import { KsiFeatureIcon } from "@/components/shared/ksi-feature-icon";
import Link from "next/link";
import Image from "next/image";
import { FiLogOut } from "react-icons/fi";

import { KsiAppearanceAccountSettings } from "@/components/appearance/ksi-appearance";
import { KsiBrand } from "@/components/branding/ksi-brand";
import { getBrowserSupabaseClient } from "@/lib/supabase/client";

export type PortalIdentity = { schoolName: string; schoolLogoUrl: string | null; learnerNames: string[] };

function schoolLogoSource(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const source = value.trim();
  // Academic Setup normalizes uploaded logos to JPEG data URLs. Accept only
  // bounded raster image data, not external tracking URLs or active content.
  return source.length <= 900_000 && /^data:image\/(?:jpeg|png|webp);base64,[A-Za-z0-9+/]+={0,2}$/.test(source) ? source : null;
}

export function parsePortalIdentity(data: unknown): PortalIdentity | null {
  if (!data || typeof data !== "object" || Array.isArray(data)) return null;
  const identity = data as Record<string, unknown>;
  if (typeof identity.schoolName !== "string" || !Array.isArray(identity.learnerNames)) return null;
  return {
    schoolName: identity.schoolName,
    schoolLogoUrl: schoolLogoSource(identity.schoolLogoUrl),
    learnerNames: identity.learnerNames.filter((name): name is string => typeof name === "string" && name.trim().length > 0),
  };
}

function PortalSchoolLogo({ identity }: { identity: PortalIdentity | null }) {
  const source = identity?.schoolLogoUrl ?? null;
  const [failedSource, setFailedSource] = useState<string | null>(null);
  const assigned = source !== null && failedSource !== source;
  return (
    <div className="ksi-portal-school-logo">
      <Image key={assigned ? source : "fallback"} src={assigned ? source : "/ksi-mark.svg"} alt={assigned ? `${identity?.schoolName ?? "School"} logo` : "KSI fallback mark"} width={80} height={80} unoptimized onError={() => { if (source) setFailedSource(source); }} className="size-full object-contain" />
    </div>
  );
}

const parentLinks = [
  { href: "#published-results", label: "School reports" },
  { href: "#school-fees", label: "Fee Receipt" },
  { href: "#attendance", label: "Attendance" },
  { href: "#improvement-plan", label: "Improvement plan" },
  { href: "#school-messages", label: "School updates" },
];
const learnerLinks = [
  { href: "#assessments", label: "Assessments" },
  { href: "#class-work", label: "Assignments & projects" },
  { href: "#my-timetable", label: "Timetable" },
  { href: "#published-results", label: "Published results" },
  { href: "#improvement-plan", label: "Improvement plan" },
];

export function LearningPortalHeader({ viewer, onSignOut, verifiedIdentity }: {
  viewer: "parent" | "learner";
  onSignOut: () => Promise<void>;
  verifiedIdentity?: PortalIdentity | null;
}) {
  const parent = viewer === "parent";
  const [loadedIdentity, setLoadedIdentity] = useState<PortalIdentity | null>(null);
  const identity = verifiedIdentity === undefined ? loadedIdentity : verifiedIdentity;

  useEffect(() => {
    if (verifiedIdentity !== undefined) return;
    const controller = new AbortController();
    async function loadIdentity() {
      const { data, error } = await getBrowserSupabaseClient()
        .rpc("get_my_learning_portal_identity", { viewer })
        .abortSignal(controller.signal);
      if (controller.signal.aborted || error) return;
      setLoadedIdentity(parsePortalIdentity(data));
    }
    void loadIdentity();
    return () => controller.abort();
  }, [viewer, verifiedIdentity]);

  return (
    <header className="ksi-portal-header space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <Link href="/" className="min-w-0"><KsiBrand compact /></Link>
        <button type="button" onClick={() => void onSignOut()}
          className="inline-flex min-h-11 items-center gap-2 rounded-xl border border-slate-300 bg-white px-4 text-sm font-semibold text-slate-800 hover:bg-slate-100">
          <FiLogOut aria-hidden="true" /> Sign out
        </button>
      </div>
      <div className="ksi-portal-hero">
        <div className="flex flex-wrap items-start gap-4">
          <PortalSchoolLogo identity={identity} />
          <div className="min-w-0 flex-1">
            <p className="text-sm font-semibold text-[#0B3268]">{parent ? "Family dashboard" : "My learning"}</p>
            {identity?.schoolName && <p className="mt-1 break-words text-sm font-medium text-slate-600 sm:text-base">{identity.schoolName}</p>}
            <h1 className="mt-2 space-y-1 break-words text-2xl font-semibold tracking-tight text-slate-950 sm:text-3xl">
              {identity?.learnerNames.length
                ? identity.learnerNames.map((name, index) => <span key={index} className="block">{name}</span>)
                : parent ? "Family dashboard" : "Learning dashboard"}
            </h1>
          </div>
        </div>
        <nav aria-label={parent ? "Family dashboard shortcuts" : "Learning dashboard shortcuts"} className="ksi-portal-shortcuts mt-5">
          {(parent ? parentLinks : learnerLinks).map(({href,label}) => (
            <a className="ksi-portal-shortcut" key={href} href={href}><KsiFeatureIcon href={href} size="sm" /><span>{label}</span></a>
          ))}
        </nav>
        <KsiAppearanceAccountSettings />
      </div>
    </header>
  );
}
