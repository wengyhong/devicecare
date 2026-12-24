# DeviceCare API reference

Reference for the implemented HTTP API, checked against controllers, request schemas and services on 24 December 2026. Examples are illustrative and use fictional identifiers; they are not captured live responses. Setup, policy rationale and verification evidence remain in the linked feature guides.

## Base URLs

| Environment               | Base URL                                   |
| ------------------------- | ------------------------------------------ |
| Default local development | `http://127.0.0.1:3001/api`                |
| Local n8n demonstration   | `http://127.0.0.1:4001/api`                |
| Hosted                    | `https://devicecare-dogm.onrender.com/api` |

Endpoint paths below are relative to the base URL: `GET /health` means `GET /api/health`. NestJS applies the `api` prefix in [application setup](../apps/api/src/app.ts). Local addresses assume the matching environment configuration; the n8n demonstration uses port 4001 instead of the default 3001.

## Authentication

Protected staff endpoints require this HTTP header:

```http
Authorization: Bearer <SUPABASE_ACCESS_TOKEN>
```

`<SUPABASE_ACCESS_TOKEN>` is a placeholder for the signed-in user's access token. Never publish a real token or commit it to source control.

NestJS verifies the token and resolves the caller's active staff profile, role and store assignments from PostgreSQL. Authentication establishes identity; each protected operation also enforces its action permissions and record scope. A valid sign-in does not grant access to every claim. See the [permission matrix](permissions.md).

## Health

`GET /health` requires no authentication and returns HTTP **200** on success.

Example response, with an illustrative timestamp:

```json
{
  "status": "ok",
  "service": "devicecare-api",
  "version": "0.1.0",
  "timestamp": "2026-12-24T00:00:00.000Z",
  "checks": {
    "application": "up",
    "database": "not_checked"
  }
}
```

The timestamp is generated for each response. This endpoint confirms HTTP liveness; it does not query PostgreSQL or establish database readiness, Auth connectivity or availability of other integrations. The response is defined in [HealthController](../apps/api/src/health/health.controller.ts).

## Current staff

`GET /auth/me` requires a bearer token and an active application staff profile. Any active staff role may call it; no request body is needed. A successful response returns HTTP **200**.

Example response using fictional UUIDs:

```json
{
  "staffId": "11111111-1111-4111-8111-111111111111",
  "role": "STORE_STAFF",
  "storeIds": ["22222222-2222-4222-8222-222222222222"]
}
```

| Field      | Meaning                                                                                             |
| ---------- | --------------------------------------------------------------------------------------------------- |
| `staffId`  | Application `StaffProfile.id`, distinct from the Supabase Auth user ID.                             |
| `role`     | Server-resolved `STORE_STAFF`, `WAREHOUSE_STAFF`, `SUPPORT_STAFF` or `ADMIN`.                       |
| `storeIds` | Store UUIDs from the staff profile's assignments. The array may be empty; its order is unspecified. |

The frontend calls this endpoint after sign-in to obtain application staff access. A successful response does not grant every operation or claim: business endpoints enforce their own role and record-scope rules. In particular, an active Store staff profile can return HTTP 200 with no assigned stores while still lacking access to store-scoped claims.

### Errors

| HTTP status | Condition                                                                                                          | Message                                     |
| ----------- | ------------------------------------------------------------------------------------------------------------------ | ------------------------------------------- |
| `401`       | Missing or malformed bearer header.                                                                                | `A bearer token is required`                |
| `401`       | Token validation rejects an invalid or expired token.                                                              | `Invalid or expired access token`           |
| `403`       | No matching staff profile, or the profile is inactive.                                                             | `Staff access is not enabled`               |
| `503`       | Token verification fails for a reason not classified as an invalid token, such as a signing-key retrieval failure. | `Authentication is temporarily unavailable` |

Example inactive/missing-profile response:

```json
{
  "message": "Staff access is not enabled",
  "error": "Forbidden",
  "statusCode": 403
}
```

Unexpected staff-profile database failures are not mapped to the token-verification `503` response; they propagate to NestJS's exception handling and normally return HTTP `500`. The controller also has a defensive `401` check if the guard has not populated staff access.

Sources: [AuthController](../apps/api/src/auth/auth.controller.ts), [StaffAuthGuard](../apps/api/src/auth/staff-auth.guard.ts), [bearer-header parsing](../apps/api/src/auth/read-bearer-token.ts) and [StaffAccessService](../apps/api/src/auth/staff-access.service.ts).

## Shared conventions

- Send JSON request bodies with `Content-Type: application/json`, except for photo uploads, which use multipart form data.
- Route IDs are UUIDs. Dates such as `purchasedOn` use `YYYY-MM-DD`; audit timestamps are ISO 8601 UTC instants. See [date and eligibility conventions](data-model.md) and [fictional policy](sample-policy.md).
- Request schemas reject unknown fields. Required text is trimmed and must remain nonempty. Query pagination values are coerced from strings; JSON numeric fields must be numbers.
- Paginated responses have `{ items, total, page, pageSize }`. Supported list endpoints use `page` from 1 to 10,000 (default 1), and `pageSize` from 1 to 100 (default 20).
- Claim reads are scoped: Admin sees all claims; Store/Support staff see assigned stores; Warehouse staff see assigned claims. Out-of-scope single records normally return the same `404` as missing records. Disallowed caller roles return `403`.
- Claim mutations requiring `expectedVersion` take the current claim version returned by details or a successful mutation. Claim versions are positive integers up to 2,147,483,647. A stale version, invalid workflow state or exhausted version counter returns `409`. Refresh before deciding whether to retry.
- Claim submission and photo upload do not expose a general client idempotency key. If a connection fails after a write, inspect the saved records before repeating it.

Typical errors are `400` for request validation, `401` for invalid authentication, `403` for denied operations, `404` for missing/out-of-scope records, `409` for conflicts, and `500` for unexpected failures. Some integrations and policy checks add the errors described below. Messages are operation-specific, not a stable machine-readable error-code catalogue.

The [Zod validation pipe](../apps/api/src/common/zod-validation.pipe.ts) returns this shape for schema errors; details vary with the failing input:

```json
{
  "statusCode": 400,
  "error": "Bad Request",
  "message": "Request validation failed",
  "details": [
    { "field": "description", "message": "Illustrative validation detail" }
  ]
}
```

UUID route parsing and multipart errors use NestJS's own error handling and need not include `details`.

## Devices and purchases

All three endpoints below require active **Admin** or **Store staff** access. Store staff are limited to their assigned stores. Sources: [controller](../apps/api/src/devices/devices.controller.ts), [registration schema](../apps/api/src/devices/register-device.schema.ts) and [service](../apps/api/src/devices/devices.service.ts).

### Registration stores

`GET /devices/registration-stores` → **200**.

Returns an array of `{ id, code, name }`, sorted by store code. Admin receives all stores; Store staff receive their assigned stores, possibly an empty array. This is a selector endpoint, not a store-management API.

### Register a device

`POST /devices` → **201**.

```json
{
  "storeId": "22222222-2222-4222-8222-222222222222",
  "serialNumber": "DEMO-DEVICE-001",
  "brand": "Fictional Devices",
  "modelName": "Demo Phone",
  "purchasedOn": "2026-12-01",
  "warrantyMonths": 12
}
```

| Field                | Validation                                                                                       |
| -------------------- | ------------------------------------------------------------------------------------------------ |
| `storeId`            | UUID of an existing permitted store.                                                             |
| `serialNumber`       | Trimmed 1–100 characters; ASCII letters, digits and hyphens; normalised to uppercase and unique. |
| `brand`, `modelName` | Trimmed 1–100 characters each.                                                                   |
| `purchasedOn`        | Valid ISO calendar date, without a time or offset.                                               |
| `warrantyMonths`     | JSON integer, 1–2,147,483,647.                                                                   |

Device and purchase creation use one atomic Prisma nested write. Neither is retained alone if the write fails.

```json
{
  "id": "33333333-3333-4333-8333-333333333333",
  "serialNumber": "DEMO-DEVICE-001",
  "brand": "Fictional Devices",
  "modelName": "Demo Phone",
  "purchase": {
    "id": "44444444-4444-4444-8444-444444444444",
    "storeId": "22222222-2222-4222-8222-222222222222",
    "purchasedOn": "2026-12-01",
    "warrantyMonths": 12
  }
}
```

Operation-specific errors: `403` for denied registration/store access; `404` with `Store not found`; `409` with `Device registration conflicts with an existing record` for uniqueness conflicts, including an existing serial. Registration does not itself establish claim eligibility.

### Look up a device

`GET /devices/lookup?serialNumber=DEMO-DEVICE-001` → **200**, with the same response shape as registration.

Serial validation and uppercase normalisation match registration. Missing devices, devices without a purchase and purchases outside the caller's store scope return `404` with `Device not found`. No partial serial search is implemented.

## Claims

Sources: [controller](../apps/api/src/claims/claims.controller.ts), [service](../apps/api/src/claims/claims.service.ts), [read scope](../apps/api/src/claims/claim-read-scope.ts) and [workflow](claim-workflow.md).

Status values are `SUBMITTED`, `ASSESSMENT`, `DECISION_PENDING`, `ACTION_IN_PROGRESS`, `RESOLVED`. Claim types are `RETURN` and `WARRANTY`; decisions are separately `REPAIR`, `REPLACEMENT`, `REJECTION`.

### Submit a claim

`POST /claims` → **201**. Admin or Store staff; Store staff must have access to the purchase's store.

```json
{
  "purchaseRecordId": "44444444-4444-4444-8444-444444444444",
  "type": "WARRANTY",
  "description": "Fictional device does not power on."
}
```

`purchaseRecordId` must be a UUID; `description` is trimmed, 1–2,000 characters. The API evaluates eligibility using the server's UTC business date and the recorded purchase; the caller supplies neither status nor actor. Claim, initial history and submission outbox event commit in one transaction.

```json
{
  "id": "55555555-5555-4555-8555-555555555555",
  "purchaseRecordId": "44444444-4444-4444-8444-444444444444",
  "type": "WARRANTY",
  "status": "SUBMITTED",
  "description": "Fictional device does not power on.",
  "version": 1,
  "createdAt": "2026-12-24T00:00:00.000Z"
}
```

Missing/out-of-scope purchases return `404` with `Purchase not found`. Ineligible purchases return `422` with `The purchase is outside the eligible period for this claim type`. Return and warranty eligibility are separate; passing eligibility permits assessment and does not approve an outcome.

### List claims

`GET /claims?page=1&pageSize=20&status=SUBMITTED` → **200**. All active staff roles, within their read scope.

Pagination follows shared conventions; `status` is optional and must be one of the five status values. Only these three query fields are supported. Items are ordered by `createdAt` descending, then `id` descending.

```json
{
  "items": [
    {
      "id": "55555555-5555-4555-8555-555555555555",
      "type": "WARRANTY",
      "status": "SUBMITTED",
      "createdAt": "2026-12-24T00:00:00.000Z",
      "serialNumber": "DEMO-DEVICE-001",
      "store": { "code": "KL001", "name": "DeviceCare Demo Central" }
    }
  ],
  "total": 1,
  "page": 1,
  "pageSize": 20
}
```

### Claim details

`GET /claims/:id` → **200**. All active staff roles, within their read scope; missing/out-of-scope claims return `404`.

| Response field                                   | Shape                                                                                                                      |
| ------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------- |
| `id`, `type`, `status`, `description`, `version` | Claim identity, business values and current concurrency version.                                                           |
| `createdAt`, `updatedAt`, `resolvedAt`           | UTC timestamps; `resolvedAt` may be `null`.                                                                                |
| `assignedAssessor`                               | `null` or `{ id, displayName }`.                                                                                           |
| `assessment`                                     | `null` or `{ id, assessorId, findings, createdAt, assessor: { id, displayName } }`.                                        |
| `decision`                                       | `null` or `{ id, outcome, rejectionReason, createdAt, decidedBy: { id, displayName } }`; reason is nullable.               |
| `completion`                                     | `null` or `{ completionDetails, completedAt, completedBy: { id, displayName } }`, derived from recorded action completion. |
| `purchase`                                       | `{ id, purchasedOn, warrantyMonths, device: { serialNumber, brand, modelName }, store: { code, name } }`.                  |

Assessment, decision and completion are not fabricated when no corresponding record exists. Staff display names reflect the current joined profiles. Attachments, drafts and full history are loaded through their separate endpoints.

### Claim history

`GET /claims/:id/history` → **200**, an array ordered by `claimVersion` descending. It uses claim-read permissions and returns `404` for missing/out-of-scope claims.

Each entry is `{ id, claimVersion, action, fromStatus, toStatus, createdAt, actor: { id, displayName }, changes }`. Initial submission has `fromStatus: null`. Actions are `CLAIM_SUBMITTED`, `ASSESSOR_ASSIGNED`, `ASSESSMENT_STARTED`, `ASSESSMENT_COMPLETED`, `DECISION_RECORDED` and `ACTION_COMPLETED`.

`changes` is an action-specific JSON object, not a single uniform DTO. For example, assignment records previous/current assessor IDs; action completion records `completionDetails`. History has no public edit/delete endpoint.

### Assessor selection and assignment

`GET /claims/assignable-assessors` → **200**, Admin only. Returns active Warehouse profiles as an array of `{ id, displayName }`, sorted by display name and ID. Use these application staff IDs rather than Supabase Auth IDs.

`PATCH /claims/:id/assessor` → **200**, Admin only, while the claim is `SUBMITTED`:

```json
{
  "assessorId": "66666666-6666-4666-8666-666666666666",
  "expectedVersion": 1
}
```

`assessorId` must identify an active Warehouse profile. Returns `{ id, status, version, assignedAssessorId }`. Reassignment is supported before assessment starts. Assigning the same assessor with the current version is a no-op, with no added history/version increment. Unassignment with `null` is not supported. Missing claim/eligible assessor returns `404`; stale versions or incompatible states return `409`.

### Assessment, decision and action completion

These mutations update the claim and append history atomically. Each requires the current `expectedVersion`. Repeating a completed transition does not repeat the work successfully.

| Method and path                         | Caller                            | Required current status                                           | Body in addition to `expectedVersion`            | Success                      |
| --------------------------------------- | --------------------------------- | ----------------------------------------------------------------- | ------------------------------------------------ | ---------------------------- |
| `PATCH /claims/:id/assessment/start`    | Assigned Warehouse staff          | `SUBMITTED`                                                       | None.                                            | **200**, `ASSESSMENT`.       |
| `PATCH /claims/:id/assessment/complete` | Assigned Warehouse staff          | `ASSESSMENT`                                                      | `findings`: trimmed 1–4,000 characters.          | **200**, `DECISION_PENDING`. |
| `POST /claims/:id/decision`             | Admin                             | `DECISION_PENDING`, completed assessment and no existing decision | `outcome`; `rejectionReason` only for rejection. | **201**; see outcomes below. |
| `PATCH /claims/:id/action/complete`     | Admin or assigned Warehouse staff | `ACTION_IN_PROGRESS` with Repair/Replacement decision             | `completionDetails`: trimmed 1–4,000 characters. | **200**, `RESOLVED`.         |

Admin does not substitute for the assigned Warehouse staff in starting/completing assessment. Support and Store staff cannot perform these transitions. An unassigned or other-assessor claim is outside a Warehouse caller's scope and returns `404`.

Repair decision example:

```json
{ "expectedVersion": 4, "outcome": "REPAIR" }
```

Rejection example:

```json
{
  "expectedVersion": 4,
  "outcome": "REJECTION",
  "rejectionReason": "Fictional assessment recorded damage outside the sample policy."
}
```

Repair/Replacement enter `ACTION_IN_PROGRESS`; Rejection requires a trimmed 1–2,000 character reason and immediately enters `RESOLVED`. Supplying a rejection reason for Repair/Replacement is rejected as an unknown field. Recording a decision also enqueues `decision.recorded` in the same transaction.

Response shapes:

- Start: `{ id, status, version, assignedAssessorId }`.
- Complete assessment: `{ id, status, version, assignedAssessorId, assessment: { id, assessorId, findings, createdAt } }`.
- Record decision: `{ id, status, version, resolvedAt, decision: { id, outcome, rejectionReason, decidedById, createdAt } }`.
- Complete action: `{ id, status, version, resolvedAt }`.

`resolvedAt` is `null` on Repair/Replacement decisions and a UTC timestamp on Rejection or completed action. Invalid state/version or competing update returns `409`; validation returns `400`. No reopening or arbitrary status-setting endpoint exists.

## Dashboard

`GET /dashboard` → **200**. All active staff roles; all metrics respect claim-read scope. No query filter is defined.

| Field                    | Meaning                                                                                                                                   |
| ------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------- |
| `generatedAt`            | UTC reference time for this response.                                                                                                     |
| `assessmentSlaHours`     | Configured fictional SLA in hours.                                                                                                        |
| `openClaims`             | Claims not `RESOLVED`.                                                                                                                    |
| `claimsByStatus`         | Object containing all five status keys and their counts, including zeroes.                                                                |
| `claimsByStore`          | Array of `{ storeId, code, name, count }` for stores represented by scoped claims, sorted by code.                                        |
| `overdueAssessments`     | Scoped `SUBMITTED`/`ASSESSMENT` claims created strictly before `generatedAt - SLA`; equality is not overdue.                              |
| `averageResolutionHours` | Mean elapsed time from creation to resolution for scoped resolved claims, or `null` if there are none.                                    |
| `workQueue`              | `{ total, items }`; up to 10 oldest actionable entries. Items have `{ id, type, status, createdAt, serialNumber, storeCode, storeName }`. |

Admin queue entries are unassigned Submitted claims and Decision Pending claims. Warehouse entries are assigned Submitted, Assessment and Action In Progress claims. Support entries are scoped open claims. Store staff currently have an empty action queue; their scoped claims remain available in lists and metrics. Multiple reads share a `RepeatableRead` transaction. See [metric definitions](dashboard.md) and [response interface](../apps/api/src/dashboard/dashboard-summary.ts).

## Private claim photos

Sources: [controller](../apps/api/src/attachments/attachment.controller.ts), [service](../apps/api/src/attachments/attachment.service.ts) and [policy](private-attachments.md).

| Method and path                                             | Success | Access and response                                                                                                                        |
| ----------------------------------------------------------- | ------- | ------------------------------------------------------------------------------------------------------------------------------------------ |
| `GET /claims/:claimId/attachments`                          | **200** | Claim-read scope; available attachments as an array of `{ id, mimeType, sizeBytes, createdAt }`, newest first.                             |
| `POST /claims/:claimId/attachments`                         | **201** | Admin, store-scoped Store staff or assigned Warehouse staff, before resolution. Returns `{ id, claimId, mimeType, sizeBytes, createdAt }`. |
| `GET /claims/:claimId/attachments/:attachmentId/access-url` | **200** | Claim-read scope; available attachment belonging to that claim. Returns `{ url, expiresInSeconds: 60 }` with `Cache-Control: no-store`.    |

Upload uses `multipart/form-data` with exactly one `file` part, no additional fields. The frontend's multi-photo selection makes separate requests; the endpoint is not a batch upload. Supported detected formats are JPEG, PNG and WebP, 1–5,242,880 bytes inclusive. The API inspects file bytes rather than trusting the browser's MIME type or filename.

PowerShell example against the default local API, after privately setting a signed-in user's token in `$env:DEVICECARE_ACCESS_TOKEN`:

```powershell
curl.exe --request POST `
  "http://127.0.0.1:3001/api/claims/55555555-5555-4555-8555-555555555555/attachments" `
  --header "Authorization: Bearer $env:DEVICECARE_ACCESS_TOKEN" `
  --form "file=@C:/path/to/fictional-photo.png"
```

Replace the fictional claim ID and file path. Let curl set the multipart boundary; do not manually set `Content-Type`. Keep token values and unredacted network headers out of recordings.

Errors include `400` for missing/unreadable/empty photo or malformed multipart input, `413` for oversized files, `415` for unsupported detected format, `409` for a resolved claim or upload finalisation conflict, and `503` for unconfigured/unavailable Storage. `404` covers missing/out-of-scope claims or unavailable/out-of-scope attachments. There is no public attachment deletion endpoint. Storage upload is not one atomic transaction with PostgreSQL; pending metadata and internal cleanup handle abandoned work. A signed URL is a short-lived capability: expiry limits future URL use, but does not retract bytes already downloaded or cached.

## AI summaries and reply drafts

Sources: [summary controller](../apps/api/src/ai/claim-summary.controller.ts), [draft controller](../apps/api/src/ai/reply-draft.controller.ts), [draft service](../apps/api/src/ai/reply-draft.service.ts) and [AI guide](ai-assistance.md).

### Generate a summary

`POST /claims/:id/summary` → **200**, no request body. All active staff roles within claim-read scope. Returns `{ mode, summary: { overview, keyEvents, outstandingAction } }`.

`mode` is `mock` or `gemini`. `overview` is trimmed 1–600 characters; `keyEvents` contains up to five trimmed 1–240 character strings; `outstandingAction` is `null` or trimmed 1–240 characters. The summary is not saved as a claim decision or status change.

### Reply draft lifecycle

All draft endpoints require **Admin** or store-scoped **Support staff**. Claim access and sources are checked on the server.

| Method and path                                 | Body                                                | Success                                                                |
| ----------------------------------------------- | --------------------------------------------------- | ---------------------------------------------------------------------- |
| `POST /claims/:id/reply-drafts/preview`         | None.                                               | **200**, unsaved preview plus `previewToken`.                          |
| `POST /claims/:id/reply-drafts`                 | `{ "previewToken": "<TOKEN_FROM_PREVIEW>" }`        | **201**, saved draft with initial `PENDING_REVIEW` and version 1.      |
| `GET /claims/:id/reply-drafts`                  | None.                                               | **200**, latest 20 saved drafts, newest first, each with `isOutdated`. |
| `PATCH /claims/:id/reply-drafts/:draftId`       | `expectedVersion`, `subject`, `body`, `references`. | **200**, updated draft; version increments and review is cleared.      |
| `POST /claims/:id/reply-drafts/:draftId/review` | `{ "expectedVersion": 1 }`                          | **200**, draft with `REVIEWED`, reviewer/time and incremented version. |
| `DELETE /claims/:id/reply-drafts/:draftId`      | `{ "expectedVersion": 1 }`                          | **204**, no response body; deletion record retained.                   |

Draft `expectedVersion` refers to the **draft's** version. It is separate from `claimVersion`, which records the claim snapshot used for generation. Draft versions are positive JSON integers.

Preview fields are `id`, `claimId`, `claimVersion`, `generatedById`, `subject`, `body`, `references`, `mode`, `providerModel`, `promptVersion`, `policyVersion`, and `previewToken`. The API binds the token to the generating staff user and claim. Save accepts a nonempty token up to 65,536 characters, not a caller-supplied replacement preview object. Unsaved previews become invalid after an API process restart; generate again. Repeated saves of an existing preview return its saved draft; replay cannot recreate a draft recorded as deleted.

Saved drafts contain the preview fields except `previewToken`, plus `reviewedById`, `reviewStatus`, `version`, `reviewedAt`, `createdAt`, `updatedAt`. `reviewedById`/`reviewedAt` are nullable and `providerModel` is nullable in mock mode. Only the list response adds `isOutdated`, calculated against the current claim version.

Content constraints: `subject` trimmed 1–200 characters, `body` trimmed 1–6,000 characters, `references` 1–20 entries. Each reference is one of:

```json
[
  { "source": "claim", "field": "status" },
  { "source": "history", "historyId": "77777777-7777-4777-8777-777777777777" },
  { "source": "policy", "sectionId": "independent-checks-and-human-decisions" }
]
```

Allowed claim fields: `type`, `status`, `assessment.findings`, `decision.outcome`, `decision.rejectionReason`. Allowed policy sections: `return-eligibility`, `warranty-eligibility`, `independent-checks-and-human-decisions`. History IDs and other references must be available in the authorised context; a syntactically valid fictional ID is not sufficient. See [reference schema](../apps/api/src/ai/reply-draft.schema.ts).

Outdated drafts cannot be edited or marked reviewed. Stale versions, already-reviewed review requests and claim changes before saving return `409`. Invalid/unusable preview tokens or unavailable edit references return `400`; missing/out-of-scope claims/drafts return `404`. Repeated deletion of a known deleted draft returns `204` after claim authorisation. Generation can return `503` for missing provider configuration or `502` for provider, timeout or generated-output failures. The current Gemini request timeout is 10 seconds; it does not define an end-to-end HTTP latency guarantee.

Human review is an explicit application action; the API cannot establish that a person actually checked every statement. Neither saving, reviewing nor copying sends a customer message. There is no customer-send endpoint.

## Admin automation operations

All routes in this section require an active **Admin** staff token. See [controller](../apps/api/src/automation/automation-admin.controller.ts), [service](../apps/api/src/automation/automation-admin.service.ts) and [retry policy](permissions.md#manual-retry-policy).

| Method and path                         | Inputs                                                                                              | Success and response                                                                   |
| --------------------------------------- | --------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------- |
| `GET /automation/events`                | Shared pagination and `status`: `PENDING`, `PROCESSING`, `DELIVERED` or `FAILED`; default `FAILED`. | **200**, paginated events ordered by creation/ID descending.                           |
| `GET /automation/events/:id/attempts`   | Event UUID.                                                                                         | **200**, `{ eventId, total, items }`, latest 20 attempts by attempt number descending. |
| `POST /automation/events/:id/retry`     | `{ "expectedAttemptCount": 5 }`; integer 0–2,147,483,646.                                           | **200**, `{ eventId, status: "PENDING", attemptCount, attemptLimit }`.                 |
| `GET /automation/notification-previews` | Shared pagination.                                                                                  | **200**, paginated previews ordered by creation/ID descending.                         |

Event items: `{ id, claimId, eventType, status, attemptCount, lastError, createdAt, nextAttemptAt, deliveredAt }`. `lastError` and `deliveredAt` are nullable. This list does **not** return `attemptLimit`, lease credentials or raw payloads.

Attempt items: `{ id, attemptNumber, status, startedAt, finishedAt, httpStatus, error }`. Status values are `STARTED`, `SUCCEEDED`, `FAILED`, `LEASE_EXPIRED`; the last three fields are nullable. `total` is the event's full attempt count, not necessarily the length of the capped array.

Preview items: `{ id, eventId, claimId, title, body, createdAt }`. These records are development notifications and do not establish customer delivery.

Retry requires `FAILED` and a matching attempt count. It grants one additional attempt, records the Admin request and retains existing attempt history. It does not synchronously deliver the event or reset the count. Missing events return `404`; non-failed/stale/competing retry requests return `409`. Delivery still requires a running, configured worker and reachable dependencies.

## Internal automation callbacks

These server-to-server routes use **`Authorization: Bearer <AUTOMATION_CALLBACK_SECRET>`**, not a staff access token. Keep this secret distinct from the outgoing n8n webhook credential and out of frontend configuration. Hosted callbacks are currently unconfigured. Sources: [callback controller](../apps/api/src/automation/automation-callback.controller.ts) and [guard](../apps/api/src/automation/automation-callback.guard.ts).

All accept exactly `{ "eventId": "88888888-8888-4888-8888-888888888888" }` and return **200** on success. The API loads the stored event rather than trusting caller-supplied claim details.

| Path                                           | Accepted event and result                                                                          |
| ---------------------------------------------- | -------------------------------------------------------------------------------------------------- |
| `POST /internal/automation/claim-submitted`    | `claim.submitted`; creates/reuses a notification preview and returns confirmation.                 |
| `POST /internal/automation/assessment-overdue` | `assessment.overdue`; creates/reuses an overdue preview and returns confirmation.                  |
| `POST /internal/automation/decision-recorded`  | `decision.recorded`; creates/reuses a staff preview and returns confirmation.                      |
| `POST /internal/automation/staff-email`        | `claim.submitted` or `decision.recorded`; returns `{ confirmation, email }` for n8n SMTP delivery. |

Confirmation is `{ eventId, status: "processed", notificationId }`. `email` is `{ audience, storeId, subject, text, claimPath }`; `audience` is `admin` for submission and `support` for decision. n8n configures the actual local recipients, SMTP credential and frontend URL used with the relative `claimPath`.

The callback prepares content and records a preview; it does not send email. n8n sends through Mailpit and responds to the worker with the original confirmation after SMTP succeeds. Preview processing is deduplicated by event ID; SMTP delivery is not exactly once.

Unconfigured callbacks return `503` with `Automation callbacks are not configured`. Missing/malformed credentials and a mismatched callback secret return `401`. Invalid bodies/event types return `400`, and missing stored events return `404`. See [local n8n setup](staff-email-automation.md) for credential wiring and delivery semantics.

## Boundaries and verification

No HTTP APIs currently implement store creation, staff-role management, staff/store assignment administration, real refunds/payments, arbitrary claim-status changes, photo deletion or customer-message delivery. Existing selectors and guarded provisioning commands do not provide those features.

This reference was checked against repository source; documenting an endpoint is not a new live integration test. Local test evidence is recorded in [Milestone 9](milestone-9.md), and the separate hosted walkthrough is recorded in the [deployment checkpoint](hosted-deployment.md). Application source remains authoritative when behaviour changes.
