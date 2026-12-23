# Local development guide

Setup instructions for DeviceCare. Run commands from the repository root unless stated otherwise. See the [portfolio overview](../README.md) for features, architecture and verification scope.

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

The [local container guide](local-containers.md) documents the root and API environment templates, Docker builds, one-off migrations, health checks and Compose startup. The frontend is served at `http://127.0.0.1:8080` and the API at `http://127.0.0.1:4003`. The 19 December checkpoint verified local startup and selected application operations against the existing development database; it did not include hosted deployment or a fresh-volume walkthrough. Later hosted verification is recorded in the [21 December deployment checkpoint](hosted-deployment.md); a complete fresh-volume application walkthrough remains unverified.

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

Prisma connectivity, migration application, Store seeding, and database integration tests have been checked as described in [verification status](../README.md#verification). Successful startup does not establish ongoing database readiness: `/api/health` deliberately reports `database: "not_checked"`.

These containers provide local PostgreSQL only, without Supabase Auth or Storage. Authentication and private photo Storage use the separately configured hosted development Supabase project. Local development and test application tables remain in their respective Docker databases. The separate [hosted portfolio deployment](hosted-deployment.md) now uses Supabase PostgreSQL for its application tables; local claims were not copied into it. Prisma migrations are the source of truth for application-owned tables, including custom SQL check constraints that cannot be represented directly in the Prisma 7 schema. Auth and Storage configuration are managed separately.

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

The browser sends its Supabase access token to `GET /api/auth/me`. NestJS verifies the token and loads an active profile with current store assignments. Invalid tokens return 401; missing/inactive profiles return 403; token-verification dependency failures return 503. Staff lookup failures remain internal errors. Being authenticated does not grant access to future business operations; see [permissions](permissions.md).

Sign-out uses `scope: 'local'` for the current session. It clears local session state; existing JWT access tokens remain valid until expiration. Server-side activation checks still run on each protected request. Password recovery through a real inbox and initial Admin/staff-management flows are not implemented.

## Development checks

For browser journeys using real Supabase Auth, NestJS and the isolated database, see [journey setup, commands and isolation guarantees](journey-tests.md). Run them separately with `npm run test:journeys`; they do not change the existing mocked Playwright suite. [Milestone 9 progress](milestone-9.md) records the current hardening checkpoint.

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
