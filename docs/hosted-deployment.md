# Hosted deployment checkpoint

Recorded **21 December 2026**. **Milestone 10 remains in progress.** This is a fictional portfolio deployment using free service tiers. The observed results below establish specific working paths; they do not establish production readiness, continuous availability, or complete deployed regression coverage.

## Deployment layout

| Component            | Hosting                                          | Address or responsibility                                   |
| -------------------- | ------------------------------------------------ | ----------------------------------------------------------- |
| React frontend       | Render Static Site                               | <https://devicecare-web.onrender.com>                       |
| NestJS API           | Render Free Docker Web Service, Singapore        | <https://devicecare-dogm.onrender.com>                      |
| Application database | Supabase PostgreSQL                              | Prisma-owned application tables in `public`                 |
| Authentication       | Existing Supabase project                        | Auth identities and access tokens                           |
| Claim photos         | Private Supabase Storage bucket                  | `devicecare-claim-photos`                                   |
| AI generation        | Gemini Developer API, existing Free Tier project | `gemini-3.1-flash-lite`, called by NestJS                   |
| Workflow automation  | Local Docker n8n                                 | Local demonstration; not connected to the hosted deployment |

```mermaid
flowchart LR
  Web["React frontend: Render Static Site"] --> API["NestJS API: Render Docker service"]
  Web --> Auth["Supabase Auth"]
  API -->|Public signing keys| Auth
  API --> DB["Supabase PostgreSQL"]
  API --> Storage["Private Supabase Storage"]
  Web -->|Short-lived signed download URLs| Storage
  API --> Gemini["Gemini Developer API"]
```

NestJS verifies the Auth token and loads application roles and assignments from PostgreSQL. Protected operations enforce their own permissions. Supabase's Data API was confirmed disabled before the application migrations were applied. Auth and private Storage remain separately managed Supabase services.

Local development and isolated test PostgreSQL remain separate from this hosted database. Their existing configuration and guards are preserved; local claims were not copied into Supabase. See [local containers](local-containers.md) and [journey tests](journey-tests.md) for those environments.

## Render API configuration

The API builds from `main` with repository-root Docker context, a blank Root Directory, and `apps/api/Dockerfile`. The final `runtime` stage starts NestJS as the non-root `node` user. Set the Health Check Path to `/api/health`.

Configure these values in the API service's Render environment settings:

| Variable                      | Value or source                                                                                |
| ----------------------------- | ---------------------------------------------------------------------------------------------- |
| `NODE_ENV`                    | `production`                                                                                   |
| `HOST`                        | `0.0.0.0`                                                                                      |
| `PORT`                        | `10000`                                                                                        |
| `WEB_ORIGIN`                  | `https://devicecare-web.onrender.com` without a trailing slash                                 |
| `DATABASE_URL`                | Private Session pooler URI for `devicecare_app`, with `schema=public&sslmode=verify-full`      |
| `NODE_EXTRA_CA_CERTS`         | `/app/apps/api/certs/supabase-ca.crt`                                                          |
| `SUPABASE_URL`                | `https://YOUR_PROJECT_REF.supabase.co`, identifying the existing Auth/Storage/database project |
| `SUPABASE_STORAGE_BUCKET`     | `devicecare-claim-photos`                                                                      |
| `SUPABASE_STORAGE_SECRET_KEY` | Private `sb_secret_...` key from that same project                                             |
| `AI_MODE`                     | `gemini` for the recorded live checks; `mock` is the explicit development substitute           |
| `AI_MODEL`                    | `gemini-3.1-flash-lite`                                                                        |
| `GEMINI_API_KEY`              | Private key from the existing Free Tier project                                                |

Database credentials, the Storage secret key, and the Gemini key stay on the backend. Render settings are managed outside the repository. `N8N_WEBHOOK_URL`, `N8N_WEBHOOK_SECRET`, and `AUTOMATION_CALLBACK_SECRET` remain unset for this hosted checkpoint. Outgoing n8n delivery is therefore disabled; claim submission can still persist its outbox event.

The API's CORS origin initially used the local frontend address while the services were being prepared. It was changed to the deployed frontend URL and redeployed before the browser walkthrough. Changing API environment values requires a new deployment. See [Render environment settings](https://render.com/docs/configure-environment-variables).

## Frontend configuration and routing

The frontend uses Render's Static Site service, rather than the local Nginx image:

| Setting           | Value                                                 |
| ----------------- | ----------------------------------------------------- |
| Branch            | `main`                                                |
| Root Directory    | Blank                                                 |
| Build Command     | `npm ci && npm run build --workspace @devicecare/web` |
| Publish Directory | `apps/web/dist`                                       |

| Environment variable            | Value or source                                              |
| ------------------------------- | ------------------------------------------------------------ |
| `NODE_VERSION`                  | `24.21.0`                                                    |
| `SKIP_INSTALL_DEPS`             | `true`, so the build command's `npm ci` handles installation |
| `VITE_API_URL`                  | `https://devicecare-dogm.onrender.com`, without `/api`       |
| `VITE_SUPABASE_URL`             | The same Supabase project URL as the API                     |
| `VITE_SUPABASE_PUBLISHABLE_KEY` | That project's public `sb_publishable_...` key               |

Vite embeds its public settings into the browser build. Changing them requires rebuilding the Static Site. No privileged keys belong in `VITE_` variables.

Add this Render Redirects/Rewrites rule:

| Source | Destination   | Action  |
| ------ | ------------- | ------- |
| `/*`   | `/index.html` | Rewrite |

A direct request to `/claims` initially returned 404. After the rule was added, the developer confirmed that refreshing Claims loaded the route and restored the signed-in session. Render serves existing assets normally; the rewrite supplies React's entry page for client routes. See [Render rewrites](https://render.com/docs/redirects-rewrites).

## Database roles, TLS and migrations

The hosted `public` schema was confirmed empty before setup. Two separate PostgreSQL logins were created through the Supabase SQL Editor with different private passwords:

- `devicecare_migrator`: login, database connection, and `USAGE, CREATE` on `public`. It owns the migrated application objects. Membership was granted to the Supabase `postgres` administrator for object administration.
- `devicecare_app`: login, database connection, and `USAGE` on `public`, with the table permissions below. This is the deployed API login.

| Runtime permissions              | Application tables                                                                                                                      |
| -------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------- |
| `SELECT`                         | `Store`, `StaffProfile`, `StaffStoreAssignment`                                                                                         |
| `SELECT, INSERT`                 | `Device`, `PurchaseRecord`, `Assessment`, `Decision`, `ClaimHistory`, `NotificationPreview`, `ReplyDraftDeletion`, `OutboxRetryRequest` |
| `SELECT, INSERT, UPDATE`         | `Claim`, `OutboxEvent`, `OutboxDeliveryAttempt`                                                                                         |
| `SELECT, INSERT, UPDATE, DELETE` | `Attachment`, `ReplyDraft`                                                                                                              |

The runtime login received no grant on `_prisma_migrations`. Privilege queries returned true for Claim updates and ClaimHistory inserts, and false for ClaimHistory updates and migration-table reads. These are database-role restrictions alongside NestJS authorization, not a tamper-proof ledger: elevated database administrators and the migration owner retain their authority. New table permissions must be reviewed explicitly when features are added.

The IPv4-compatible Supabase **Session pooler** uses port **5432** and database **`postgres`**. Copy its actual hostname from the project's Connect dialog. The pooled username has the form `DATABASE_ROLE.YOUR_PROJECT_REF`; percent-encode password characters reserved in URLs. [Supabase connection guidance](https://supabase.com/docs/guides/database/prisma).

Initial diagnostics established host and Docker TCP reachability, then identified an untrusted certificate chain. The public Supabase CA was downloaded from the project's Database Settings and saved as [supabase-ca.crt](../apps/api/certs/supabase-ca.crt). Adding that CA preserved certificate verification. A later authentication failure exposed an incorrect `postgres` username; using `devicecare_migrator` and its own password resolved it. Passwords and certificate verification were not bypassed.

The API image includes the public CA at the path used by `NODE_EXTRA_CA_CERTS`. It is a trust certificate, not a private key. Keep it current with Supabase's certificate guidance.

Ignored local helper files were used during setup. These are separate from the local development/test environment files and are not automatically loaded by deployed services:

```dotenv
# apps/api/.env.migrate: Prisma migration engine, certificate mounted below.
DATABASE_URL=postgresql://devicecare_migrator.YOUR_PROJECT_REF:YOUR_ENCODED_MIGRATOR_PASSWORD@YOUR_SESSION_POOLER_HOST:5432/postgres?schema=public&sslmode=require&sslaccept=strict&sslcert=/certs/supabase-ca.crt
```

```dotenv
# apps/api/.env.runtime: local checks of the hosted API image/database login.
DATABASE_URL=postgresql://devicecare_app.YOUR_PROJECT_REF:YOUR_ENCODED_APP_PASSWORD@YOUR_SESSION_POOLER_HOST:5432/postgres?schema=public&sslmode=verify-full
NODE_EXTRA_CA_CERTS=/app/apps/api/certs/supabase-ca.crt
```

Prisma's migration engine and the API's Node PostgreSQL driver use different certificate options. The migration URI requires encryption and strict verification using the mounted CA; the runtime URI uses `verify-full` with Node's additional trusted CA. Both files were checked as ignored by Git.

The migration image comes from the repository-root Docker build:

```powershell
docker build --file apps/api/Dockerfile --target migrations --tag devicecare-api:migrations .
```

From the repository root, with Docker Desktop running and the private migration configuration prepared, inspect migration status:

```powershell
$supabaseCaPath = (Resolve-Path apps/api/certs/supabase-ca.crt).Path

docker run --rm `
  --env-file apps/api/.env.migrate `
  --mount "type=bind,source=$supabaseCaPath,target=/certs/supabase-ca.crt,readonly" `
  --env NODE_EXTRA_CA_CERTS=/certs/supabase-ca.crt `
  devicecare-api:migrations `
  npm exec -- prisma migrate status
```

The inspected database reported 18 pending migrations. The developer then ran the same command with `migrate deploy` instead of `migrate status` and reported **All migrations have been successfully applied**. These are the committed migrations, including the two separately ordered outbox-retry table/constraint migrations. Prisma remains the source of truth for application-owned tables; Auth and Storage configuration are separate.

Migrations were applied as an explicit setup action before API deployment. The runtime container does not apply them at startup. Future hosted migrations need review and explicit execution; do not use the local development seed commands against this database or assume that deploying an older image reverses a schema change.

## Initial fictional data and staff

The assistant seeded the following stores through a repeatable PostgreSQL transaction using the migration login, then verified both rows through the restricted runtime login:

| Code    | Name                    |
| ------- | ----------------------- |
| `KL001` | DeviceCare Demo Central |
| `PG001` | DeviceCare Demo North   |

This used the same codes and names as `seed-stores.ts`, with an upsert on store code. The existing seed command deliberately retains its local-development guard.

The developer confirmed an existing Admin Auth identity and linked it to an active `StaffProfile` named **Fictional Admin** through the Supabase SQL Editor. An existing warehouse Auth identity was similarly linked as active **Fictional Warehouse Staff**. Auth accounts were not created by application migrations. Admin access requires no store assignment; warehouse claim access requires an assessor assignment.

First-Admin provisioning is a privileged setup operation. The [planned Admin management screens and permissions](permissions.md#admin-management) do not yet provide store creation or staff/store-assignment management. Hosted Store and Support profiles and a hosted multi-store walkthrough are not established by this checkpoint. Do not publish account passwords or private connection strings as demo documentation.

## Verification evidence

### Assistant-run checks

- The deployed API returned HTTP **200** from `/api/health` and HTTP **401** from `/api/auth/me` without a bearer token. Health reported `database: not_checked`; that endpoint alone establishes HTTP liveness, not database readiness.
- After seeding, the locally built API runtime image authenticated to hosted PostgreSQL as `devicecare_app` and read both fictional stores with certificate verification enabled. This check preceded the deployed UI journey.
- The reply-completion fix passed **93 isolated local PostgreSQL tests** in its integration suite. The subsequent prompt-v5 update passed **137 targeted backend tests across four suites**, including provider-request mocks. API compilation/type checks, relevant lint/format checks, and whitespace checks passed. These are local automated results, not hosted end-to-end tests.
- GitHub Actions is configured for static checks/builds, backend unit/HTTP tests, isolated PostgreSQL tests, and mocked Chromium tests. CI was reported passing before the deployment-setup merges. Individual run evidence remains in GitHub Actions; no exhaustive rerun of every suite is claimed for this document.

### Developer-reported manual browser verification

These results were reported by the developer during the guided walkthrough. The assistant did not independently drive the authenticated browser or run a hosted Playwright journey.

| Area                        | Observed result                                                                                                                                                                        |
| --------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Frontend/API communication  | Connected and ready after the API's CORS origin was updated.                                                                                                                           |
| Authentication              | Admin signed in and initially saw no hosted claims.                                                                                                                                    |
| Client routing              | Claims loaded after a direct visit and refresh with the SPA rewrite.                                                                                                                   |
| Device/purchase persistence | Admin registered `HOSTED-DEMO-001` at `KL001` and found it after refresh.                                                                                                              |
| Claim submission            | Admin submitted a Warranty claim; Submitted status and initial history appeared.                                                                                                       |
| Assessor assignment         | Admin assigned Fictional Warehouse Staff.                                                                                                                                              |
| Assessment                  | Warehouse staff started assessment, then completed findings; status advanced to Decision Pending with history.                                                                         |
| Decision                    | Admin recorded Repair; status became Action In Progress.                                                                                                                               |
| Resolution                  | Assigned warehouse staff recorded completion; status became Resolved with history.                                                                                                     |
| Resolved persistence        | After refresh, findings, decision, completion notes and history remained; no further workflow action was offered.                                                                      |
| Photos                      | On a separate open claim, Admin uploaded a fictional image, saw its thumbnail and opened the large preview.                                                                            |
| Warehouse denial            | Warehouse staff could not open or see details/photos for that separate unassigned claim. This checks claim-level access; it is not a direct Storage endpoint or cross-store test.      |
| AI summary                  | The generated summary identified the resolved Repair claim and recorded findings without apparent unsupported claims in the shared output.                                             |
| Reply draft                 | After the v5 fix, the shared reply stated Resolved/Repair and included the recorded charging-port replacement and power-on verification.                                               |
| Draft lifecycle             | Explicit saving produced Pending review; the saved text/status survived refresh; marking reviewed enabled Copy. Pasting copied the complete reviewed reply with line breaks preserved. |

The repair findings were fictional: the device did not power on and charging-port damage was observed. Completion notes recorded charging-port replacement and verified power-on. The initial reply omitted completion: inspection found those notes were missing from its context. The fix exposes only validated `completionDetails` from `ACTION_COMPLETED` history entries, removes raw changes, and uses prompt **`reply-draft-v5`** to request a resolved-case update with history references. The developer's regenerated output included those facts. The summary context remains unchanged; completion-note inclusion in summaries was not implemented by this fix.

The shared outputs support only the observed cases. They do not establish general model accuracy or reliability under repeated generation, injection attempts, quotas, or provider failures. Replies remain drafts requiring human review; saving, reviewing and copying do not send a customer message. See [AI assistance](ai-assistance.md) for the underlying implementation and earlier evaluation record.

## Free-tier operation and remaining work

- **Render:** Free web services sleep after 15 minutes without inbound traffic and wake on a new request. While the API is stopped, its workers do not run. Free instance hours are shared across the workspace, and bandwidth/build quotas apply. Free filesystems are ephemeral; persistent application data lives in Supabase. No keep-alive monitor was configured or verified during this walkthrough. [Render Free limits](https://render.com/docs/free).
- **Supabase:** Free projects may pause after a seven-day period of low activity. Check project availability before a demo and resume if required. The API health endpoint does not query PostgreSQL and therefore cannot establish database activity. [Supabase pausing](https://supabase.com/docs/guides/platform/free-project-pausing).
- **Gemini:** Free input/output usage for the selected model is subject to project quotas. Use the existing Free Tier project; paid billing was not part of this setup. Free-tier data-use terms apply, so demo records remain fictional. [Model pricing](https://aistudio.google.com/docs/models/gemini-3.1-flash-lite#pricing).
- **Automation:** n8n remains a local demonstration. Hosted webhook delivery, callbacks, notification recovery, and customer delivery were not configured or verified. Do not present local automation evidence as hosted behaviour.
- **Coverage:** Hosted Replacement/Rejection journeys, Store/Support and cross-store access, direct table/Storage access-denial requests, upload expiry/cleanup recovery, and provider-failure/timeout behaviour remain unverified here. Local automated and earlier integration evidence retain their separate scope.
- **Operations:** Backup/restore, database rollback/recovery, sustained performance, fresh-project reproduction of the complete deployment, and automatic hosted migration delivery remain unverified. The observed setup uses one API instance; unsaved AI previews are tied to its in-memory signing key and need regeneration after restart.
- **Portfolio completion:** The README and older feature documents still contain historical local-only deployment statements. Updating those references, preparing the final demo/account instructions, API/architecture presentation and case study, and reviewing the remaining checks are subsequent tasks. This file does not close Milestone 10.

No real refunds, payment processing, public customer registration, or customer messaging were introduced. Keep operational limits and the distinction between AI suggestions, reviewed drafts and authorised business decisions explicit when demonstrating DeviceCare.
