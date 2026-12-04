# Permissions

This document defines DeviceCare's first-release permission baseline. Supabase sign-in, backend token verification, active staff-profile resolution, and the protected current-staff endpoint are implemented. The role matrix specifies the business-operation rules to enforce as those operations are built; claim, assessment, decision, and cross-store access checks are not implemented yet.

## Implemented authentication boundary

- `GET /api/auth/me` is protected by `StaffAuthGuard`. The guard extracts the bearer token, verifies it through `SupabaseTokenService`, and resolves application access through `StaffAccessService` before the controller runs.
- Token verification checks the ES256 signature using the configured Supabase project's public signing keys, issuer, audience, expiration, and required application claims. Anonymous sessions are rejected.
- The verified user UUID resolves `StaffProfile.authUserId`. A missing or inactive profile cannot obtain staff access.
- An active profile can view its own staff ID, application role, and current store IDs, including an empty store-assignment list. This endpoint does not grant access to any business record.
- Roles and assignments are read from PostgreSQL on each protected request. Client-supplied identities, roles, assignments, and editable Auth metadata do not establish application authority.
- Missing, invalid, or expired tokens return **401**. Missing or inactive staff profiles return **403**. Token-verification dependency failures return **503**. Staff lookup database failures remain internal errors and are not translated into invalid-token responses.
- `GET /api/health` remains public and reports liveness without claiming database readiness.

Backend unit and HTTP tests cover the authentication boundary, error handling, and server-owned authority. Browser tests cover sign-in, session restoration, staff-access responses, sign-out, and failure handling with fictional sessions and mocked dependencies. The walkthrough also verified live sign-in, a missing-profile denial, active profile access, one assigned store, and sign-out followed by sign-in. These checks do not establish business-operation or cross-store enforcement.

## Supabase and database access

The frontend uses hosted Supabase Auth. Application tables currently reside in local Docker PostgreSQL and are accessed through NestJS and Prisma. Application tables have not been migrated to hosted Supabase PostgreSQL.

The development project's **Enable Data API** setting was confirmed disabled in the Supabase dashboard, and live Auth still worked afterward. A request to `/rest/v1/` returned **401 Secret API key required**; that OpenAPI-root response does not verify that table access is disabled. Direct access to hosted application tables remains unverified and must be checked when those tables are deployed. This hosted-project setting is managed separately from Prisma migrations.

## Role matrix

Each staff profile has one application role initially. The following matrix is the planned first-release policy. A role permits an operation only within the scope shown below; these business operations and their permission enforcement are not yet implemented.

| Operation                                         | Store staff     | Warehouse staff | Support staff   | Admin      |
| ------------------------------------------------- | --------------- | --------------- | --------------- | ---------- |
| Register devices and purchases                    | Assigned stores | No              | No              | All stores |
| Look up devices and purchases by serial           | Assigned stores | No              | No              | All stores |
| Submit claims                                     | Assigned stores | No              | No              | All stores |
| View claims and history                           | Assigned stores | Assigned claims | Assigned stores | All claims |
| Assign or reassign warehouse assessor             | No              | No              | No              | All claims |
| Begin and complete assessment                     | No              | Assigned claims | No              | No         |
| Record repair, replacement, or rejection decision | No              | No              | No              | All claims |
| Record action completion and resolve              | No              | Assigned claims | No              | All claims |
| Prepare customer reply drafts                     | No              | No              | Assigned stores | All claims |
| Manage staff roles and store assignments          | No              | No              | No              | Yes        |

Admins manage assessment assignment but cannot act as warehouse assessors under this single-role baseline. Warehouse staff must be assigned the claim to begin or complete its assessment. An assignment target must be an eligible warehouse staff profile; assigning a claim does not grant its recipient a different role.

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

Store-scoped device lookup must follow the linked purchase and its store. A device without a purchase has no derived store scope; it must not become visible to all store staff by default. The registration operation will authorise the selected store and create the device and purchase together in a transaction.

The device lookup operation for registration and claim submission has the following rules, to enforce when its endpoint is implemented:

- The owning store is derived from `Device.purchase.storeId`, rather than a store ID supplied by the browser.
- Store staff can find only devices whose purchases belong to their currently assigned stores.
- Missing devices, devices without a purchase, and devices outside the caller's store scope return the same **404** response. This avoids revealing whether another store has registered a serial number.
- Admins can look up any device with a purchase, regardless of store assignment. Devices without a purchase also return **404** for admins.
- Warehouse and support staff receive **403** for this operation.

These rules apply to this device lookup operation. Warehouse access to device details through an assigned claim will follow the separate assigned-claim rules; it does not grant access to this lookup operation. Lookup permissions are defined here but are not yet implemented or verified.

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

These scenarios define future business-operation tests, not claims that claim or cross-store access is already enforced. Authentication tests verify that request-supplied identity and permission values are ignored and that current profile activation, role, and store assignments determine the current-staff response. The business-record scenarios above still require implementation and verification. See [the data model](data-model.md) for the supporting relationships.

Initial Admin provisioning and staff-management screens or APIs remain unimplemented. Guarded development commands provision the fictional store-staff profile and its store assignment; they are development tools, not an authorised staff-management feature. Deployment must also verify direct hosted-table access restrictions before application data is made available remotely.
