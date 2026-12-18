# Real application journey tests

These tests connect React/Vite to the real NestJS API, isolated PostgreSQL test database and hosted Supabase Auth. They do not intercept or mock authentication or business API responses. The existing `tests/e2e` suites retain their separate mocked configuration and fast error-state coverage.

## Run locally

Use Node 24, Docker Desktop, the repository's installed Playwright browser, and the five dedicated confirmed Supabase accounts in `tests/journeys/.env`.

From PowerShell at the repository root:

```powershell
docker compose --profile test up -d db-test
```

Once `db-test` is healthy:

```powershell
npm run test:journeys
```

The command builds the API and applies migrations only after the existing isolated-database guard succeeds. Playwright starts its own API at `http://127.0.0.1:4002` and frontend at `http://127.0.0.1:5175`. Both reject reuse of an existing server. Normal development ports, including the current API on 4001, are left alone. Internet access to the configured Supabase Auth project is required.

Other useful commands:

```powershell
npm run typecheck:journeys
npm run test:journeys -- --list
npm run test:journeys -- --grep REJECTION
```

Listing tests also performs the guarded build/migration preparation, but does not authenticate, seed, or run browser tests. Filtering still creates and cleans the complete small fixture set.

## Accounts and isolation

Copy `tests/journeys/.env.example` to the adjacent ignored `.env` and configure only the public Supabase URL/key and five distinct `journey.*` test emails/passwords. Do not use ordinary development accounts or put privileged keys in this file. Missing, placeholder, duplicate or invalid configuration fails rather than silently skipping the suite. Passwords and tokens are not printed by setup. Tracing, video and automatic screenshots are disabled; keep all local test artifacts private.

Setup signs in each account, verifies its ES256 access token using the application's Supabase verifier, resolves the real Auth UUID, and signs out that setup session. Auth requests have a ten-second per-request timeout and JWKS verification uses the existing verifier timeout. The tests subsequently sign in through the actual UI. Browser tests sign out at the end of each case; no storage-state token files are created.

The database target comes from `apps/api/.env.test` and must be `devicecare_test` on `127.0.0.1:55433`, user `devicecare_test`, with schema `public` and `NODE_ENV=test`. Setup creates two run-specific stores and five active staff profiles in one transaction:

| Account   | Application role | Store scope                          |
| --------- | ---------------- | ------------------------------------ |
| Store 1   | Store staff      | Journey Store 1                      |
| Store 2   | Store staff      | Journey Store 2                      |
| Warehouse | Warehouse staff  | Assigned claims; no store assignment |
| Admin     | Admin            | Global application scope             |
| Support   | Support staff    | Journey Store 1                      |

There is no authentication bypass, test-only application endpoint, or browser-supplied role. The normal guard resolves permissions from these database records. Supabase Auth accounts themselves are never created, edited or deleted by this suite.

The test API is constructed with explicit test settings: mock AI, no n8n delivery/callback secrets, and no Storage privileged key. The real claim and decision operations enqueue outbox events; assertions check they remain Pending with zero delivery attempts. No real email, paid model calls or uploads are performed.

## Fixtures and recovery

One worker runs these tests. Do not run the database integration suite or other database-writing test processes concurrently: both use the isolated test database. A local run lock prevents a second journey setup from using the same dedicated Auth profiles.

The ignored `.journey-runtime/fixtures.json` journal contains only fixture identifiers, Auth UUIDs and store codes, not credentials or tokens. It is written inside the setup transaction before commit, so normal setup failures roll back and an interrupted committed setup can be recovered. Global teardown validates the journal and ownership markers, removes only that run's related application data in foreign-key order, and removes the journal/lock. It refuses cleanup against a non-test database or unrelated store/profile references. Storage-backed attachments require explicit object cleanup and are not silently discarded by this harness.

After an interrupted run, stop its processes, then run:

```powershell
npm run journey:cleanup
```

Cleanup uses the same database guard, refuses another live owner's lock and is idempotent. It leaves the Auth accounts available for the next run. Do not delete the journal to work around a cleanup error; it supplies the precise identifiers needed for recovery.

## Coverage and evidence

The four Chromium journeys cover:

1. Repair: Store staff register a device and submit a warranty claim; Admin assigns; Warehouse starts/completes assessment; Admin records repair and resolves after completion. Support generates a mock reply, explicitly saves it and marks it reviewed. Reviewed state survives reload.
2. Replacement: the same real workflow with replacement and completion notes.
3. Rejection: a recorded reason resolves directly without invented action-completion notes.
4. Store 2: the first store's claim is denied by the UI and real claim/detail/history/attachment endpoints; an unauthenticated detail request is also rejected.

These verify stored state after reload, audit events, the current assessor, completion notes and queued submission/decision events. The cases are independent; a failure does not require sharing a prior test's claim ID.

During 18 December implementation, the real journey run passed all four cases. Configuration/runtime safety unit tests passed 25 checks and fixture/cleanup PostgreSQL tests passed five checks. Initial setup was adjusted to execute compiled Prisma code in a Node subprocess rather than through Playwright's TypeScript transformer; an ambiguous Submitted label was scoped to its definition. Those test-harness issues were corrected before the passing run.

The final live rerun passed all four cases in 35.3 seconds, including browser sign-out and assertions that submission/decision events remain Pending with zero delivery attempts. A read-only database check afterward found zero journey stores, staff profiles or devices, and neither the recovery journal nor lock remained. API compilation, the separate journey type check, lint, formatting and whitespace checks passed.

The initial run emitted a PostgreSQL warning about concurrent query calls on a transaction connection. An isolated diagnostic reproduced it when the decision lookup selected three relations together. The lookup now selects the purchase record ID and awaits a separate purchase lookup through the same transaction client, preserving the returned data and atomic decision/history/outbox writes.

After that change, all 102 targeted decision access, service and HTTP tests passed. All four real journeys passed again in 36.2 seconds with `NODE_OPTIONS=--trace-deprecation`; the captured output contained zero `Calling client.query()` warnings. This verifies the exercised decision paths, rather than establishing that every possible Prisma query is warning-free. No dependency upgrade or warning suppression was used.

This suite does not establish hosted deployment, cross-browser behaviour, live Gemini/Storage access, or external email delivery. The existing separate unit, database, mocked UI and manual integration evidence remains relevant for those boundaries.
