# Permissions

This document defines DeviceCare's first-release permission baseline. Authentication, device registration/lookup, claim submission, scoped claim list/detail/history reads, admin assessor-directory/assignment, and assessment start/completion are implemented in the API and frontend. Final Admin decisions and authorised action completion are also implemented. See [the Milestone 4 closing review](milestone-4.md).

## Implemented authentication boundary

- `GET /api/auth/me` is protected by `StaffAuthGuard`. The guard extracts the bearer token, verifies it through `SupabaseTokenService`, and resolves application access through `StaffAccessService` before the controller runs.
- Token verification checks the ES256 signature using the configured Supabase project's public signing keys, issuer, audience, expiration, and required application claims. Anonymous sessions are rejected.
- The verified user UUID resolves `StaffProfile.authUserId`. A missing or inactive profile cannot obtain staff access.
- An active profile can view its own staff ID, application role, and current store IDs, including an empty store-assignment list. This endpoint does not grant access to any business record.
- Roles and assignments are read from PostgreSQL on each protected request. Client-supplied identities, roles, assignments, and editable Auth metadata do not establish application authority.
- Missing, invalid, or expired tokens return **401**. Missing or inactive staff profiles return **403**. Token-verification dependency failures return **503**. Staff lookup database failures remain internal errors and are not translated into invalid-token responses.
- `GET /api/health` remains public and reports liveness without claiming database readiness.

Backend unit and HTTP tests cover the authentication boundary, error handling, and server-owned authority. Browser tests cover sign-in, session restoration, staff-access responses, sign-out, and failure handling with fictional sessions and mocked dependencies. The walkthrough also verified live sign-in, a missing-profile denial, active profile access, one assigned store, and sign-out followed by sign-in. These checks do not establish business-operation or cross-store enforcement.

## Implemented claim-read boundary

- `GET /api/claims`, `GET /api/claims/:id`, and `GET /api/claims/:id/history` use the existing authentication guard and a shared server-side claim scope. Store/support staff are limited to currently assigned stores through the purchase; warehouse staff are limited to claims assigned to their staff ID; admins can read all claims.
- Detail/history queries combine the requested UUID and permission scope. Missing and inaccessible claims return the same **404 Claim not found** response. A permitted existing claim without history returns an empty array.
- History is ordered by `claimVersion` descending so the latest event appears first, including when timestamps are equal. The response includes action, status change, actor ID/display name, UTC timestamp, and recorded JSON changes. Auth identities and unrelated profile fields are not selected. Display names come from the current profile; the stored actor ID remains the historical attribution.
- The history panel loads within claim details, has independent refresh/error handling, and renders recorded notes as escaped text. Closing details, selecting another claim, or signing out cancels pending history requests and ignores late results.
- Backend unit/HTTP tests, PostgreSQL integration tests, and mocked browser tests cover these reads. Integration tests include cross-store denial and assessor reassignment. The developer confirmed live warehouse access to an assigned claim, its current assessor and assignment history, and absence of admin assignment controls. Live cross-store denial and an automated real-service multi-role browser journey remain unverified. No history-editing endpoint is provided, and production code only inserts events. Every implemented transition writes audit history atomically. Direct database tamper resistance is not implemented.

## Implemented assessor assignment boundary

- Claim details include the current assessor's application ID and display name, or `null` when unassigned. The UI shows the current name or "Not assigned". This field describes the stored assignment even if the assessor later becomes inactive; it does not make that person eligible for a new assignment. It remains protected by the claim's existing read scope, and no Auth identity or other profile fields are returned.
- `GET /api/claims/assignable-assessors` requires authenticated, active admin access and returns an array containing only active warehouse staff IDs and display names, sorted by name then ID. Admins do not need store assignments. An empty directory returns `[]` with HTTP 200. The directory is currently unpaginated for the portfolio's small staff dataset.
- `PATCH /api/claims/:id/assessor` requires the same admin access, a UUID claim ID, and a strict body containing `assessorId` and `expectedVersion`. Browser-supplied actor, role, and status fields cannot establish authority and are rejected in the body.
- The service rechecks target eligibility when assigning; appearing in an earlier directory response does not guarantee that a target is still eligible. Assignment is limited to Submitted claims and does not change their status.
- A changed assignment increments the claim version and appends an `ASSESSOR_ASSIGNED` event with the admin actor and previous/new assessor IDs in the same transaction. Version conflicts return HTTP 409. Selecting the current eligible assessor with the current claim version returns HTTP 200 without a write or history event.
- Service and HTTP tests cover permissions, response fields, validation, empty results, and dependency failures. PostgreSQL tests verify directory filtering/ordering, assignment/reassignment, rollback on history failure, and competing assignment requests. Mocked browser tests cover the selector, form, admin/Submitted visibility, details/history refresh, and the updated current-assessor display after reassignment. The developer confirmed the live warehouse assigned-claim access check; live reassignment races and cross-store denial remain unverified.

## Implemented assessment-start boundary

- `PATCH /api/claims/:id/assessment/start` uses `StaffAuthGuard` and accepts a strict body containing only `expectedVersion`. The guard resolves active staff access from the verified Auth identity before the service runs.
- Only warehouse staff may begin assessment. The scoped lookup requires the current claim assignment to match their staff profile ID, independently of store membership. Admin, store, and support roles are denied. Missing or inaccessible claims return HTTP 404.
- The transaction's conditional update checks assignment, Submitted status, and version again before advancing to Assessment and appending `ASSESSMENT_STARTED` history. PostgreSQL tests verify rollback and conflicting start/reassignment requests. HTTP tests cover permission, validation, conflict, and error boundaries.
- Frontend role/assignment checks control button visibility only. The server revalidates every request. Mocked browser tests verify visibility, cancellation of late UI callbacks, error recovery, and details/history/list refresh. The developer confirmed the live assessment-start walkthrough.

## Implemented assessment-completion boundary

- `PATCH /api/claims/:id/assessment/complete` uses the same authentication boundary. Its strict body contains only `expectedVersion` and trimmed, nonempty findings of at most 4,000 characters. Assessor identity and destination status are server-owned.
- Only the current assigned warehouse staff member may complete a claim in Assessment. The transaction checks assignment/status/version again, advances to Decision Pending, inserts one Assessment record, and appends matching completion history atomically. Concurrent or repeated completions cannot revise saved findings or create duplicate assessments.
- The claim-details API includes the saved assessment with findings, UTC creation/completion time, assessor ID, and the recorded assessor's current display name, or `null` before completion. This relation inherits the claim read scope: store/support access follows assigned stores, warehouse access follows current claim assignment, and admins may read all claims. Only public assessor fields are selected and returned, including when a historical assessor profile is now inactive.
- The frontend displays the assessment read-only for permitted claim viewers and shows findings entry only to the assigned warehouse user in Assessment. UI visibility does not authorise the request; NestJS enforces the write boundary. Backend/HTTP, real PostgreSQL, and mocked browser tests cover these boundaries. The developer confirmed live completion and persisted saved-assessment display. Live cross-store denial remains unverified; the developer confirmed decision and resolution paths live.

## Supabase and database access

Decision recording is Admin-only and requires Decision Pending, completed assessment, no prior decision, and the current claim version. Action completion permits Admin or the assigned warehouse staff member and requires Action In Progress, a repair/replacement decision, no resolution timestamp, and the current version. Both operations save status/version changes and history atomically. Strict bodies reject browser-supplied authority fields. Read-only decisions and completion notes inherit the owning claim's scope and expose only public staff fields. The developer confirmed these operations and persistence live; automated tests separately cover scope denial, rollback, and competing requests.

The frontend uses hosted Supabase Auth. Application tables currently reside in local Docker PostgreSQL and are accessed through NestJS and Prisma. Application tables have not been migrated to hosted Supabase PostgreSQL.

The development project's **Enable Data API** setting was confirmed disabled in the Supabase dashboard, and live Auth still worked afterward. A request to `/rest/v1/` returned **401 Secret API key required**; that OpenAPI-root response does not verify that table access is disabled. Direct access to hosted application tables remains unverified and must be checked when those tables are deployed. This hosted-project setting is managed separately from Prisma migrations.

## Role matrix

Each staff profile has one application role initially. A role permits an operation only within the scope shown below. The core device/claim operations, including decision recording and action completion, and AI summary/reply operations enforce these rules. Staff-management operations remain future work.

| Operation                                              | Store staff     | Warehouse staff | Support staff   | Admin      |
| ------------------------------------------------------ | --------------- | --------------- | --------------- | ---------- |
| Register devices and purchases                         | Assigned stores | No              | No              | All stores |
| Look up devices and purchases by serial                | Assigned stores | No              | No              | All stores |
| Submit claims                                          | Assigned stores | No              | No              | All stores |
| View claims and history                                | Assigned stores | Assigned claims | Assigned stores | All claims |
| Generate claim summaries                               | Assigned stores | Assigned claims | Assigned stores | All claims |
| List eligible warehouse assessors                      | No              | No              | No              | Yes        |
| Assign or reassign warehouse assessor                  | No              | No              | No              | All claims |
| Begin assessment                                       | No              | Assigned claims | No              | No         |
| Complete assessment                                    | No              | Assigned claims | No              | No         |
| Record repair, replacement, or rejection decision      | No              | No              | No              | All claims |
| Record action completion and resolve                   | No              | Assigned claims | No              | All claims |
| Generate, view, edit, and review customer reply drafts | No              | No              | Assigned stores | All claims |
| Manage staff roles and store assignments               | No              | No              | No              | Yes        |

Admins manage assessment assignment but cannot act as warehouse assessors under this single-role baseline. Warehouse staff must be assigned the claim to begin or complete its assessment. An assignment target must be an eligible warehouse staff profile; assigning a claim does not grant its recipient a different role.

## AI permissions

Summary generation follows the claim read scope. Reply generation, reads, edits, and human review require active Support staff within assigned stores or Admin across claims. Store and Warehouse staff cannot perform draft operations. NestJS enforces these permissions; frontend visibility does not establish authority.

The server derives facts, policy, roles, assignments, generation metadata, and reviewer identity from verified access and server-owned sources. Provider keys stay in NestJS. Missing and inaccessible claims/drafts return 404 within a permitted operation; a role without draft permission receives 403. Nested draft operations match both claim and draft IDs.

Editing/review require the inspected draft version and a current source claim version. Editing clears approval. Review records the current staff ID/time and increments the draft version without changing the claim or sending a message. Multiple drafts may be reviewed independently, but outdated drafts require regeneration before editing or review. Conflicting or repeated reviews are rejected rather than approving unseen content.

See [AI behaviour and evidence](ai-assistance.md) and the [Milestone 8 checkpoint](milestone-8.md) for API/database tests and local live checks. AI does not decide eligibility, select outcomes, or exercise staff authority autonomously. Administrative staff management/provisioning remains outside this feature.

## Automation permissions

Milestone 7 permission baseline, agreed on **10 December 2026** and locally verified through **15 December 2026**. Claim submission enqueues its event in the same transaction as the claim and initial history. The API implements authenticated callbacks, idempotent preview processing, bounded delivery retries, expired-lease recovery, admin event and preview reads, audited manual retry, and scheduled overdue follow-ups.

| Operation                                        | Allowed caller                                                                                               |
| ------------------------------------------------ | ------------------------------------------------------------------------------------------------------------ |
| Submit a claim and enqueue its event             | Store staff within their assigned stores, or admin across stores, under the existing claim-submission rules. |
| Process an event into a notification preview     | n8n using a dedicated server-only callback credential.                                                       |
| View the development inbox and failed-event list | Authenticated, active admin, resolved on the server.                                                         |
| Manually retry a failed event                    | Authenticated, active admin; the service must also verify that the event is eligible for retry.              |
| Claim queued work and record delivery attempts   | Internal backend worker; no public endpoint.                                                                 |

- Staff access tokens, including admin tokens, do not grant callback access. The callback has a separate service-to-service authentication boundary; a staff role supplied in a request cannot establish that authority.
- NestJS-to-n8n webhook delivery and n8n-to-NestJS callbacks use separate credentials. Credentials remain server-side and outside frontend code, URLs, logs, committed environment files, and workflow exports. Examples use placeholders; callback processing must not be enabled without its configured credential.
- The receiver accepts only an event reference and loads the stored event and its claim/store references from PostgreSQL. Request-supplied claim IDs, store IDs, roles, or actor identities cannot broaden access or redirect processing to another claim. Stored event type, version, and payload are validated before creating a preview.
- Notification processing uses the event ID as its idempotency identity. Repeated delivery returns the existing preview without creating another record or replacing its saved content. The unique `NotificationPreview.eventId` constraint supports this boundary; service, HTTP, and PostgreSQL tests cover validation, duplicate processing, concurrency, and rollback.
- Notification previews do not send customer messages. A `processed` confirmation means the preview record was persisted or already existed. The worker marks an event `DELIVERED` only after accepting the matching confirmation and atomically completing its active delivery attempt. This confirms a development preview, not customer-message delivery.
- The worker starts when outgoing delivery is configured. Configuration requires separate outgoing and callback credentials. Each cycle recovers at most one expired lease and dispatches at most one pending event; cycles do not overlap within a worker. HTTP delivery runs outside database transactions. Conditional updates check lease ownership, expiry, and, where used for retry decisions, the attempt count. A stale worker cannot overwrite a newer lease.
- Automatic delivery allows five total attempts, including the first attempt. Retryable failures use delays of 5, 10, 20, and 40 seconds; timing also includes HTTP duration and polling. Non-retryable failures or an exhausted attempt budget leave the event `FAILED`. An expired lease records an unknown outcome as `LEASE_EXPIRED`, then reschedules or fails the event under the same attempt budget. Event IDs remain stable across retries, and attempt numbers are never reset. This design controls duplicates; it does not promise exactly-once external delivery.
- Event reads, inbox reads, and manual retries enforce active admin access in NestJS on every request. Frontend visibility is only a convenience. The overdue scanner is an internal worker and has no public enqueue endpoint.

### Manual retry policy

Agreed and implemented on **14 December 2026**. Local delivery after manual retry and its saved audit record were verified. See [the admin automation checkpoint](automation.md) for implementation details, evidence, and remaining limits.

- Only an authenticated, active admin, resolved on the server, may request a manual retry. Only an event currently in `FAILED` is eligible.
- Each accepted request authorises one additional delivery attempt. Persist that allowance so the worker can enforce it, including when an event failed before exhausting its initial automatic attempt budget. Manual retry does not start another automatic retry cycle.
- Preserve the event ID, deduplication key, lifetime attempt count, and all previous delivery attempts. Attempt numbers continue increasing; never reset the counter.
- Record the requesting staff identity and request time using server-verified identity and server time. Save the audit record, additional allowance, and requeue operation in one transaction.
- Requeue the event for the existing worker. The manual-retry HTTP endpoint does not contact n8n directly or mark delivery successful.
- Use a conditional update against the failed state and expected lifetime attempt count so concurrent or repeated requests for the same failed state cannot grant multiple additional attempts. A later failure requires a fresh request against its new attempt count.
- If the additional attempt fails or its lease expires, return the event to `FAILED` without an automatic retry. A valid matching success confirmation completes the event under the existing delivery rules.

### Automation checkpoint evidence

At the 11 December checkpoint, the local workflow used n8n **3.5.6** and the sequence **Webhook → HTTP Request → Respond to Webhook**. Separate Header Auth credentials protected each direction. The submission callback accepted `{ eventId }`, persisted or found the preview, and returned its confirmation before n8n responded to the sender. The current export and its credential setup are documented in the [automation completion checkpoint](automation.md#import-the-local-n8n-workflow).

- Manual and automatic delivery returned the same notification ID for the same event. PostgreSQL confirmed one preview despite repeated processing.
- The local n8n test webhook rejected both missing and incorrect credentials with **403**. The published local endpoint also rejected a request without credentials.
- During an n8n outage, a new claim remained `SUBMITTED` with its initial history and durable outbox event. One event exhausted five attempts and remained `FAILED` with no preview. A second event recovered after n8n restarted: attempts one through three failed, attempt four succeeded with HTTP **200**, and PostgreSQL confirmed a cleared lease and exactly one preview.
- The backend regression suite passed **2,335 tests across 118 suites** at this checkpoint. The full isolated PostgreSQL suite passed **697 tests across 14 suites**, including **246 outbox tests**. Worker tests cover delayed startup, disabled configuration, repeated cycles, no overlap, controlled error logging, retrying cycles after errors, and shutdown that waits for active work before database disconnection. Repository lint and formatting, the API build, and Docker Compose configuration checks also passed before the checkpoint commit.

The [15 December completion checkpoint](automation.md) records the admin event list, attempt history, authorised manual retry, preview inbox, overdue follow-ups, and a clean import of both workflow branches. All delivery evidence is for local development notification previews. Deployed automation remains unverified, and no customer messages were sent.

## Admin management

This section defines the permission baseline for planned store and staff-assignment management. The management screens and endpoints are not yet implemented or verified.

| Operation                                 | Allowed role |
| ----------------------------------------- | ------------ |
| List stores for administration            | Admin        |
| Create a store                            | Admin        |
| List staff and their store assignments    | Admin        |
| Assign or unassign a staff member's store | Admin        |

- Every management operation requires an authenticated, active Admin, resolved by NestJS through the existing staff authentication boundary. Store, warehouse, and support staff are denied these administrative operations. Browser-supplied roles cannot grant access.
- The administrative store list is separate from the existing registration-store selector. Store staff retain access to their permitted selling stores for device registration; that selector does not grant administrative access.
- Store creation requires a unique store code and a name. Staff-assignment management operates on existing application staff profiles and stores; it does not create Supabase Auth accounts or provision the first Admin.
- A staff member may belong to multiple stores. Assigning or unassigning one store changes only that membership. Current assignments are loaded on each protected request, so subsequent store-scoped access follows the updated assignments.
- Removing a store assignment preserves purchase records, claim ownership, and historical actor references. Warehouse claim access continues to follow the assigned-assessor rule independently of store membership.

## Identity and server-owned authority

- The backend authenticates callers to the current-staff endpoint by verifying a Supabase access token. Future protected operations must use the same authentication boundary and enforce their operation-specific permissions.
- The verified token's user identity is used to resolve `StaffProfile.authUserId` and obtain the application profile.
- Application roles and store assignments are resolved from server-side database records. Browser-supplied user IDs, role labels, store IDs, or editable Auth user metadata do not establish authority.
- A valid Supabase session alone does not grant application permissions. The caller must have a recognised staff profile and an applicable application role and scope.
- Every protected read and write must enforce permissions in NestJS. Frontend button visibility and route navigation are conveniences, not security boundaries.
- Any operation not explicitly allowed is denied. Future attachment, automation, and AI operations need their own explicit permission rules before implementation.

## Access scopes

### Assigned stores

For store and support staff, assigned stores are the current `StaffStoreAssignment` rows associated with the authenticated staff profile. Store-scoped operations must verify the target store against these assignments.

A claim's owning store is obtained through `Claim.purchaseRecordId` and `PurchaseRecord.storeId`. An arbitrary store ID supplied by the browser must not override that relationship. Registration must authorise the target selling store, and submission must authorise the store of the referenced purchase.

Store-scoped device lookup follows the linked purchase and its store. A device without a purchase has no derived store scope and is not exposed through this lookup. Registration authorises the selected store and creates the device and purchase together in a transaction.

The implemented device lookup operation for registration and claim submission enforces these rules:

- The owning store is derived from `Device.purchase.storeId`, rather than a store ID supplied by the browser.
- Store staff can find only devices whose purchases belong to their currently assigned stores.
- Missing devices, devices without a purchase, and devices outside the caller's store scope return the same **404** response. This avoids revealing whether another store has registered a serial number.
- Admins can look up any device with a purchase, regardless of store assignment. Devices without a purchase also return **404** for admins.
- Warehouse and support staff receive **403** for this operation.

These rules apply to the device lookup operation. Warehouse access to device details through an assigned claim follows the separate assigned-claim rules; it does not grant access to this lookup operation. Automated tests cover lookup permissions; a live multi-store walkthrough remains unverified.

### Assigned claims

Warehouse scope requires both the warehouse role and `Claim.assignedAssessorId` matching the authenticated application staff profile's ID. Store membership alone does not give warehouse staff access to an unassigned claim.

An authorised warehouse assignment can grant access to a claim from a store outside that staff member's store assignments. The matching claim assignment is the scope rule for warehouse work. Admins control this assignment.

### Admin scope

Admins can access all claims and stores for the operations explicitly allowed by the matrix. Admin scope does not bypass workflow rules or permit operations marked No. In particular, an admin must not submit assessment findings while impersonating another staff member.

## Workflow and historical attribution

- Permissions are necessary alongside the [claim workflow](claim-workflow.md). They do not make every action valid in every status.
- Decisions require completed assessment and Decision Pending status. Only Admin can record them under this matrix.
- Repair and replacement enter Action In Progress. Only the assigned warehouse staff member or Admin may record the required action-completion details and resolve the claim.
- A rejection requires a nonblank reason and resolves as part of the authorised decision operation. It does not require the separate action-completion operation.
- Resolved claims are terminal. Assessment/decision revisions and reopening remain outside the first release.
- The server derives audit actors from the authenticated staff profile, rather than accepting an actor identity chosen by the browser.
- A store transfer changes the staff member's current store-based access. It does not rewrite claim ownership, purchase records, or historical actor references.
- An assessor reassignment changes warehouse claim access. The previously assigned assessor does not retain access merely because they previously worked on the claim.

## Review scenarios

| Scenario                                                             | Expected result                                                                       |
| -------------------------------------------------------------------- | ------------------------------------------------------------------------------------- |
| Store staff assigned only to Store A request Store B's claim.        | Denied, including direct API access using the claim ID.                               |
| Support staff assigned only to Store A request Store B's history.    | Denied. History follows the claim's access scope.                                     |
| Warehouse staff request a claim assigned to another assessor.        | Denied, even if they belong to its store.                                             |
| Warehouse staff request a claim assigned to them from another store. | Allowed for the warehouse operations in the matrix, subject to workflow requirements. |
| Store staff send `role: Admin` or another user's ID in a request.    | Those values do not grant authority.                                                  |
| Admin attempts to record an assessment.                              | Denied under the single-role baseline.                                                |
| Assigned warehouse staff attempt to record a rejection decision.     | Denied; decision authority belongs to Admin.                                          |
| Admin records a rejection with an empty reason.                      | Rejected by the decision rules despite having role permission.                        |
| Staff move from Store A to Store B.                                  | Access follows current assignments; historical attribution stays unchanged.           |

Automated tests now cover the implemented device, claim submission/read, assessor assignment, and assessment start/completion permission boundaries, including cross-store claim/history/assessment denial and current assessor assignment. Authentication tests verify that request-supplied identity and permission values do not establish authority. Decision and resolution scenarios now have service, HTTP, PostgreSQL, and mocked browser tests. See [the data model](data-model.md) for the supporting relationships.

Initial Admin provisioning and staff-management screens or APIs remain unimplemented. Guarded development commands provision the fictional store-staff profile and its store assignment; they are development tools, not an authorised staff-management feature. Deployment must also verify direct hosted-table access restrictions before application data is made available remotely.
