# Phase 6 · Operational readiness

Local release-candidate changes on feature/compliance. Record each deployed check with environment, release ID, timestamp, owner and evidence location.

## Deployment checks

| Area | Configuration and release evidence |
| --- | --- |
| Ingress and HTTPS | Set exact HTTPS ALLOWED_ORIGINS. Configure TRUST_PROXY_CIDRS from the actual ingress network and ensure the edge replaces forwarded headers. API production and UAT ports and web production and UAT ports are bound to host loopback in the templates. Verify the actual ingress can still reach the services, with a valid certificate, redirect and HSTS. |
| Database and backups | Verify the production database volume, snapshots, object storage and Redis encryption and storage regions with the providers. Verify transport authentication and restrict firewall exposure. Confirm the backup account has minimum permissions and restore into an isolated environment. |
| Keys and access | Set distinct access, refresh, temporary and consent secrets, and a valid existing encryption key. Plan a compatible rotation before replacing a key that protects stored records. Shared Redis is required in production. Use named administrator accounts with MFA at the approved identity layer. Verify offboarding in the app and each vendor console. |
| Public files | Only the configured collections in public-file-policy.ts can be served. Existing files in those collections still need a classification review. New public uploads are JPEG, PNG or WebP up to 8 MB and are re-encoded. Move neither existing private files nor backups into public collections. Confirm ingress and any CDN do not expose the upload volume directly. |
| Health and logs | Probe /ready for PostgreSQL and Redis and /health for process liveness. Development and UAT API templates use bounded local Docker logs. Forward redacted logs to an approved restricted collector. Confirm clock synchronization and retention before enabling traffic. |
| Learner audit | Family-gated routes record purpose, pseudonymous actor and available learner reference, response outcome and time. Configure a stable FAMILY_AUDIT_KEY in a secret store so operators can correlate authorized incident records. Keep audit access limited and document retention and access review. |
| School programme | Student import and wellness dashboards are paused. Before enabling a real aggregate feed, require a signed school agreement, eligible consent and functioning opt-outs. Suppress any cohort below ten and verify that repeated filters or reports cannot reveal individuals. |
| Deferred features | Private media is paused, and the production event discussion demo is disabled. Keep approved public catalogue images and learning resources available. Re-enable private attachments only with per-record authorization, private storage and a retention path. |

## Role matrix and offboarding

- Public visitor. Public catalogue, policy and help pages, scoped quote and tracking by reference and private key.
- Parent or guardian. Their account and purchased records, their family after the required verification and PIN checks, and their own support history. Learner sessions match one learner and grant.
- Expert or peer mentor. Assigned conversations and programme functions through their own routes. Administrator access requires a current active ADMIN account.
- School coordinator. Their school record through the current account assignment. Operations Manager functions remain on explicitly permitted school and programme routes.
- Support administrator. Normal queue for active admins. Restricted safeguarding cases require the designated account allowlist.

On offboarding, suspend the account and remove staff role, school assignment and queue memberships. Revoke remaining provider credentials and access, invalidate existing sessions and verify denials from an already signed-in device. HTTP authentication rechecks status, and socket connections recheck account status and token expiry.

## Verification and release record

Run both Node test suites and TypeScript checks. Use the Phase 3 disposable restore exercise as a local rehearsal. Stage the real database backup, independent deletion ledger and object storage together. Replay deletions before reopening the restored environment and record retrieval tests, timestamps and restoration duration. Complete the authorized staging security review, fix and recheck critical/high findings, and confirm payment, support and family flows against realistic test providers.

Before launch, collect the provider DPA and region evidence for hosting/CDN, application and backup storage, PostgreSQL, Redis, payments, email, SMS, WhatsApp, monitoring, fulfilment, analytics and any enabled AI services. Record actual subprocessors, incident and deletion contacts, retention and deletion proof. Record named safeguarding lead and deputy, staff training and drills. Keep agreements and evidence for school processing, expert credentials, content rights and testimonial permission. Review rows without evidence before release.
