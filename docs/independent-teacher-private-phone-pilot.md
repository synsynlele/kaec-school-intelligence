# Private phone pilot (draft, not provisioned)

Use a new, separately owned preview hosting project and a new empty Supabase project. Do not apply preview SQL to any existing project or pause another app to make space. Confirm billing limits before provisioning.

1. On the disposable database disable new sign-ups and anonymous sign-in, apply only `docs/sql/independent-teacher-storage.sql`, and create one designated test user with confirmed email and an entitlement. Keep generation disabled until the database isolation is verified. No school records.
2. Use a separate Vercel project restricted to the draft preview. Set preview-only secrets and variables: `KSI_HOSTED_TEACHER_PILOT=true`, `KSI_HOSTED_TEACHER_PILOT_PROJECT_ID` matching the separate Vercel project ID, `KSI_HOSTED_TEACHER_PILOT_USER_ID` matching the invited test user, `KSI_HOSTED_TEACHER_PILOT_DATABASE_REF`, and the three `KSI_PRIVATE_TEACHER_SUPABASE_*` values from that new database. Do not set the school database variables or inherit production/shared secrets.
3. Verify that the production deployment and any non-designated account cannot enter, other draft endpoints are closed, and no registration is exposed. Test sign-in and readback. Use authorized account setup only; do not send a password or provider key in chat.
4. Before generation, add the dedicated OpenAI test key only to the isolated preview, use a one-lesson cap plus a provider spend limit, and switch on `KSI_HOSTED_TEACHER_PILOT_GENERATION` temporarily. Do not use the school's key or enable payments. Run one synthetic HQLS lesson, verify it can reopen, then approve providing the private phone link to the owner. Independently verify cost and limits before permitting more generation.

This change does not create a hosting project, project database, user, charge, or public link. It does not approve a merge.
