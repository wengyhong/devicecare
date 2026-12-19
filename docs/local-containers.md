# Local application containers

Milestone 10 local checkpoint, recorded on **19 December 2026**. Docker Desktop runs the React frontend, NestJS API and development PostgreSQL database. Supabase Auth remains hosted in the configured development project. This is a local setup; CI and hosted deployment are not yet implemented or verified.

Run commands below from the repository root in Windows PowerShell. Start Docker Desktop with its Linux container engine first. Docker performs the application dependency installation and compilation; host Node.js 24 and npm are needed for the existing local seeding and staff-provisioning commands.

## Configuration

Prepare missing configuration files without overwriting existing values:

```powershell
if (-not (Test-Path -LiteralPath .env)) {
    Copy-Item -LiteralPath .env.example -Destination .env
}
if (-not (Test-Path -LiteralPath apps/api/.env.docker)) {
    Copy-Item -LiteralPath apps/api/docker.env.example -Destination apps/api/.env.docker
}
```

Edit the two ignored files locally:

| File                   | Settings                                                                                                                                                                                           |
| ---------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Root `.env`            | Separate, nonempty `DEV_DB_PASSWORD` and `TEST_DB_PASSWORD`; `VITE_API_URL=http://127.0.0.1:4003`; the hosted development `VITE_SUPABASE_URL`; and that project's `VITE_SUPABASE_PUBLISHABLE_KEY`. |
| `apps/api/.env.docker` | Replace the database password and Supabase project placeholders in the API container template. Retain its local addresses and `AI_MODE=mock` for this walkthrough.                                 |

The development database password in the API URL must match the raw `DEV_DB_PASSWORD` used by PostgreSQL, with reserved characters percent-encoded in the URL. A password environment change does not change credentials in an already initialised database volume; use the existing working credentials for that volume.

The API URL targets `host.docker.internal:55432/devicecare_dev`: Docker Desktop routes it through the host's published development database port. Inside a container, `127.0.0.1` refers to that container. This address convention is specific to this Docker Desktop walkthrough; hosted PostgreSQL will require its own connection configuration.

The Supabase URL must identify the same project in both files. Use a publishable key for the frontend. Database credentials, Storage privileged keys and model-provider credentials belong on the backend and must not be put in frontend build arguments. The templates contain placeholders; actual configuration stays ignored by Git and excluded from the Docker build context.

Compose reads the root `.env` for variable substitution. Its `env_file` setting separately supplies `apps/api/.env.docker` to the API and migration containers. The backend's ordinary `apps/api/.env` is not automatically used by these containers.

Vite embeds public settings in the static JavaScript during the build. Changing them requires rebuilding the frontend image. Its API URL uses `127.0.0.1:4003` because HTTP requests originate in the user's browser. Backend settings are supplied when containers are created; recreate the API after changing `.env.docker`. Its `WEB_ORIGIN` must match the browser origin, initially `http://127.0.0.1:8080`.

## Startup and verification

Validate the configuration without printing resolved credentials:

```powershell
docker compose --profile app config --quiet
```

Start the frontend and its dependencies, building images and waiting for health:

```powershell
docker compose up -d --build --wait web
docker compose --profile app ps --all
```

Explicitly selecting `web` enables that profiled service and its declared dependencies. The startup chain is:

```text
db-dev healthy -> migrate exits successfully -> api healthy -> web healthy
```

| Service   | Expected state | Local address                                               |
| --------- | -------------- | ----------------------------------------------------------- |
| `db-dev`  | Healthy        | `127.0.0.1:55432` forwards to PostgreSQL port 5432.         |
| `migrate` | Exited (0)     | One-off Prisma migration command; no HTTP port.             |
| `api`     | Healthy        | `http://127.0.0.1:4003`, forwarding to container port 3001. |
| `web`     | Healthy        | `http://127.0.0.1:8080`, forwarding to Nginx port 8080.     |

All published ports bind to the local computer. Open the frontend address, not a container hostname, in the browser. Existing manually started containers must release ports 4003 and 8080 before Compose uses them.

Check the API from a second terminal:

```powershell
curl.exe -i http://127.0.0.1:4003/api/health
curl.exe -i http://127.0.0.1:4003/api/auth/me
```

Expect HTTP 200 with `status: ok` for health and HTTP 401 for the protected route without a token. Health deliberately reports `database: not_checked`; it is HTTP liveness, not an ongoing database query. Compose waits for PostgreSQL readiness before migrations, and NestJS awaits its initial database connection before listening.

Inspect bounded logs when startup fails:

```powershell
docker compose --profile app logs --tail 50 migrate api web
```

If migration exits nonzero, inspect its error before retrying. The API startup dependency requires migration success. This startup ordering does not stop an already-running API if a dependency later fails.

### Migrations and first-use data

The `migrations` Dockerfile stage inherits the build tools, schema and committed SQL files. Its default command is `npm exec -- prisma migrate deploy`. Building the image does not run that command; starting its container applies pending migrations using runtime configuration. A successful migration process exits with code 0. It is not a continuously running server and has no restart loop.

To run the migration service explicitly:

```powershell
docker compose run --rm --build migrate
```

This command starts the database dependency as needed and removes the temporary migration container afterward. The existing development database reported 18 migrations and no pending changes during verification. A fresh database still needs migration replay; no fresh-volume application walkthrough was performed for this checkpoint.

Migrations create application tables, not sample stores, staff profiles or Supabase Auth accounts. For a first-use database, follow the [existing seed and demo-staff instructions](../README.md#supabase-auth-and-fictional-demo-staff). Prepare the normal host-side `apps/api/.env` with development mode and the same development database at `127.0.0.1:55432/devicecare_dev`. With host dependencies installed and migrations applied, the Store seed commands are:

```powershell
npm.cmd exec --workspace @devicecare/api -- prisma generate
npm.cmd run seed --workspace @devicecare/api
```

The existing seed and staff-provisioning tools deliberately require the host-side development configuration. Store seeding upserts two fictional stores. Auth demo accounts are created separately; existing Auth identities must be linked to active application staff profiles and the appropriate store assignments before staff can use protected operations.

## Stopping and restarting

To stop only the application servers while leaving the database available:

```powershell
docker compose stop web api
```

Run the startup command again to resume. Development data persists in the `devicecare-dev-data` named volume. The separate `test` profile and disposable test database retain their existing purpose; this app profile does not use them for application data.

After changing backend runtime settings, recreate the API and wait for health:

```powershell
docker compose up -d --force-recreate --wait api
```

After changing frontend public settings or application source, use the startup command with `--build`. Builds reuse matching cached layers. If a running service has no active host-port mapping, inspect `docker compose --profile app ps`; during this walkthrough, recreating the API restored its configured mapping without changing YAML or the database.

## Image responsibilities

- API `dependencies`: installs the locked npm workspace dependencies.
- API `build`: installs OpenSSL/certificate support, generates Prisma Client and compiles TypeScript. Its generation-only placeholder database URL contains no credentials and is scoped to that build command.
- API `migrations`: uses the build-stage tools for the one-off migration process as the non-root Node user.
- API `runtime`: installs the API's production dependency selection, skips dependency install scripts and copies compiled application code. It starts NestJS as UID 1000.
- Frontend `build`: compiles React/Vite using the three explicit public build arguments.
- Frontend `runtime`: uses `nginx/nginx-unprivileged:1.30.9-alpine-slim`, copies only static output and the Nginx configuration, and validates that configuration with `nginx -t`. It inherits the image's non-root Nginx startup command.

Node stages use `node:24.21.0-bookworm-slim`. A Dockerfile stage name selected by `--target` determines the built contents; an image tag is just a label. Earlier manual builds used `devicecare-web:build` for the runtime stage; Compose consistently builds `devicecare-web:local`. Base version/variant tags are pinned, but immutable image digests are not pinned in these Dockerfiles.

Nginx serves `index.html` for React routes such as `/claims`, revalidates the HTML entry point and caches hashed `/assets/` files for a year. Missing assets return 404 instead of the React page.

## Dependency findings and evidence

The initial dependency-image installation reported 22 npm findings, including one critical. The focused review updated `cross-spawn` from 7.0.6 to 7.1.2 and added a root override for `@prisma/config@7.10.1` to use `effect@3.22.1`. Prisma itself remains at 7.10.1. See the [cross-spawn advisory](https://github.com/advisories/GHSA-w3gc-668g-rf8f) and [Effect advisory](https://github.com/advisories/GHSA-7589-6fvf-x4pw). The override replaces an upstream exact transitive pin and should be reviewed when Prisma is updated.

Prisma validation and client generation passed with the override. The rebuilt dependency image's API production-only npm audit was developer-reported as **0 vulnerabilities**. That result is scoped to the dependency selection and advisory data at the time; it is not an all-workspace development-dependency audit or an operating-system image scan.

Docker's `SecretsUsedInArgOrEnv` warning flagged `VITE_SUPABASE_PUBLISHABLE_KEY` by name. The supplied `sb_publishable_...` key is [intentionally public](https://supabase.com/docs/guides/getting-started/api-keys) and embedded in browser output; privileged keys must not be supplied there. Vite's existing bundle-size warning remains open.

### Verified locally on 19 December

- The agent built the initial dependency image and later checked Compose configuration, including the database/test configuration with frontend build values absent. Formatting and whitespace checks passed during the changes.
- The developer reported successful API build/runtime/migration images and frontend build/runtime images; the frontend runtime build ran `nginx -t` successfully.
- The developer confirmed runtime module imports and UID 1000, a real Prisma Store count of two, public health HTTP 200 and protected staff access HTTP 401 without a token.
- The agent observed healthy database/API/frontend services. The developer subsequently shared successful ordered startup with the migration job exited and all three long-running services healthy, after the migration container reported no pending changes across 18 migrations.
- The developer confirmed frontend reachability, real Supabase sign-in and retention of the Claims route after a browser refresh.
- Through the containerised UI, the developer registered a fictional device, found its saved purchase details after refresh, submitted a warranty claim and confirmed its submission history entry.

These checks used the existing development database. They do not establish a complete fresh-machine or empty-volume walkthrough, nor all repair/replacement/rejection paths through the Docker images. The [Milestone 9 real journeys](journey-tests.md) are separate evidence using Node/Vite test processes and an isolated database, not these container images.

### Current scope and remaining work

The API container template selects mock AI and omits Storage privileged configuration and n8n delivery/callback settings. Hosted development Auth is used for sign-in. Photos and automation have earlier feature-specific verification, but their configured container integrations were not exercised here; this app profile does not enable external email or live model calls.

Hosted application PostgreSQL, deployment smoke tests, CI, image registry publication, broader regression checks for dependency changes and performance measurement remain outside this checkpoint. No paid resources were provisioned or images published during these local checks. See the [Milestone 9 evidence and limitations](milestone-9.md) and feature documents for the wider application verification record.
