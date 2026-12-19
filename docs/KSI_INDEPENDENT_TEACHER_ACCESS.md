# Operation 100X — independent teacher access

Status: foundation only; do not enable public access until all release gates pass.

## Architecture
Use existing verified Supabase identity. A personal workspace is not a school membership. Never fabricate an active school or use a service-role key to bypass institutional authorization. Existing owner approval and staff-code redemption remain unchanged. Existing school accounts retain their normal dashboard.

Personal artifacts must use a distinct user-owned scope with database RLS for select/insert/update/delete; derive owner from authenticated identity, not request body. No learner records, school reports, CBT or institutional diagnosis in personal mode. Review actual existing HQLS and assessment generation contracts before adapting them; reuse the complete methodology.

## Pilot
Five HQLS and two assessment generations per calendar month (UTC initially), subject to measured cost and approval. Enforce atomic reservation, idempotency, per-user and global budget limits server-side before invoking AI. Reconcile failed requests without allowing retries to bypass limits. No public AI route until controls are implemented. Never log learner PII in growth events.

## Delivery
1. Inspect existing schema, RLS, generation routes and artifact ownership.
2. Add personal scope and migration with isolation tests.
3. Connect existing generation engines with server authorization and quota enforcement.
4. Add personal dashboard, registration entry and optional school joining; preserve personal artifacts after linking.
5. Add activation events and cost monitoring.
6. Validate on preview with independent, existing teacher, owner, learner and suspended school accounts. Verify cross-user denial, concurrent quotas, failure recovery, mobile flows and existing school regression tests.
7. Enable pilot behind a default-off feature flag only after review.

The eligibility helper in this branch is intentionally not wired into runtime access yet. It is a conservative initial rule for verified teacher identities with no existing memberships, not a complete authorization system. A later personal-workspace entitlement must persist independently of school membership.
