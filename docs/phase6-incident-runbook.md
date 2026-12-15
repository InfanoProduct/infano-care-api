# Incident response and notification

Keep this runbook available away from the deployment. Before release, name the incident commander, technical lead, privacy and legal reviewer, CERT-In contact, safeguarding lead and communications owner. Record a deputy and a verified way to reach each person. Use the restricted incident register for actual cases. This document contains templates.

## First response

1. Record the first notice time and, if different, the time a personal data breach was identified. Use UTC timestamps and retain the India time for handoffs. Start the incident register entry and notify the commander and deputy.
2. Assess the affected services, data classes, customers, learners and vendors. Protect anyone at immediate risk and involve the safeguarding lead if needed. Disable the affected operation, revoke compromised access and preserve relevant evidence in restricted storage.
3. Determine which notifications apply with the privacy reviewer. For Annexure I incidents, the CERT-In directions specify a six-hour reporting window from notice and a rolling 180-day ICT log requirement in India. Track reporting and retention independently. [CERT-In directions](https://www.cert-in.org.in/PDF/CERT-In_Directions_70B_28.04.2022.pdf)
4. Prepare the affected-person and Board workflow under the DPDP rules as applicable. Rule 7 describes intimation without delay and additional details to the Board within 72 hours of awareness or an approved extension. Confirm which provisions and deadlines apply at the time of the incident. [DPDP Rules 2025](https://www.meity.gov.in/static/uploads/2025/11/53450e6e5dc0bfa85ebd78686cadad39.pdf#page=26)
5. Confirm containment, test the corrected flow with synthetic records and resolve outstanding deletions before recovery. Preserve the evidence trail, record decisions and obtain sign-off before resuming the affected workflow.

## Incident register fields

| Field | Value for each case |
| --- | --- |
| Identity | Incident reference, status, severity, owner and deputy |
| Clock | First notice, breach awareness, all applicable deadlines, submissions and next updates |
| Scope | Affected systems, data categories, approximate people and records, vendors and known consequences |
| Response | Containment, evidence references, key and session revocation, recovery and verification |
| Communications | Approver, audience, secure delivery route, proof of submission, acknowledgement and follow-up |
| Closure | Residual risks, corrective actions with owners, retest evidence and approval |

Keep private content, tokens and raw records out of the register. Store protected evidence separately and refer to its restricted identifier.

## Parent or affected-person template

**Subject** Update about your Infano information

We identified [confirmed event] on [date and time]. It involved [relevant information categories] and may affect you in [likely ways]. We have [containment taken]. You can [practical actions]. For help or an accessible copy, contact [approved contact] and quote [case reference]. Our next update is due [time or follow-up plan].

## Regulator template

**Subject** Incident report from [entity name], [reference]

Provide the first notice and awareness timestamps, affected systems and scope, data categories and approximate scale, known or potential consequences, containment and prevention actions, and the authorized contact. State which facts are still being investigated. Attach approved evidence through the applicable secure channel. Keep submission proof and schedule any required supplementary report.

## Synthetic tabletop record · 15 December 2026

Scenario. At 10:00 IST the team receives a synthetic report that a private file may be visible. At 10:20 IST the scenario treats a personal data breach as confirmed. No customer records are involved in this exercise.

| Simulated time | Decision |
| --- | --- |
| 10:05 IST | Open case TABLETOP-006, assign commander role and record first notice. |
| 10:15 IST | Contain the media route, preserve representative redacted logs and record the evidence location. |
| 10:20 IST | Record awareness, identify hypothetical affected accounts and prepare the parent and Board summaries. |
| 10:45 IST | Route the draft notifications for review, with an alternate path if the named contact is unavailable. |
| 16:00 IST | Six-hour simulated CERT-In deadline. The exercise records review and handoff, without a submission. |
| 18 December at 10:20 IST | Simulated 72-hour supplementary Board deadline for a scenario where Rule 7 applies. |
| Recovery | Use the isolated restore exercise, reapply the deletion ledger and recheck access before reopening. |

Repeat this exercise with the actual named owners, contact channels and signed vendor escalation process before release. Record elapsed times and handoff proof separately.
