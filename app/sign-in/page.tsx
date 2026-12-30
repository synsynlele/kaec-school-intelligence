import Link from "next/link";
import { FiArrowLeft, FiBookOpen, FiClipboard, FiShield, FiTrendingUp, FiUsers } from "react-icons/fi";

import { KsiAppearance } from "@/components/appearance/ksi-appearance";
import { AuthForm } from "@/components/auth/auth-form";
import { KsiBrand } from "@/components/branding/ksi-brand";

type SignInPageProps = {
  searchParams: Promise<{ notice?: string | string[] }>;
};

const benefits = [
  { icon: FiBookOpen, title: "Teach with purpose", detail: "HQLS lessons and curriculum resources" },
  { icon: FiClipboard, title: "Assess with confidence", detail: "CBT, score sheets and school reports" },
  { icon: FiTrendingUp, title: "Act on evidence", detail: "Diagnosis, interventions and leadership insight" },
  { icon: FiUsers, title: "Stay connected", detail: "Learner and parent portals" },
] as const;

export default async function SignInPage({ searchParams }: SignInPageProps) {
  const params = await searchParams;
  const notice = Array.isArray(params.notice) ? params.notice[0] : params.notice;
  const showStudentRetiredNotice = notice === "student-surface-retired";

  return (
    <main className="ksi-sign-in min-h-screen bg-slate-50 text-slate-950">
      <div className="mx-auto flex min-h-screen max-w-7xl flex-col px-4 py-4 sm:px-8 sm:py-6">
        <header className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 border-b border-slate-200 pb-4">
          <Link href="/" aria-label="KSI home" className="min-w-0"><KsiBrand compact /></Link>
          <Link href="/" className="inline-flex min-h-11 items-center gap-2 text-sm font-semibold text-[#0B3268] hover:underline"><FiArrowLeft aria-hidden="true" /> Back to KSI</Link>
        </header>
        <div className="grid flex-1 items-center gap-8 py-5 sm:py-8 lg:grid-cols-[minmax(0,0.92fr)_minmax(0,1fr)] lg:gap-12 lg:py-12">
          <div className="ksi-sign-in-entry min-w-0 lg:order-2">
            {showStudentRetiredNotice ? (
              <div className="mx-auto mb-4 w-full max-w-xl rounded-xl border border-blue-200 bg-blue-50 p-4 text-sm leading-6 text-blue-950">
                The previous student workspace has been replaced by KSI Learning. <Link href="/learner-sign-in" className="font-semibold underline">Open the learner portal</Link> with your school-issued login.
              </div>
            ) : null}
            <AuthForm />
          </div>
          <section className="ksi-sign-in-intro hidden rounded-3xl bg-[#0B3268] p-8 text-white lg:order-1 lg:block xl:p-10" aria-labelledby="signin-intro-heading">
            <p className="text-xs font-semibold uppercase tracking-wider text-teal-200">KSI for teaching & school leadership</p>
            <h2 id="signin-intro-heading" className="mt-4 text-4xl font-bold leading-tight tracking-tight xl:text-5xl">One connected school. A clearer path to learning.</h2>
            <p className="mt-4 text-base leading-7 text-blue-100">Academic intelligence and learning management for schools, teachers, learners and families.</p>
            <div className="mt-7 space-y-3">
              {benefits.map(({icon: Icon, title, detail}) => (
                <div key={title} className="flex items-center gap-3 rounded-xl border border-white/15 bg-white/10 p-3">
                  <Icon className="size-6 shrink-0 text-teal-200" aria-hidden="true" />
                  <div><p className="font-semibold">{title}</p><p className="mt-0.5 text-sm leading-5 text-blue-100">{detail}</p></div>
                </div>
              ))}
            </div>
            <p className="mt-6 flex items-start gap-2 border-t border-white/20 pt-4 text-sm leading-6 text-blue-100"><FiShield className="mt-1 shrink-0" aria-hidden="true" /> School Owner access is approved by KAEC; Teacher / Staff access uses a school-issued Staff Access Code. Your role is verified by your school.</p>
          </section>
        </div>
        <footer className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-200 py-4 text-xs text-slate-600">
          <span>KAEC School Intelligence · by KAEC-NG</span>
          <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
            <div className="ksi-appearance-public"><KsiAppearance /></div>
            <Link href="/privacy" className="underline">Privacy Policy</Link>
            <Link href="/delete-account" className="underline">Request account deletion</Link>
          </div>
        </footer>
      </div>
    </main>
  );
}
