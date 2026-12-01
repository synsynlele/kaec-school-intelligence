import { PortalAccessShell } from "@/components/student/portal-access-shell";

import { AuthForm } from "@/components/auth/auth-form";

export default function LearnerSignInPage() {
  return (
    <PortalAccessShell viewer="learner">
      <AuthForm learnerOnly />
    </PortalAccessShell>
  );
}
