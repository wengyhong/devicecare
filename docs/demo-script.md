# DeviceCare demo script

Prepared **21 December 2026**, updated **22 December 2026** to include local n8n email automation. Target duration: **about ten minutes after preparation**, comprising roughly seven minutes for the hosted journey and three minutes for local automation. Allow extra time for the optional recovery demonstration and service wake-up. The combined timed walkthrough remains to be rehearsed.

This script demonstrates the Repair path using the hosted Admin and warehouse accounts, followed by the existing local n8n staff-email workflow. The individual features have developer-reported manual verification. Store/Support application access, hosted cross-store denial, Replacement/Rejection paths, and hosted n8n delivery remain outside this script's verified scope. The local email workflow uses fictional Admin and Support mailboxes captured by Mailpit.

## Preparation

- Open [DeviceCare](https://devicecare-web.onrender.com/) and check [API health](https://devicecare-dogm.onrender.com/api/health). Allow the free API to wake, confirm Supabase is available, then confirm the application can sign in and load its dashboard. Health alone does not query the database.
- Have the existing active **Admin** and **Fictional Warehouse Staff** accounts ready. Keep `<ADMIN_EMAIL>`, `<WAREHOUSE_EMAIL>` and their passwords in your private demo notes/password manager. The application does not offer public customer signup or Admin staff-management screens.
- Use the verified sign-out/sign-in sequence below when changing roles. Two tabs in the same browser profile share the site's session and are not independent role sessions.
- Prepare a fictional JPEG, PNG or WebP image smaller than **5 MiB**, without real customer information.
- Choose a fresh serial such as `HOSTED-DEMO-YYYYMMDD-NN`, replacing the date and run number. Serial numbers are unique; select a new value for each full rehearsal.
- Use store **KL001**, brand **Fictional Devices**, model **Demo Phone**, the current UTC business date as the purchase date, and **12** warranty months. Date conventions are defined in the [data model](data-model.md).
- Have the URL of a separate **unassigned** claim ready as `<UNASSIGNED_CLAIM_URL>`. The existing open photo-verification claim can serve this purpose while it remains unassigned. It must be different from the claim assigned during this demo.
- Confirm the API is configured for the existing Free Tier Gemini project and model. Keep the previous resolved `HOSTED-DEMO-001` case and its reviewed reply available as a clearly identified earlier example if fresh generation hits a quota limit.

### Prepare the local automation segment

This segment follows the local setup verified on 18 December in [staff email automation](staff-email-automation.md). It uses local application PostgreSQL, host Node/Vite processes, and Docker n8n/Mailpit.

With Docker Desktop running, start the supporting services from the repository root:

```powershell
docker compose --profile automation up -d --wait db-dev n8n mailpit
```

Check the existing local configuration before starting development servers:

| Component                      | Expected local setting or address                                                      |
| ------------------------------ | -------------------------------------------------------------------------------------- |
| Local API                      | `PORT=4001` in `apps/api/.env`; health at `http://127.0.0.1:4001/api/health`           |
| Local frontend                 | `http://127.0.0.1:5173`; `VITE_API_URL=http://127.0.0.1:4001` in its local environment |
| n8n editor                     | `http://127.0.0.1:5678`                                                                |
| Mailpit inbox                  | `http://127.0.0.1:8025`                                                                |
| API's n8n destination          | `http://127.0.0.1:5678/webhook/devicecare-staff-email`                                 |
| n8n email preparation callback | `http://host.docker.internal:4001/api/internal/automation/staff-email`                 |
| n8n SMTP credential            | Docker host `mailpit`, port `1025`, using the existing local-inbox credential          |

If the development servers are stopped, run this in a separate PowerShell terminal:

```powershell
npm.cmd run dev
```

Confirm the local frontend can sign in as its existing Admin and load local data. The local database has its own staff profiles and claims. Open the hosted and local frontends in clearly labelled tabs, and introduce the environment change before showing automation.

In n8n, open the configured, published [staff-email workflow](../workflows/n8n/devicecare-staff-email.json). Its Webhook uses the existing incoming Header Auth credential. The preparation callbacks use the separate callback credential, and both Send Email nodes use the existing Mailpit SMTP credential. Follow the [connection instructions](staff-email-automation.md#connect-in-n8n) if a fresh import needs configuration. Use the published `/webhook/` endpoint for automatic delivery.

Keep the workflow canvas, recent executions, local Admin Automation screen and Mailpit inbox available. Show the event-type Switch and email branches while keeping credential values and Authorization headers out of the presentation. Find a local claim already in **Decision Pending** for the decision-email demonstration, following the normal assessment workflow beforehand. Keep its URL as `<LOCAL_DECISION_PENDING_CLAIM_URL>` in private rehearsal notes.

## Walkthrough

### 1. Introduce the problem — about 30 seconds

Say:

> DeviceCare coordinates fictional warranty claims between retail stores and a warehouse. The goal is a controlled workflow with permissions, reliable history and staff-reviewed AI assistance.

Show Overview and explain that the data is fictional. This hosted demonstration uses Admin to register and submit; it does not claim to demonstrate the Store staff permission boundary.

### 2. Admin submits and assigns a claim — about 90 seconds

Sign in as **Admin** and open **Devices**. Register the fresh device using the preparation values. Look it up by its exact serial and create a **Warranty** claim with:

```text
Fictional hosted demo: device does not power on.
```

Open the new claim. Show **Submitted**, its device/store details and the initial history event. Keep its URL available for the role changes.

Upload the fictional photo in **Claim photos**, then open its gallery preview. Upload now, before resolution; resolved claims permit viewing existing photos but reject new uploads.

In **Next action**, select **Fictional Warehouse Staff** and submit the assessor assignment. Show the current assessor and the added history event. The claim remains Submitted.

Explain:

> Registration and claim submission go through NestJS into Supabase PostgreSQL. Photos are private; the API checks claim access before issuing short-lived download links.

### 3. Warehouse staff assess — about 90 seconds

Sign out and sign in as **warehouse staff**. First open `<UNASSIGNED_CLAIM_URL>` to show that this separate claim is not accessible and no details or photos appear. This demonstrates assigned-claim scope, not cross-store denial or a direct Storage request.

Return to the newly assigned demo claim. Click **Start assessment** and show the **Assessment** status/history entry. Enter and submit:

```text
Fictional inspection: the device does not power on. Charging-port damage was observed.
```

Show **Decision Pending** and the saved findings. Warehouse staff do not record the final decision.

### 4. Admin decides — about 45 seconds

Sign out and sign back in as **Admin**. Open the same claim and record **Repair**.

Show the saved decision and **Action In Progress** status. Explain:

> A decision is separate from workflow status. The server checks the caller's permission, current state and expected record version. It records the claim change and its history together.

The current demo does not exercise a conflicting write. Automated concurrency and invalid-transition checks are documented separately in the [claim workflow](claim-workflow.md) and [journey tests](journey-tests.md).

### 5. Warehouse staff complete the repair — about 60 seconds

Sign out and sign in as the assigned **warehouse staff member**. Submit these completion details:

```text
Fictional repair completed: charging port replaced and device power-on verified.
```

Show **Resolved**, the completion notes and newest history event. Refresh the details page and show that the findings, decision, completion and history remain. No further workflow action is offered.

### 6. Admin reviews AI assistance — about 90 seconds

Sign out and sign in as **Admin**. Open the resolved demo claim and click **Generate summary**. Show the AI-generated review label and compare the status, Repair decision and findings with the record. The summary currently does not receive the completion-note projection added to reply generation; do not expect it to describe the replaced port in detail.

Generate a **reply draft**. Inspect the full text and its sources. For the current prompt, `reply-draft-v5`, expect a clear resolved status, the Repair outcome and the recorded charging-port replacement/power-on verification. Check for unsupported promises, payments, delivery arrangements or statements that a message was already sent.

AI output can vary. If it is incomplete or unsupported, treat that as a review finding. Save it as **Pending review**, use **Edit draft** to correct it against the record and supporting sources, then save the edit. If the facts cannot be confirmed, leave it unreviewed.

For an acceptable draft, demonstrate the normal sequence:

1. **Save draft**: it appears as Pending review.
2. Refresh and reopen it: the saved text and Pending review status remain.
3. Complete the human fact/source check, tick **I checked this saved reply against the claim record and fictional policy**, then click **Mark as reviewed**.
4. **Copy** the reviewed reply and paste it into a local editor to show the complete text.

Explain:

> Gemini is called only by the backend after authorization. Generated text is a draft. Staff review and copying do not send a customer message, change the decision or alter claim status.

### 7. Show local n8n staff-email automation — about three minutes

Introduce the local environment explicitly:

> This next part runs on my local application stack. A claim event reaches n8n, which prepares an internal notification and sends it to the development inbox. The hosted portfolio API currently has outgoing n8n delivery disabled.

In the **local frontend**, sign in as Admin. Register a fresh fictional device with a serial such as `LOCAL-N8N-YYYYMMDD-NN`, then submit a Warranty claim. Use the same store, purchase-date convention and fictional device details as the hosted example.

Show the saved Submitted claim, then open **Admin Automation → Events** and find its `claim.submitted` event. Show its status and delivery-attempt history. The worker may finish delivery before the screen opens, so observing an intermediate Pending state is optional.

In **n8n → Executions**, open the matching execution and show the completed branch:

```text
Authenticated webhook → Switch by event type → Prepare email → Email admin → Confirm original event
```

Open **Mailpit** and show the new email to `admin@devicecare.test`, with subject **DeviceCare: new claim needs assessor assignment**. Match the event/claim reference, show the request for an Admin to assign an assessor, and open the local claim link. Explain that the link still requires authenticated claim access.

For the second branch, open `<LOCAL_DECISION_PENDING_CLAIM_URL>` in the local frontend and record an authorised **Repair** decision. Show its `decision.recorded` event, matching successful n8n execution and email to `support@devicecare.test`. The message reports the recorded outcome and prompts preparation of a customer reply. Repair completion still follows the normal workflow.

Explain:

> The application saves each relevant event with its business change in a database transaction. A worker delivers it to an authenticated n8n webhook and records attempts. Here, Delivered means SMTP accepted the message and n8n returned the matching confirmation. Mailpit captures these fictional staff notices locally. Retries can duplicate SMTP email if an acknowledgement is lost.

#### Optional outage and recovery demonstration

Allow extra time for this sequence. From the repository root, stop Mailpit:

```powershell
docker compose --profile automation stop mailpit
```

Submit another fresh **local** claim. Show that its Submitted record and initial history exist while the email event has a failed attempt. Inspect the failure in Admin Automation and the corresponding n8n execution.

Restore the inbox:

```powershell
docker compose --profile automation up -d --wait mailpit
```

An event still Pending can recover through its automatic retry budget. If it has reached Failed, use the Admin event's **Retry** action once to grant another attempt. Show the later successful attempt and captured Admin email for the same claim/event. Keep the original claim and its previous attempts visible while explaining recovery. Mailbox counts and lost-acknowledgement duplicate handling need their own verification.

The earlier [local recovery check](staff-email-automation.md#live-verification---18-december-2026) established that claim saving survived an inbox outage and email later arrived. The precise timing and complete combined demonstration in this script still require rehearsal.

### 8. Close with architecture and limits — about 30 seconds

Show the [deployment architecture](hosted-deployment.md#deployment-layout) and say:

> React is hosted as a static site, NestJS runs in a Docker container, and Supabase provides PostgreSQL, Auth and private Storage. The API verifies identity and resolves application permissions server-side. Relevant automation events are persisted in an outbox; n8n is currently demonstrated locally. Free-tier services can sleep, pause or hit quotas, so this is a portfolio deployment with documented operating limits.

Refer to [AI assistance](ai-assistance.md) and the [deployment checkpoint](hosted-deployment.md) when discussing how generated code, tests and AI text were reviewed. Avoid presenting this walkthrough as exhaustive testing or a production availability guarantee.

## If a service is unavailable

| Situation                                  | Demo response                                                                                                                                                                                            |
| ------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| API is waking                              | Wait for health and application access to recover before starting the timed walkthrough.                                                                                                                 |
| Supabase project is paused                 | Resume it through the project dashboard and confirm application access before continuing.                                                                                                                |
| Gemini returns a quota/provider error      | Show the useful error, then clearly identify a previously saved reviewed reply as an earlier example. Do not present it as a new generation.                                                             |
| An AI preview expires after an API restart | Regenerate the unsaved preview; saved drafts remain in PostgreSQL.                                                                                                                                       |
| A write reports an uncertain result        | Refresh or look up the device/claim to establish what saved before deciding whether to retry.                                                                                                            |
| Local automation is unavailable            | Show the exported workflow graph and identify the earlier local results in [staff email automation](staff-email-automation.md). Record that the live automation segment was omitted from this rehearsal. |

## Rehearsal record

After rehearsing, record the date, hosted/local device serials, actual duration for each segment, observed failures or edits, and any omitted steps. State whether the optional outage/recovery sequence ran. Keep account credentials and access tokens out of the rehearsal record. A completed timed run has yet to be recorded.

The [deployment checkpoint](hosted-deployment.md#verification-evidence) remains the source for checks already performed and for the distinction between assistant-run tests and developer-reported manual results.
