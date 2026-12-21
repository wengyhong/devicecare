# DeviceCare

DeviceCare is a fictional retail returns and warranty portfolio application. The core journey connects store staff, warehouse assessors, admins, and support staff, from claim submission to resolution with a complete history. Branding, customers, devices, and policies are fictional.

This is an AI-assisted learning project built incrementally by a C#/.NET developer learning TypeScript, React, and NestJS.

## Hosted portfolio demo

- [DeviceCare frontend](https://devicecare-web.onrender.com/)
- [API health endpoint](https://devicecare-dogm.onrender.com/api/health)

The frontend runs as a Render Static Site, the NestJS API runs in Docker on Render, and Supabase hosts application PostgreSQL, Auth and private photo Storage. Gemini is called exclusively through the API. Access uses provisioned staff accounts; account passwords and service credentials are not published here.

The [21 December hosted deployment checkpoint](docs/hosted-deployment.md) records the configuration, database roles/TLS, assistant-run checks and developer-reported manual Repair journey, photos and AI draft workflow. Free-tier sleeping, project pausing and quotas affect availability. Milestone 10 remains in progress; n8n continues as a local demonstration.

## Current functionality

- Device/purchase registration, scoped serial lookup, and separate return/warranty eligibility checks.
- Claim submission, filtered/paginated queues, details, and newest-first history.
- Admin assessor assignment, warehouse assessment, Admin decisions, and authorised repair/replacement completion.
- Read-only saved assessment, decision, and completion notes; transactional audit writes and optimistic concurrency.
- React overview screen with a backend connection check and manual retry.
- NestJS health endpoint at `GET /api/health`.
- Supabase email/password sign-in, browser session restoration, and local-session sign-out.
- Protected `GET /api/auth/me` with ES256 token verification and active staff-profile resolution from PostgreSQL.
- Frontend staff-access loading, success, denial, and failure states.
- Runtime environment validation and frontend health-response validation.
- NestJS Prisma service with startup connection and orderly shutdown cleanup.
- Eighteen Prisma migrations covering core application data, private-photo metadata, automation and AI drafts.
- Repeatable seed data for two fictional stores.
- Guarded development commands to provision a fictional staff profile and assign an existing store.
- Separate default and guarded PostgreSQL integration test suites.
- Playwright authentication tests using fictional sessions and intercepted Auth/API responses.
- TypeScript, ESLint, and Prettier configuration.

The core claim journey is implemented and has developer-reported live verification for repair, replacement, and rejection against local application services. See [the Milestone 4 closing review](docs/milestone-4.md) for behaviour, API operations, evidence, and limitations. The subsequent hosted Repair walkthrough is recorded separately in the [deployment checkpoint](docs/hosted-deployment.md). The health endpoint reports `database: "not_checked"`: it is a liveness check, without a database query on each request.

See [the core data model](docs/data-model.md) for relationships and date/time conventions, [the claim workflow](docs/claim-workflow.md) for allowed status paths, and [the permission baseline](docs/permissions.md) for implemented authentication and core business permissions. Audit timestamps are exchanged as UTC instants; purchase dates and eligibility business dates follow the documented calendar-date conventions.

## Prerequisites

- Node.js 24.x, as specified by `.nvmrc` and the root `package.json`.
- npm, included with Node.js. The inspected environment uses npm 11.19.0.
- Docker Desktop with a running Linux container engine for local services and application images.

The commands below target Windows PowerShell. `npm.cmd` avoids the PowerShell script execution restriction that can block `npm.ps1`.

Normal backend startup requires a configured, available development database and a hosted development Supabase project URL. Browser sign-in also requires that project's publishable key and an Auth account. The Prisma CLI, client, and PostgreSQL adapter are pinned to 7.10.1; `jose` is pinned to 6.2.18, the Supabase browser client to 2.119.2, and Playwright Test to 1.65.1.

## Repository structure

```text
apps/
  api/    NestJS backend, Prisma schema/migrations, and tests
  web/    React + Vite frontend with Tailwind CSS and shadcn/ui components
docs/     Data model, workflow, and permission decisions
tests/e2e/  Playwright browser tests and fictional Auth/API fixtures
playwright.config.ts  Isolated Chromium test configuration
```

The root npm workspace manages both applications. Run the following commands from the repository root.

## Local container startup

The [local container guide](docs/local-containers.md) documents the root and API environment templates, Docker builds, one-off migrations, health checks and Compose startup. The frontend is served at `http://127.0.0.1:8080` and the API at `http://127.0.0.1:4003`. The 19 December checkpoint verified local startup and selected application operations against the existing development database; it did not include hosted deployment or a fresh-volume walkthrough. Later hosted verification is recorded in the [21 December deployment checkpoint](docs/hosted-deployment.md); a complete fresh-volume application walkthrough remains unverified.

## Local startup

Install dependencies using the repository's lockfile:

```powershell
npm.cmd ci
```

`npm ci` replaces the installed dependency directory and installs the versions recorded in `package-lock.json` without updating the lockfile.

Complete [environment configuration](#environment-configuration) and [Supabase Auth setup](#supabase-auth-and-fictional-demo-staff) before continuing. Start Docker Desktop, then prepare the development database and client before starting the applications:

```powershell
docker compose up -d --wait db-dev
npm.cmd exec -w @devicecare/api -- prisma generate
npm.cmd exec -w @devicecare/api -- prisma migrate dev
npm.cmd run seed -w @devicecare/api
npm.cmd run dev
```

`--wait` waits for PostgreSQL to become healthy. `prisma generate` produces the ignored TypeScript client under `apps/api/src/generated/prisma`; run it again after changing the schema. `migrate dev` applies development migrations, and `seed` upserts the two fictional stores. The command runs from the backend workspace through npm's `-w` option, so configuration is read from `apps/api/.env`.

Keep the final development command running. It builds the backend before starting its watchers and starts the Vite development server. Backend initialisation awaits Prisma's connection hook; an unavailable database prevents startup from completing. A missing `DATABASE_URL` prevents startup outside test mode. When a database is configured, a missing `SUPABASE_URL` also prevents startup. Public signing-key discovery happens when a token is verified, so startup success does not establish live Auth connectivity.

| Application             | Address                           |
| ----------------------- | --------------------------------- |
| Frontend                | http://127.0.0.1:5173             |
| Backend health endpoint | http://127.0.0.1:3001/api/health  |
| Current staff endpoint  | http://127.0.0.1:3001/api/auth/me |

Open the frontend and confirm that the backend connection card shows **Connected & ready**. Use **Check connection** to retry. Press **Ctrl+C** in the terminal to stop the development processes.

Use `127.0.0.1` consistently: browsers treat `localhost` and `127.0.0.1` as different origins. NestJS allows the configured frontend origin through CORS.

## Environment configuration

From the repository root, copy each example only if its destination does not already exist:

```powershell
if (!(Test-Path .env)) { Copy-Item .env.example .env }
if (!(Test-Path apps/api/.env)) { Copy-Item apps/api/.env.example apps/api/.env }
if (!(Test-Path apps/api/.env.test)) { Copy-Item apps/api/.env.test.example apps/api/.env.test }
if (!(Test-Path apps/web/.env)) { Copy-Item apps/web/.env.example apps/web/.env }
```

Preserve existing local settings when the destination already exists. Restart the development processes after changing configuration. The frontend has a default API address, but sign-in requires the Supabase settings below.

The examples contain empty password settings or placeholders, not usable credentials:

- Set separate `DEV_DB_PASSWORD` and `TEST_DB_PASSWORD` values in the root `.env` for Docker Compose.
- Replace `YOUR_DEV_DB_PASSWORD` in `apps/api/.env` with the development password. Its URL targets `127.0.0.1:55432/devicecare_dev`.
- Replace `YOUR_TEST_DB_PASSWORD` in `apps/api/.env.test` with the test password. Keep `NODE_ENV=test` and the URL targeting `127.0.0.1:55433/devicecare_test`.

Percent-encode only the password component when embedding it in a URL. Keep the original password in the root `.env`. A long randomly generated hexadecimal password avoids URL-special characters. The root file configures Compose; backend commands load `apps/api/.env`, while the database test helper explicitly reads `apps/api/.env.test` without falling back to development settings.

| Application | Variable                        | Default or requirement                                                  |
| ----------- | ------------------------------- | ----------------------------------------------------------------------- |
| Backend     | `NODE_ENV`                      | `development`                                                           |
| Backend     | `HOST`                          | `127.0.0.1`                                                             |
| Backend     | `PORT`                          | `3001`                                                                  |
| Backend     | `WEB_ORIGIN`                    | `http://127.0.0.1:5173`                                                 |
| Backend     | `DATABASE_URL`                  | Required outside test mode; no default                                  |
| Backend     | `SUPABASE_URL`                  | Hosted project HTTPS URL; required when starting with a database        |
| Backend     | `SUPABASE_STORAGE_SECRET_KEY`   | Optional server-only `sb_secret_` key; enables photo Storage operations |
| Backend     | `SUPABASE_STORAGE_BUCKET`       | `devicecare-claim-photos`; bucket creation is separate                  |
| Backend     | `DEMO_STAFF_AUTH_USER_ID`       | Optional UUID; required by demo provisioning/assignment commands        |
| Backend     | `DEMO_STAFF_STORE_CODE`         | Optional existing store code; required by demo assignment               |
| Frontend    | `VITE_API_URL`                  | `http://127.0.0.1:3001`                                                 |
| Frontend    | `VITE_SUPABASE_URL`             | Same hosted project URL as the backend                                  |
| Frontend    | `VITE_SUPABASE_PUBLISHABLE_KEY` | Project publishable key beginning `sb_publishable_`                     |

Backend settings are validated at startup. API and Auth settings are validated in the frontend. Invalid Auth configuration leaves the shared client unavailable and produces a configuration message when the sign-in form renders. Variables prefixed with `VITE_` are exposed to browser code; never put database credentials, secret API keys, or legacy `service_role` keys there. Normal application startup does not require a Supabase secret key. Local `.env` files are ignored by Git; examples contain public settings and placeholders only.

### Local databases

`compose.yml` defines two independent PostgreSQL 17 servers using `postgres:17-bookworm`. This tag allows patch updates within major version 17. Start Docker Desktop and wait for its engine to be ready before running these commands from the repository root.

The root example deliberately leaves both password values empty. For each password, you can generate a random 32-byte hexadecimal value in PowerShell and paste the result directly into the corresponding ignored local setting:

```powershell
$passwordBytes = New-Object byte[] 32
$passwordGenerator = [System.Security.Cryptography.RandomNumberGenerator]::Create()
try {
    $passwordGenerator.GetBytes($passwordBytes)
    [System.BitConverter]::ToString($passwordBytes).Replace('-', '').ToLowerInvariant() | Set-Clipboard
} finally {
    $passwordGenerator.Dispose()
}
```

Run that block separately for each password, paste each clipboard value into its intended setting, and clear the clipboard when finished. Do not paste passwords into chat or commit them.

Compose reads the root `.env` automatically and requires both password variables to be nonempty. `${VARIABLE:?message}` in `compose.yml` fails with an explanatory error if a required value is missing. The root file configures Compose; it does not automatically configure the backend's `apps/api/.env`. See [Docker Compose variable interpolation](https://docs.docker.com/compose/how-tos/environment-variables/variable-interpolation/).

Changing an environment variable does not change the password in an already-initialised PostgreSQL development volume. New checkouts should generate their own passwords. For an existing database, change its password and local connection settings together; editing the root file alone does not rotate credentials.

Validate configuration without printing the resolved passwords:

```powershell
docker compose --profile test config --quiet
```

Avoid sharing unredacted output from `docker compose config`, `config --environment`, or container inspection because it can contain resolved credentials.

| Purpose                  | Service   | Host address      | Database          | Storage                   |
| ------------------------ | --------- | ----------------- | ----------------- | ------------------------- |
| Development              | `db-dev`  | `127.0.0.1:55432` | `devicecare_dev`  | Persistent named volume   |
| Automated database tests | `db-test` | `127.0.0.1:55433` | `devicecare_test` | Temporary `tmpfs` storage |

Start the development database:

```powershell
docker compose up -d --wait db-dev
```

Start the test database separately:

```powershell
docker compose --profile test up -d --wait db-test
```

Check both services:

```powershell
docker compose --profile test ps
```

Both should eventually report `healthy`. The `test` profile keeps the test service out of a normal `docker compose up`. Each server listens on port `5432` inside its own container; the different host ports keep their connections separate. Host bindings allow access only from the local computer.

To stop the databases while keeping the development volume:

```powershell
docker compose --profile test stop db-dev db-test
```

Development data persists in the `devicecare-dev-data` named volume. Test data is discarded when the test container stops because its PostgreSQL data directory uses `tmpfs`. While that container remains running, records persist between test runs; integration tests perform cleanup, and a target guard rejects unexpected database destinations before migration preparation or test connections.

`apps/api/.env.example` documents the development `DATABASE_URL`; `apps/api/.env.test.example` documents the separate test URL and `NODE_ENV=test`. Example files are not loaded automatically. Only password placeholders are tracked; actual passwords belong in ignored local files or an appropriate deployment secret manager.

Prisma connectivity, migration application, Store seeding, and database integration tests have been checked as described in [verification status](#verification-status). Successful startup does not establish ongoing database readiness: `/api/health` deliberately reports `database: "not_checked"`.

These containers provide local PostgreSQL only, without Supabase Auth or Storage. Authentication and private photo Storage use the separately configured hosted development Supabase project. Local development and test application tables remain in their respective Docker databases. The separate [hosted portfolio deployment](docs/hosted-deployment.md) now uses Supabase PostgreSQL for its application tables; local claims were not copied into it. Prisma migrations are the source of truth for application-owned tables, including custom SQL check constraints that cannot be represented directly in the Prisma 7 schema. Auth and Storage configuration are managed separately.

### Migrations and seed data

The repository contains ten migrations: nine establish the core model, and the tenth adds required staff roles and inactive-by-default profiles. Foreign keys, unique constraints, and custom checks enforce the tested row-level rules. Those constraints do not implement business permission checks or workflow transitions.

For a future schema change, generate draft SQL for review with `prisma migrate dev --name <descriptive_name> --create-only` through the backend workspace. Replace `<descriptive_name>` with a short description of the change. Add any required custom SQL before applying the draft. Preserve migrations already applied to a database. Prisma 7 requires a separate `prisma generate` after schema changes; migration application does not regenerate the client automatically.

The development Store seed is restricted to the agreed local development target. It upserts `KL001` (DeviceCare Demo Central) and `PG001` (DeviceCare Demo North), preserving their IDs and restoring their fictional names on rerun. The `seed` command creates no staff profiles, devices, purchases, claims, or Supabase Auth accounts. Demo Auth-account creation and local profile/assignment provisioning are separate operations.

## Supabase Auth and fictional demo staff

Use a hosted development Supabase project. In its Dashboard:

1. Disable public sign-up in the Auth provider settings. DeviceCare has no public registration flow.
2. Confirm its JWT signing key uses ECC P-256 / ES256. The backend intentionally accepts only ES256. Other signing algorithms require an intentional configuration change and verification.
3. Copy the project URL and publishable key from the Connect dialog or API Keys settings into the ignored environment files. Set `SUPABASE_URL` in `apps/api/.env`, and `VITE_SUPABASE_URL` plus `VITE_SUPABASE_PUBLISHABLE_KEY` in `apps/web/.env`. The URLs must identify the same project.
4. In the Data API integration overview, turn **Enable Data API** off. Application data goes through NestJS and Prisma, rather than generated database REST endpoints. Auth remains in use. Recheck direct application-table restrictions before deploying those tables to hosted PostgreSQL.
5. Under **Authentication > Users**, create a fictional account, for example `store.staff@example.com`, with a unique development password. Enable automatic confirmation for that demo user; use account creation rather than an email invitation. Store the password in a password manager, not source files. The fictional address cannot receive recovery email.

Copy that account's User UID into the ignored backend configuration and choose an existing seeded store:

```dotenv
DEMO_STAFF_AUTH_USER_ID=YOUR_AUTH_USER_UUID
DEMO_STAFF_STORE_CODE=KL001
```

The Auth UID identifies the Supabase user; it is distinct from `StaffProfile.id`. With the local development database running, migrations applied, and Store seed completed, run from the repository root:

```powershell
npm.cmd run provision:demo-staff -w @devicecare/api
npm.cmd run assign:demo-staff-store -w @devicecare/api
```

Both commands build before executing and reject configurations outside development mode or the agreed `127.0.0.1:55432/devicecare_dev` target. Provisioning requires the Auth UID; assignment requires both the UID and store code. They do not create Auth accounts or require a Supabase secret key.

- Profile provisioning creates active `STORE_STAFF` named `Fictional Store Staff` only if the Auth UID has no profile. Repeating it preserves an existing profile's role, activation, name, and identity.
- Store assignment requires an existing profile and store. It upserts their assignment, preserves the original assignment timestamp on rerun, and does not remove other assignments or change role/activation.
- These are guarded development tools, not staff-management APIs or an initial Admin provisioning feature.

Restart the development processes after environment changes. Sign in at `http://127.0.0.1:5173`; the authentication panel should show the server-resolved staff ID, `STORE_STAFF`, and one assigned store. Sign out, refresh to confirm the session is cleared, and sign back in to reload access.

The browser sends its Supabase access token to `GET /api/auth/me`. NestJS verifies the token and loads an active profile with current store assignments. Invalid tokens return 401; missing/inactive profiles return 403; token-verification dependency failures return 503. Staff lookup failures remain internal errors. Being authenticated does not grant access to future business operations; see [permissions](docs/permissions.md).

Sign-out uses `scope: 'local'` for the current session. It clears local session state; existing JWT access tokens remain valid until expiration. Server-side activation checks still run on each protected request. Password recovery through a real inbox and initial Admin/staff-management flows are not implemented.

## Development checks

For browser journeys using real Supabase Auth, NestJS and the isolated database, see [journey setup, commands and isolation guarantees](docs/journey-tests.md). Run them separately with `npm run test:journeys`; they do not change the existing mocked Playwright suite. [Milestone 9 progress](docs/milestone-9.md) records the current hardening checkpoint.

Run checks separately from the repository root:

```powershell
npm.cmd run typecheck
npm.cmd run lint
npm.cmd test
npm.cmd run format:check
npm.cmd run build
```

- `typecheck` checks both applications without emitting JavaScript.
- `lint` checks code-quality rules without applying fixes.
- `test` compiles the backend and runs Jest/Supertest. It needs no running development server or database.
- `format:check` checks formatting without modifying files.
- `build` builds both applications.

Generate the Prisma client first when running backend checks from a new checkout. It is intentionally not tracked in Git. The current build/test scripts compile existing generated code; they do not generate it automatically.

### Database integration tests

Configure the ignored `apps/api/.env.test` first. With Docker Desktop running, start the isolated database and run the dedicated suite:

```powershell
docker compose --profile test up -d --wait db-test
npm.cmd run test:database -w @devicecare/api
```

The command compiles the backend, explicitly reads and validates `.env.test`, applies existing migrations with `prisma migrate deploy`, and runs `*.integration.test.ts` through their compiled JavaScript files. The guard requires test mode and the agreed local hostname, port, database, username, and schema. The Prisma subprocess receives the validated URL explicitly. Jest runs the database suite sequentially.

The default `npm.cmd test` selects `*.spec.ts` and does not require PostgreSQL. Its health-only application tests pass explicit test configuration without a database URL. Database integration tests separately exercise real PostgreSQL constraints and seed behaviour. Direct model updates in constraint tests do not imply an application API permits revising decisions, assessments, or audit history.

To verify migration replay from an empty disposable test database:

```powershell
docker compose --profile test stop db-test
docker compose --profile test up -d --wait db-test
npm.cmd run test:database -w @devicecare/api
```

Stopping `db-test` clears its temporary storage; the next run initialises PostgreSQL and replays all migrations. This deliberately discards test data. The development service uses its separate persistent volume.

To apply formatting across the repository, run `npm.cmd run format`. VS Code workspace settings also enable formatting on save when the Prettier extension (`esbenp.prettier-vscode`) is installed.

### Browser tests

From the repository root, install Playwright's matching Chromium binary and run the tests:

```powershell
npx.cmd playwright install chromium
npx.cmd playwright test
```

Playwright starts a separate Vite frontend at `http://127.0.0.1:5174` and stops it after the run. Port 5174 must be available; it does not reuse an existing server. No running NestJS server, database, real demo account, or Supabase secret key is needed.

The test server overrides the frontend settings with a fictional Supabase project, fictional publishable key, and API address `http://127.0.0.1:3002`. Fixtures intercept Auth and API requests, allow the local test frontend, and abort unexpected requests. Each test gets a fresh browser context. Fictional tokens have no real signature and are never evidence of backend verification.

The suite covers authentication, device registration, device lookup, and claim submission, including input validation, pending controls, bearer-token forwarding, response validation, failures, explicit retries, and delayed responses after sign-out. It verifies browser behaviour with mocked dependencies. Live Supabase, NestJS token verification, and real database behaviour are checked separately. Generated `test-results/` and `playwright-report/` output is ignored by Git.

## Verification status

Historical checks recorded during Milestones 1 and 2:

- TypeScript checks and ESLint passed; the assistant ran these checks during code review.
- The default suite was last run by the assistant with four suites and 18 tests passing, covering health, configuration, startup requirements, and the test-target guard.
- The assistant received HTTP 200 from the local health endpoint.
- The developer confirmed the frontend displayed **Connected & ready** at `http://127.0.0.1:5173` after aligning CORS configuration.
- The developer verified the frontend's backend-unavailable state and recovery through manual retry without refreshing the page.
- The developer reported successful production builds for both applications and a passing repository-wide formatting check.
- The developer reported successful Compose configuration validation and healthy development and test database containers.
- The developer reported successful NestJS startup with Prisma after correcting the HTTP/database port distinction.
- The developer reported Store seed completion and confirmed that rerunning it preserved the same two stores and IDs. The database suite also tests seed repeatability.
- The assistant ran the guarded database suite with eight suites and 94 tests passing. It covers JSONB history payloads, uniqueness, foreign keys, delete restrictions, purchase-date round trips, and the custom version, warranty-duration, and rejection-reason constraints.
- The developer reported rebuilding the empty disposable test database, applying all nine migrations, and passing all 94 database tests.
- The developer reported the development database in sync after applying the ClaimHistory migration.

Additional checks recorded during Milestone 3, before the final repository-wide checkpoint:

- The assistant ran the default Jest/Supertest suite with **11 suites and 174 tests passing**, including token verification, staff resolution, module wiring, guard failures, and the protected HTTP endpoint.
- The assistant ran the isolated PostgreSQL suite with **8 suites and 116 tests passing**, including staff access fields and repeatable profile/store-assignment provisioning. All ten migrations were replayed successfully during an earlier database run; the latest run reported no pending migrations.
- The assistant ran **20 Chromium browser tests successfully** using mocked Auth/API responses, and checked browser test/config TypeScript, ESLint, and formatting. The first sandboxed browser run hung during shutdown; runs outside the sandbox completed cleanly.
- The developer verified live Supabase sign-in and session restoration, a missing-profile denial, active staff access with zero stores, and then one store after assignment. The developer also verified sign-out, remaining signed out across refresh, and signing back in with restored staff access.
- The developer confirmed the hosted development project's Data API setting is disabled and Auth still works. The `/rest/v1/` OpenAPI-root response requiring a secret key does not prove table-access restrictions; direct hosted application-table access remains unverified.

### Milestone 3 authentication foundation checkpoint — 1 December 2026

The developer reported the following repository-wide checks passing after formatting cleanup:

| Check                                          | Reported result                         |
| ---------------------------------------------- | --------------------------------------- |
| `npm.cmd run format:check`                     | Passed                                  |
| `npm.cmd run lint`                             | Passed                                  |
| `npm.cmd run typecheck`                        | Passed for both applications            |
| `npm.cmd run build`                            | Passed for both applications            |
| `npm.cmd test`                                 | 174 backend Jest/Supertest tests passed |
| `npm.cmd run test:database -w @devicecare/api` | 116 PostgreSQL integration tests passed |
| `npx.cmd playwright test`                      | 20 Chromium browser tests passed        |

The frontend production build emitted a non-blocking bundle-size advisory: one minified JavaScript chunk was **568.60 kB**, above Vite's 500 kB warning threshold, with a gzip size of **164.15 kB**. The build completed successfully; bundle optimisation remains a future performance review item.

Together with the separately recorded live walkthrough, this checkpoint verifies the authentication foundation. The browser suite uses fictional sessions and mocked Auth/API responses; it does not independently verify live Supabase integration. The live sign-in, staff-access, and sign-out results were manually verified and reported by the developer.

These results describe the checked revisions, not a guarantee for subsequent changes. Clean dependency installation from the lockfile was subsequently verified inside the Linux Docker builds; see the [local container checkpoint](docs/local-containers.md). Rebuilding the disposable database verifies migration replay and the tested seed behaviour; it is not a complete fresh-machine setup or deployed Supabase verification. Business-operation permissions, cross-store claim access, and direct access to hosted application tables remain outside the completed authentication checkpoint; later milestone evidence covers those implemented boundaries separately.

### Milestone 4 progress checkpoint — 3 December 2026

Milestone 4 remains in progress. Device registration, device lookup, and initial claim submission are implemented through the frontend and protected NestJS endpoints:

- Registration normalises validated serial numbers to uppercase and rejects duplicates. The device and purchase are created together.
- Store staff registration and lookup use server-resolved store assignments; admins have the documented broader scope. Lookup derives ownership through the purchase and returns the same 404 for missing and inaccessible records. Warehouse and support roles cannot use these operations.
- Claim submission rechecks purchase access and enforces the selected claim type's fictional [sample policy](docs/sample-policy.md). Return and warranty checks are independent, with inclusive dates, calendar-month clamping, and a server-derived business date in Asia/Kuala_Lumpur. The return duration comes from validated backend configuration.
- Submission creates a Submitted claim at version 1 and its initial `CLAIM_SUBMITTED` history entry in one nested Prisma write. History records the authenticated actor and the policy inputs used for the check. A database test deliberately fails the nested history constraint and verifies that the claim rolls back too.
- The frontend shows purchase details after lookup, submits claims for the found purchase, displays expected errors, and disables repeat submission after confirmed success. Requests are not automatically retried after an uncertain outcome. This UI behaviour does not establish server-side idempotency or prevent all duplicate claims.

The assistant ran the following automated checks during this slice:

| Check                                          | Recorded result                                              |
| ---------------------------------------------- | ------------------------------------------------------------ |
| `npm.cmd test`                                 | **633 backend Jest/Supertest tests passed across 29 suites** |
| `npm.cmd run test:database -w @devicecare/api` | **163 PostgreSQL integration tests passed across 10 suites** |
| `npx.cmd playwright test`                      | **151 Chromium browser tests passed with mocked services**   |

API builds, application/test type checks, and ESLint passed at the relevant implementation steps. These results were recorded at their respective checked revisions; a new repository-wide production build and formatting checkpoint has not been recorded for this slice. The formatting issue previously flagged in `apps/web/src/components/device-lookup-form.tsx` was rechecked and confirmed fixed while documenting this checkpoint.

The developer manually verified live local registration, duplicate-serial rejection, successful device lookup, and an unused-serial response that cleared the previous result. The developer also verified live claim submission returning 201, the Submitted message, and disabled submission controls. A read-only database inspection confirmed exactly one initial history entry for that live claim, matching actor and version, and policy version `v1` in its changes.

Backend unit/HTTP tests and isolated PostgreSQL tests cover the implemented permission and cross-store boundaries. A live multi-store access walkthrough remains unverified. Browser tests use fictional sessions and mocked services; they do not independently verify live Auth, database access, or the complete deployed journey. Live submission checks use local PostgreSQL, not hosted application tables.

### Claim reads and history follow-up — 4 December 2026

Scoped claim lists, detail reads, and history reads are implemented. The list supports status filtering, pagination, manual refresh, and automatic refresh after confirmed claim creation. The developer verified the live list/filter behaviour, automatic refresh, and opening, refreshing, and closing claim details.

`GET /api/claims/:id/history` reads audit events through the owning claim's permission scope, ordered by claim version. History appears within the detail panel with actor names, local display of UTC audit instants, status changes, and expandable recorded changes. History refresh/failure handling is independent of the detail fields. Text is escaped; the history API does not expose staff Auth identities or offer editing operations. Actor names reflect current profiles, while actor IDs preserve attribution. The initial submission event is written atomically by the existing submission operation; future transitions still need their own audit writes.

The assistant verified **799 backend tests across 35 suites**, **201 PostgreSQL tests across 11 suites**, and a targeted **70 history/detail Chromium tests** using mocked services. ESLint, app/test type checks, and both production builds passed. The frontend bundle-size advisory remains non-blocking (608.06 kB minified JavaScript, 171.79 kB gzip). A browser assertion was corrected to allow React development Strict Mode's cancelled initial requests while still checking explicit retry behaviour.

Live history UI verification remains pending. These targeted browser checks are not a new full-suite checkpoint, and mocked services do not verify deployed integrations. History currently returns all events for one authorised claim; pagination can be introduced if histories grow. General append-only enforcement, assessment/decision transitions, and optimistic concurrency remain pending.

### Begin assessment follow-up — 4 December 2026

The assessment-start vertical slice is implemented: only the currently assigned warehouse staff member can move a Submitted claim to Assessment. The backend checks assignment, expected version, and status in a conditional update and records `ASSESSMENT_STARTED` history in the same transaction. Audit values come from the loaded claim and verified actor, with one computed next version reused across the update, history, and response. The admin assignment operation follows the same reference-based approach.

The frontend validates the PATCH response, blocks repeated pending clicks, requires refresh after errors or uncertain outcomes, and reloads details/history/the work queue after confirmed success. A Submitted-filtered queue removes the started claim. Late responses after closing details, switching claims, or signing out do not refresh the current UI. No automatic write retries are performed.

The assistant verified **1,034 backend tests across 46 suites**, the complete **224 PostgreSQL tests across 11 suites**, and **108 targeted Chromium checks** for assessment requests/UI and claim detail/assignment/history regressions with mocked services. Both applications' type checks, test type checks, ESLint, production builds, and changed-file formatting checks passed. PostgreSQL tests include history-failure rollback, competing starts, and assessment start racing with reassignment. An ambiguous browser assertion was corrected to distinguish the Submitted status value from the Submitted timestamp label. These are targeted browser checks, not a new full Playwright-suite checkpoint. Live assessment start remains pending; assessment findings/completion and subsequent decisions/resolution are not implemented.

### Assessment completion and read-only findings follow-up — 4 December 2026

Assigned warehouse staff can complete an Assessment claim through `PATCH /api/claims/:id/assessment/complete`. The strict request accepts the viewed version and trimmed, nonempty findings up to 4,000 characters. The conditional status/version update, unique Assessment record, and `ASSESSMENT_COMPLETED` history entry succeed or fail together. Repeated or competing requests cannot revise completed findings. The frontend validates responses, blocks duplicate pending submissions, retains notes after validation errors, requires refresh after uncertain outcomes, and refreshes details/history/the work queue after confirmed success.

Claim details now read the saved Assessment record and display findings, the recorded assessor's current display name, and local completion time from the stored UTC instant in a read-only Assessment section. Notes retain line breaks and are rendered as escaped text. Before completion the section says "No assessment recorded yet". Assessment reads inherit the existing claim scope and do not expose private Auth/profile fields. The history remains a separate audit trail.

The assistant verified **1,161 backend tests across 50 suites**, the complete **240 PostgreSQL tests across 11 suites**, and **101 targeted Chromium checks** for saved-assessment display, completion refresh, claim details, and detail-response validation with mocked services. API/frontend builds, frontend and browser-test type checks, ESLint on changed code/tests, and formatting checks passed. Earlier request-helper and standalone form checks also passed; this is not a full Playwright-suite checkpoint. The frontend bundle-size advisory remains non-blocking (619.55 kB minified JavaScript, 173.65 kB gzip). The developer confirmed live assessment start and disappearance of its button. The developer subsequently confirmed live completion, Decision Pending status, saved findings/assessor/time, completion history, and persistence after reloading.

## Milestone 4 closing review

The core claim journey is complete: registration, submission, assessment, decisions, and resolution. Repair and replacement require recorded action completion; rejection resolves immediately with a reason. Claim details show saved work, including completion notes derived from their audit event. The developer confirmed these paths live and persistence after reload.

The closing review on **4 December 2026** passed **1,506 backend tests (58 suites)**, **264 PostgreSQL tests (11 suites)**, and the full **742 Chromium tests (32 files)**. App/browser-test type checks, repository lint, both production builds, changed-file formatting, and Git whitespace checks passed. Browser tests use mocked services; database tests use isolated local PostgreSQL. The frontend bundle-size advisory remains non-blocking.

See [the closing review](docs/milestone-4.md) for the operation catalogue, transaction and permission boundaries, final automated verification, and explicit limitations. Earlier checkpoint sections above are historical snapshots; their pending-work statements describe the project at those checkpoints.

## Milestone 5: private claim photos

Claim details support one-file photo uploads, a list of available attachments, and viewing one selected photo through a 60-second signed URL. Supported types are JPEG, PNG, and WebP, with an inclusive 5 MiB limit. Admin/store staff and the assigned warehouse staff can upload before resolution; permitted support staff can view photos. NestJS enforces claim scope on every operation. Confirmed uploads refresh the photo list, and an explicit **Upload another photo** action permits a further file. Uncertain uploads are not automatically retried.

The developer reported live uploads/viewing and expiry checks, public/direct Storage access denial, anonymous API denial, and cross-store photo viewing/upload denial. See [the attachment policy and evidence](docs/private-attachments.md) and [the Milestone 5 checkpoint](docs/milestone-5.md) for exact verification results and limits. Internal abandoned-upload cleanup has PostgreSQL and mocked-provider coverage; live cleanup recovery remains unverified. User-facing deletion is outside this slice.

## Milestone 6: operational dashboard

The authenticated dashboard displays scoped open claims, counts by status and store, overdue assessments against a configurable fictional SLA, average resolution hours, and a role-specific work queue. One `RepeatableRead` transaction keeps each response's queries consistent. Queue entries open the existing claim-details workflow; successful local claim changes refresh both the dashboard and claim list.

The full **1,017 mocked-service browser tests** and **1,940 backend Jest tests across 103 suites** passed, along with the frontend production build, type checking, targeted lint, and formatting checks. Dashboard development also passed **84 isolated PostgreSQL integration tests**; the full database suite was not rerun at this checkpoint. The developer reported live store, warehouse, admin, and assignment-refresh checks matching expectations. A separate live support-account check remains unverified. See [dashboard definitions, evidence, and limitations](docs/dashboard.md), including in-memory aggregation costs and the absence of background polling. Deployment remains unverified.

## Milestone 7: reliable automation

Claim submission now saves a durable outbox event atomically with the claim and initial history. A backend worker sends events to local n8n 3.5.6, validates the callback confirmation, and records delivery attempts with bounded retries and expired-lease recovery. The receiver creates one development notification preview per event ID. Local authentication rejection, repeated processing, automatic delivery, and recovery after an n8n outage were verified; no customer messages are sent.

At the **11 December** checkpoint, the backend regression suite passed **2,335 tests across 118 suites**, and the full isolated PostgreSQL suite passed **697 tests across 14 suites**. These are historical full-suite results, not a full-suite verification of subsequent changes. See [the automation permission baseline](docs/permissions.md#automation-permissions) for delivery semantics.

The **15 December** [automation completion checkpoint](docs/automation.md) covers the admin event list, attempt history, audited manual retries, notification preview inbox, and scheduled overdue follow-ups. A local scan delivered an overdue follow-up, and a subsequent scan kept the count at one. Both branches of the [portable n8n workflow](workflows/n8n/devicecare-automation.json) were tested after a clean import. Deployed automation remains unverified.

The **18 December** [local staff email follow-up](docs/staff-email-automation.md) adds submission notices to Admin for assessor assignment and decision notices to Support. The developer verified both through Docker n8n and Mailpit, including claim saving during an inbox outage and later email recovery. The new workflow export contains no credentials; real recipient routing and external delivery remain unverified. SMTP retries may produce duplicate email.

## Milestone 8: AI assistance

Staff can generate scoped claim summaries. Support staff within assigned stores and Admin can generate, edit, and explicitly review saved customer reply drafts. Gemini runs exclusively through NestJS, with a credential-free mock mode, structured output validation, and checks that reply references were supplied. Editing clears approval; changed claims make old drafts outdated. Neither generation nor human review sends messages or changes claim decisions.

The **16 December** [Milestone 8 closing checkpoint](docs/milestone-8.md) records developer-reported backend/database suite passes and local live walkthroughs, the assistant-verified full **1,355-test browser run**, and build/type/lint/format evidence. It also records the shared mock-fixture omission corrected during full-suite verification. See [AI setup and evaluation](docs/ai-assistance.md) for prompt revisions, unsupported wording observed during evaluation, and remaining limits.

## Frontend screens and navigation

The workspace now has separate Overview (`/`), Claims (`/claims`), shared claim details (`/claims/:claimId`), Devices (`/devices`), and Admin Automation (`/automation/events` and `/automation/previews`) screens. Role-aware navigation, direct links, browser history, and URL-based claim filters replace the original single-page collection of panels. The sign-in screen is `/sign-in`; NestJS continues enforcing every protected operation.

See [frontend navigation and verification](docs/frontend-navigation.md) for the screen map, state/refresh behavior, mobile navigation, testing evidence, and the SPA hosting rewrite required for deployed direct links. This frontend interlude precedes Milestone 9.

## Planned work and limitations

The 8 December Milestone 5 checkpoint passed **1,833 backend tests**, **365 PostgreSQL tests**, and **950 mocked-service browser tests**, plus type checks, builds, and ESLint on rerun. On 9 December, review confirmed that the 200 files reported after running Prettier were identical to committed content: Git's CRLF checkout behaviour conflicted with Prettier's LF output. The root `.gitattributes` now specifies `* text=auto eol=lf`. Formatting, lint, and both workspace type checks passed; the full test suites were not rerun for this line-ending-only follow-up. See the checkpoint for the live-cleanup verification gap and other limits.

Milestones 7 and 8 have completed their local implementation checkpoints, and [Milestone 9](docs/milestone-9.md) is complete for its documented local portfolio scope. Milestone 10 remains in progress: [Docker application builds and ordered local Compose startup](docs/local-containers.md) have local verification, GitHub Actions CI is configured, and the [hosted deployment checkpoint](docs/hosted-deployment.md) records the verified paths and remaining deployment/portfolio work. The Milestone 5 checkpoint records the line-ending correction and attachment verification limits; the dashboard and AI documents retain their earlier evidence and scope.

History is append-only through application operations; no production edit/delete path exists. The hosted API's database login permits history reads/inserts, while elevated database credentials can still alter history; a tamper-proof ledger is not claimed. Staff-management screens/APIs remain [planned](docs/permissions.md#admin-management); the first hosted Admin was provisioned through a privileged setup operation. The earlier local-services checkpoint records a live two-store photo denial walkthrough. Four [real-service Playwright journeys](docs/journey-tests.md) passed with real Supabase Auth and isolated application data, using Node/Vite processes rather than Docker application images. Automated scoped API/PostgreSQL tests and mocked browser checks provide separate evidence.

Local development and automated test data remain in Docker PostgreSQL, separate from the hosted Supabase application data. The hosted walkthrough verified a complete Repair journey, private photo upload/viewing, unassigned warehouse claim denial, and Gemini reply generation/save/review/copy for the observed fictional case. Hosted Replacement/Rejection journeys, cross-store access checks and broader operational recovery remain unverified. n8n runs locally in Docker and is not connected to the hosted deployment. See the [deployment limitations](docs/hosted-deployment.md#free-tier-operation-and-remaining-work) for availability, quotas and remaining checks. No real refunds, payments, or customer messages are implemented.

## AI assistance

AI assistance has been used to inspect the workspace, explain stack conventions and data modelling, review schema/migration changes, diagnose a frontend CORS mismatch, update connection-state handling, implement requested tests, configuration helpers, frontend request functions and form components/handlers, and write documentation. The developer implements and reviews work in small steps, including backend business behaviour, and reports live walkthrough results. Verification evidence is recorded above, with developer-reported results distinguished from checks run by the assistant. AI-generated code and documentation remain subject to review and testing.
