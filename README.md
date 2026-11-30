# DeviceCare

DeviceCare is a fictional retail returns and warranty portfolio application. The planned journey connects store staff, warehouse assessors, and support staff, from claim submission to resolution with a complete history. Branding, customers, devices, and policies are fictional.

This is an AI-assisted learning project built incrementally by a C#/.NET developer learning TypeScript, React, and NestJS.

## Current functionality

- React overview screen with a backend connection check and manual retry.
- NestJS health endpoint at `GET /api/health`.
- Runtime environment validation and frontend health-response validation.
- NestJS Prisma service with startup connection and orderly shutdown cleanup.
- Nine Prisma migrations covering Store, StaffProfile, StaffStoreAssignment, Device, PurchaseRecord, Claim, Assessment, Decision, and ClaimHistory.
- Repeatable seed data for two fictional stores.
- Separate default and guarded PostgreSQL integration test suites.
- TypeScript, ESLint, and Prettier configuration.

The schema can store the core journey, but business endpoints and screens have not been implemented. Users cannot register or process claims through the application yet. The health endpoint reports `database: "not_checked"`: it is a liveness check, without a database query on each request.

See [the core data model](docs/data-model.md) for relationships and date/time conventions, and [the claim workflow](docs/claim-workflow.md) for the allowed status paths and decision outcomes. Audit timestamps are exchanged as UTC instants; purchase dates and eligibility business dates follow the documented calendar-date conventions.

## Prerequisites

- Node.js 24.x, as specified by `.nvmrc` and the root `package.json`.
- npm, included with Node.js. The inspected environment uses npm 11.19.0.
- Docker Desktop with a running Linux container engine for local PostgreSQL.

The commands below target Windows PowerShell. `npm.cmd` avoids the PowerShell script execution restriction that can block `npm.ps1`.

Normal backend startup requires a configured, available development database. Supabase resources are not required for the current local setup. The Prisma CLI, client, and PostgreSQL adapter are pinned to 7.10.1.

## Repository structure

```text
apps/
  api/    NestJS backend, Prisma schema/migrations, and tests
  web/    React + Vite frontend with Tailwind CSS and shadcn/ui components
docs/     Data model and claim workflow decisions
```

The root npm workspace manages both applications. Run the following commands from the repository root.

## Local startup

Install dependencies using the repository's lockfile:

```powershell
npm.cmd ci
```

`npm ci` replaces the installed dependency directory and installs the versions recorded in `package-lock.json` without updating the lockfile.

Complete [environment configuration](#environment-configuration) before continuing. Start Docker Desktop, then prepare the development database and client before starting the applications:

```powershell
docker compose up -d --wait db-dev
npm.cmd exec -w @devicecare/api -- prisma generate
npm.cmd exec -w @devicecare/api -- prisma migrate dev
npm.cmd run seed -w @devicecare/api
npm.cmd run dev
```

`--wait` waits for PostgreSQL to become healthy. `prisma generate` produces the ignored TypeScript client under `apps/api/src/generated/prisma`; run it again after changing the schema. `migrate dev` applies development migrations, and `seed` upserts the two fictional stores. The command runs from the backend workspace through npm's `-w` option, so configuration is read from `apps/api/.env`.

Keep the final development command running. It builds the backend before starting its watchers and starts the Vite development server. Backend initialisation awaits Prisma's connection hook; an unavailable database prevents startup from completing. A missing `DATABASE_URL` also prevents startup outside test mode.

| Application             | Address                          |
| ----------------------- | -------------------------------- |
| Frontend                | http://127.0.0.1:5173            |
| Backend health endpoint | http://127.0.0.1:3001/api/health |

Open the frontend and confirm that the backend connection card shows **Connected & ready**. Use **Check connection** to retry. Press **Ctrl+C** in the terminal to stop the development processes.

Use `127.0.0.1` consistently: browsers treat `localhost` and `127.0.0.1` as different origins. NestJS allows the configured frontend origin through CORS.

## Environment configuration

From the repository root, copy each example only if its destination does not already exist:

```powershell
Copy-Item .env.example .env
Copy-Item apps/api/.env.example apps/api/.env
Copy-Item apps/api/.env.test.example apps/api/.env.test
Copy-Item apps/web/.env.example apps/web/.env
```

Preserve existing local settings when the destination already exists. Restart the development processes after changing configuration. The frontend `.env` is optional when using its default API address.

The examples contain empty password settings or placeholders, not usable credentials:

- Set separate `DEV_DB_PASSWORD` and `TEST_DB_PASSWORD` values in the root `.env` for Docker Compose.
- Replace `YOUR_DEV_DB_PASSWORD` in `apps/api/.env` with the development password. Its URL targets `127.0.0.1:55432/devicecare_dev`.
- Replace `YOUR_TEST_DB_PASSWORD` in `apps/api/.env.test` with the test password. Keep `NODE_ENV=test` and the URL targeting `127.0.0.1:55433/devicecare_test`.

Percent-encode only the password component when embedding it in a URL. Keep the original password in the root `.env`. A long randomly generated hexadecimal password avoids URL-special characters. The root file configures Compose; backend commands load `apps/api/.env`, while the database test helper explicitly reads `apps/api/.env.test` without falling back to development settings.

| Application | Variable       | Default or requirement                 |
| ----------- | -------------- | -------------------------------------- |
| Backend     | `NODE_ENV`     | `development`                          |
| Backend     | `HOST`         | `127.0.0.1`                            |
| Backend     | `PORT`         | `3001`                                 |
| Backend     | `WEB_ORIGIN`   | `http://127.0.0.1:5173`                |
| Backend     | `DATABASE_URL` | Required outside test mode; no default |
| Frontend    | `VITE_API_URL` | `http://127.0.0.1:3001`                |

Backend settings are validated at startup. `VITE_API_URL` is validated in the frontend. Variables prefixed with `VITE_` are exposed to browser code; never put database credentials or privileged keys there. Local `.env` files are ignored by Git; examples contain public settings and placeholders only.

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

These containers provide local PostgreSQL only, without Supabase Auth or Storage. Deployed Supabase resources remain unconfigured and will be managed separately. Prisma migrations are the source of truth for application-owned tables, including custom SQL check constraints that cannot be represented directly in the Prisma 7 schema.

### Migrations and seed data

The repository contains nine migrations, covering stores, staff profiles, store assignments, devices, purchases, claims, assessments, decisions, and claim history. Foreign keys, unique constraints, and custom checks enforce the tested row-level rules. Those constraints do not implement permission checks or workflow transitions.

For a future schema change, generate draft SQL for review with `prisma migrate dev --name <descriptive_name> --create-only` through the backend workspace. Replace `<descriptive_name>` with a short description of the change. Add any required custom SQL before applying the draft. Preserve migrations already applied to a database. Prisma 7 requires a separate `prisma generate` after schema changes; migration application does not regenerate the client automatically.

The development seed is restricted to the agreed local development target. It upserts `KL001` (DeviceCare Demo Central) and `PG001` (DeviceCare Demo North), preserving their IDs and restoring their fictional names on rerun. It creates no staff profiles, devices, purchases, claims, or Supabase Auth accounts. Demo account creation will be a separate operation when authentication is implemented.

## Development checks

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

## Verification status

Recorded during Milestones 1 and 2:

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

These results describe the checked revisions, not a guarantee for subsequent changes. A clean dependency installation from the lockfile has not yet been verified in this walkthrough. Rebuilding the disposable database verifies migration replay and the tested Store seed function; it is not a complete fresh-machine setup or deployed Supabase verification. Formatting and lint checks have passed on the individual files changed by the assistant; the last reported repository-wide formatting and frontend production-build checks predate later model work.

## Planned work and limitations

The next milestone covers authentication and server-side permissions, followed by one complete claim journey, private attachments, operational dashboards, reliable n8n automation, staff-triggered AI drafts with human review, hardening, and deployment.

The core schema and database tests are implemented. Business endpoints/screens, role permissions, cross-store access enforcement, eligibility calculations, serial normalisation, status transitions, concurrency enforcement, and automatic append-only audit recording remain unimplemented. The history table can store records but does not automatically record changes or prevent edits; the version columns do not enforce optimistic concurrency by themselves. Assessment/decision finality also needs application enforcement.

Supabase Auth and Storage, n8n, an LLM provider, Playwright journeys, application Docker builds, CI, and deployment remain unconfigured or unverified. There are no real refunds, payments, or customer messages.

## AI assistance

AI assistance has been used to inspect the workspace, explain stack conventions and data modelling, review schema/migration changes, diagnose a frontend CORS mismatch, update connection-state handling, implement requested tests and configuration helpers, and write documentation. The developer implements and reviews work in small steps. Verification evidence is recorded above, with developer-reported results distinguished from checks run by the assistant. AI-generated code and documentation remain subject to review and testing.
