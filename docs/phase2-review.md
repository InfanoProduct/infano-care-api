# Phase 2 · Family verification and consent

Local implementation on feature/compliance. Release approval is pending.

## Local evaluation

Use a disposable development database and Redis instance with synthetic accounts. Apply project migrations including 20261214130000_family_consent and regenerate the Prisma client before starting the API. Do not connect the simulator to production data.

Set these variables on the API process only.

```powershell
$env:NODE_ENV = "development"
$env:FAMILY_VERIFICATION_PROVIDER = "local-test"
```

Connect the web client directly to the loopback API. The simulator is available only to accounts flagged as test numbers, such as those created using **Create Test User** in Admin. It rejects non-loopback connections and Forwarded or X-Forwarded-For headers. Do not expose or tunnel the local server. For local development, set `FAMILY_VERIFICATION_PROVIDER=local-test` in the API’s `.env.local` and restart `npm run dev`. With the adapter unset or in production, family verification and learner access remain unavailable, including for existing families. The simulator does not verify anyone's identity.

1. Open /onboarding with a synthetic parent. Try failed verification. Confirm there is no new learner.
2. Simulate success. Review English and Hindi and decline every optional purpose. Confirm that service, guardianship and child processing are required separately. Complete nickname, age band and parent PIN setup.
3. Enter a learner with the PIN. Switch to a sibling during a pending request. Verify the previous response never renders. Returning to Parent Space should require a new PIN unlock.
4. Check individual optional messages in Parent Settings. Withdraw under Privacy. Retry a previous learner request. It must be denied. Deletion is a separate operation.
5. Test a verified recipient and an unverified recipient with separate synthetic gifts. Repeat after changing the contact, expiring verification, signing out and switching devices.

## Implementation choices

- The AdultProvider contract accepts proof and returns a bound result or failure. The only adapter is a loopback simulator. The one-hour verification lifetime and 30-minute learner session are test defaults.
- FamilyAuthority holds current status. A SHA-256 digest binds the account ID and contacts. Treat the digest as personal data. Changes to the account phone or email clear the record in the database. No historical grants are inferred.
- FamilyConsentEvent stores verification outcomes and consent decisions with immutable localized notice snapshots. A grant UUID connects pre-profile consent and learner creation. A database trigger rejects updates, deletes and truncation. Maintain a restricted retention and erasure procedure before release.
- The notice covers all managed learners. New learner creation is limited to first setup. Review multi-learner consent scope before expansion. Health intake, weekly summaries and detailed reports remain disabled. Marketing choices are stored separately. No campaign delivery integration is enabled here.
- The API matches the authentication session, consent grant and learner ID in Redis. React Query caches clear on learner transitions. Browser persistence excludes learner profiles. Family access checks run on entry, focus and every 30 seconds. Server checks are authoritative.

## Evidence and release work

Both repositories passed TypeScript checks and the Node test suites. Phase 2 handler tests substitute persistence, authentication and Redis. A disposable PGlite migration check covered contact change and event immutability. No shared database was migrated.

Before release, integrate the approved provider with server-side proof validation and replay protection. Confirm notices, age bands, age-transition reminders, retention and recipient authority with counsel. Review legacy entitlements and Etsy activation, complete the support and admin response audit, and run the browser, shared-device, session-race and paid-order walkthrough above against a migrated staging stack. Plan existing-family outreach and verify downstream opt-outs. Keep production onboarding paused until these checks pass.
