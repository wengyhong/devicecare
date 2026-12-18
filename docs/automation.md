# Milestone 7 automation checkpoint

**18 December follow-up:** decision-recorded backend events and local staff-email workflow exports are implemented. See [local staff email setup and delivery guarantees](staff-email-automation.md). The developer confirmed live submission-to-Admin and decision-to-Support email delivery through Mailpit, plus recovery after a Mailpit outage without losing the claim. The older checkpoint below describes preview-only delivery; the linked follow-up records current evidence and limitations.

Milestone 7 implementation and local verification were completed on **15 December 2026**. This document includes the admin and manual-retry work verified on **14 December 2026**, following the [earlier outbox checkpoint](permissions.md#automation-checkpoint-evidence).

## Implemented behaviour

The admin workspace contains an automation event list with status filters, pagination, and manual refresh. It defaults to failed events. Claim IDs open the existing claim details; event IDs open delivery-attempt history. Attempt history shows the newest 20 records, the lifetime attempt count, readable statuses, HTTP status, bounded error information, and timestamps displayed in the browser's local timezone. API timestamps remain UTC ISO strings.

The admin workspace also has a paginated notification preview inbox. It shows the saved preview text and links to the corresponding claim. Active admins can view events and previews across stores without a store assignment. NestJS authenticates the Supabase access token and resolves the active staff profile and application role on the server. Other staff roles cannot use these endpoints. Event responses select explicit fields and exclude payloads and lease tokens.

| Endpoint                                    | Behaviour                                                                                                |
| ------------------------------------------- | -------------------------------------------------------------------------------------------------------- |
| `GET /api/automation/events`                | Filter by status and paginate; default `FAILED`, page 1, page size 20.                                   |
| `GET /api/automation/events/:id/attempts`   | Return the newest 20 attempts and lifetime count; missing event returns 404.                             |
| `POST /api/automation/events/:id/retry`     | Accept only `{ "expectedAttemptCount": 5 }`; return 200 after requeueing. The count shown is an example. |
| `GET /api/automation/notification-previews` | List previews newest first with a claim ID; default page 1, page size 20.                                |

Event list, attempt history, and preview inbox reads use `RepeatableRead` transactions for a consistent snapshot. Manual retry uses a `ReadCommitted` transaction with a conditional update to handle concurrent changes.

## Manual retry and audit

Only a failed event whose lifetime attempt count matches the submitted expected count can be retried. A conditional update also checks its previous allowance. Missing events return 404; ineligible states, stale counts, or a lost conditional update return 409. Validation rejects extra body fields, including browser-supplied actor identities or limits.

`OutboxEvent.attemptCount` counts started attempts. Its persisted `attemptLimit` is the highest attempt number authorised, initially five. Each accepted manual retry sets the limit to `attemptCount + 1`, including after an early permanent failure: count two with an initial limit of five becomes count two with a limit of three. This authorises one additional attempt rather than another automatic retry cycle.

In one transaction, the service requeues the event as `PENDING`, makes it due, and creates an `OutboxRetryRequest` recording the verified staff ID, UTC timestamp, count at the request, previous limit, and granted limit. If the audit insert fails, the allowance and requeue roll back. The event ID, deduplication key, lifetime count, previous attempt records, and latest error are preserved. A unique `(eventId, attemptCount)` key prevents duplicate accepted audit records for the same failed state.

The worker selects only due pending events with `attemptCount < attemptLimit`. Claiming rechecks the count and limit before incrementing the count and creating a lease and attempt record. Failure and expired-lease recovery use the stored limit as well. A failed or expired final authorised attempt becomes `FAILED`; successful delivery follows the existing matching-confirmation rules. Database constraints enforce positive allowances, allowances covering started counts, and exactly one additional attempt in each retry audit record.

The retry endpoint does not call n8n. The existing worker performs HTTP delivery outside its database transactions. A 200 response from the retry endpoint acknowledges requeueing, not delivery. `DELIVERED` means the matching callback confirmed a saved or existing development notification preview; it does not mean a customer message was delivered. Bounded retries and idempotent preview creation do not establish exactly-once external delivery.

The frontend enables retry only on failed rows, prevents duplicate in-flight clicks, validates and matches acknowledgements to the requested event and count, and never automatically repeats the POST. Failed or uncertain requests require refreshing the event before another attempt. Confirmed requeueing refreshes the list and open history, remounts buttons with current data, and retains a confirmation message if the event disappears from the failed list or the subsequent list reload fails.

## Verification evidence

The following targeted checks passed during the 14 December admin and retry checkpoint. See the completion checks below for the later regression runs.

- The outbox PostgreSQL suite passed **269 tests**, including stored-limit failure and expiry handling, exhausted-event selection and claim prevention, final allowed claims, stale allowances, and constraint enforcement.
- The admin PostgreSQL suite passed **35 tests**, including audit constraints, foreign keys, concurrent duplicate prevention, eligible and early-failure retry, stale/ineligible requests, and rollback on audit insertion failure.
- The selected admin HTTP suites passed **63 tests**, including **25 new retry HTTP tests**. They cover authentication, active staff permissions, UUID/body validation, verified actor recording, 404/409 responses, and generic server errors.
- The retry-request schema passed **28 unit tests**; the retry service permission boundary passed **3 unit tests**. Other worker/service unit checks passed as recorded during their individual changes.
- Browser checks passed for the retry response schema (**5 tests**), request function (**21 tests**), and button (**14 cases across the initial run and a corrected-selector rerun**).
- The affected panel, table, and history browser selection passed **57 tests**, including **6 new retry-panel tests** for refresh, current expected counts, eligible statuses, and confirmation after reload failure.

Live verification was performed by the developer against local NestJS/PostgreSQL and Docker n8n, rather than the isolated browser mocks:

1. The previously exhausted event `e204aeac-f30b-4958-b492-174b49fd4e52` was retried from the admin UI. The POST returned **200**, `PENDING`, count **5**, and limit **6**.
2. The developer reported HTTP **200** for the additional delivery attempt.
3. A read-only PostgreSQL query returned one retry-audit row: count **5**, previous limit **5**, granted limit **6**, and the requesting admin's staff ID. Its saved timestamp was **2026-12-14 08:11:41.581+00**. The joined event was `DELIVERED` at count **6**.

The local audit query is evidence for that event, not a live test of every conflict, failure, or permission path. Those paths have targeted automated coverage. Preview duplication was verified at the earlier checkpoint; a fresh preview-count query was not part of this manual-retry live check. Audit records are created by the application without update/delete endpoints; database-level immutability against privileged operators is not claimed.

## Overdue assessment follow-ups

The scheduled backend check uses the [dashboard's overdue assessment rule](dashboard.md#time-and-assessment-target) and the same `ASSESSMENT_SLA_HOURS` setting. A claim qualifies while it is `SUBMITTED` or `ASSESSMENT` and the current UTC time is strictly later than its submission time plus the configured SLA. A claim is still within the SLA at the exact deadline.

With webhook delivery configured, the API starts scanning after 60 seconds and waits 60 seconds after each scan settles before starting another. Each transaction selects up to 50 eligible claims, oldest first. It skips claims with an existing overdue event and uses `assessment.overdue:<claimId>` as a unique key so concurrent scanners also insert at most one follow-up per claim. The event saves both the original deadline and the time the scan detected it. A failed scan logs a controlled error and tries again at the next interval.

The outbox worker delivers the event to n8n and handles retries. The shared webhook routes `claim.submitted` and `assessment.overdue` to their respective NestJS callbacks. Each callback loads the stored event by ID and saves or reuses one development preview, visible in the admin inbox. The overdue preview describes the claim and deadline captured when it was queued.

## Import the local n8n workflow

The [preview-only workflow export](../workflows/n8n/devicecare-automation.json) now contains submission, overdue and decision branches. The original submission/overdue branches were tested with local Docker n8n **3.5.6**; this is not a claim of a fresh live test of the added decision preview branch. It imports inactive, without credentials. For staff email delivery, use the separate [staff email workflow and current setup guide](staff-email-automation.md).

1. Start the local services with `docker compose --profile automation up -d db-dev n8n`. In the n8n editor, import the JSON into a new workflow.
2. Create two separate **Header Auth** credentials. Set the header name to `Authorization` and the value to `Bearer ` followed by the corresponding secret. Select the outbound API credential on **Webhook** and the callback credential on **HTTP Request**, **HTTP Request1**, and **Prepare decision preview**.

   | n8n credential name          | Nodes                    | Secret in `apps/api/.env`    |
   | ---------------------------- | ------------------------ | ---------------------------- |
   | `DeviceCare — NestJS to n8n` | Webhook                  | `N8N_WEBHOOK_SECRET`         |
   | `DeviceCare — n8n to NestJS` | All three callback nodes | `AUTOMATION_CALLBACK_SECRET` |

3. Check all three callback URLs. The export uses the confirmed local API port **4001** at `http://host.docker.internal:4001/api/internal/automation/`, with paths `claim-submitted`, `assessment-overdue`, and `decision-recorded`. Adjust the port if your environment differs. Each sends a JSON body containing only `eventId`.
4. To test the imported copy, use a distinct webhook path such as `devicecare-import-test`, start a test execution, and POST a known stored event to the test URL. Repeat for both event types and compare the returned `notificationId` to the saved preview. Leave test copies unpublished.
5. When ready to use the workflow for local delivery, publish the intended workflow. Set `N8N_WEBHOOK_URL` in `apps/api/.env` to its production URL, for example `http://127.0.0.1:5678/webhook/devicecare-claim-submitted`, and restart the API. The delivery and scan workers start when webhook delivery is configured.

## Completion evidence and deployment limits

- **Scheduled delivery:** the local scan queued an overdue claim, and the worker marked it `DELIVERED` on attempt **1**. PostgreSQL showed one `Assessment overdue` preview. After another scan, the claim still had one follow-up. The admin inbox displayed the saved preview and opened its linked claim.
- **Routing and recovery:** an overdue event initially reached the submission callback and was rejected. After publishing the corrected routing, a manual retry succeeded with HTTP **200** on attempt **2** and reused the existing overdue preview.
- **Clean import:** both event types were processed through a fresh, unpublished import after assigning local credentials. Both returned their original preview IDs.
- **Regression checks:** the developer reported a passing full API test run, **773 PostgreSQL integration tests across 15 suites**, and **191 selected Playwright tests** for automation and the inbox. The workspace build, lint, formatting, and whitespace checks passed. The web build still reports the existing Vite bundle-size warning.

External customer delivery remains disabled. Application data still uses local PostgreSQL; hosted application PostgreSQL and deployed n8n remain unverified. See the [permission matrix and retry policy](permissions.md#automation-permissions) for the server-enforced boundaries.
