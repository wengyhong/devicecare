# Local staff email automation

This follow-up adds internal notifications for `claim.submitted` and `decision.recorded`. It does not send customer replies. All recipients below are fictional development substitutes.

## Behaviour

- Submission: the Admin mailbox receives an assignment request and claim link, matching the next permitted action. Warehouse staff receive no submission email and still require assignment to access assessment work. The email grants no additional access.
- Decision: the Support mailbox receives the recorded outcome and claim link, prompting preparation of a customer reply for human review. A repair/replacement decision does not mean work is completed. Rejection retains the application's direct resolution path.
- Rejection reasons, findings, photos, customer notes and AI drafts are excluded. NestJS reloads the stored event and builds the text; callers supply only an event ID, never recipients or email content.
- Decision, status/version changes, audit history and outbox row commit in one transaction. The event uses the saved decision timestamp and unique key `decision.recorded:<decisionId>`. Enqueue failure rolls back the transaction. No migration or backfill is needed.
- Delivery uses the existing leased worker, bounded retries, attempt history and Admin manual retry interface.

The export uses fixed `admin@devicecare.test` and `support@devicecare.test` mailboxes captured by Mailpit. These are shared fictional team inboxes, not addresses resolved from Auth users. Store IDs appear in the message. Before real delivery, implement verified recipient/store routing and configure the public frontend origin. Every claim link still requires login and server-side scope checks.

## Workflow and guarantees

[devicecare-staff-email.json](../workflows/n8n/devicecare-staff-email.json) imports inactive with no credential values, credential references or pinned data. Its distinct webhook path is `devicecare-staff-email`.

```text
Authenticated webhook → Switch by event type
  claim.submitted    → Prepare email → Email admin → Confirm original event
  decision.recorded  → Prepare email → Email support   → Confirm original event
  assessment.overdue → Existing overdue preview callback → Confirm original event
```

The email preparation nodes call the guarded `POST /api/internal/automation/staff-email` endpoint with `{ eventId }`. It validates the stored event and creates or reuses one preview transactionally, returning `{ confirmation, email }`. It does not send email. A separate `POST /api/internal/automation/decision-recorded` callback supports the updated [preview-only workflow](../workflows/n8n/devicecare-automation.json).

Send Email replaces its input with SMTP output. Each email branch therefore responds with the preparation node's original `confirmation`, after SMTP succeeds. Keep Continue On Fail and node-level retries disabled: the NestJS outbox owns retries. Overdue assessments remain preview-only.

For the email export, `DELIVERED` means SMTP accepted the message and n8n returned a matching event/preview acknowledgement. With Mailpit this means local capture, not external delivery. The preview-only workflow's `DELIVERED` still means preview processing only. Historical delivered rows are not proof of email delivery.

There is one preview per event, but SMTP email is not exactly-once. Lost acknowledgements, expired leases, a crash after SMTP acceptance or manual replays may resend email. Event IDs in the message aid diagnosis. Never skip SMTP just because a preview exists: the previous SMTP attempt may have failed. Stronger duplicate suppression needs further delivery-state handling and/or a provider supporting idempotent submission.

## Connect in n8n

The local connection and published workflow have been tested as recorded below. These setup instructions also support a clean import; credentials must be selected again on each imported copy.

1. Import `workflows/n8n/devicecare-staff-email.json` into a **new** workflow. Keep it unpublished while configuring it.
2. Assign the existing **DeviceCare — NestJS to n8n** Header Auth credential to **Webhook**: `Authorization: Bearer <N8N_WEBHOOK_SECRET>`.
3. Assign **DeviceCare — n8n to NestJS** Header Auth to **HTTP Request**, **HTTP Request1**, and **Prepare decision preview**: `Authorization: Bearer <AUTOMATION_CALLBACK_SECRET>`. Keep the two secrets separate; never put them in exported JSON.
4. Assign **DeviceCare local inbox** SMTP to **Email admin** and **Email support**: host `mailpit`, port `1025`, empty username/password, SSL/TLS off, Disable STARTTLS on. These are local Docker settings only.
5. Check Docker callback URLs: `http://host.docker.internal:4001/api/internal/automation/staff-email` for both email preparations; `/api/internal/automation/assessment-overdue` for the overdue preview. Email bodies append `http://127.0.0.1:5173` to the server-provided claim path. Adjust that origin in both Send Email nodes if necessary.
6. Save and report readiness before publishing or live event tests. Keep the API's existing webhook URL unchanged during configuration. Avoid recording new decisions against an old published workflow that cannot route `decision.recorded`.

## Subsequent live checks

Guide these one at a time after connection:

1. Send a known stored submission event to the new workflow's test webhook URL. Confirm an Admin email, correct permission-protected claim link, matching event acknowledgement and one preview.
2. Publish the intended email workflow. Set `N8N_WEBHOOK_URL` in `apps/api/.env` to `http://127.0.0.1:5678/webhook/devicecare-staff-email` and restart NestJS. Unpublish the superseded preview workflow if unused. Restart any previously running API so it uses the new decision enqueue code.
3. Submit a fresh fictional claim. Confirm its event becomes delivered and Mailpit captures the Admin assignment notice.
4. Complete assessment and record an authorised decision. Confirm the new outbox event, Support email, recorded outcome and absence of private findings/reasons. Verify rejection separately from repair/replacement.
5. Stop Mailpit and create another event: claim/decision saving must succeed, SMTP must fail, and the worker must not mark delivery successful. Restore Mailpit and verify retry or Admin-assisted recovery. Count previews separately from emails; deliberately lost acknowledgements can produce duplicate email.

No real recipients, customer delivery or paid services are configured by this checkpoint. Automated workflow graph/expression checks do not replace an actual n8n import and live execution.

## Live verification - 18 December 2026

The following results were reported by the developer while testing local PostgreSQL, NestJS on port 4001, Docker n8n and Mailpit:

- The SMTP credential connection test and a separate manual email-test workflow succeeded.
- The imported workflow returned HTTP 200 with a captured submission email in a test execution. After publishing and configuring the API production webhook URL, a new UI submission delivered automatically.
- Submission routing was corrected to Admin because assessor assignment is the next permitted action. A fresh claim produced an email to `admin@devicecare.test`, subject **DeviceCare: new claim needs assessor assignment**, requesting assignment of warehouse staff.
- An authorised decision produced an email to `support@devicecare.test` with the correct outcome and claim link, excluding assessment findings and rejection reasons. Its `decision.recorded` event appeared as Delivered.
- During a Mailpit outage, a fresh claim still saved while email delivery failed. After Mailpit was restored, delivery recovered and the Admin email arrived without resubmitting the claim. The developer confirmed the expected recovery result; exact attempt counts and whether recovery required manual retry were not recorded.

These are developer-reported live observations, separate from the automated checks below. The decision outcome used was not recorded, so separate live verification of all three outcomes is not claimed. No lost-acknowledgement duplicate-email test or mailbox-count query was performed at this checkpoint. SMTP remains subject to duplicate delivery on retries; no exactly-once guarantee is claimed.

Real external email delivery, verified recipient/store routing, hosted deployment and notifications to an assigned assessor remain outside this checkpoint. Overdue events remain preview-only.

## Automated verification

The full backend unit/HTTP suite passed **2,928 checks across 152 suites**. The selected isolated PostgreSQL claim/outbox run passed **385 checks**, including decision event contents, transaction rollback, competing decisions and preview reuse. The routing correction subsequently passed **23 targeted email/converter/workflow checks** and API compilation. Workflow checks evaluate message/acknowledgement expressions, verify SMTP precedes confirmation, retain overdue routing and reject embedded credential references. Lint, formatting and whitespace checks passed. These automated checks do not exercise real SMTP or the n8n editor.
