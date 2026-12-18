import { notFound } from "next/navigation";
import { PrivateTeacherPreview } from "@/components/private-teacher-preview";
import { getPrivateTeacherPreviewConfig } from "@/lib/auth/private-teacher-preview-config";

export const dynamic = "force-dynamic";

export default function Page() {
  const config = getPrivateTeacherPreviewConfig(process.env, true);
  if (!config) notFound();
  return <PrivateTeacherPreview url={config.url} publishableKey={config.publishableKey} hostedPilot={Boolean(config.hostedUserId)} />;
}
