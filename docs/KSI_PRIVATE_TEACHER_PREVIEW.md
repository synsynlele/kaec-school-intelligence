# Private teacher developer preview

The draft preview page is `/auth/private-teacher-preview`. It returns 404 outside an explicitly enabled local development environment. Do not enable or deploy it to a live school environment.

- Start an isolated local Supabase project with disposable users. Apply `docs/sql/independent-teacher-storage.sql` only to that project. Enable the pilot and set small test limits there; provision one verified and entitled test teacher and one test teacher without an entitlement.
- In the app's local environment set `KSI_PRIVATE_TEACHER_PREVIEW=true`, `KSI_PRIVATE_TEACHER_SUPABASE_URL` to the local HTTP loopback origin with an explicit port, and `KSI_PRIVATE_TEACHER_SUPABASE_PUBLISHABLE_KEY` and `KSI_PRIVATE_TEACHER_SUPABASE_SERVICE_KEY` to the corresponding local keys. There is no fallback to the school project. Do not commit keys.
- Stub the AI provider for end-to-end testing; do not use a production key or enable billed generation. Sign in with the pre-existing synthetic teacher. Generate one HQLS lesson and one assessment, reload and sign in again to see saved drafts. Simulate a retry and verify no extra generation or overwrite. Sign out and verify the second identity cannot see or generate drafts. Recheck existing school staff and learner entry in an isolated test with the feature off.
- No public sign-up, school affiliation, subscription, or school content is handled by this preview.

## Subscription implementation decision (draft only)

- Start with one monthly NGN plan and Flutterwave-hosted recurring card checkout. Keep the free workspace available. Ordinary bank transfers are not automatic renewals; consider them later as a separately labelled prepaid option only if needed. Do not collect card details in KSI.
- Give only authorized KAEC billing administrators a Subscriptions settings page. Keep price, currency, billing interval, and lesson and assessment allowances together. An administrator can save a draft plan; enabling checkout is separate. Set no default paid price. Price changes create a new plan version for new opt-ins; don't silently change existing renewals.
- Start checkout for an already signed-in teacher using only the server-selected plan and stable order reference. Display full charge, renewal interval, and cancellation terms before redirect. Verify payment status, amount, currency, plan and teacher linkage on the server; a browser redirect alone never grants access. Authenticate payment events and process repeats idempotently. Cancellation or failed renewal must never delete drafts or grant school access.
- Verify the flow with test credentials and disposable accounts only. Exercise success, abandonment, failed renewal, duplicated events, cancellation and untouched school flows. Do not connect a live merchant, enable registration, or charge until separately approved. Set allowances and price only after measuring generation cost and teacher usage.

Provider references: [Flutterwave hosted checkout](https://developer.flutterwave.com/docs/collections-inflow/flutterwave-standard) and [recurring payment plans](https://developer.flutterwave.com/docs/recurring-payments/payment-plans). The earlier Paystack test adapter is unused and is not the selected integration. The Flutterwave checkout and renewal flow must pass in test mode before any production decision.

### Local subscription admin
Apply `docs/sql/private-teacher-plan-draft.sql` to the disposable database only. Set `KSI_PRIVATE_TEACHER_BILLING_ADMIN_ID` server-side to one entitled, confirmed disposable teacher’s Auth UUID. In the local preview, this account alone gets **KSI Admin: Subscriptions**. The monthly NGN draft is saved separately; it does not publish a plan, change usage limits, give school access, or contact a payment provider. The plan table starts empty.

To let entitled disposable teachers review the saved plan in the simulation, set `KSI_PRIVATE_TEACHER_SHOW_TEST_PLAN=true` in the isolated environment after saving a plan. Without an explicitly enabled test offer, the teacher has no Upgrade action. The offer contains only price, currency, monthly cadence and allowances. The offer endpoint never starts checkout, creates a subscription, or changes quotas.

### Flutterwave sandbox checkout
Apply `docs/sql/private-teacher-test-checkout.sql` only to the isolated database. With the test offer enabled, set server-only `KSI_FLUTTERWAVE_TEST_SECRET`, `KSI_FLUTTERWAVE_TEST_PLAN_ID` (an active monthly NGN sandbox plan with matching price), and `KSI_FLUTTERWAVE_TEST_CALLBACK` (local HTTP origin with port plus `/auth/private-teacher-preview`). Use a disposable teacher. After Flutterwave returns, sign in again with that teacher and choose Verify returned test payment. Verification records the test receipt once; no quotas, ownership permissions, or school records change. Leave the secret and checkout unset for all non-test environments.
