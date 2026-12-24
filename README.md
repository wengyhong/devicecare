# DeviceCare

[![CI](https://github.com/wengyhong/devicecare/actions/workflows/ci.yml/badge.svg?branch=main)](https://github.com/wengyhong/devicecare/actions/workflows/ci.yml)

**Device returns and warranty claims, from store submission to warehouse assessment and resolution.**

DeviceCare is a fictional retail operations application built as a portfolio and learning project by a C#/.NET developer learning TypeScript, React and NestJS. It brings staff permissions, controlled business workflows, private photos, reliable automation and human-reviewed AI assistance into one application.

All branding, devices, customers and policies are fictional.

[Live application](https://devicecare-web.onrender.com/) · [Watch the demo](https://youtu.be/OngDHwHVmQI) · [API health](https://devicecare-dogm.onrender.com/api/health) · [Demo walkthrough](docs/demo-script.md) · [Local setup](docs/local-development.md)

## Demo and deployment

The application is deployed on Render with Supabase providing PostgreSQL, authentication and private photo storage. Sign-in requires a provisioned staff account; public registration is disabled. Account passwords and service credentials are not published.

**Interactive demo access:** contact the project owner privately to arrange a dedicated account with the role and store access needed for your review. Admin access is reserved for guided demonstrations. The video, screenshots and source code are available without an account. See [demo access and account setup](docs/demo-accounts.md#reviewer-access-policy).

[![Watch the DeviceCare demo on YouTube](https://img.youtube.com/vi/OngDHwHVmQI/hqdefault.jpg)](https://youtu.be/OngDHwHVmQI)

**[Watch the DeviceCare demo](https://youtu.be/OngDHwHVmQI)** — click the preview to play on YouTube.

The [demo script](docs/demo-script.md) explains the claim journey and local automation segment; it is a guide, rather than a verified transcript of the recording.

| Environment        | What it demonstrates                                                                                                                              |
| ------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------- |
| Hosted application | React frontend and Dockerised NestJS API on Render, using Supabase and server-side Gemini integration.                                            |
| Local automation   | Local frontend/API and Docker PostgreSQL, n8n and Mailpit. Supabase Auth/Storage remain hosted. Staff emails are captured in a development inbox. |

**n8n is demonstrated locally and is not connected to the hosted API.** Free-tier services can sleep, pause or reach quotas; allow time for the API to wake before a demo. The health endpoint checks HTTP liveness and reports `database: "not_checked"`. See the [hosted deployment checkpoint](docs/hosted-deployment.md) for configuration, evidence and operating limits.

## Core capabilities

- **Devices and purchases:** unique serial numbers, store ownership, purchase dates and separate return/warranty eligibility checks against fictional policy.
- **Claim workflow:** filtered and paginated lists, assessor assignment, assessment findings, decisions and recorded action completion.
- **Operational dashboard:** scoped status/store totals, overdue assessments, resolution time and actionable work queues.
- **Private claim photos:** size/type checks, thumbnails, gallery navigation, multiple-photo selection and short-lived viewing URLs.
- **Traceable changes:** actor-attributed history, atomic business updates and optimistic concurrency checks.
- **Reliable automation:** transactional outbox, authenticated n8n communication, attempt history, bounded retries and authorised manual retry.
- **AI assistance:** claim summaries and customer reply drafts with references, explicit saving, editing, review and copying. Gemini runs only through NestJS; a mock mode is available.

## Screenshots

**Operational dashboard** — claim totals, status filters, overdue assessments and the next action for each work item.

![DeviceCare dashboard with claim metrics, status counts and an assessor-assignment work queue](docs/images/overview.png)

**Claim details** — device and purchase information alongside the claim, current assessor and workflow status.

![Resolved warranty claim showing device, purchase, store and assessor details](docs/images/claim-0.png)

<details>
<summary>View assessment, photos, reviewed AI reply and audit history</summary>

**Assessment and photos** — recorded findings, a photo thumbnail and the repair decision.

![Claim assessment findings, photo gallery thumbnail and recorded repair decision](docs/images/claim-1.png)

**Human-reviewed AI reply** — a saved draft with review status and editing, copying and deletion controls.

![Reviewed AI reply draft above the latest claim history entries](docs/images/claim-2.png)

**Claim history** — actor-attributed events showing assignment and status transitions, newest first.

![Claim audit timeline showing submission, assessor assignment, assessment and decision events](docs/images/claim-3.png)

</details>

**Local n8n automation** — webhook routing for submission, overdue assessment and decision events. Email is captured locally in Mailpit.

![Local n8n workflow with event routing, API callbacks and staff email branches](docs/images/n8n.png)

## Claim workflow

```mermaid
flowchart LR
    S[Submitted] -->|Assigned warehouse staff starts| A[Assessment]
    A -->|Findings recorded| D[Decision Pending]
    D -->|Admin records Repair or Replacement| P[Action In Progress]
    P -->|Completion details recorded| R[Resolved]
    D -->|Admin records Rejection with reason| R
```

A **decision** is separate from a **status**. Repair and replacement require completed work before resolution. Rejection resolves immediately and retains its reason. Resolved claims cannot be reopened in the first release.

NestJS enforces the allowed transitions. Related business writes and their audit entry share one database transaction; version checks prevent conflicting updates from silently overwriting each other. See the [workflow rules](docs/claim-workflow.md).

## Roles and access

| Role            | Responsibility and scope                                                                  |
| --------------- | ----------------------------------------------------------------------------------------- |
| Store staff     | Register devices and manage permitted claims for assigned stores.                         |
| Warehouse staff | Assess assigned claims and record authorised repair/replacement completion.               |
| Support staff   | View permitted claims for assigned stores and prepare customer replies.                   |
| Admin           | Assign assessors, record decisions and access administrative claim/automation operations. |

Supabase authenticates users. NestJS verifies the access token and loads the active staff profile, role and store assignments from PostgreSQL. Protected operations enforce permission and record scope on the server. Browser visibility alone grants no access.

Store/user management screens and assignment-management APIs remain planned; provisioning currently uses documented setup operations. See the [permission matrix](docs/permissions.md).

## Architecture

```mermaid
flowchart TB
    Staff[Staff browser] --> Web[React and Vite frontend]
    Web -->|Sign in| Auth[Supabase Auth]
    Web -->|Bearer token and API requests| API[NestJS modular backend]
    API -->|Verify identity| Auth
    API -->|Prisma| DB[(PostgreSQL)]
    API -->|Authorised photo operations| Storage[Private Supabase Storage]
    API -->|Minimal authorised claim context| Gemini[Gemini API]
    API -->|Atomic claim and outbox writes| DB
    DB -->|Read due events| Worker[NestJS outbox worker]
    Worker -->|Authenticated webhook| N8N[n8n - local demonstration]
    N8N -->|Authenticated callback| API
    N8N -->|Staff email via SMTP| Inbox[Mailpit development inbox]
```

The backend is one application organised into modules. Application-owned tables and migrations use Prisma; Supabase Auth and Storage configuration are managed separately. Hosted PostgreSQL uses separate migration-owner and restricted runtime database logins with certificate verification.

| Area              | Technology                                                     |
| ----------------- | -------------------------------------------------------------- |
| Frontend          | TypeScript, React, Vite, Tailwind CSS, shadcn/ui               |
| Backend           | TypeScript, NestJS on Node.js, Zod validation                  |
| Data and identity | PostgreSQL, Prisma, Supabase Auth and Storage                  |
| Automation        | n8n, transactional outbox, Mailpit                             |
| AI                | Gemini through NestJS, structured output validation, mock mode |
| Verification      | Jest, Supertest, PostgreSQL integration tests, Playwright      |
| Delivery          | npm workspaces, Docker/Compose, GitHub Actions, Render         |

Dependency versions are recorded in the lockfile. Node.js requirements are in `.nvmrc` and `package.json`.

## Automation and AI boundaries

The application commits an outbox event alongside the business change. A worker delivers it later, allowing claims to save while n8n is unavailable.

```mermaid
flowchart LR
    Save[Business change and outbox event committed] --> Worker[Worker delivers event]
    Worker --> N8N[Authenticated n8n workflow]
    N8N --> Route{Event type}
    Route -->|claim.submitted| Admin[Admin email: assign assessor]
    Route -->|decision.recorded| Support[Support email: prepare reply]
    Route -->|assessment.overdue| Preview[Overdue notification preview]
    Admin --> Mailpit[Mailpit local inbox]
    Support --> Mailpit
```

Attempts, failures and manual retries are visible to Admin. Event IDs control duplicate preview records. SMTP retries can still produce duplicate email if acknowledgement is lost; exactly-once email delivery is not claimed. Importable [n8n workflow exports](workflows/n8n) contain no credentials. See [staff email automation](docs/staff-email-automation.md) and [outbox behaviour](docs/automation.md).

AI-generated text is labelled and requires human checking. Claim notes are treated as untrusted data, and model output is validated. Staff explicitly save reply previews; editing clears review, and later claim changes make older drafts outdated. Reviewing or copying a draft does not send a customer message. AI cannot decide claims or change their status. See [AI implementation and evaluation](docs/ai-assistance.md).

## Run locally

Use Node.js 24.x, npm and Docker Desktop with Linux containers. Commands below target **PowerShell**, run from the repository root.

1. Follow the [local development guide](docs/local-development.md) to create ignored environment files, set independent development/test passwords and configure Supabase Auth.
2. Install dependencies and start the development database:

   ```powershell
   npm.cmd ci
   docker compose up -d --wait db-dev
   ```

3. Generate Prisma, apply development migrations, seed fictional stores and start both applications:

   ```powershell
   npm.cmd exec -w @devicecare/api -- prisma generate
   npm.cmd exec -w @devicecare/api -- prisma migrate dev
   npm.cmd run seed -w @devicecare/api
   npm.cmd run dev
   ```

The default frontend is `http://127.0.0.1:5173`; the default API is `http://127.0.0.1:3001`. The local n8n email walkthrough uses API port **4001** instead, with matching frontend/callback configuration. Seeding stores does not create Supabase Auth accounts. Keep development and disposable test databases separate from the hosted database; `migrate dev` is for development, while hosted migrations use a reviewed `migrate deploy` step.

For application containers, follow the [Docker guide](docs/local-containers.md): frontend port **8080**, API port **4003**. For n8n/Mailpit, use the [automation setup](docs/staff-email-automation.md#connect-in-n8n).

## Verification

| Check                       | Command or evidence                                                                                                                                                |
| --------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Static checks and builds    | `npm.cmd run lint`, `npm.cmd run typecheck`, `npm.cmd run format:check`, `npm.cmd run build`                                                                       |
| Backend unit and HTTP tests | `npm.cmd test`                                                                                                                                                     |
| Isolated PostgreSQL tests   | `npm.cmd run test:database -w @devicecare/api` after starting the disposable test service                                                                          |
| Mocked browser tests        | `npx.cmd playwright test` after installing the matching Chromium browser                                                                                           |
| Real-service journeys       | `npm.cmd run test:journeys` after completing the separate [journey configuration](docs/journey-tests.md)                                                           |
| CI                          | [GitHub Actions](https://github.com/wengyhong/devicecare/actions/workflows/ci.yml): static checks/builds, backend tests, PostgreSQL tests and mocked browser tests |

The [Milestone 9 review](docs/milestone-9.md) records local regression evidence and four real-service Playwright journeys covering repair, replacement, rejection and cross-store denial. Mocked browser tests validate UI behaviour with intercepted dependencies; they do not verify live authentication or provider availability. Real-service journeys require dedicated accounts and isolated application data and are separate from the ordinary CI browser job.

The [hosted checkpoint](docs/hosted-deployment.md#verification-evidence) separately records a developer-reported Repair journey, private photo upload/viewing, denial for an unassigned warehouse user, and live Gemini draft generation/save/review/copy. Recorded results apply to their checked revisions and cases. No test suite was rerun for this documentation update.

## Repository and documentation

```text
apps/api/          NestJS modules, Prisma schema/migrations, backend tests
apps/web/          React screens, components, hooks and API clients
tests/e2e/         Browser tests with mocked Auth/API dependencies
tests/journeys/    Real-service claim journeys and account configuration
workflows/n8n/     Importable workflows without credentials
docs/              Design decisions, setup, evidence and limitations
.github/workflows/ CI configuration
```

| Topic                     | Guide                                                                                                                                                                   |
| ------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Portfolio case study      | [Business problem, decisions, lessons and outcomes](docs/case-study.md)                                                                                                 |
| API and demo accounts     | [HTTP API reference](docs/api-reference.md) · [Account setup and access](docs/demo-accounts.md)                                                                         |
| Deployment checkpoint     | [Delivered work, evidence and remaining review](docs/milestone-10.md)                                                                                                   |
| Setup and accounts        | [Local development](docs/local-development.md) · [Container startup](docs/local-containers.md)                                                                          |
| Design                    | [Data model and dates](docs/data-model.md) · [Workflow](docs/claim-workflow.md) · [Permissions](docs/permissions.md)                                                    |
| Frontend                  | [Navigation](docs/frontend-navigation.md) · [Dashboard metrics](docs/dashboard.md)                                                                                      |
| Integrations              | [Private photos](docs/private-attachments.md) · [Automation](docs/automation.md) · [Staff emails](docs/staff-email-automation.md) · [AI](docs/ai-assistance.md)         |
| Evidence and presentation | [Real-service journeys](docs/journey-tests.md) · [Hardening review](docs/milestone-9.md) · [Deployment](docs/hosted-deployment.md) · [Demo script](docs/demo-script.md) |

## Scope and known limitations

- **Release scope:** fictional portfolio data and policies; no real refunds/payments, public registration or customer-message delivery. Reviewed drafts can be copied, but are not sent by the application.
- **Account administration:** store creation and staff-role/store-assignment management screens/APIs are not implemented. Accounts and assignments require the documented setup operations.
- **Automation deployment:** n8n and Mailpit run locally and are disconnected from the hosted API. Local SMTP recovery has been demonstrated; hosted webhook delivery/recovery remains unconfigured. SMTP retries can duplicate email.
- **Hosted verification:** the recorded checkpoint covers a Repair journey, photos and AI drafts. Hosted Replacement/Rejection, Store/Support and cross-store scenarios remain unverified there, separately from the local automated journeys. See [verification scope](docs/hosted-deployment.md#verification-evidence).
- **Audit and AI boundaries:** history is append-only through application operations, but elevated database administrators can alter records. AI output requires human checking; schema validation and references do not prove factual correctness.
- **Operations and performance:** free-tier services may sleep, pause or reach quotas. Backup/restore, sustained performance and complete fresh-project reproduction remain unverified. Earlier builds reported a bundle-size advisory; initial-load performance has not been measured.

## AI-assisted development

This project was built with AI assistance for explanations, design discussion, code review, requested implementations, tests, troubleshooting and documentation. The developer directs the work, reviews changes and performs manual walkthroughs. Documentation distinguishes assistant-run checks from developer-reported results and records observed AI wording errors and fixes. The goal is software the developer can maintain and explain, with an honest record of assistance and verification.
