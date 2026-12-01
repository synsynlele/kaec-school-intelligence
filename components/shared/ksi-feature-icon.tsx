import { FiActivity, FiArchive, FiBookOpen, FiCalendar, FiCheckCircle, FiClipboard, FiCreditCard, FiDownload, FiFileText, FiFolder, FiGrid, FiHome, FiLayers, FiLink, FiMessageSquare, FiMonitor, FiSettings, FiShield, FiTarget, FiTrendingUp, FiUser, FiUsers } from "react-icons/fi";
import type { IconType } from "react-icons";

const icons = {
  home: [FiHome, "blue"],
  school: [FiGrid, "blue"],
  lesson: [FiBookOpen, "teal"],
  assessment: [FiClipboard, "violet"],
  cbt: [FiMonitor, "violet"],
  score: [FiGrid, "blue"],
  report: [FiFileText, "blue"],
  diagnosis: [FiActivity, "amber"],
  intervention: [FiTarget, "teal"],
  leadership: [FiTrendingUp, "teal"],
  resources: [FiLayers, "indigo"],
  saved: [FiFolder, "amber"],
  setup: [FiSettings, "slate"],
  learner: [FiUser, "blue"],
  family: [FiUsers, "teal"],
  staff: [FiUsers, "indigo"],
  timetable: [FiCalendar, "indigo"],
  fees: [FiCreditCard, "teal"],
  attendance: [FiCheckCircle, "green"],
  messages: [FiMessageSquare, "blue"],
  security: [FiShield, "slate"],
  connection: [FiLink, "indigo"],
  archive: [FiArchive, "slate"],
  download: [FiDownload, "blue"],
} as const satisfies Record<string, readonly [IconType, string]>;

export type KsiFeature = keyof typeof icons;

const routeFeatures: Record<string, KsiFeature> = {
  "/dashboard": "home",
  "/hqls/exports": "download",
  "/hqls": "lesson",
  "/assessment/cbt": "cbt",
  "/assessment/class-results": "report",
  "/assessment/score-sheet": "score",
  "/assessment": "assessment",
  "/diagnosis": "diagnosis",
  "/interventions": "intervention",
  "/leadership": "leadership",
  "/teacher/resources": "resources",
  "/resources": "resources",
  "/curriculum": "resources",
  "/saved-work": "saved",
  "/setup/learner-access": "learner",
  "/setup/student-access": "learner",
  "/setup/staff-access": "staff",
  "/setup/family-access": "family",
  "/setup/teaching-map": "score",
  "/setup/curriculum": "resources",
  "/setup": "setup",
  "/admin/schools": "school",
  "/integrations": "connection",
  "/privacy": "security",
  "/delete-account": "security",
  "/parent": "family",
  "/learner-sign-in": "learner",
  "/learning": "learner",
  "#published-results": "report",
  "#school-fees": "fees",
  "#attendance": "attendance",
  "#school-messages": "messages",
  "#improvement-plan": "intervention",
  "#assessments": "cbt",
  "#class-work": "assessment",
  "#my-timetable": "timetable",
};

export function ksiFeatureForRoute(href: string): KsiFeature {
  const path = href.split("?")[0];
  if (routeFeatures[path]) return routeFeatures[path];
  return Object.entries(routeFeatures).sort(([a],[b]) => b.length-a.length).find(([prefix]) => path.startsWith(prefix + "/"))?.[1] ?? "school";
}

/** Decorative and non-interactive. Labels and existing controls remain the source of meaning. */
export function KsiFeatureIcon({ feature, href, size = "md", inverse = false }: {
  feature?: KsiFeature;
  href?: string;
  size?: "sm" | "md" | "lg";
  inverse?: boolean;
}) {
  const key = feature ?? ksiFeatureForRoute(href ?? "");
  const [Icon, tone] = icons[key];
  return <span aria-hidden="true" data-ksi-feature={key} className={`ksi-feature-icon ksi-feature-icon--${size} ksi-feature-icon--${tone}${inverse ? " ksi-feature-icon--inverse" : ""}`}><Icon focusable="false" /></span>;
}

/** Preserve the familiar, expressive pictograms users recognise from KSI's original entry screen. */
export function KsiRoleIcon({ role }: { role: "owner" | "teacher" | "learner" | "parent" }) {
  const pictograms = { owner: "🏫", teacher: "🧑🏾‍🏫", learner: "🧑🏾‍🎓", parent: "👪" } as const;
  return <span aria-hidden="true" data-ksi-role-icon={role} className={`ksi-role-icon ksi-role-icon--${role}`}>{pictograms[role]}</span>;
}
