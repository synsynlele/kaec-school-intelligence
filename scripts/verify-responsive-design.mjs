import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
const read=path=>readFileSync(new URL("../"+path,import.meta.url),"utf8");
const css=read("app/design-system.css");
const parent=read("components/student/parent-portal.tsx");
const learner=read("components/student/learning-cbt-client.tsx");
const header=read("components/student/learning-portal-header.tsx");
const shell=read("components/student/portal-access-shell.tsx");
const nav=read("components/navigation/ksi-app-nav.tsx");
const parentTargets=[
 ["published-results","components/student/learning-published-results.tsx"],
 ["school-fees","components/student/parent-fee-summary.tsx"],
 ["attendance","components/student/parent-attendance-notices.tsx"],
 ["school-messages","components/student/parent-messages.tsx"],
 ["improvement-plan","components/student/learning-improvement-plan.tsx"]
];
const learnerTargets=[
 ["assessments","components/student/learning-cbt-client.tsx"],
 ["class-work","components/student/learning-class-work.tsx"],
 ["my-timetable","components/student/learning-timetable.tsx"],
 ["published-results","components/student/learning-published-results.tsx"],
 ["improvement-plan","components/student/learning-improvement-plan.tsx"]
];
for(const [id,path] of [...parentTargets,...learnerTargets]){
 assert(header.includes('href: "#'+id+'"'),"Missing shortcut "+id);
 assert(read(path).includes('id="'+id+'"'),"Missing shortcut destination "+id);
}
assert(parent.indexOf("if (checkingSession)")<parent.indexOf("if (active) return"));
assert.match(parent,/checkingSession, setCheckingSession\] = useState\(true\)/);
assert.match(parent,/finally \{\s*if \(!cancelled\) setCheckingSession\(false\)/);
assert.match(parent,/get_my_learning_parent_status/);
assert.match(parent,/status\.data === "active" && !status\.error/);
for(const source of [parent,learner]){
 assert(source.includes('className="ksi-portal"'));
 assert(source.includes("ksi-portal-grid"));
 assert(!source.includes("max-w-5xl"));
}
assert(shell.includes('className="ksi-portal-auth"'));
assert(shell.includes('aria-busy="true"'));
assert(nav.includes('"/learner-sign-in"'));
assert(nav.includes('"/learning"'));
assert(nav.includes("items.length && !hiddenRoute"));
assert(css.includes("width: 100%;"));
assert(css.includes("grid-template-columns: minmax(0, 1fr)"));
assert(css.includes("@media (min-width: 1024px)"));
assert(css.includes("minmax(0, 1.4fr) minmax(0, 1fr)"));
assert(css.includes("prefers-reduced-motion"));
assert(css.includes(":focus-visible"));
assert(css.includes("@media print"));
assert(!read("components/student/parent-messages.tsx").includes("return null"));
assert(read("app/layout.tsx").includes('./design-system.css'));
for(const path of [
 "components/dashboard/school-dashboard-client.tsx",
 "components/hqls/hqls-client.tsx",
 "components/assessment/world-class-assessment-client.tsx",
 "components/diagnosis/diagnosis-builder-client.tsx",
 "components/leadership/leadership-home-client.tsx",
 "components/interventions/intervention-workspace-client.tsx",
 "components/saved-work/saved-work-client.tsx",
 "components/resources/academic-resources-client.tsx",
 "components/workspace/academic-setup-client.tsx",
 "components/workspace/student-access-manager.tsx",
 "components/workspace/staff-access-manager.tsx",
 "components/assessment/subject-gradebook.tsx",
 "app/assessment/score-sheet/page.tsx",
 "app/setup/family-access/page.tsx"
]) assert(read(path).includes("ksi-workspace-width"),"Shared desktop width missing in "+path);
console.log("Responsive design regression checks passed: role shortcuts, initial session loader, desktop widths, focus, motion and print contracts.");

assert(header.includes("<KsiBrand compact />"),"Preserve the KSI masthead");
assert(header.includes("<PortalSchoolLogo identity={identity} />"),"Show the assigned school logo beside identity");
assert(header.includes("schoolLogoSource(identity.schoolLogoUrl)") && header.includes('rpc("get_my_learning_portal_identity", { viewer })'),"Use authorized school identity only");
const learnerPortal=read("components/student/learning-cbt-client.tsx");
assert(learnerPortal.includes('rpc("get_my_learning_portal_identity", { viewer: "learner" })') && learnerPortal.includes("verifiedIdentity={identity}"),"Learner header must reuse the authorized learner identity");
assert(css.includes(".ksi-portal-school-logo"),"Reserve a stable school-logo slot");
assert(css.includes('cursor: pointer;') && css.includes('cursor: text;') && /cursor:\s*not-allowed(?:\s*!important)?;/.test(css));
const logoMigration=read("supabase/migrations/20261201100000_learning_portal_school_logo.sql");
assert.equal((logoMigration.match(/'schoolLogoUrl', w\.logo_url/g)??[]).length,2);
assert(logoMigration.includes("private.learning_cbt_student()") && logoMigration.includes("session.created_at > p.activated_at") && logoMigration.includes("p.revoked_at is null"));
console.log("School branding and interaction contracts passed.");

const sharedIcons=read("components/shared/ksi-feature-icon.tsx");
assert(sharedIcons.includes('aria-hidden="true"') && sharedIcons.includes('focusable="false"'),"Decorative feature icons must not interfere with accessible labels");
for(const role of ["owner","teacher","learner","parent"])assert(sharedIcons.includes(role+":"));
assert(sharedIcons.includes("🏫") && sharedIcons.includes("🧑🏾‍🏫") && sharedIcons.includes("🧑🏾‍🎓") && sharedIcons.includes("👪"),"Restore expressive role pictograms");
assert(read("components/auth/auth-form.tsx").includes("<KsiRoleIcon role={entryRole} />"));
assert(read("app/page.tsx").includes("<KsiRoleIcon role={role} />"));
for(const path of [
 "components/navigation/ksi-app-nav.tsx",
 "components/dashboard/school-dashboard-client.tsx",
 "components/dashboard/dashboard-client.tsx",
 "components/hqls/hqls-client.tsx",
 "components/assessment/world-class-assessment-client.tsx",
 "components/assessment/learning-assessment-hub.tsx",
 "components/assessment/learning-score-sheet.tsx",
 "components/assessment/learning-class-broadsheet.tsx",
 "components/diagnosis/diagnosis-builder-client.tsx",
 "components/interventions/intervention-workspace-client.tsx",
 "components/leadership/leadership-home-client.tsx",
 "components/resources/academic-resources-client.tsx",
 "components/saved-work/saved-work-client.tsx",
 "components/workspace/academic-setup-client.tsx",
 "components/workspace/student-access-manager.tsx",
 "components/workspace/staff-access-manager.tsx",
 "components/workspace/family-access-manager.tsx",
 "components/student/learning-portal-header.tsx",
 "components/student/learning-cbt-client.tsx",
 "components/student/learning-class-work.tsx",
 "components/student/learning-published-results.tsx",
 "components/student/learning-timetable.tsx",
 "components/student/learning-improvement-plan.tsx",
 "components/student/parent-attendance-notices.tsx",
 "components/student/parent-fee-summary.tsx",
 "components/student/parent-messages.tsx",
 "components/integrations/khpos-pairing-client.tsx"
])assert(read(path).includes("<KsiFeatureIcon"),"Missing shared semantic icon in "+path);
assert(css.includes("@media print { .ksi-feature-icon, .ksi-role-icon { display: none !important; } }"));
console.log("Shared icon vocabulary, role pictograms and print behavior passed.");
