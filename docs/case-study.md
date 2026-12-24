# DeviceCare case study

## Business problem

In DeviceCare's fictional electronics retail setting, handling a return or warranty claim requires coordination between a store, warehouse assessors, an authorised decision-maker and support staff. Each person needs reliable purchase information, the current claim status and a clear next action. If findings, photos and decisions are scattered across messages or spreadsheets, staff can lose track of ownership, repeat work or prepare a customer reply using outdated information. A shared record must also limit access to the appropriate stores and assigned staff while retaining who changed what and when.

## Project goal

DeviceCare aims to provide one traceable claim journey, from device registration and submission through assessment, an authorised decision and resolution. The application enforces permissions and allowed status transitions on the server, records related changes and history together, and checks for conflicting updates. Workflow automation supports staff coordination without requiring the automation service to be available when a claim is saved. AI helps summarise recorded facts and prepare customer replies for human review; people retain control of decisions and status changes. This is a portfolio and learning project using fictional data and policies, with no claim of real customer adoption or measured operational improvement.

## Architecture decisions

### One modular backend

DeviceCare uses one NestJS backend application, with modules organising authentication, claims, attachments, automation and AI. This keeps application deployment straightforward and lets related claim updates, audit entries and outbox events share a PostgreSQL transaction through Prisma. A NestJS module groups related controllers and providers within the application; it does not create a separate running service. The trade-off is that these modules deploy and scale together, and module boundaries still require discipline to maintain. That is acceptable for this portfolio's scope, where understanding and operating one backend is more valuable than introducing independently deployed services.

### Supabase authentication with server-side authorisation

Supabase Auth handles sign-in and issues access tokens. NestJS verifies the token, then uses the authenticated identity to load an active staff profile, its role and store assignments from PostgreSQL. Each protected operation checks both the permitted action and the caller's access to the requested records. For example, a signed-in Store staff user can access only claims within their assigned stores; knowing another claim's ID does not grant access. Roles, assignments and user identities supplied by the browser are not trusted as authority. Managed authentication reduces the work of implementing sign-in, but application permissions remain DeviceCare's responsibility and require explicit server-side checks and tests. The [permission matrix](permissions.md) documents those boundaries.

### Transactional outbox for workflow automation

Claim submission saves the claim, initial history and outbox event in the same PostgreSQL transaction. A backend worker delivers the event to n8n afterward, so an n8n outage does not prevent a valid claim from being saved. Delivery attempts are recorded, automatic retries are bounded, and an authorised Admin can grant a further attempt after failure without erasing the earlier attempts. Event IDs control duplicate notification previews, but SMTP email delivery has a separate limitation: if an email is accepted and its acknowledgement is lost, retrying can send another email. Exactly-once email delivery is therefore not claimed. The trade-off is extra tables and worker logic in exchange for durable events and inspectable recovery. The [outbox documentation](automation.md) and [local staff-email demonstration](staff-email-automation.md) record the behaviour and verification scope; n8n is not connected to the hosted deployment.

### AI assistance with human control

NestJS authorises access to a claim before sending the necessary context to Gemini, keeping provider credentials on the server. Claim notes are treated as untrusted data, and generated summaries and replies are validated and labelled as AI-generated. Staff explicitly save reply previews and review saved drafts against the claim record and fictional policy; editing clears review, and later claim changes make older drafts outdated. AI cannot record decisions, change claim status or send customer messages. The trade-off is that drafting assistance still requires human checking: schema validation can confirm an output's structure and permitted values, but cannot prove its statements are supported by the record. During evaluation, observed wording errors and missing completion facts prompted changes to context selection and prompts. The [AI implementation and evaluation record](ai-assistance.md) and [hosted reply verification](hosted-deployment.md#verification-evidence) document those findings and their limits.

## Problems encountered and lessons learned

### Resolved replies omitted completed work

During the hosted Repair walkthrough, a generated customer reply mentioned the repair decision but omitted the recorded completion work. Inspection showed that the reply-generation context did not include the completion notes. The fix supplied validated `completionDetails` from `ACTION_COMPLETED` history entries, excluded the raw history changes payload, and updated the reply prompt to request the resolved outcome and recorded work with supporting references. This change applied to reply drafts; the separate summary context was unchanged.

Automated checks covered context mapping, invalid or missing completion details, and the context and instructions passed to the provider. These checks establish application behaviour and request contents; they do not establish the factual accuracy of every generated reply. Separately, the developer regenerated a reply against the hosted application and reported that it included the recorded charging-port replacement and power-on verification. The [deployment checkpoint](hosted-deployment.md#verification-evidence) records the test evidence and shared live result.

The lesson was to inspect the facts supplied to the model before relying on prompt changes. A model cannot reliably summarise facts the application never supplies. Correcting context and instructions still needs regression checks and human review of the resulting text.

## My contribution and use of AI

I directed the project scope, reviewed design choices, implemented parts of the application and guided revisions to the workflow and user interface. I configured services and deployment settings and performed manual claim journeys, permission checks and integration walkthroughs. AI acted as a technical mentor and coding assistant, explaining TypeScript and framework conventions, reviewing code, implementing requested backend and frontend changes, adding tests, diagnosing failures and drafting documentation. Substantial implementation and test code was AI-assisted; I do not present the codebase as entirely independently written. Verification combined code review, automated tests and manual checks, with the documentation distinguishing assistant-run checks from results I reported. One concrete learning area was transactional outbox delivery: claim submission commits the claim, initial history and event together, while a worker contacts n8n afterward. This separates saving the business record from delivery attempts and makes recovery inspectable, while still requiring care around duplicate external emails.

## Outcomes and remaining limitations

DeviceCare supports a complete claim journey from device registration to resolution, including authorised assessment and decisions, private photos, audit history and human-reviewed AI reply drafts. The application is [deployed on Render](https://devicecare-web.onrender.com/), and a [recorded demo](https://youtu.be/OngDHwHVmQI) is available. The [Milestone 9 review](milestone-9.md) records local automated verification, including real-service journeys for repair, replacement, rejection and cross-store denial. Separately, the [hosted checkpoint](hosted-deployment.md#verification-evidence) records the developer-reported hosted Repair walkthrough, photo access checks and AI draft lifecycle. These records describe their observed cases and checked revisions rather than guaranteeing all subsequent behaviour.

n8n and the staff-email inbox remain a local demonstration, disconnected from the hosted API. Free-tier services can sleep, pause or reach quotas. Store and staff management screens remain planned; backup/restore verification and some hosted role and cross-store permission journeys are still outstanding. The [deployment limitations](hosted-deployment.md#free-tier-operation-and-remaining-work) document these gaps in more detail. This is a demonstrable portfolio application, with no claim of production readiness, real customer adoption or measured business improvement.
