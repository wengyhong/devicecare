# Claim workflow

This document defines the first-release workflow for DeviceCare's fictional returns and warranty process. It is a design specification; the claim models, transition enforcement, and permission checks have not been implemented yet.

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

## Journey checks

| Outcome     | Complete path                                                             | Final information                                                  |
| ----------- | ------------------------------------------------------------------------- | ------------------------------------------------------------------ |
| Repair      | Submitted → Assessment → Decision Pending → Action In Progress → Resolved | Assessment, repair decision, completion details, and history.      |
| Replacement | Submitted → Assessment → Decision Pending → Action In Progress → Resolved | Assessment, replacement decision, completion details, and history. |
| Rejection   | Submitted → Assessment → Decision Pending → Resolved                      | Assessment, rejection decision, rejection reason, and history.     |

These paths were reviewed against the transition table. They have not yet been verified through application tests. See [the core data model](data-model.md) for entity responsibilities and date/time conventions. The fictional [sample policy](sample-policy.md) defines eligibility durations and boundaries; server-side eligibility checks remain to be implemented and verified.
