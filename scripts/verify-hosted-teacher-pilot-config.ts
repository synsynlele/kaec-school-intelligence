import assert from "node:assert/strict";
import { getPrivateTeacherPreviewConfig } from "../lib/auth/private-teacher-preview-config";

const base = {
  NODE_ENV: "production", VERCEL: "1", VERCEL_ENV: "preview",
  VERCEL_PROJECT_ID: "prj_disposable",
  KSI_HOSTED_TEACHER_PILOT: "true",
  KSI_HOSTED_TEACHER_PILOT_PROJECT_ID: "prj_disposable",
  KSI_HOSTED_TEACHER_PILOT_USER_ID: "00000000-0000-4000-8000-000000000001",
  KSI_HOSTED_TEACHER_PILOT_DATABASE_REF: "isolatedpreviewdb001",
  KSI_PRIVATE_TEACHER_SUPABASE_URL: "https://isolatedpreviewdb001.supabase.co",
  KSI_PRIVATE_TEACHER_SUPABASE_PUBLISHABLE_KEY: "fixture-public",
  KSI_PRIVATE_TEACHER_SUPABASE_SERVICE_KEY: "fixture-server",
};
assert.equal(getPrivateTeacherPreviewConfig(base), null, "Ancillary routes stay unavailable");
assert.equal(getPrivateTeacherPreviewConfig(base, true)?.hostedUserId, base.KSI_HOSTED_TEACHER_PILOT_USER_ID);
for (const override of [
  { VERCEL_ENV: "production" },
  { KSI_HOSTED_TEACHER_PILOT: "false" },
  { VERCEL_PROJECT_ID: "prj_unexpected" },
  { KSI_HOSTED_TEACHER_PILOT_USER_ID: "" },
  { KSI_PRIVATE_TEACHER_SUPABASE_URL: "http://isolatedpreviewdb001.supabase.co" },
  { KSI_PRIVATE_TEACHER_SUPABASE_URL: "https://elsewhere.supabase.co" },
  { NEXT_PUBLIC_SUPABASE_URL: base.KSI_PRIVATE_TEACHER_SUPABASE_URL },
  { KSI_PRIVATE_TEACHER_SUPABASE_URL: "https://zaoxfjbiizargeclnzmo.supabase.co", KSI_HOSTED_TEACHER_PILOT_DATABASE_REF: "zaoxfjbiizargeclnzmo" },
]) assert.equal(getPrivateTeacherPreviewConfig({ ...base, ...override }, true), null);
assert.equal(getPrivateTeacherPreviewConfig({
  ...base, NODE_ENV: "development", VERCEL: undefined, KSI_PRIVATE_TEACHER_PREVIEW: "true",
  KSI_PRIVATE_TEACHER_SUPABASE_URL: "http://127.0.0.1:55321",
})?.url, "http://127.0.0.1:55321");
console.log("Hosted teacher pilot guard passed: only the pinned preview project, database and account configuration; school and billing paths stay closed.");
