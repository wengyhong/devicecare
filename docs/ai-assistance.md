# Milestone 8: AI assistance

## Claim summaries

Claim summaries are implemented in clearly labelled mock mode as the first staff-triggered AI feature. Staff generate them from the claim details panel through `POST /api/claims/:id/summary`. Provider integration and customer reply drafts follow separately.

### Access

An authenticated, active staff member can request a summary for a claim they are already allowed to view. NestJS resolves staff identity and role and applies the [existing claim read scope](permissions.md#access-scopes) before preparing AI input. A browser supplies the claim ID; NestJS reads the underlying facts from the application database.

The scoped lookup completes before the generator runs. Missing and inaccessible claims both return HTTP 404 with `Claim not found`.

### Input

Use the claim's current status, recorded assessment findings, recorded decision, and relevant history. Select only the fields needed for a summary. Treat all free text as untrusted content, including instructions written inside notes or findings. Exclude contact details, device serial numbers, attachment contents and links, and unrelated records. The model will be called exclusively by NestJS once a provider is connected.

### Output

Return a short overview, the key recorded events, and any outstanding action supported by the record. If the record does not establish an outstanding action, say so. Label the result as AI-generated for staff review and identify mock output as such. Generating a summary leaves the claim, workflow status, decisions, and audit history unchanged.

The current mock returns a deterministic overview of the status, up to five recent history events, and a status-based outstanding action. The context query selects at most 20 recent history entries together with assessment findings and decision fields. The mock currently uses the status and history. Zod validates the summary structure and text lengths in NestJS and the browser.

The frontend generates only after a staff member clicks the button. It displays the mock review label, prevents duplicate in-flight requests, handles errors, and aborts requests on unmount. Refreshing claim details or changing the claim version or session clears the displayed summary.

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

This checkpoint includes the SDK, configuration validation, and versioned instructions `claim-summary-v1`. The module still binds the generator token to the mock implementation, and the response contract currently labels output `mock`. Provider selection, Gemini calls, response labels for real output, timeouts, quota handling, and factual evaluation remain pending. Keep `AI_MODE=mock` until that wiring is complete.

### Remaining work

- Configure and connect a real provider through NestJS, including timeouts and provider error handling.
- Evaluate representative claims for factual accuracy, unsupported statements, and handling of untrusted free text.
- Add customer reply drafts using the versioned fictional policy, with saved review status and human review.
