# Private teacher developer preview

The draft preview page is `/auth/private-teacher-preview`. It returns 404 outside an explicitly enabled local development environment. Do not enable or deploy it to a live school environment.

- Start an isolated local Supabase project with disposable users. Apply `docs/sql/independent-teacher-storage.sql` only to that project. Enable the pilot and set small test limits there; provision one verified and entitled test teacher and one test teacher without an entitlement.
- In the app's local environment set `KSI_PRIVATE_TEACHER_PREVIEW=true`, `KSI_PRIVATE_TEACHER_SUPABASE_URL` to the local HTTP loopback origin with an explicit port, and `KSI_PRIVATE_TEACHER_SUPABASE_PUBLISHABLE_KEY` and `KSI_PRIVATE_TEACHER_SUPABASE_SERVICE_KEY` to the corresponding local keys. There is no fallback to the school project. Do not commit keys.
- Stub the AI provider for end-to-end testing; do not use a production key or enable billed generation. Sign in with the pre-existing synthetic teacher. Generate one HQLS lesson and one assessment, reload and sign in again to see saved drafts. Simulate a retry and verify no extra generation or overwrite. Sign out and verify the second identity cannot see or generate drafts. Recheck existing school staff and learner entry in an isolated test with the feature off.
- No public sign-up, school affiliation, subscription, or school content is handled by this preview.
