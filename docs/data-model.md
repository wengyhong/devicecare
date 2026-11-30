# Core data model

This is the initial design for DeviceCare's application-owned data. It describes responsibilities and relationships before implementing Prisma models. All business data and policies are fictional.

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

## Initial relationships and rules

- Device serial numbers are unique. Serial-number normalisation will be defined before implementing registration.
- A device has one purchase record in the initial release. Separating the records distinguishes the physical device from when and where it was sold.
- Each purchase belongs to one selling store. A store can have many purchases.
- A purchase can have multiple claims over time. Each claim references one purchase, which provides the basis for eligibility checks.
- Each claim identifies the staff member who submitted it. Assessments and decisions also identify their responsible staff members.
- StaffStoreAssignment links a staff profile to a store. A staff member may have multiple store assignments; a store may have multiple staff members. The permission matrix will define how these assignments constrain operations.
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

Return eligibility and warranty eligibility remain separate. Each policy must define its duration, inclusive or exclusive boundaries, and treatment of month-end and leap-day dates before implementation. Tests will cover date-only round trips, business midnight, and the relevant policy boundaries. These purchase-date conversions and eligibility behaviours are design decisions; they have not been implemented or verified yet.

## Decisions still to define

- The permission matrix, role representation, warehouse assignment, and who may record decisions.
- Fictional return and warranty eligibility policies, durations, and boundary cases, using the date and time conventions above. Return eligibility will remain separate from warranty eligibility.
- Field types, foreign keys, uniqueness constraints, indexes, timestamps, deletion behaviour, and concurrency handling.

These decisions must be defined before implementing the behaviour they govern. Attachments, automation events, and AI drafts will receive their own tables when those features are introduced. No database schema or migrations have been implemented by this document.
