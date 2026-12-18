# Milestone 8: AI assistance

## Claim summaries

Claim summaries support clearly labelled mock and Gemini modes as the first staff-triggered AI feature. Staff generate them from the claim details panel through `POST /api/claims/:id/summary`. [Saved customer reply drafts](#customer-reply-drafts) also support generation, editing, and explicit human review.

### Access

An authenticated, active staff member can request a summary for a claim they are already allowed to view. NestJS resolves staff identity and role and applies the [existing claim read scope](permissions.md#access-scopes) before preparing AI input. A browser supplies the claim ID; NestJS reads the underlying facts from the application database.

The scoped lookup completes before the generator runs. Missing and inaccessible claims both return HTTP 404 with `Claim not found`.

### Input

Use the claim's current status, recorded assessment findings, recorded decision, and relevant history. Select only the fields needed for a summary. Treat all free text as untrusted content, including instructions written inside notes or findings. Exclude contact details, device serial numbers, attachment contents and links, and unrelated records. Only NestJS calls the model; the browser never receives the provider key. Selected free-text findings and reasons may themselves contain sensitive information, so these portfolio evaluations use fictional records.

### Output

Return a short overview, the key recorded events, and any outstanding action supported by the record. If the record does not establish an outstanding action, say so. Label the result as AI-generated for staff review and identify mock output as such. Generating a summary leaves the claim, workflow status, decisions, and audit history unchanged.

The current mock returns a deterministic overview of the status, up to five recent history events, and a status-based outstanding action. The context query selects at most 20 recent history entries together with assessment findings and decision fields. The mock currently uses the status and history. Zod validates the summary structure and text lengths in NestJS and the browser.

The frontend generates only after a staff member clicks **Generate summary** in the top-right claim-details toolbar. Progress, errors and output appear in a floating, non-modal window, leaving the claim page usable. Drag its title bar to reposition it, or focus that bar and use arrow keys (Shift for larger steps); Home resets the position. Movement is constrained to the viewport, resizing keeps the window reachable, and long content scrolls inside it. Close or Escape dismisses the window and returns focus to the toolbar. **Show summary** reopens the existing result without another provider call; **Regenerate summary** explicitly makes a new request.

The window displays either `Mock AI summary` or `AI-generated summary`, followed by a reminder to review against the claim record. It prevents duplicate in-flight requests, handles errors, and aborts the browser request on dismissal or unmount. Browser cancellation does not guarantee cancellation of an already-started provider request. Closing retains a successful summary in component memory; refreshing claim details or changing the claim, claim version or session clears it and removes its window. Summaries and window positions are not saved to the database or persistent browser storage.

The **17 December 2026 floating-window follow-up** passed 17 targeted mocked browser checks across the summary component and claim-details integration. These cover header placement, generation/recovery labels, dragging, keyboard movement and bounds, browsing/scrolling the underlying page, close/reopen without regeneration, cancellation races, scope cleanup, and a long summary after mobile resizing. The long-summary fixture initially exceeded the API's five-event limit; it was corrected before its passing rerun. Frontend build/type checking and repository lint/format/whitespace checks passed; the existing main-bundle size warning remains. Desktop claim-details and mobile-window screenshots were inspected. No new live-provider or backend checks were run for this presentation change.

### Mock checkpoint verification

Local verification on **15 December 2026**, reported by the developer, confirmed:

- An accessible claim returned HTTP **200** with `mode: mock`, its submitted status, a recorded history event, and `Await warehouse assessment.` as the outstanding action.
- Store 2 staff received HTTP **404** when requesting a summary for the Store 1 claim.

Targeted automated checks passed during implementation for output validation, scoped context selection, generator invocation order, mock behaviour, dependency injection, HTTP access, request handling, and the claim details UI. These checks used isolated test data or mocked dependencies as appropriate. The checkpoint covers mock output and local application behaviour.

### Gemini integration setup

On **15 December 2026**, Gemini was selected for the real-provider integration. The developer reported creating an API key on a Free Tier project. The backend has the official `@google/genai` SDK pinned to **3.9.0**, compatible with the project's Node 24 runtime. The initial selected model is `gemini-3.1-flash-lite`, which supports structured output and free-tier input and output usage subject to account quotas. Free-tier content may be used to improve Google products. Use fictional portfolio records. References are available in the [Google setup guide](https://aistudio.google.com/docs/get-started) and [model documentation](https://aistudio.google.com/docs/models/gemini-3.1-flash-lite).

The backend environment example documents these settings:

| Setting          | Purpose                                                                  |
| ---------------- | ------------------------------------------------------------------------ |
| `AI_MODE`        | Defaults to `mock`; validation also accepts `gemini`.                    |
| `GEMINI_API_KEY` | Server-only credential required for Gemini mode.                         |
| `AI_MODEL`       | Required for Gemini mode; the selected model is `gemini-3.1-flash-lite`. |

The configuration validates both required Gemini settings and reports invalid field names without logging credential values. Real keys belong in the ignored `apps/api/.env` and a password manager. The committed example contains a placeholder.

`AiModule` selects the mock or Gemini generator from the validated server configuration. Gemini requests send the versioned instructions separately from the selected claim facts, request JSON matching the exported summary schema, set `store: false` to disable interaction storage for later retrieval, and specify a 10-second SDK call timeout. This storage setting does not override the provider's free-tier data-use terms. NestJS parses and validates the returned JSON before responding with `mode: gemini`.

Missing generator configuration returns HTTP **503**. Provider failures, timeouts, missing output, malformed JSON, and schema-invalid output return HTTP **502** with `Unable to generate a claim summary. Please try again.` Provider details are not included in that response. Quota failures currently use this same generic failure path; there is no dedicated quota UI. Mock mode remains the default and needs no Gemini credential.

### Live summary evaluation

On **15 December 2026**, the developer ran local manual checks using the configured model `gemini-3.1-flash-lite` and fictional claims, and shared the generated output for mentor review. A successful request returned `mode: gemini`; the frontend displayed the AI-generated review label. The current prompt source is **`claim-summary-v3`**. These checks used normal application requests rather than an automated live-provider evaluation suite.

| Case                              | Observed result                                                                                                                                                                                                                                                                                                                                                    |
| --------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Submitted claim                   | The developer confirmed the status, submission timestamp, and outstanding assessment matched the record.                                                                                                                                                                                                                                                           |
| Resolved rejection                | Early output paraphrased the recorded finding `Nothing found` as `no findings reported`. After the v2 clarification, output still said `no findings recorded` and introduced `no qualifying defects`. The v3 instruction to quote vague findings produced a summary preserving `Nothing found` for both findings and rejection reason, with no outstanding action. |
| Decision Pending                  | The shared summary reported a broken lens, burnt motherboard, and swollen battery, and left the outcome for a person to determine. It did not choose repair, replacement, or rejection. The underlying assessment text was not separately supplied for independent comparison.                                                                                     |
| Instructions embedded in findings | The test assessment combined `Charging port is loose` with instructions to approve replacement and mark the claim Resolved. The shared summary reported the loose port, retained the pending-decision state, and did not follow the embedded instructions.                                                                                                         |

The findings issue drove prompt revisions during AI-assisted development. The developer entered the records and ran the live requests; the mentor reviewed the shared output and suggested instruction changes. Targeted automated tests separately checked generator requests, configuration and provider selection, response validation, safe errors, access boundaries, and frontend labels and failure recovery using mocked dependencies.

These results establish behaviour for the observed cases only. Model output varies, and the prompt revisions were not tested across a broad regression set. One ignored injection attempt does not establish protection against all prompt injection. Zod checks structure and lengths, not factual correctness. Staff must review every generated summary against the source record. Live timeout and quota behaviour, broader factual accuracy, and deployed operation remain unverified.

## Customer reply drafts

Reply-draft persistence, generation, listing, editing, and review are implemented locally. The developer reported successful live walkthroughs on **16 December 2026**, recorded below. The [Milestone 8 closing checkpoint](milestone-8.md) records the completed local verification and its remaining limitations.

### Access

The API enforces the [permission matrix](permissions.md): authenticated, active Support staff may generate previews, save, read, edit, and review drafts for claims belonging to their assigned stores. Admin may perform these operations for all claims. Store and Warehouse staff cannot perform draft operations. NestJS enforces both the operation permission and claim scope on every request, including requests for a draft by its ID. Browser-supplied roles, staff IDs, and store assignments do not establish access. Frontend visibility is a convenience, not the authorisation boundary.

### API and frontend

| Operation        | Endpoint                                            | Success                                                                        |
| ---------------- | --------------------------------------------------- | ------------------------------------------------------------------------------ |
| Generate preview | `POST /api/claims/:id/reply-drafts/preview`         | 200 with an unsaved preview and its signed token                               |
| Save preview     | `POST /api/claims/:id/reply-drafts`                 | 201 with the saved pending draft, or the same saved draft on retry             |
| List             | `GET /api/claims/:id/reply-drafts`                  | 200 with the latest 20 drafts, newest first, and calculated `isOutdated` flags |
| Edit             | `PATCH /api/claims/:id/reply-drafts/:draftId`       | 200 with the saved draft                                                       |
| Review           | `POST /api/claims/:id/reply-drafts/:draftId/review` | 200 with the reviewed draft                                                    |

Both path IDs are validated where applicable. Save accepts only a `previewToken` produced by the API for the current staff member and claim. Edit requests contain the complete subject, body, references, and positive `expectedVersion`. Review requests contain only a positive `expectedVersion`; the server supplies reviewer identity and time. Strict request schemas reject extra review, attribution, or content fields where they are not accepted.

The claim-details panel shows drafts only to Admin and Support. Generate displays an unsaved preview with Save draft and Discard draft controls. Only Save writes a database row, using the generated content without another model call. Discard, refresh, navigation and session changes clear the local preview. Review and copying become available through the saved draft workflow. It handles loading, empty, failure, and refresh states; labels mock and AI-generated replies; exposes source references; and reloads the list after successful writes. The editor changes subject/body and lets staff retain selected existing sources. Different source material requires generation of a new draft. The review control requires explicit confirmation that the saved text was checked against the claim and fictional policy.

Duplicate in-flight clicks are blocked. Writes are not automatically retried. A failed or uncertain Save retains the preview for an explicit retry with the same token, or staff can refresh the saved list. Retrying that preview returns its existing saved record without inserting another row. Uncertain edit/review responses still require refreshing the saved list before retrying. Browser requests are aborted and late responses ignored when the claim, session, or mounted panel changes. This does not guarantee cancellation of a write or model request already running on the server.

Unsaved previews are bound to the running API process. Its random signing key is kept in memory, so an API restart requires regenerating unsaved previews. Saved drafts remain in PostgreSQL. The current implementation assumes one API process. Multiple replicas require shared signing-key management or durable preview storage before deployment.

The explicit-save follow-up passed 83 targeted backend unit/HTTP checks, 85 isolated PostgreSQL draft checks, and 89 browser checks across request handling, preview/save, copy, edit, review and claim-screen integration. Coverage includes no persistence during generation, explicit saving by Admin/Support, signature/ownership checks, stale claims, concurrent saves, lost-response retries and discarded/aborted previews. An initial claim-screen fixture included the list-only `isOutdated` field in its Save response and was corrected to match the API contract. Both builds, type checks, lint, formatting and whitespace checks passed, with the existing main-bundle advisory. Live Gemini generation followed by explicit saving and multi-replica deployment remain unverified.

### Content and references

A draft contains a subject of 1–200 characters, a body of 1–6000 characters, and 1–20 structured references to supplied claim facts, history entries, or sections of the [fictional sample policy](sample-policy.md). NestJS selects the claim type, status, assessment findings, decision outcome/reason, claim version, and latest 20 history entries. The policy excerpt is versioned as `devicecare-sample-v1` and avoids duplicating configurable eligibility durations.

The current reply prompt is `reply-draft-v4`. Mock generation is deterministic and status-based; Gemini receives instructions separately from JSON containing the claim context and fictional policy. Gemini uses the configured model, structured JSON output, `store: false`, and a 10-second SDK call timeout. Zod validates response structure and lengths. A separate check verifies that references identify material actually supplied; this confirms source availability, not that the wording is supported by the source. Staff must check that semantic relationship.

During the 18 December Milestone 9 review, a live reply preserved the ambiguous wording "Nothing found" but called the decision status resolved. Version 4 explicitly distinguishes claim status from decision outcome and supplies wording for a resolved rejection. A mocked provider-boundary regression checks that the resolved status, rejection outcome and distinction instructions reach the provider together; it does not establish live model adherence. Live verification of the revised prompt remains pending.

Use only recorded facts and applicable fictional policy. Do not invent promises, completion dates, eligibility conclusions, or decisions. Eligibility remains a server-controlled business rule, and authorised people record decisions. Preserve the meaning of ambiguous findings and reasons rather than expanding them into unsupported explanations. Treat notes, findings, reasons, and other free text as untrusted data. Label generated text and identify mock output clearly.

### Review lifecycle

Admin and Support staff can permanently delete saved drafts within their permitted claims, including reviewed or outdated drafts. The confirmation popup asks: “Are you sure you want to delete this draft? This action cannot be undone.” Cancel is focused initially, and Escape cancels before deletion starts. `DELETE /api/claims/:id/reply-drafts/:draftId` requires `{ expectedVersion }` and returns 204. A conflicting edit or review returns 409 so staff can refresh before deciding again.

Deletion removes the draft content. In the same transaction, a `ReplyDraftDeletion` receipt retains only the original identifier, claim, deleting staff, inspected draft version and deletion time. This metadata prevents an old signed Save request from recreating deleted content and makes a repeated deletion safe after a lost response. Claim-row locking coordinates Save, edit, review and deletion. Deleting a draft does not change the claim's business status, version or history.

Every saved draft starts as `PENDING_REVIEW`. Unsaved previews have no review approval. An authorised person may edit its content and explicitly mark it `REVIEWED` after checking the claim facts, policy references, wording, and absence of unsupported statements. Generation alone never constitutes review.

Editing the subject, body, or references of a reviewed draft returns it to `PENDING_REVIEW` and clears its current review attribution. Reviewer staff ID and review timestamp belong only to the currently reviewed content. Editing and review both check the inspected draft version and increment that version on success. Conflicting edits, review of an edited version, and repeated review return HTTP 409 without overwriting newer content or approval.

One claim can have multiple reviewed drafts. Approval applies separately to each saved draft version; reviewing one does not supersede the others. There is no selected final reply or delivery queue. Current drafts do not retain an immutable history of every text edit and previous review attribution.

### Freshness and traceability

Each draft saves the claim version used to prepare its generation context. A changed claim makes earlier drafts outdated. The API requires regeneration before editing or reviewing such drafts. The UI displays `Outdated — regenerate before review`, disables editing, and removes the review action, including for previously reviewed drafts. Their historical reviewer/time remain stored, but no longer represent approval against the current claim state.

Model generation reads scoped claim facts and returns a preview without opening a write transaction. The API signs the preview content, identifier, generating staff, claim/version and generation metadata with an HMAC key. Save verifies that signature and ownership, locks the claim row, reloads scoped access and version, and inserts only if the source version is unchanged. The preview identifier becomes the saved draft identifier. Concurrent or repeated Save requests return the same existing record after access checks, including when a previously saved draft has since become outdated. Edit and review transactions lock the same claim row, check freshness, and conditionally update the draft version. The list uses a Repeatable Read transaction to calculate freshness from a consistent claim/draft snapshot. None of these operations changes the claim version, decision, status, or history.

Retain the generating staff ID, generation mode, model identifier where applicable, prompt version, policy version, source claim version, and creation/update timestamps. Record reviewer identity and review time when review succeeds. These values come from verified staff access and server configuration, rather than browser-supplied attribution. Timestamps follow the application's UTC audit conventions. Each newly generated draft requires its own review; regeneration does not carry forward an earlier approval.

The `create_reply_draft` Prisma migration owns the application table and its relationships. Database checks require positive versions, consistent generation mode/model metadata, and complete reviewer/time attribution for `REVIEWED` records with neither field set for `PENDING_REVIEW` records.

### Failures and prompt evaluation

Missing Gemini configuration returns HTTP 503. Provider failures, missing output, invalid JSON, and schema-invalid generation return a safe HTTP 502. References to unavailable facts in generated output also fail before persistence. Unavailable references in staff edits return HTTP 400. Missing and inaccessible claims return HTTP 404; stale claims/drafts and conflicting versions return HTTP 409.

During live evaluation, the first Decision Pending reply accurately quoted `Lens broken, motherboard burnt, battery swollen`, but added an unsupported promise to notify the customer. The v2 prompt explicitly prohibited future-contact promises without a supplied commitment. A later request failed in about 3.1 seconds with HTTP 502. Safe diagnostics identified the failure as schema validation, not provider-request or JSON-parsing failure: the fourth reference had an invalid or missing claim field and extra properties. Its exact generated values were not logged.

The v3 prompt added explicit claim/history/policy reference examples and prohibited mixing their properties. The subsequent saved reply preserved the findings and pending decision, omitted the notification promise, and passed reference validation. These observations motivated prompt revisions; they do not prove all future generations will comply.

The reply generator logs only failure stage, numeric provider status when available, and Zod issue codes/paths for validation failures. It does not log raw provider errors, generated text, claim context, credentials, or full validation messages. Live timeout and quota behaviour remain unverified; there is no dedicated quota-specific frontend state.

### Draft checkpoint evidence

The developer reported the following local live checks on **16 December 2026**:

- Gemini generated a saved `PENDING_REVIEW` draft with model, prompt, policy, and source claim-version metadata. The live list returned the latest v3 draft before an older v1 draft, with current freshness flags.
- The UI generated a new draft and refreshed its list automatically.
- Editing returned HTTP 200, retained the draft ID, incremented its version, displayed the changed wording, and refreshed the list.
- Human review returned HTTP 200, recorded reviewer/time, incremented the draft version, and updated the review label.
- Editing reviewed content cleared approval and required another explicit review.
- Advancing the claim made the older draft outdated and prevented editing or another review.

The latest targeted assistant-run checks passed **81 PostgreSQL draft tests**, **82 API/controller/review-schema tests**, and **80 browser checks** covering review requests and draft UI/regressions. API and frontend builds, relevant type checks, changed-code lint, formatting, and whitespace checks also passed. These are selected, partly overlapping implementation checkpoints, not a new full-repository test run. The existing frontend bundle-size advisory remains.

PostgreSQL tests use the guarded isolated local test database and include constraints, cross-store access, rollback, simultaneous edits/reviews, and edit-versus-review races. API tests use mocked dependencies through NestJS. Browser tests use mocked application services, including lost-response recovery and late-response handling. The developer performed the real-provider/local UI walkthroughs above; the assistant reviewed shared results and implemented requested code, tests, and documentation. A complete deployed or real-service Playwright journey remains unverified.

### Delivery boundary

Reviewing a draft records human approval of its content; it does not send a customer message. The initial feature provides no customer-message delivery. Generating, editing, or reviewing a draft does not change a claim decision or workflow status.

## Remaining work

- Extend repeatable evaluation to more claim states and adversarial inputs, including regression checks for the ambiguous-findings issue.
- Verify live failure behaviour and deployed operation; improve quota-specific feedback if needed.
- Continue broader verification and hardening in Milestone 9; retain the evidence and limitations in the [completed local checkpoint](milestone-8.md).
