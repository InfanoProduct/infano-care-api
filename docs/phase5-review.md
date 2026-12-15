# Phase 5 · Policies and support operations

Draft revision 15 December 2026. Review and approval owners must be recorded before publication. The frontend archive contains the prior workspace policy snapshot and the new copy is versioned in Git.

## Operate the support queue

- Route website complaints through Report a concern, or Contact for general support. The server issues a reference and private tracking key. The unauthenticated lookup returns status and acknowledgement dates. Older tickets can be handled through verified support.
- Use the normal support console for consumer, privacy and general requests. Confirm identity and authority before acting on a privacy request. Assign an active staff account and record an acknowledgement after the recipient can see it or staff delivers it through a verified contact. Keep the outcome in case history. The optional automatic closure only covers previously resolved general cases.
- The checklist timers are 48 hours for consumer acknowledgement and one calendar month for resolution. The privacy queue has a seven-day internal target and a separate 90-day marker. Child safety uses a four-hour acknowledgement target and a same-day workflow. Treat the shorter timers as internal targets and confirm operational capacity before making public promises.
- Set SUPPORT_SAFEGUARDING_STAFF_IDS to the designated active admin accounts, including the lead and deputy. Set SUPPORT_SAFEGUARDING_ALERT_EMAIL to their restricted monitored mailbox and SUPPORT_DEPUTY_ALERT_EMAIL to the general deputy mailbox. The worker persists due and overdue signals and retries failed alert delivery. Emails direct staff to sign in and contain no ticket details.
- For a safety concern, triage immediately, record only what is necessary in the restricted case, and route the same day to the trained safeguarding lead or deputy. Confirm the escalation and reporting procedure with counsel and rehearse it. For immediate danger the report page links to 112 and Child Helpline 1098. [Ministry of Women and Child Development](https://www.wcd.gov.in/public/offerings/child-helpline-1098)

## Inbound communication and suppression

The email and messaging relay can post normalized complaints to POST /api/communications/complaint with channel, provider message ID, verified sender, complaint category and a short description. Provider message IDs deduplicate intake. The relay should send the receipt reference through its approved channel.

POST /api/communications/opt-out accepts authenticated WhatsApp STOP and email UNSUBSCRIBE events. Configure a strong COMMUNICATIONS_RELAY_SECRET for the relay and a stable COMMUNICATIONS_SUPPRESSION_SECRET for suppression hashes. Keep the relay credential out of client apps. Verify provider signatures at the relay and derive the contact from the verified sender. Do not forward arbitrary client-supplied addresses or numbers. Replaying an opt-out is safe.

Optional WhatsApp order updates check the current verified account, the current grant and purpose, and the suppression record immediately before sending. ENABLE_APPROVED_WHATSAPP_ORDER_UPDATES stays off until the adult verification and messaging vendors have been approved and verified. Customer support email previews are paused while verified delivery is pending. Staff alerts use separate configured mailboxes. Marketing sends remain outside this release candidate.

## Review before publication

| Policy area | Approval and evidence still needed |
| --- | --- |
| Seller and grievance | Verify the entity, principal address, PIN, registrations, customer care channels, officer name and designation with the founder and operations. |
| Privacy and retention | Confirm the policy versions in English and Hindi, storage locations, retention periods, reviewer contact and escalation routes with counsel. |
| Sale and refunds | Confirm the seven-day request wording, timelines, and product-specific treatment for bundles, gifts, COD and failed payments with finance and counsel. |
| Safeguarding and content | Name the lead and deputy, run a handoff drill, confirm external reporting instructions, and log expert credentials, scope, testimonial consent and claim evidence. |
| Communications | Connect the authenticated relay, test a real STOP and unsubscribe, confirm template separation, DLT where applicable, mail authentication and vendor permissions. |

## Checkout and marketing review

This is a source review of the checked-in flows. Repeat across enabled routes, devices and payment methods on staging.

| Pattern | Finding or follow-up |
| --- | --- |
| False urgency | Removed resetting course timers and the unsupported course comparison discount. Verify each remaining offer against a fixed server expiry and price history. |
| Basket sneaking | Phase 4 uses a server quote. Test checkout links, gift options, bundle quantities and defaults for each SKU. |
| Confirm shaming | No guilt-based wording in the edited consent, support and quote actions. Review remaining marketing modals. |
| Forced action | Report and ticket status work without sign-in using the private key. Test purchase and refund paths for unrelated sign-up requirements. |
| Subscription trap | This release does not activate a subscription or promotional sender through the new flows. Test unsubscribe and cancellation on any externally hosted services before linking them. |
| Interface interference | Privacy and support links are available in the footer. Test small screens, keyboard and screen reader focus. |
| Bait and switch | Status follows actual payment or support records. Match every advertised benefit to delivered entitlements. |
| Drip pricing | Phase 4 confirms totals before opening payment. Check invoice totals and COD surcharges across SKUs. |
| Disguised advertisements | Verify sponsored content and testimonial disclosures before publication. |
| Nagging | Review prompts across login, checkout and marketing on repeated visits. |
| Trick wording | Required service choices and optional messages are separate. Review translations with a Hindi reader. |
| SaaS billing | Review receipts, plan terms and recurring charge settings for every enabled provider. |
| Rogue malware | Audit scripts, widgets, extensions and redirects in the deployed environment. |

Run the Node suites and TypeScript checks in both repos. Run scripts/phase5-smoke.cjs with PGlite available to Node. Stage a consumer case through acknowledgement and closure, a restricted safety case with two distinct staff roles, and a queued message whose consent is withdrawn before dispatch.
