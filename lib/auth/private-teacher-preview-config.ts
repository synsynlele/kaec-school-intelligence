type PreviewMode = { url: string; publishableKey: string; serviceKey: string };

export function getPrivateTeacherPreviewConfig(
  env: Readonly<Record<string, string | undefined>> = process.env,
): PreviewMode | null {
  // Both the preview page and API use this guard. No default or production fallbacks.
  if (env.NODE_ENV !== "development" || env.VERCEL || env.KSI_PRIVATE_TEACHER_PREVIEW !== "true") return null;
  const url = env.KSI_PRIVATE_TEACHER_SUPABASE_URL;
  const publishableKey = env.KSI_PRIVATE_TEACHER_SUPABASE_PUBLISHABLE_KEY;
  const serviceKey = env.KSI_PRIVATE_TEACHER_SUPABASE_SERVICE_KEY;
  if (!url || !publishableKey || !serviceKey) return null;
  try {
    const parsed = new URL(url);
    if (!["127.0.0.1", "localhost", "[::1]"].includes(parsed.hostname) ||
        parsed.protocol !== "http:" || parsed.username || parsed.password ||
        parsed.pathname !== "/" || parsed.search || parsed.hash || !parsed.port) return null;
    return { url: parsed.origin, publishableKey, serviceKey };
  } catch {
    return null;
  }
}
