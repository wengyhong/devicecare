# Claim workflow

This document defines the implemented first-release workflow. Registration, claim submission, scoped reads, assignment, assessment, decisions, and repair/replacement completion are implemented. Read-only saved work appears in claim details. See [the Milestone 4 closing review](milestone-4.md) for verification evidence and limitations.

## Status and decision

A claim starts in **Submitted**. Its status describes progress through the workflow:

**Submitted → Assessment → Decision Pending → Action In Progress → Resolved**

A decision records the authorised outcome: **repair**, **replacement**, or **rejection**. It is separate from status. A rejected claim resolves directly from Decision Pending because no repair or replacement action needs to be performed.

## Allowed transitions

| Current status     | Action              | Next status        | Requirement                                                                    |
| ------------------ | ------------------- | ------------------ | ------------------------------------------------------------------------------ |
| Submitted          | Begin assessment    | Assessment         | Assigned warehouse staff begins work.                                          |
| Assessment         | Complete assessment | Decision Pending   | Findings are recorded.                                                         |
| Decision Pending   | Decide repair       | Action In Progress | An authorised repair decision is recorded.                                     |
| Decision Pending   | Decide replacement  | Action In Progress | An authorised replacement decision is recorded.                                |
| Decision Pending   | Decide rejection    | Resolved           | An authorised rejection decision and a nonempty rejection reason are recorded. |
| Action In Progress | Complete action     | Resolved           | Completion details are recorded for the repair or replacement.                 |

Only the transitions listed above are allowed. No other skips, backward moves, or reopening are supported in the first release. Resolved claims are terminal.

## First-release rules

- Each claim has one assessment and one final decision. Reassessment and decision revisions are outside the first release.
- A decision can be recorded only after assessment completion, while the claim is Decision Pending.
- Repair and replacement decisions enter Action In Progress. The claim resolves only after completion details have been recorded.
- A rejection resolves the claim as part of recording the decision. It does not pass through Action In Progress and must retain its rejection reason.
- Recording a decision, changing the resulting claim status, recording resolution when applicable, and appending audit history must succeed or fail together in one database transaction.
- Other transitions must also record their related changes and append-only audit history atomically. History identifies the actor, action, time, and relevant changes.
- The server enforces allowed transitions and permissions. A browser requesting a new status does not authorise that change.
- The exact role permissions and claim-access scope must be defined in the permission matrix before implementing protected operations. Warehouse assignment alone does not grant decision authority.
- Concurrency handling must prevent conflicting requests from applying incompatible transitions or recording multiple final decisions.
- All operations use fictional policy. The initial version performs no real refunds, payment processing, or customer-message delivery.

## Assessor assignment

These first-release rules are implemented in the assignment service and API. Service/HTTP tests cover the request boundary, while PostgreSQL tests verify assignment history, rollback on history failure, and competing writes. The assignment frontend is covered by mocked browser tests, including reassignment with the refreshed claim version and current-assessor display. The developer confirmed live warehouse access to the assigned claim, its current assessor and assignment history, and absence of admin assignment controls. The developer subsequently confirmed assessment, decisions, and all resolution paths live; see the closing review for evidence boundaries.

- Only admins can assign or reassign an assessor.
- The target must be active warehouse staff.
- Assignment is allowed only while the claim is Submitted and leaves its status unchanged.
- The request must contain the version the admin last viewed (`expectedVersion`). A stale version produces HTTP 409 Conflict.
- Selecting the already assigned assessor returns the unchanged claim without incrementing its version or adding history. Admin access, target eligibility, version, and status checks still apply.
- A changed assignment increments the claim version and appends an `ASSESSOR_ASSIGNED` history entry at the new version, recording the previous and new assessor IDs. For an initial assignment, the previous assessor ID is `null`.
- The assignment update and history entry must succeed or fail together in one database transaction. The history actor is the admin making the change.
- The database update must check the expected version and Submitted status again to prevent a competing request from overwriting a newer change. If that conditional update changes no claim, the operation fails with HTTP 409 Conflict and creates no history entry.

## Beginning assessment

- `PATCH /api/claims/:id/assessment/start` accepts only `expectedVersion` in its body. Active warehouse staff may begin only their currently assigned Submitted claims. Admins cannot begin assessment under the single-role permission matrix.
- The service reads the claim through the assigned-assessor scope inside a transaction. Missing, unassigned, and other-assessor claims return the same HTTP 404; other caller roles return HTTP 403 before opening the transaction.
- The conditional update checks claim ID, current assessor, expected version, and Submitted status together. It changes the status to Assessment and increments the version. A stale version, incompatible status, version overflow, or lost update produces HTTP 409.
- The same transaction inserts an `ASSESSMENT_STARTED` event using the loaded claim's ID, previous status, and assigned assessor, the verified staff actor, and the computed next version. History IDs and timestamps use database defaults. The destination Assessment status and action remain explicit business rules. Failure to insert history rolls back the claim update.
- Repeating a start is rejected rather than generating another event. Starting assessment and reassigning the same claim version cannot both succeed.
- The frontend shows Begin assessment only for the assigned warehouse user viewing a Submitted claim. Confirmed success reloads details, history, and the claim list; a Submitted-filtered list removes the started claim. The server independently enforces permission and transition rules.
- Pending requests block repeat clicks. Errors require a refresh before another attempt; network and response failures are treated as uncertain outcomes. Refresh can discover a transition that saved before its response was lost. Late responses after closing details, changing claim, or signing out do not trigger UI refresh callbacks.
- Starting work changes claim status without saving assessment findings. Findings are saved by the completion operation below, using its own atomic transition to Decision Pending.

Backend tests cover the request schema, permission checks, transaction orchestration, and HTTP boundary. PostgreSQL tests verify real rollback and competing start/reassignment requests. Mocked browser tests cover request contracts, action visibility, pending/error states, recovery, and refreshed details/history/work queues. The developer confirmed live Assessment status and disappearance of the begin button after starting work.

## Completing and viewing an assessment

- `PATCH /api/claims/:id/assessment/complete` accepts only `expectedVersion` and `findings`. Findings are trimmed, must be nonempty, and may contain at most 4,000 characters. The server resolves the assessor from verified staff access.
- Only the currently assigned warehouse staff member can complete a claim in Assessment. A conditional update checks assignment, version, and status before advancing to Decision Pending. It increments the version, inserts the unique Assessment record, and appends `ASSESSMENT_COMPLETED` history in one transaction. Any write failure rolls back all related changes.
- History records the saved assessment ID and findings, previous status from the loaded claim, verified actor, and computed next status/version. Repeated or competing completions cannot overwrite findings or create multiple assessments.
- The findings form is visible only to the assigned warehouse user in Assessment. Pending writes and confirmed completion block repeat submissions. Validation errors permit correction while retaining notes; conflicts, access errors, and uncertain outcomes require refresh. Success reloads details, history, and the claim list, removing the form and updating filtered queues.
- Claim details return the saved assessment or `null`. The read-only Assessment section shows findings with preserved line breaks, the recorded assessor's current display name, and completion time displayed locally from its stored UTC timestamp. It reads the Assessment record rather than reconstructing findings from audit history. Staff names are joined from current profiles; assessor IDs preserve attribution.
- Assessment details inherit the owning claim's permission scope. Private Auth identities are not returned. Findings and names are rendered as escaped text. Inactive assessor profiles remain attributable in the read-only record; activation is enforced separately for callers and new work.

Backend/HTTP tests cover validation, permissions, response mapping, and errors. PostgreSQL tests verify three-write rollback, competing completions, saved-assessment reads, and cross-store denial. Mocked browser tests cover request/form behaviour, visibility, refreshed saved findings, escaped text, and UTC/local-time display. The developer confirmed live completion, Decision Pending status, the read-only assessment, completion history, and persistence after reloading. The developer subsequently confirmed decision and resolution paths live.

## Journey checks

Decision recording uses `POST /api/claims/:id/decision` (201), with the current version and outcome. Repair/replacement enter Action In Progress; rejection requires a trimmed 1–2,000 character reason and resolves immediately. Only Admin may decide.

Action completion uses `PATCH /api/claims/:id/action/complete` (200), with the current version and trimmed, nonempty completion details of at most 4,000 characters. Only Admin or the assigned warehouse staff member may complete repair/replacement work. It resolves the claim and appends `ACTION_COMPLETED` history in the same transaction. Completion notes are stored once in that event and projected into the read-only claim-details section. Resolved claims cannot transition again.

| Outcome     | Complete path                                                             | Final information                                                  |
| ----------- | ------------------------------------------------------------------------- | ------------------------------------------------------------------ |
| Repair      | Submitted → Assessment → Decision Pending → Action In Progress → Resolved | Assessment, repair decision, completion details, and history.      |
| Replacement | Submitted → Assessment → Decision Pending → Action In Progress → Resolved | Assessment, replacement decision, completion details, and history. |
| Rejection   | Submitted → Assessment → Decision Pending → Resolved                      | Assessment, rejection decision, rejection reason, and history.     |

These paths are covered by application transaction/HTTP tests and developer-reported live checks. Browser feature tests use mocked services. Real-service Playwright journeys now verify repair, replacement, rejection and cross-store denial. See [journey verification](journey-tests.md) for evidence and limitations. See [the core data model](data-model.md) for entity responsibilities and date/time conventions. The fictional [sample policy](sample-policy.md) defines eligibility durations and boundaries; server-side eligibility checks and boundary tests are implemented.
