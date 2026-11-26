# DeviceCare

DeviceCare is a fictional retail returns and warranty portfolio application. The planned journey connects store staff, warehouse assessors, and support staff, from claim submission to resolution with a complete history. Branding, customers, devices, and policies are fictional.

This is an AI-assisted learning project built incrementally by a C#/.NET developer learning TypeScript, React, and NestJS.

## Current functionality

- React overview screen with a backend connection check and manual retry.
- NestJS health endpoint at `GET /api/health`.
- Runtime environment validation and frontend health-response validation.
- Backend tests for health, the configured CORS origin, undefined routes, and invalid environment settings.
- TypeScript, ESLint, and Prettier configuration.

The business workflow is planned; claims cannot be registered or processed yet. The health endpoint reports `database: "not_configured"` and does not imply database readiness.

## Prerequisites

- Node.js 24.x, as specified by `.nvmrc` and the root `package.json`.
- npm, included with Node.js. The inspected environment uses npm 11.19.0.

The commands below target Windows PowerShell. `npm.cmd` avoids the PowerShell script execution restriction that can block `npm.ps1`.

The current health endpoint and frontend do not require a database or Supabase account. Docker Desktop with a running Linux container engine is needed for the local databases described below.

## Repository structure

```text
apps/
  api/    NestJS backend and Jest/Supertest tests
  web/    React + Vite frontend with Tailwind CSS and shadcn/ui components
```

The root npm workspace manages both applications. Run the following commands from the repository root.

## Local startup

Install dependencies using the repository's lockfile:

```powershell
npm.cmd ci
```

`npm ci` replaces the installed dependency directory and installs the versions recorded in `package-lock.json` without updating the lockfile.

Start both applications:

```powershell
npm.cmd run dev
```

Keep the terminal running. The command builds the backend before starting its watchers and starts the Vite development server.

| Application             | Address                          |
| ----------------------- | -------------------------------- |
| Frontend                | http://127.0.0.1:5173            |
| Backend health endpoint | http://127.0.0.1:3001/api/health |

Open the frontend and confirm that the backend connection card shows **Connected & ready**. Use **Check connection** to retry. Press **Ctrl+C** in the terminal to stop the development processes.

Use `127.0.0.1` consistently: browsers treat `localhost` and `127.0.0.1` as different origins. NestJS allows the configured frontend origin through CORS.

## Environment configuration

The current defaults support local startup without `.env` files. To customise them, copy the examples from the repository root:

```powershell
Copy-Item apps/api/.env.example apps/api/.env
Copy-Item apps/web/.env.example apps/web/.env
```

Only run those copy commands when the destination files do not already exist, to preserve existing settings. Restart the development processes after changing configuration.

The backend examples contain password placeholders, not usable credentials. Before using Prisma in later steps, replace `YOUR_DEV_DB_PASSWORD` in `apps/api/.env` with your local development database password. For future database tests, copy `apps/api/.env.test.example` to `apps/api/.env.test` and replace `YOUR_TEST_DB_PASSWORD` with the separate test password. Percent-encode passwords when embedding them in connection URLs; a long randomly generated hexadecimal password avoids URL-special characters. The current application does not use these database URLs yet.

| Application | Variable       | Default                 |
| ----------- | -------------- | ----------------------- |
| Backend     | `NODE_ENV`     | `development`           |
| Backend     | `HOST`         | `127.0.0.1`             |
| Backend     | `PORT`         | `3001`                  |
| Backend     | `WEB_ORIGIN`   | `http://127.0.0.1:5173` |
| Frontend    | `VITE_API_URL` | `http://127.0.0.1:3001` |

Backend settings are validated at startup. `VITE_API_URL` is validated in the frontend. Variables prefixed with `VITE_` are exposed to browser code; never put database credentials or privileged keys there. Local `.env` files are ignored by Git; examples contain public settings and placeholders only.

### Local databases

`compose.yml` defines two independent PostgreSQL 17 servers using `postgres:17-bookworm`. This tag allows patch updates within major version 17. Start Docker Desktop and wait for its engine to be ready before running these commands from the repository root.

Before starting the databases on a fresh checkout, copy the root example once:

```powershell
Copy-Item .env.example .env
```

Do not overwrite an existing `.env`. Open the ignored root `.env` locally and set `DEV_DB_PASSWORD` and `TEST_DB_PASSWORD` to separate, strong passwords. The tracked example deliberately leaves both values empty. For each password, you can generate a random 32-byte hexadecimal value in PowerShell and paste the result directly into the local file:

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

Changing an environment variable does not change the password in an already-initialised PostgreSQL development volume. Existing local credentials were moved into the ignored root `.env` during configuration cleanup to preserve the running databases; they were not rotated. New checkouts should generate their own passwords. Rotate an existing database password deliberately and update its local connection settings together; do not delete the development volume just to change configuration.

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
docker compose up -d db-dev
```

Start the test database separately:

```powershell
docker compose --profile test up -d db-test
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

Development data persists in the `devicecare-dev-data` named volume. Test data is discarded when the test container stops. While that container remains running, records persist between test runs; future database tests will need explicit cleanup and safeguards against targeting the development database.

`apps/api/.env.example` documents the development `DATABASE_URL`; `apps/api/.env.test.example` documents the separate test URL and `NODE_ENV=test`. The test example is not loaded automatically. Only password placeholders are tracked; actual passwords belong in ignored local files or an appropriate deployment secret manager.

Both containers were reported healthy by the developer. Prisma connectivity, migrations, database seeding, and database integration tests remain unconfigured and unverified. The current application does not consume `DATABASE_URL`, and its seven backend tests do not use either database. The health endpoint therefore still reports `database: "not_configured"`.

These containers provide local PostgreSQL only, without Supabase Auth or Storage. Deployed Supabase resources remain unconfigured and will be managed separately. Application tables will be managed through Prisma migrations in later steps.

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

To apply formatting across the repository, run `npm.cmd run format`. VS Code workspace settings also enable formatting on save when the Prettier extension (`esbenp.prettier-vscode`) is installed.

## Verification status

During foundation work:

- TypeScript checks and ESLint passed; the assistant ran these checks during code review.
- The developer reported all seven backend tests passing, including after the CORS default changed.
- The assistant received HTTP 200 from the local health endpoint.
- The developer confirmed the frontend displayed **Connected & ready** at `http://127.0.0.1:5173` after aligning CORS configuration.
- The developer verified the frontend's backend-unavailable state and recovery through manual retry without refreshing the page.
- The developer reported successful production builds for both applications and a passing repository-wide formatting check.
- The developer reported successful Compose configuration validation and healthy development and test database containers.

These are checks of the foundation at that point in development, not a guarantee for subsequent changes. A clean installation from the lockfile has not yet been verified in this walkthrough. Database health does not verify application connectivity or test isolation safeguards.

## Planned work and limitations

The roadmap covers the data model and seed data, authentication and server-side permissions, one complete claim journey, private attachments, operational dashboards, reliable n8n automation, staff-triggered AI drafts with human review, hardening, and deployment.

Local PostgreSQL containers are configured, but Prisma application access and database tests are not integrated or verified yet. Supabase Auth and Storage, n8n, an LLM provider, Playwright journeys, application Docker builds, CI, and deployment are also not integrated or verified. There are no real refunds, payments, or customer messages.

## AI assistance

AI assistance has been used to inspect the workspace, explain stack conventions, review code, help diagnose a frontend CORS mismatch, update connection-state handling, and write this README. The developer implements and reviews work in small steps. Verification evidence is recorded above, with developer-reported results distinguished from checks run by the assistant. AI-generated code and documentation remain subject to review and testing.
