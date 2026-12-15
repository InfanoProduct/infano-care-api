# Phase 3 · Private storage and learner deletion

The first-release scope pauses private diary, journal and cycle tracking. Course reflection prompts stay available without a writing field. The course stores watch progress, completion and scores. It stops storing watch and reflection answers, activity flags and check-in answers. Existing private records remain restricted pending the historical-data review.

## Deletion workflow

1. In Parent Settings, select the learner under Privacy and confirm with a fresh parent PIN. The confirmation expires after 60 seconds and can be used once for that learner and sign-in session.
2. The API removes the learner and their scoped consent in a transaction. Foreign keys remove learner progress, journal records, reader state, events, rewards and entitlements. Siblings and financial records are preserved. The current browser clears the deleted learner's local storage key when available.
3. Privacy shows the request reference and pending status. After the last learner is removed, the parent can see request status from onboarding after PIN unlock. Support may use the same reference after confirming account ownership.
4. The worker checks removal and retries transient failures. It sends jobs to review until approved external cleanup is available. Keep linked safety and support copies under restricted review. Record what needs deletion, what must be retained and where each copy lives. Confirm completion only after the review evidence and restore controls are in place.

Use the existing support channel for access, correction, nomination and deletion requests. Verify the requesting parent or guardian through the approved support process before releasing data or making changes. Keep private writing and identity documents out of ordinary support messages. Provide the parent with the request reference and an update without private content.

## Restore and verification

Export the deletion ledger to a restricted store independent of database backups before this workflow goes live. After restoring into an isolated database, apply migrations and load the independent ledger into the temporary table documented in [phase3-restore.sql](../scripts/phase3-restore.sql). Replay deletions, compare the surviving sibling and order records and reconcile outstanding jobs. The script resets family authority for affected accounts so they verify and consent again. Keep the restored environment offline until reconciliation is complete.

Both applications have Node tests and TypeScript checks. The [disposable database smoke test](../scripts/phase3-smoke.cjs) uses PGlite to exercise database cascades, retry and review, the receipt requirement, late writes and restore replay. It takes no database credentials. Run it with PGlite available to Node from the API root.

Release work remains for production vendor and storage cleanup, historical orphan records, other browser copies, backup retention and the independent ledger. Confirm the retention schedule and staff handoff before publishing a deadline. Exercise the full browser flow with the approved verification provider and live staging Redis. The production worker leaves unresolved jobs pending. Private storage can reopen once the separately approved protection and migration work is complete.
