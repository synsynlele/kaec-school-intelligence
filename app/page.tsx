import type { Metadata } from "next";
import Link from "next/link";
import { FiActivity, FiArrowRight, FiBookOpen, FiCheckCircle, FiClipboard, FiFileText, FiGrid, FiLayers, FiLink, FiShield, FiTarget, FiTrendingUp, FiUser, FiUsers } from "react-icons/fi";

import { KsiRoleIcon } from "@/components/shared/ksi-feature-icon";
import { KsiAppearance } from "@/components/appearance/ksi-appearance";
import { KsiBrand } from "@/components/branding/ksi-brand";
import { LandingDistributionButton } from "@/components/pwa/landing-distribution-button";

export const metadata: Metadata = {
  title: "KSI | Teaching, Learning & School Intelligence",
  description: "Connect AI-assisted lesson planning, assessments, CBT, score sheets, school reports, learning interventions and parent and learner portals in one academic platform.",
  alternates: { canonical: "/" },
  openGraph: {
    title: "KSI — From teaching to measurable learning",
    description: "One connected academic intelligence and learning management platform for schools, teachers, learners and families.",
    url: "/",
    type: "website",
  },
};

const engines = [
  { icon: FiBookOpen, title: "HQLS Lesson Intelligence", label: "Plan & teach", description: "Create complete, curriculum-aligned six-stage lessons that build curiosity, reasoning, understanding and real-world capability. Adapt, edit, save and download teacher-ready notes.", items: ["Structured lesson generation", "Full teaching notes and activities", "Reflection and real-life application"] },
  { icon: FiClipboard, title: "Assessment Intelligence", label: "Assess & understand", description: "Build assignments, tests, examinations and projects from lesson objectives, with objective, subjective, critical-thinking and project components.", items: ["AI-assisted question creation", "Editable questions and marking guides", "Printable assessments and CBT"] },
  { icon: FiActivity, title: "Learner Diagnosis & Intervention", label: "Improve", description: "Turn learning evidence into educational diagnoses, targeted improvement plans and follow-up actions. Keep teachers and families focused on the next steps.", items: ["Strengths and learning gaps", "School and parent action plans", "Human-reviewed progress support"] },
] as const;

const modules = [
  { icon: FiClipboard, title: "Computer-Based Testing (CBT)", description: "Schedule assessments, manage attempts and deadlines, automatically mark objective responses and provide permitted learner feedback." },
  { icon: FiGrid, title: "Score sheets & broadsheets", description: "Combine automatic CBT marks with teacher-entered written, critical-thinking and project marks. Review class-wide results in one place." },
  { icon: FiFileText, title: "School reports", description: "Create midterm and term reports, apply school grading policies and publish results through authorised leadership review." },
  { icon: FiBookOpen, title: "Curriculum & classwork", description: "Work from academic schemes and resources, publish assignments and projects, and connect teaching to curriculum coverage." },
  { icon: FiTrendingUp, title: "Leadership intelligence", description: "Review teaching delivery, curriculum coverage, mastery evidence and intervention progress to identify where support is needed." },
  { icon: FiLayers, title: "Timetables & school setup", description: "Organise classes, subjects, staff and learner access, and share published lesson and assessment timetables with learners." },
  { icon: FiUsers, title: "Family & learner portals", description: "Give learners their classwork, assessments, results and improvement plans. Give parents approved school reports and updates." },
  { icon: FiLink, title: "Connected school operations", description: "Schools paired with KHP-OS can share supported records and make attendance summaries, fee balances and receipts available to families." },
] as const;

const audiences = [
  { role: "owner", title: "School owners & leaders", description: "Build a consistent academic system, oversee results and identify learning priorities across your school.", href: "/sign-in", action: "Request school access" },
  { role: "teacher", title: "Teachers & staff", description: "Plan lessons, create assessments, mark work and turn evidence into practical classroom decisions.", href: "/sign-in", action: "Teacher & staff sign-in" },
  { role: "learner", title: "Learners", description: "Take assigned CBTs, access classwork, view timetables, feedback and published results.", href: "/learner-sign-in", action: "Learner portal" },
  { role: "parent", title: "Parents & guardians", description: "Understand your child's progress, school reports and improvement plans in your own portal.", href: "/parent", action: "Parent portal" },
] as const;

const workflow = [
  ["01", "Plan", "Curriculum & objectives"],
  ["02", "Teach", "Six-stage HQLS"],
  ["03", "Assess", "CBT & classroom work"],
  ["04", "Understand", "Scores & diagnosis"],
  ["05", "Improve", "Action plans & next lesson"],
] as const;

const stages = ["Awakening", "Exploration", "Micro-Illumination", "First Trial", "Full Illumination", "Integration"];

const primary = "inline-flex min-h-12 items-center justify-center gap-2 rounded-xl bg-[#0B3268] px-5 py-3 text-sm font-semibold text-white transition hover:bg-[#164b8d]";
const secondary = "inline-flex min-h-12 items-center justify-center gap-2 rounded-xl border border-slate-300 bg-white px-5 py-3 text-sm font-semibold text-[#0B3268] transition hover:bg-slate-50";
const eyebrow = "text-xs font-bold uppercase tracking-[0.15em] text-teal-700";
const heading = "mt-3 text-3xl font-bold tracking-tight text-slate-950 sm:text-4xl";

export default function HomePage() {
  return (
    <main className="ksi-landing min-h-screen bg-white text-slate-950">
      <header className="border-b border-slate-200">
        <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-4 px-5 py-4 sm:px-8">
          <Link href="/" aria-label="KSI home"><KsiBrand /></Link>
          <nav aria-label="Main navigation" className="hidden flex-wrap items-center gap-6 text-sm font-semibold text-slate-600 lg:flex">
            <a href="#platform" className="hover:text-[#0B3268]">Platform</a>
            <a href="#hqls" className="hover:text-[#0B3268]">HQLS</a>
            <a href="#portals" className="hover:text-[#0B3268]">Portals</a>
          </nav>
          <div className="flex flex-wrap items-center gap-2">
            <LandingDistributionButton />
            <Link href="/sign-in" className={primary}>Sign in <FiArrowRight aria-hidden="true" /></Link>
          </div>
        </div>
      </header>

      <section className="border-b border-slate-200 bg-slate-50">
        <div className="mx-auto grid max-w-7xl gap-10 px-5 py-12 sm:px-8 sm:py-20 lg:grid-cols-[1.1fr_0.9fr] lg:items-center">
          <div>
            <p className={eyebrow}>Academic intelligence & learning management</p>
            <h1 className="mt-5 text-4xl font-bold leading-[1.08] tracking-[-0.045em] text-[#0B3268] sm:text-5xl lg:text-6xl">From better teaching to deeper learning.</h1>
            <p className="mt-5 max-w-2xl text-base leading-7 text-slate-600 sm:text-lg">KSI connects AI-assisted lesson design, assessments, CBT, result management and learner development in one school intelligence platform. Give teachers the tools to teach better, leaders the evidence to act, and families a clearer view of progress.</p>
            <div className="mt-7 flex flex-wrap gap-3">
              <Link href="/sign-in" className={primary}>Get your school started <FiArrowRight aria-hidden="true" /></Link>
              <a href="#platform" className={secondary}>Explore KSI</a>
            </div>
            <div className="mt-6 flex flex-wrap items-center gap-x-5 gap-y-2 text-sm font-semibold text-slate-700">
              <Link href="/learner-sign-in" className="inline-flex items-center gap-2 text-[#0B3268] hover:underline"><FiUser aria-hidden="true" /> Learner portal</Link>
              <Link href="/parent" className="inline-flex items-center gap-2 text-[#0B3268] hover:underline"><FiUsers aria-hidden="true" /> Parent portal</Link>
            </div>
          </div>
          <div className="min-w-0 rounded-[1.5rem] border border-slate-200 bg-white p-4 shadow-sm sm:p-6">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 pb-4">
              <div><p className="text-xs font-semibold uppercase tracking-wider text-teal-700">The KSI learning cycle</p><h2 className="mt-1 text-xl font-bold text-[#0B3268]">One connected academic system</h2></div>
              <FiLayers aria-hidden="true" className="size-7 text-[#0B3268]" />
            </div>
            <ol className="mt-4 space-y-2">
              {workflow.map(([number, title, description]) => (
                <li key={number} className="flex items-center gap-3 rounded-xl bg-slate-50 p-3">
                  <span className="grid size-10 shrink-0 place-items-center rounded-lg bg-[#0B3268] text-sm font-bold text-white">{number}</span>
                  <div className="min-w-0 flex-1"><p className="font-semibold text-slate-900">{title}</p><p className="text-sm text-slate-600">{description}</p></div>
                  <FiCheckCircle aria-hidden="true" className="shrink-0 text-teal-700" />
                </li>
              ))}
            </ol>
            <p className="mt-4 rounded-xl bg-teal-50 p-3 text-sm font-medium leading-6 text-teal-950">Learning evidence informs the next lesson. The cycle continues as learners grow.</p>
          </div>
        </div>
      </section>

      <section id="platform" aria-labelledby="platform-heading" className="mx-auto max-w-7xl scroll-mt-6 px-5 py-14 sm:px-8 sm:py-20">
        <p className={eyebrow}>The three intelligence engines</p>
        <h2 id="platform-heading" className={heading}>Intelligence at the heart of every lesson.</h2>
        <p className="mt-4 max-w-3xl leading-7 text-slate-600">KSI supports the full academic journey, not just content generation. Start with a curriculum objective, teach with intention, assess understanding and act on evidence.</p>
        <div className="mt-8 grid gap-4 md:grid-cols-3">
          {engines.map(({ icon: Icon, title, label, description, items }) => (
            <article key={title} className="rounded-2xl border border-slate-200 bg-white p-5 sm:p-6">
              <div className="grid size-12 place-items-center rounded-xl bg-slate-100 text-[#0B3268]"><Icon aria-hidden="true" className="size-6" /></div>
              <p className="mt-5 text-xs font-semibold uppercase tracking-wide text-teal-700">{label}</p>
              <h3 className="mt-2 text-xl font-bold tracking-tight">{title}</h3>
              <p className="mt-3 text-sm leading-6 text-slate-600">{description}</p>
              <ul className="mt-5 space-y-2 border-t border-slate-200 pt-4 text-sm text-slate-700">
                {items.map(item => <li key={item} className="flex items-start gap-2"><FiCheckCircle aria-hidden="true" className="mt-0.5 shrink-0 text-teal-700" />{item}</li>)}
              </ul>
            </article>
          ))}
        </div>
      </section>

      <section id="hqls" aria-labelledby="hqls-heading" className="scroll-mt-6 bg-[#0B3268] text-white">
        <div className="mx-auto grid max-w-7xl gap-8 px-5 py-12 sm:px-8 sm:py-16 lg:grid-cols-2 lg:items-center">
          <div>
            <p className="text-xs font-bold uppercase tracking-[0.15em] text-teal-200">Our distinctive teaching method</p>
            <h2 id="hqls-heading" className="mt-3 text-3xl font-bold tracking-tight sm:text-4xl">HQLS: Curiosity to Capability.</h2>
            <p className="mt-4 max-w-xl leading-7 text-blue-100">Learners encounter a meaningful problem, explore ideas and make a first attempt before the teacher reveals and teaches the concept. Integration checks understanding, encourages reflection and connects learning to life.</p>
            <p className="mt-4 leading-7 text-blue-100">Six stages. Complete teaching notes. A structured approach that makes learner thinking visible without replacing the teacher.</p>
          </div>
          <ol className="grid gap-2 sm:grid-cols-2">
            {stages.map((stage, index) => <li key={stage} className="flex items-center gap-3 rounded-xl border border-white/20 bg-white/10 p-4"><span className="shrink-0 text-lg font-bold text-teal-200">0{index + 1}</span><span className="font-semibold">{stage}</span></li>)}
          </ol>
        </div>
      </section>

      <section id="learning-management" aria-labelledby="lms-heading" className="mx-auto max-w-7xl scroll-mt-6 px-5 py-14 sm:px-8 sm:py-20">
        <p className={eyebrow}>Beyond lesson generation</p>
        <h2 id="lms-heading" className={heading}>A learning management system built around school life.</h2>
        <p className="mt-4 max-w-3xl leading-7 text-slate-600">Manage the academic process from preparation and classroom work to marks, reports, improvement and communication.</p>
        <div className="mt-8 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {modules.map(({ icon: Icon, title, description }) => <article key={title} className="rounded-2xl border border-slate-200 bg-slate-50 p-5"><Icon aria-hidden="true" className="size-6 text-[#0B3268]" /><h3 className="mt-4 font-bold text-slate-950">{title}</h3><p className="mt-2 text-sm leading-6 text-slate-600">{description}</p></article>)}
        </div>
      </section>

      <section id="portals" aria-labelledby="portals-heading" className="scroll-mt-6 border-y border-slate-200 bg-slate-50">
        <div className="mx-auto max-w-7xl px-5 py-14 sm:px-8 sm:py-20">
          <p className={eyebrow}>Four connected experiences</p>
          <h2 id="portals-heading" className={heading}>Everyone has a place in the learning journey.</h2>
          <p className="mt-4 max-w-3xl leading-7 text-slate-600">Choose the workspace or portal that fits your role. School-issued access and leadership permissions keep each experience relevant.</p>
          <div className="mt-8 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            {audiences.map(({ role, title, description, href, action }) => <article key={title} className="flex min-w-0 flex-col rounded-2xl border border-slate-200 bg-white p-5"><KsiRoleIcon role={role} /><h3 className="mt-4 text-lg font-bold">{title}</h3><p className="mt-2 flex-1 text-sm leading-6 text-slate-600">{description}</p><Link href={href} className="mt-5 inline-flex min-h-11 items-center gap-2 rounded-lg border border-slate-200 px-3 py-2 text-sm font-semibold text-[#0B3268] hover:bg-slate-50">{action}<FiArrowRight aria-hidden="true" className="shrink-0" /></Link></article>)}
          </div>
        </div>
      </section>

      <section aria-labelledby="trust-heading" className="mx-auto grid max-w-7xl gap-6 px-5 py-12 sm:px-8 sm:py-16 lg:grid-cols-3">
        <div><p className={eyebrow}>Designed for schools</p><h2 id="trust-heading" className="mt-3 text-2xl font-bold tracking-tight">Technology with human responsibility.</h2></div>
        <article className="rounded-2xl border border-slate-200 p-5"><FiShield aria-hidden="true" className="size-6 text-teal-700" /><h3 className="mt-3 font-bold">Role-based access</h3><p className="mt-2 text-sm leading-6 text-slate-600">School data and family records are scoped to authorised accounts. Schools control access and official publication.</p></article>
        <article className="rounded-2xl border border-slate-200 p-5"><FiTarget aria-hidden="true" className="size-6 text-teal-700" /><h3 className="mt-3 font-bold">Human-reviewed decisions</h3><p className="mt-2 text-sm leading-6 text-slate-600">AI assists teachers with preparation and educational insights. Teachers review content; authorised school leaders approve official results.</p></article>
      </section>

      <section className="bg-slate-50 px-5 py-10 sm:px-8">
        <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-5 rounded-3xl bg-[#0B3268] p-6 text-white sm:p-10">
          <div className="max-w-2xl"><h2 className="text-2xl font-bold tracking-tight sm:text-3xl">Build a stronger learning system for your school.</h2><p className="mt-3 leading-7 text-blue-100">Create a school owner account and request school access, or sign in with your existing school account.</p></div>
          <Link href="/sign-in" className="inline-flex min-h-12 items-center gap-2 rounded-xl bg-white px-5 py-3 text-sm font-bold text-[#0B3268] hover:bg-blue-50">Get started <FiArrowRight aria-hidden="true" /></Link>
        </div>
      </section>

      <footer className="mx-auto max-w-7xl px-5 py-8 sm:px-8">
        <div className="flex flex-wrap items-center justify-between gap-5 border-b border-slate-200 pb-6"><KsiBrand compact /><nav aria-label="Footer navigation" className="flex flex-wrap gap-x-5 gap-y-2 text-sm font-semibold text-slate-600"><Link href="/sign-in">School & staff sign-in</Link><Link href="/learner-sign-in">Learner portal</Link><Link href="/parent">Parent portal</Link><Link href="/privacy" className="underline">Privacy Policy</Link><Link href="/delete-account" className="underline">Account deletion</Link></nav></div>
        <div className="mt-5 flex flex-wrap items-center justify-between gap-3 text-sm text-slate-600"><p>KAEC School Intelligence · by KAEC-NG Ltd</p><div className="ksi-appearance-public"><KsiAppearance /></div></div>
      </footer>
    </main>
  );
}
