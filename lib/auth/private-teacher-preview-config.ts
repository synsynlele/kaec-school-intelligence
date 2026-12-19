type PreviewMode = { url: string; publishableKey: string; serviceKey: string; hostedUserId?: string };

const uuid = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
// Current KSI school database. A hosted pilot must use a newly provisioned project.
const schoolDatabase = "zaoxfjbiizargeclnzmo";

export function getPrivateTeacherPreviewConfig(
  env: Readonly<Record<string, string | undefined>> = process.env,
  allowHosted = false,
): PreviewMode | null {
  const local = env.NODE_ENV === "development" && !env.VERCEL && env.KSI_PRIVATE_TEACHER_PREVIEW === "true";
  const hostedUserId = env.KSI_HOSTED_TEACHER_PILOT_USER_ID;
  const hosted = allowHosted && env.KSI_HOSTED_TEACHER_PILOT === "true" && env.VERCEL === "1" &&
    env.VERCEL_ENV === "preview" && !!env.VERCEL_PROJECT_ID &&
    env.KSI_HOSTED_TEACHER_PILOT_PROJECT_ID === env.VERCEL_PROJECT_ID &&
    !!hostedUserId && uuid.test(hostedUserId);
  if (!local && !hosted) return null;
  const url = env.KSI_PRIVATE_TEACHER_SUPABASE_URL;
  const publishableKey = env.KSI_PRIVATE_TEACHER_SUPABASE_PUBLISHABLE_KEY;
  const serviceKey = env.KSI_PRIVATE_TEACHER_SUPABASE_SERVICE_KEY;
  if (!url || !publishableKey || !serviceKey || publishableKey === serviceKey) return null;
  try {
    const parsed = new URL(url);
    if (parsed.username || parsed.password || parsed.pathname !== "/" || parsed.search || parsed.hash) return null;
    if (local) {
      if (!["127.0.0.1", "localhost", "[::1]"].includes(parsed.hostname) ||
          parsed.protocol !== "http:" || !parsed.port) return null;
      return { url: parsed.origin, publishableKey, serviceKey };
    }
    const ref = env.KSI_HOSTED_TEACHER_PILOT_DATABASE_REF;
    if (!ref || !/^[a-z0-9]{20}$/.test(ref) || ref === schoolDatabase ||
        parsed.protocol !== "https:" || parsed.port || parsed.hostname !== ref + ".supabase.co") return null;
    if (env.NEXT_PUBLIC_SUPABASE_URL && new URL(env.NEXT_PUBLIC_SUPABASE_URL).origin === parsed.origin) return null;
    return { url: parsed.origin, publishableKey, serviceKey, hostedUserId };
  } catch {
    return null;
  }
}
