# Core data model

This describes DeviceCare's implemented application-owned core model and its original design decisions. All business data and policies are fictional.

## Entities

| Entity               | Purpose                                                                                                      |
| -------------------- | ------------------------------------------------------------------------------------------------------------ |
| Store                | Retail location associated with purchases and staff assignments.                                             |
| StaffProfile         | Application staff record linked to a Supabase Auth identity.                                                 |
| StaffStoreAssignment | Links staff to their permitted stores.                                                                       |
| Device               | Physical device identified by a unique serial number.                                                        |
| PurchaseRecord       | Links a device to its selling store, purchase date, and warranty terms.                                      |
| Claim                | References a purchase and records its current status and submitting staff member.                            |
| Assessment           | Records a claim's warehouse findings and the assessor.                                                       |
| Decision             | Records a claim's repair, replacement, or rejection outcome, including who decided and any rejection reason. |
| ClaimHistory         | Append-only record of claim changes, actor, and time.                                                        |
| Attachment           | Claim photo metadata, uploader, private object reference, and upload lifecycle state.                        |

## Initial relationships and rules

- Device serial numbers are unique. Registration and lookup trim and uppercase serials, accepting ASCII letters, digits, and hyphens.
- A device has one purchase record in the initial release. Separating the records distinguishes the physical device from when and where it was sold.
- Each purchase belongs to one selling store. A store can have many purchases.
- A purchase can have multiple claims over time. Each claim references one purchase, which provides the basis for eligibility checks.
- Each claim identifies the staff member who submitted it. Assessments and decisions also identify their responsible staff members.
- StaffStoreAssignment links a staff profile to a store. A staff member may have multiple store assignments; a store may have multiple staff members. The [permission matrix](permissions.md) defines how these assignments constrain operations.
- Claim status and decision outcome are separate. Recording a rejection requires a reason. The [claim workflow](claim-workflow.md) defines allowed paths, including direct resolution after rejection.
- Each claim initially has one assessment and one final decision. Reassessment and decision revisions are outside the first release.
- ClaimHistory is append-only through application operations and records who changed what and when.
- Prisma migrations manage application-owned tables. Supabase manages Auth identities separately; StaffProfile links an authenticated identity to application data. Authentication alone does not grant application permissions.

## Date and time conventions

DeviceCare distinguishes exact instants from business calendar dates. UTC is used to exchange instants; date-based business rules use the applicable local calendar date.

| Kind of value                                        | Database representation             | API representation                | Meaning                                                            |
| ---------------------------------------------------- | ----------------------------------- | --------------------------------- | ------------------------------------------------------------------ |
| Audit timestamp, such as `createdAt` or `assignedAt` | PostgreSQL `timestamptz(3)`         | UTC ISO 8601 string ending in `Z` | The exact instant an event happened, with millisecond precision.   |
| Purchase date, named `purchasedOn`                   | PostgreSQL `date`                   | `YYYY-MM-DD`                      | The purchase's business calendar date, without a time or timezone. |
| "Today" for eligibility                              | Calculated when evaluating a policy | Internal calendar date            | The date in the business timezone at the evaluation instant.       |

All fictional stores initially use `Asia/Kuala_Lumpur` as the business timezone. Display audit instants in the relevant local timezone. Do not derive the business date by simply taking the date portion of a UTC timestamp.

For example, `2026-11-26T17:00:00Z` is 1 AM on November 27 in Malaysia. At that instant, the business date is `2026-11-27`, even though the UTC date is still November 26. Eligibility must use the business date.

The purchase date is not a timestamp to convert between timezones. A recorded `purchasedOn` value of `2026-11-27` must remain that date when stored, retrieved, and displayed.

When Prisma requires a JavaScript `Date` for a date-only field, use UTC midnight as its transport representation. This is an adapter convention, not a claim that the purchase occurred at midnight UTC. Date-only values must be formatted through their UTC components rather than local timestamp formatting. The API will validate actual calendar dates and convert them explicitly at the database boundary.

Return eligibility and warranty eligibility remain separate. [DeviceCare Sample Policy v1](sample-policy.md) defines the fictional durations, inclusive boundaries, and treatment of month-end and leap-day dates. Purchase-date conversion and round trips are implemented and tested; eligibility calculations, business-midnight handling, and policy-boundary enforcement are implemented and tested.

## Implemented integrity and later extensions

Eleven Prisma migrations define the core models, role/activation fields, attachment metadata, foreign keys, uniqueness, indexes, timestamps, and additional SQL checks. Migration SQL remains the source of truth for constraints Prisma cannot express. Claim version checks and conditional transaction updates prevent conflicting application transitions.

History is append-only through application operations. Completion details are stored in the action-completed history event and projected into claim details; they are not duplicated in a separate table. Direct database modifications remain possible and are a deployment-hardening concern.

Assessment and final decision records have unique claim relationships. Resolution is terminal in application rules; repair/replacement require completion notes while rejection requires a reason. See [the workflow](claim-workflow.md) and [Milestone 4 review](milestone-4.md).

Attachments reference their claim and uploader with restrictive foreign keys. Bucket/object-path pairs are unique. SQL checks enforce supported MIME types, sizes from 1 through 5,242,880 bytes, nonblank object references, and an availability timestamp exactly when status is `AVAILABLE`. `PENDING` and `CLEANUP_PENDING` describe incomplete/recoverable uploads. Claim/date, uploader, and lifecycle/update-time indexes support listing and cleanup. Photo objects live in private Supabase Storage; application metadata remains local. See [the attachment workflow](private-attachments.md).

Automation events and AI drafts will receive tables when their features are introduced. Supabase Auth and Storage configuration is managed separately from Prisma application-table migrations.
