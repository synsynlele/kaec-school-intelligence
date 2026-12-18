# Independent teacher HQLS test gate (draft)

## Repeatable, no-charge test

Run `node --import tsx scripts/verify-independent-hqls-rehearsal.ts` from the repository root after installing locked dependencies. The normal structure checks also run it. The script intercepts all fetch calls. It sends a complete JSS2 simple-interest fixture through the actual adapter and six-stage validator, stores it in a disposable database, checks owner-only readback, and proves that retries and the pilot cap do not start a second generation.

## One provider-backed acceptance test, only after approval

- Use the local preview, fresh loopback Supabase, and synthetic accounts; never use the school database or production environment. Keep registration and checkout off.
- Set a one-lesson pilot limit and a separate, restricted provider credential in the local server environment, not in chat, browser code, source control, or logs. Do not run under the school's production key. If approved test access is unavailable, stop before calling the provider.
- As an entitled test teacher, enter JSS2 Mathematics, Simple interest, ages 12–13, 90 minutes, and “Calculate interest on a loan and explain how the amount changes.” Submit once. Record provider success, actual duration and token use if available, validation result, reopening the saved draft, and another test account seeing no original.
- Keep only redacted results. If the lesson fails fidelity, capture the error and stop; don't silently retry against a paid provider. This test does not approve a merge, public registration, or payments.

### Run the guarded provider smoke test

With approved access in an isolated local shell, supply the restricted project key only via the `KSI_ISOLATED_HQLS_TEST_KEY` secret environment variable. Do not write the key to a command, source file, or chat. Then run:

```sh
node --import tsx scripts/verify-independent-hqls-rehearsal.ts --one-provider-call
```

This makes at most one provider request per invocation, with synthetic data and local disposable storage. It refuses to run in CI, Vercel, production, or without a dedicated key. It ignores the normal server key, prints timing and token counts when returned, and never prints the lesson or key. Do not rerun without reviewing a failed result. The smoke test covers generation, validation, and persistence through the actual adapter, not a real teacher's browser or classroom use.
