# Operational dashboard

Milestone 6 dashboard definitions, agreed on **9 December 2026**, are implemented in the API and frontend. Verification evidence and remaining limitations are recorded below. The assessment target is fictional sample policy; it is not a statutory or manufacturer warranty requirement.

## Metrics

All metrics operate on claims permitted by the caller's current server-resolved access scope. Initial metrics cover all available history; date filters are deferred.

| Metric                  | Definition                                                                                                                                                                          |
| ----------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Open claims             | Count permitted claims whose status is not `RESOLVED`.                                                                                                                              |
| Claims by status        | Count permitted claims for each of `SUBMITTED`, `ASSESSMENT`, `DECISION_PENDING`, `ACTION_IN_PROGRESS`, and `RESOLVED`. Include zero counts.                                        |
| Claims by store         | Count permitted claims grouped by their purchase's store. Include only stores with at least one permitted claim; never include unscoped store totals.                               |
| Overdue assessments     | Count permitted claims in `SUBMITTED` or `ASSESSMENT` whose submission-based assessment deadline has passed.                                                                        |
| Average resolution time | Average elapsed hours between `createdAt` and `resolvedAt` for permitted `RESOLVED` claims with a non-null resolution timestamp. Return `null` when there are no qualifying claims. |

A `null` average means there is no resolved-claim duration to measure. A real average of zero hours is a valid numeric result. Keep decisions separate from workflow status: rejection is a decision that resolves a claim, so resolved rejections contribute to the resolution metric.

## Time and assessment target

- Use a fictional, configurable assessment target with an initial default of **48 elapsed hours after claim submission**. Submission time is `Claim.createdAt`.
- The assessment deadline is `createdAt + assessment target hours`. Weekends and holidays count; this is not a business-hours calculation.
- Capture one UTC reference time per dashboard request and reuse it for every deadline comparison in that response.
- A claim is overdue only when the reference time is strictly later than its deadline. Exactly at the deadline is not overdue. Claims beyond assessment are excluded from this metric regardless of age.
- Calculate each resolved claim's elapsed duration in milliseconds, average the durations, and convert to hours using `3,600,000` milliseconds per hour. Keep calculation precision in the API and round only for display.
- Use UTC instants for comparisons and ISO timestamps in API responses. No historical status reconstruction or selectable date window is included in the initial dashboard.

## Permission scope

Every protected dashboard request must use verified active staff access and the existing server-side claim-read scope, as defined in [the permission baseline](permissions.md).

| Role            | Permitted claims                                                                      |
| --------------- | ------------------------------------------------------------------------------------- |
| Admin           | All claims.                                                                           |
| Store staff     | Claims whose purchase belongs to one of the staff member's currently assigned stores. |
| Support staff   | Claims whose purchase belongs to one of the staff member's currently assigned stores. |
| Warehouse staff | Claims whose current assigned assessor is the staff member.                           |

Browser-supplied role, staff identity, store assignments, or store filters cannot broaden that scope. Frontend visibility is a convenience, not authorisation. Apply the same scope to every count, group, duration, and work queue.

An empty permitted claim set returns zero open/overdue counts, all five status counts set to zero, an empty store-group list, and a `null` resolution average. It must not fall back to global totals.

## Work queues

These attention queues operate within the caller's permitted claim scope and do not grant additional permissions. Apply the existing claim-read scope before the role-specific queue filter.

| Role            | Queue contents                                                                    |
| --------------- | --------------------------------------------------------------------------------- |
| Admin           | `SUBMITTED` claims with no assigned assessor, plus all `DECISION_PENDING` claims. |
| Warehouse staff | Their assigned claims in `SUBMITTED`, `ASSESSMENT`, or `ACTION_IN_PROGRESS`.      |
| Store staff     | All open claims in their currently assigned stores, for tracking progress.        |
| Support staff   | All open claims in their currently assigned stores, for reviewing case progress.  |

Order matching claims by `createdAt` ascending, then `id` ascending. This is oldest-submitted-claim ordering, not time since entry into the current status. The ID provides a deterministic tie-breaker when submission timestamps match.

Return at most **10 items**, alongside the **total number of matching claims before that limit**. An empty queue returns `items: []` and `total: 0`. Counts must include only claims permitted to the caller. The dashboard queue is a bounded preview; it does not introduce another paginated claims screen.

Warehouse queue items correspond to these existing actions:

| Status               | Next action                           |
| -------------------- | ------------------------------------- |
| `SUBMITTED`          | Start assessment.                     |
| `ASSESSMENT`         | Record assessment findings.           |
| `ACTION_IN_PROGRESS` | Record repair/replacement completion. |

Assigned warehouse claims in `DECISION_PENDING` remain within that user's read scope and contribute to applicable metrics, but are excluded from the work queue because they await an admin decision. Resolved claims are excluded from every work queue.

The admin queue highlights missing assessor assignments and decisions awaiting approval. It is not a complete list of every operation an admin may perform; for example, admins can also record repair/replacement completion through claim details.

Opening a queue item does not change its status or bypass the existing operation-level permissions, version checks, or transactions. Store/support queues support monitoring and review; they do not introduce customer messaging or additional assessment/decision rights.

## Implementation status

Checkpoint recorded on **9 December 2026**.

### Implemented behaviour

- `GET /api/dashboard` uses `StaffAuthGuard` to verify the session and resolve active staff access on the server. Every metric and queue query applies the existing claim-read scope.
- The response includes the generation timestamp, configured assessment SLA, five metrics, and a role-specific queue preview with its full matching total.
- Dashboard queries share a Prisma `RepeatableRead` transaction. One UTC reference time is reused for the response timestamp and overdue comparisons. Concurrent committed changes become visible on a subsequent request.
- The frontend validates the response with Zod and handles loading, empty, unauthenticated, forbidden, and failure states. Numeric resolution averages display to one decimal place; a zero average remains distinct from no resolved claims.
- The dashboard displays headline metrics, all five status counts, store totals, the fictional SLA, the update time, and role-specific queue actions. Layout checks cover mobile and desktop, with tablet coverage for status cards. Queue buttons support keyboard activation.
- Queue and claim-list selections open one shared claim-details panel. Opening a claim does not perform an assignment or status transition; existing authorised forms perform those operations.
- Successful claim creation, assessor assignment, assessment start/completion, decision recording, and action completion notify the workspace to reload both the dashboard and claim list. A manual refresh button is also available.

### Automated verification

These results record checks run during implementation; they do not claim a live Supabase integration test or a deployment verification.

- **84 dashboard PostgreSQL integration tests passed** against the isolated local test database. Coverage includes role/store/assessor scope, SLA boundaries, status and purchase/store counts, resolution averages, queue ordering and limits, transaction reads, and full response composition.
- A concurrency test committed a new claim between dashboard metric queries: the current response retained its original snapshot, and the next request included the claim.
- The full backend Jest suite passed before committing: **1,940 tests across 103 suites**. This includes unit, module, startup, and Supertest checks. HTTP checks used the real authentication guard with mocked token verification, staff lookup, and dashboard results; cases included all roles, invalid access, dependency failure, and browser-supplied identity/role fields. PostgreSQL integration tests use a separate command; their dashboard-specific result is recorded above.
- The **full browser suite passed: 1,017 tests**, including **22 new dashboard integration tests**. Browser tests use fictional data and mocked Auth/API/Storage services. Dashboard coverage includes runtime schemas, bearer-token requests, cancellation and stale responses, loading/error recovery, role action labels, shared details, assignment refresh, and responsive layouts.
- Frontend type checking, production build, targeted lint, and formatting checks passed. The API build passed with the full backend Jest run. The entire PostgreSQL integration suite was not rerun at this checkpoint; the 84-test dashboard database result is scoped separately above.

### User-reported live checks

The following checks were reported as matching expectations by the developer using the running development application; the assistant did not independently observe these browser sessions:

| Check                       | Reported result                                                                                                                                           |
| --------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Anonymous dashboard request | `401`, with a bearer-token-required message.                                                                                                              |
| Store-staff dashboard       | `200`, assigned-store totals, consistent open/status counts, and queue-to-details navigation matched expectations.                                        |
| Warehouse queue             | Assigned work and the Submitted/Assessment/Action in progress action labels matched; Decision pending and resolved claims were excluded.                  |
| Admin queue                 | Unassigned Submitted claims and Decision pending claims appeared with the expected action labels; other claims were excluded.                             |
| Assignment refresh          | Assigning a Submitted claim removed it from the admin queue and reduced the queue total without changing open/status counts; details showed the assessor. |

### Remaining limitations

- A separate live support-account dashboard check remains unverified. Support-role scopes and HTTP/browser behaviour have automated coverage.
- Resolution averages currently retrieve the matching claims' creation and resolution timestamps and calculate the average in application memory. Store totals group by purchase in PostgreSQL and combine those groups by store in memory. Memory and transfer costs grow with the number of matching records/groups; database-side aggregation would be preferable for larger datasets.
- Updates occur after successful changes made through this workspace or a manual dashboard refresh. There is no background polling or push update when another user changes a claim, and overdue counts advance only when the dashboard is reloaded.
- Metrics cover all available history. There are no selectable date filters, historical status reconstruction, or business-hours SLA calculations. The queue is a maximum-ten-item preview; the existing claim list remains the place to browse further records.
- Responsive and keyboard checks are focused tests, not a comprehensive accessibility audit or a production load test. Deployment and hosted application-database verification remain later work.

The assistant implemented requested components and tests and reviewed the developer's implementations. Verification is recorded separately from implementation, including the distinction between mocked browser checks, local PostgreSQL tests, and user-reported live results. This documentation update does not commit, push, or deploy the changes.
