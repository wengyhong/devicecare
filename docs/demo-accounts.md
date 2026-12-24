# Demo accounts and access

DeviceCare has no public registration or shared credentials published in the repository. For a guided review, arrange access privately with the project owner, or use the [recorded demo](https://youtu.be/OngDHwHVmQI). Do not put passwords, access tokens or service secrets in GitHub issues, screenshots or recordings.

## Reviewer access policy

Interactive access is arranged privately with the project owner. Reviewers can also use the video, screenshots and source code without a login. Public shared account credentials are not provided.

- Use dedicated reviewer accounts and fictional records. Grant only the role and store access needed for the review.
- Reserve Admin access for guided demonstrations, since it permits claim decisions, assessor assignment and automation retries.
- Share credentials through an agreed private channel; do not post them in the README, issues or recordings.
- Deactivate the application staff profile when the agreed review period ends. Active-profile checks apply to protected API requests; existing signed photo URLs can remain usable until expiry, and downloaded files cannot be retracted.

This is an access policy, not an implemented invitation or automatic account-expiry feature. The owner must provision and deactivate accounts explicitly. A public shared-account demo would need further work on abuse controls, data resets and API usage limits.

## Account model

Supabase Auth owns sign-in identities and passwords. Application PostgreSQL owns `StaffProfile` and `StaffStoreAssignment` records. A profile links to the Auth user's UUID through unique `authUserId`; the profile's own `id` is the application staff ID used for assignments, assessments and history.

A valid Auth account without an active staff profile receives `403` from `/api/auth/me`. Changing the frontend's displayed role does not change server permissions. Profile and store-assignment data must be created in the database used by the intended API: local and hosted application databases are separate, even when they use the same Supabase Auth project.

| Demo role          | Suggested fictional account   | Application setup                                                       |
| ------------------ | ----------------------------- | ----------------------------------------------------------------------- |
| Admin              | `admin@example.com`           | Active `ADMIN` profile; no store assignment needed.                     |
| Store staff        | `store.staff@example.com`     | Active `STORE_STAFF`, assigned to `KL001`.                              |
| Second-store staff | `store2.staff@example.com`    | Active `STORE_STAFF`, assigned to `PG001` for denial checks.            |
| Warehouse staff    | `warehouse.staff@example.com` | Active `WAREHOUSE_STAFF`; Admin assigns individual claims.              |
| Support staff      | `support.staff@example.com`   | Active `SUPPORT_STAFF`, assigned to the store whose claims they handle. |

These are proposed identities for a developer-owned setup, not advertised usable hosted accounts. Fictional addresses cannot receive normal account-recovery email. They are also distinct from the `admin@devicecare.test` and `support@devicecare.test` recipients captured by Mailpit; those inbox recipients are not login accounts.

## Local Store staff setup

Complete the [local development prerequisites and Auth setup](local-development.md#supabase-auth-and-fictional-demo-staff), including migrations and the fictional store seed. Create a fictional Auth account through the Supabase Dashboard, use a unique password and copy its User UID. Keep public sign-up disabled.

Set the following placeholders in ignored `apps/api/.env`, preserving the existing local database settings:

```dotenv
DEMO_STAFF_AUTH_USER_ID=YOUR_AUTH_USER_UUID
DEMO_STAFF_STORE_CODE=KL001
```

With Docker Desktop and `db-dev` running, execute from the repository root in PowerShell:

```powershell
npm.cmd run provision:demo-staff -w @devicecare/api
npm.cmd run assign:demo-staff-store -w @devicecare/api
```

These commands require `NODE_ENV=development` and the local target `127.0.0.1:55432/devicecare_dev`. They create an active fictional Store staff profile if absent and add an existing store assignment. They neither create an Auth account nor promote an existing profile. Repeating provisioning preserves an existing profile's name, role and activation; assignment preserves other store memberships. Use the second-store Auth UID with store code `PG001` for the denial account.

## Local Admin, Warehouse and Support profiles

There is no general role-management command or UI. For a developer-owned local database, use an explicit database-owner setup operation after creating and confirming each Auth identity. Open the local development SQL terminal:

```powershell
docker compose exec db-dev psql -U devicecare -d devicecare_dev
```

The following SQL is a **template**, not a command to paste unchanged. Replace `YOUR_AUTH_USER_UUID` with the correct UUID from the project's Auth Users screen. Change the display name and role for each account (`ADMIN`, `WAREHOUSE_STAFF` or `SUPPORT_STAFF`). Check the selected database first; do not run this against test data or an unintended hosted target.

```sql
SELECT current_database();

INSERT INTO "StaffProfile"
  ("id", "authUserId", "displayName", "role", "isActive", "createdAt", "updatedAt")
VALUES
  (gen_random_uuid(), 'YOUR_AUTH_USER_UUID'::uuid,
   'Fictional Admin', 'ADMIN', true, now(), now())
ON CONFLICT ("authUserId") DO NOTHING;

SELECT "id", "displayName", "role", "isActive"
FROM "StaffProfile"
WHERE "authUserId" = 'YOUR_AUTH_USER_UUID'::uuid;
```

`DO NOTHING` protects an existing profile from an accidental role change. If the returned role or activation is wrong, review the existing record before making a separate explicit change. Local application PostgreSQL cannot confirm that the UID exists in hosted Supabase Auth; checking the correct project's Auth Users screen is part of this setup.

For Support staff, replace the UUID below with the Support Auth UID and choose the intended seeded store. Admin and Warehouse profiles do not need this store assignment for their normal claim operations.

```sql
INSERT INTO "StaffStoreAssignment" ("staffProfileId", "storeId", "assignedAt")
SELECT staff."id", store."id", now()
FROM "StaffProfile" AS staff
CROSS JOIN "Store" AS store
WHERE staff."authUserId" = 'YOUR_SUPPORT_AUTH_USER_UUID'::uuid
  AND staff."role" = 'SUPPORT_STAFF'
  AND staff."isActive" = true
  AND store."code" = 'KL001'
ON CONFLICT ("staffProfileId", "storeId") DO NOTHING;

SELECT staff."displayName", staff."role", store."code"
FROM "StaffStoreAssignment" AS assignment
JOIN "StaffProfile" AS staff ON staff."id" = assignment."staffProfileId"
JOIN "Store" AS store ON store."id" = assignment."storeId"
WHERE staff."authUserId" = 'YOUR_SUPPORT_AUTH_USER_UUID'::uuid;
```

Confirm the query returns the intended membership; an insert selecting zero rows can mean a missing/inactive profile or missing store. Exit psql with `\q`.

## Hosted setup

Do not redirect the guarded local provisioning commands to Supabase. Hosted initial staff setup is a privileged, explicitly reviewed operation using the intended Auth project and hosted application database. The API runtime database login deliberately has no write grant on staff profiles, stores or assignments. See the [hosted bootstrap record](hosted-deployment.md#initial-fictional-data-and-staff) and [permission design](permissions.md#admin-management). The documented hosted checkpoint establishes Admin and Warehouse profiles; it does not establish all five accounts above.

## Verify access

Sign in through the matching frontend and inspect `/api/auth/me` without sharing the bearer token. Confirm `staffId`, `role` and `storeIds` against the intended profile. Then check the actual permitted operation: a role label alone is not evidence of record-level authorisation.

- Store staff: see their store's claims and receive denial for another store's restricted claim.
- Warehouse staff: see assigned work and receive denial for an unassigned claim.
- Support staff: access permitted replies without decision authority.
- Admin: assign assessors and record decisions; assessment entry still belongs to assigned Warehouse staff.

These are verification instructions, not a claim that every account/environment combination has been checked. For repeatable automated journeys, use the dedicated accounts, isolated data and cleanup described in [journey tests](journey-tests.md). Do not reuse demo records as disposable test fixtures.
