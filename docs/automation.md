# Admin automation checkpoint

Milestone 7 remains in progress. This checkpoint records the implementation and local verification on **14 December 2026**, following the [earlier outbox checkpoint](permissions.md#automation-checkpoint-evidence).

## Implemented behaviour

The admin workspace contains an automation event list with status filters, pagination, and manual refresh. It defaults to failed events. Claim IDs open the existing claim details; event IDs open delivery-attempt history. Attempt history shows the newest 20 records, the lifetime attempt count, readable statuses, HTTP status, bounded error information, and timestamps displayed in the browser's local timezone. API timestamps remain UTC ISO strings.

Active admins can view events across stores without a store assignment. NestJS authenticates the Supabase access token and resolves the active staff profile and application role on the server. Other staff roles cannot use the automation endpoints. Event responses select explicit fields and exclude payloads and lease tokens.

| Endpoint                                  | Behaviour                                                                                                |
| ----------------------------------------- | -------------------------------------------------------------------------------------------------------- |
| `GET /api/automation/events`              | Filter by status and paginate; default `FAILED`, page 1, page size 20.                                   |
| `GET /api/automation/events/:id/attempts` | Return the newest 20 attempts and lifetime count; missing event returns 404.                             |
| `POST /api/automation/events/:id/retry`   | Accept only `{ "expectedAttemptCount": 5 }`; return 200 after requeueing. The count shown is an example. |

Event-list and attempt-history reads use `RepeatableRead` transactions for a consistent snapshot. Manual retry uses a `ReadCommitted` transaction with a conditional update to handle concurrent changes.

## Manual retry and audit

Only a failed event whose lifetime attempt count matches the submitted expected count can be retried. A conditional update also checks its previous allowance. Missing events return 404; ineligible states, stale counts, or a lost conditional update return 409. Validation rejects extra body fields, including browser-supplied actor identities or limits.

`OutboxEvent.attemptCount` counts started attempts. Its persisted `attemptLimit` is the highest attempt number authorised, initially five. Each accepted manual retry sets the limit to `attemptCount + 1`, including after an early permanent failure: count two with an initial limit of five becomes count two with a limit of three. This authorises one additional attempt rather than another automatic retry cycle.

In one transaction, the service requeues the event as `PENDING`, makes it due, and creates an `OutboxRetryRequest` recording the verified staff ID, UTC timestamp, count at the request, previous limit, and granted limit. If the audit insert fails, the allowance and requeue roll back. The event ID, deduplication key, lifetime count, previous attempt records, and latest error are preserved. A unique `(eventId, attemptCount)` key prevents duplicate accepted audit records for the same failed state.

The worker selects only due pending events with `attemptCount < attemptLimit`. Claiming rechecks the count and limit before incrementing the count and creating a lease and attempt record. Failure and expired-lease recovery use the stored limit as well. A failed or expired final authorised attempt becomes `FAILED`; successful delivery follows the existing matching-confirmation rules. Database constraints enforce positive allowances, allowances covering started counts, and exactly one additional attempt in each retry audit record.

The retry endpoint does not call n8n. The existing worker performs HTTP delivery outside its database transactions. A 200 response from the retry endpoint acknowledges requeueing, not delivery. `DELIVERED` means the matching callback confirmed a saved or existing development notification preview; it does not mean a customer message was delivered. Bounded retries and idempotent preview creation do not establish exactly-once external delivery.

The frontend enables retry only on failed rows, prevents duplicate in-flight clicks, validates and matches acknowledgements to the requested event and count, and never automatically repeats the POST. Failed or uncertain requests require refreshing the event before another attempt. Confirmed requeueing refreshes the list and open history, remounts buttons with current data, and retains a confirmation message if the event disappears from the failed list or the subsequent list reload fails.

## Verification evidence

The following targeted checks passed during implementation; they are not a fresh run of every repository test:

- The outbox PostgreSQL suite passed **269 tests**, including stored-limit failure and expiry handling, exhausted-event selection and claim prevention, final allowed claims, stale allowances, and constraint enforcement.
- The admin PostgreSQL suite passed **35 tests**, including audit constraints, foreign keys, concurrent duplicate prevention, eligible and early-failure retry, stale/ineligible requests, and rollback on audit insertion failure.
- The selected admin HTTP suites passed **63 tests**, including **25 new retry HTTP tests**. They cover authentication, active staff permissions, UUID/body validation, verified actor recording, 404/409 responses, and generic server errors.
- The retry-request schema passed **28 unit tests**; the retry service permission boundary passed **3 unit tests**. Other worker/service unit checks passed as recorded during their individual changes.
- Browser checks passed for the retry response schema (**5 tests**), request function (**21 tests**), and button (**14 cases across the initial run and a corrected-selector rerun**).
- The affected panel, table, and history browser selection passed **57 tests**, including **6 new retry-panel tests** for refresh, current expected counts, eligible statuses, and confirmation after reload failure.
- API builds and frontend type checks passed alongside the relevant changes. Targeted lint, formatting, and whitespace checks passed. The latest frontend production build was before the retry button was mounted; it retained the existing bundle-size warning. A fresh full production build and full repository regression run have not been performed for this checkpoint.

Live verification was performed by the developer against local NestJS/PostgreSQL and Docker n8n, rather than the isolated browser mocks:

1. The previously exhausted event `e204aeac-f30b-4958-b492-174b49fd4e52` was retried from the admin UI. The POST returned **200**, `PENDING`, count **5**, and limit **6**.
2. The developer reported HTTP **200** for the additional delivery attempt.
3. A read-only PostgreSQL query returned one retry-audit row: count **5**, previous limit **5**, granted limit **6**, and the requesting admin's staff ID. Its saved timestamp was **2026-12-14 08:11:41.581+00**. The joined event was `DELIVERED` at count **6**.

The local audit query is evidence for that event, not a live test of every conflict, failure, or permission path. Those paths have targeted automated coverage. Preview duplication was verified at the earlier checkpoint; a fresh preview-count query was not part of this manual-retry live check. Audit records are created by the application without update/delete endpoints; database-level immutability against privileged operators is not claimed.

## Remaining Milestone 7 work

- Admin notification-preview inbox reads and UI.
- Overdue assessment follow-up scheduling, event handling, and n8n workflow.
- Importable workflow exports without secrets, plus clean-import verification.
- Consolidated regression verification and the milestone completion checkpoint.
- Deployed automation verification; all evidence above is local development evidence.

External customer delivery remains disabled. Application data still uses local PostgreSQL; hosted application PostgreSQL and deployed n8n remain unverified. See the [permission matrix and retry policy](permissions.md#automation-permissions) for the server-enforced boundaries.
