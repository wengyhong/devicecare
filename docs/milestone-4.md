# Milestone 4: core claim journey

Review date: **4 December 2026**. All devices, stores, notes, and policies are fictional.

## Implemented behaviour

The application supports device/purchase registration and scoped lookup, claim submission, filtered and paginated lists, details, history, assessor assignment, assessment start/completion, final decisions, and repair/replacement completion. Claim details display the current assessor and read-only assessment, decision, and completion notes.

| Outcome     | Path after assessment                            | Resolution requirement                                                        |
| ----------- | ------------------------------------------------ | ----------------------------------------------------------------------------- |
| Repair      | Decision Pending → Action In Progress → Resolved | Admin decision, then completion notes from Admin or assigned warehouse staff. |
| Replacement | Decision Pending → Action In Progress → Resolved | Admin decision, then completion notes from Admin or assigned warehouse staff. |
| Rejection   | Decision Pending → Resolved                      | Admin decision with a nonblank rejection reason.                              |

Resolved claims are terminal. There is one assessment and one final decision per claim; revisions, reopening, unassignment, and reassignment after Submitted are outside this release.

## HTTP operations

All routes below use the `/api` prefix and verified active staff access. The [permission matrix](permissions.md) defines the operation and record scope.

| Method and route                        | Purpose                                                                         |
| --------------------------------------- | ------------------------------------------------------------------------------- |
| `POST /devices`                         | Register a device and its purchase atomically.                                  |
| `GET /devices/registration-stores`      | List stores where the caller may register purchases.                            |
| `GET /devices/lookup?serialNumber=...`  | Look up a purchase by normalised serial number.                                 |
| `POST /claims`                          | Submit an eligible claim and initial history atomically.                        |
| `GET /claims`                           | Read a scoped, filtered, paginated queue.                                       |
| `GET /claims/:id`                       | Read authorised claim details and saved work.                                   |
| `GET /claims/:id/history`               | Read history, newest claim version first.                                       |
| `GET /claims/assignable-assessors`      | List active warehouse staff for Admin assignment.                               |
| `PATCH /claims/:id/assessor`            | Assign/reassign while Submitted.                                                |
| `PATCH /claims/:id/assessment/start`    | Assigned warehouse staff starts assessment.                                     |
| `PATCH /claims/:id/assessment/complete` | Assigned warehouse staff saves findings.                                        |
| `POST /claims/:id/decision`             | Admin records repair, replacement, or rejection; returns 201.                   |
| `PATCH /claims/:id/action/complete`     | Admin or assigned warehouse staff records completion and resolves; returns 200. |

Write bodies are strict runtime-validated objects. Transition writes include `expectedVersion`; assessment and completion notes are trimmed and limited to 4,000 characters, rejection reasons to 2,000. Decisions accept an outcome rather than a destination status. The server determines actors, timestamps, next statuses, and next versions.

Expected errors use NestJS HTTP responses: 400 invalid input, 401 invalid/missing session, 403 denied operation, 404 missing or out-of-scope record, and 409 conflicting version or workflow state. Signing-key dependency failures return 503; unexpected database failures return a generic 500.

## Transactions, concurrency, and history

Related database writes run in one Prisma transaction. Conditional updates recheck version and status, with assignment checks for warehouse writes. An unsuccessful conditional update returns 409 without history. Version overflow is rejected. PostgreSQL tests cover rollback when later writes fail and competing requests with a single successful transition. Queue items and counts use a Repeatable Read transaction; individual claim reads remain scoped.

History records the verified actor, prior/new statuses, incremented claim version, UTC event time, and relevant changes. Application code only inserts history: there are no update/delete routes or production history mutation calls. This satisfies application-level append-only history, not tamper-proof storage. Direct database credentials can still update/delete rows; database privilege separation or triggers are deferred hardening. Unique claim/version pairs and restrictive foreign keys provide additional integrity checks.

Completion notes are stored once in `ACTION_COMPLETED.changes.completionDetails`. Claim details select the latest completion event through the owning claim's permission scope and expose notes, public actor fields, and the event timestamp. The display uses the event time; `Claim.resolvedAt` records the resolution instant from the same transaction and may differ slightly. Historical display names come from current profiles; actor IDs preserve attribution. Rejections do not create an action-completion record.

The frontend validates API responses, retains notes on errors, blocks duplicate pending submissions, and requires manual refresh after uncertain writes. It does not retry writes automatically. Success reloads details, history, and queues. Late responses after unmounting or signing out do not refresh the current UI. Notes are rendered as escaped text with line breaks preserved.

## Verification evidence

The developer reported live verification of registration and duplicate serial rejection, claim submission, assessor assignment, assessment start/completion, repair decisions, rejection resolution with a reason, repair completion, replacement completion, and persisted read-only completion notes. The reported checks included expected HTTP statuses and persistence after reload.

The assistant completed the closing checks on 4 December 2026:

| Check                                                | Result                                                           |
| ---------------------------------------------------- | ---------------------------------------------------------------- |
| Complete backend suite                               | 1,506 tests passed across 58 suites.                             |
| Complete PostgreSQL suite                            | 264 tests passed across 11 suites; all 10 migrations up to date. |
| Complete Chromium suite                              | 742 tests passed across 32 files.                                |
| App and browser-test TypeScript checks               | Passed.                                                          |
| Repository ESLint                                    | Passed.                                                          |
| API and frontend production builds                   | Passed.                                                          |
| Changed/new file formatting and Git whitespace check | Passed.                                                          |

The closing review added five HTTP checks confirming that history-editing routes are unavailable even with an Admin bearer token. Existing database tests verify permission scope, policy boundaries, invalid transitions, conflicting writes, and transaction rollback. The frontend bundle advisory remains non-blocking: 631.17 kB minified JavaScript, 175.42 kB gzip.

Browser tests use intercepted Auth/API responses; PostgreSQL tests use the isolated local test database. Neither establishes deployed integration behaviour. The recorded live results above were reported by the developer, separately from assistant-run automated checks.

## Remaining limitations and later work

- A live two-store access-denial walkthrough is not recorded; automated API and PostgreSQL tests cover scope denial.
- Browser tests cover feature journeys with mocked services. A complete real-service Playwright journey remains Milestone 9 work.
- History is returned without pagination, and the small assessor directory is unpaginated.
- Direct database tamper resistance and production database privileges require deployment hardening.
- Initial Admin/demo provisioning uses guarded local scripts/manual setup; staff-management screens and APIs are not implemented.
- Hosted application PostgreSQL, private Storage, n8n, AI, application Docker images, CI, and deployment are later milestones. Supabase Auth is live; application data still uses local Docker PostgreSQL.
- The frontend build has a non-blocking JavaScript bundle-size advisory.
- There are no real refunds, payments, or customer-message deliveries.

The Milestone 4 outcome is a complete authorised claim journey without AI or automation. Milestone 5 introduces private claim photos and attachment authorisation.
