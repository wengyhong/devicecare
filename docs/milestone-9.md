# Milestone 9: verification and hardening

Status: completed for local portfolio scope on 18 December 2026, with the verification evidence and remaining limitations recorded below.

## Baseline

- The developer reported the full mocked browser suite passed after two stale layout selectors were changed to the accessible Claim facts group. The complete browser test count was not recorded.
- The developer reported all 869 database checks across 16 suites passed before the new journey-fixture suite was added.
- Earlier backend unit/HTTP evidence and feature-specific verification are recorded in the milestone and feature documents. Those historical totals are not a fresh full-suite run for every later change.

## Latest regression results

On 18 December 2026, after the decision lookup fix, the developer reported these results from the repository root:

| Check                            | Command                                    | Reported result                           |
| -------------------------------- | ------------------------------------------ | ----------------------------------------- |
| Full backend unit and HTTP suite | `npm run test -w @devicecare/api`          | All passed                                |
| Full database integration suite  | `npm run test:database -w @devicecare/api` | All passed                                |
| Full mocked browser suite        | `npx playwright test`                      | All passed                                |
| Production build                 | `npm run build`                            | Passed with the bundle-size warning below |
| Formatting                       | `npm run format:check`                     | All matched files use Prettier code style |

These are developer-reported results; exact suite and test totals were not supplied for these runs. They supplement the separately recorded agent-run real journeys and targeted decision checks.

Known performance limitation: Vite reported that some JavaScript chunks exceed 500 kB after minification. The build succeeded, but initial download and execution costs have not been measured. Bundle optimisation remains open.

The full-suite results above precede the later reply-prompt and refresh-test additions recorded below. Targeted checks were run for those additions; the complete suites were not rerun afterward. The closing review found no unresolved blocker in the reviewed paths for the local portfolio scope. Passing these checks does not verify deployment or integrations excluded from their scope.

## Real journeys

The [real journey suite](journey-tests.md) adds browser-to-API-to-database coverage with real Supabase Auth, isolated fixture creation, scoped cleanup and recovery. It covers repair, replacement, rejection, cross-store denial, and mock Support reply saving/review. External delivery, paid AI and private Storage uploads are disabled in this suite.

Verified on 18 December: all four real Chromium journeys passed, along with 25 configuration/runtime safety unit checks and five fixture/cleanup PostgreSQL checks. The final post-run query confirmed no remaining journey stores, profiles or devices; recovery metadata was removed. API compilation, journey type checking, lint, formatting and whitespace checks passed. See the journey guide for commands and scope limits.

The decision lookup's PostgreSQL concurrency warning was addressed by awaiting its purchase lookup separately within the same transaction. All 102 targeted decision tests passed, and all four real journeys passed again with deprecation tracing enabled and zero occurrences of that warning. The API contract, transaction boundary and dependency versions remain unchanged.

## Authentication and permissions

On 18 December 2026, the implementation and existing tests were reviewed for the cases below. No required fix was identified in these reviewed cases. This was a code and test review; it did not introduce or rerun tests. Passing-suite evidence is recorded separately above.

| Behaviour                                                                                      | Evidence and scope                                                                                                                                                                                                                                                                                            |
| ---------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Reject expired tokens and invalid signatures; restrict issuer, audience and signing algorithm  | [Token verification tests](../apps/api/test/supabase-token.spec.ts) exercise locally signed tokens through the real verifier, including an expired token with a valid signature. These do not require live Supabase.                                                                                          |
| Reject missing or malformed bearer headers and return generic authentication errors            | [Authentication HTTP tests](../apps/api/test/auth-http.spec.ts) exercise the NestJS endpoint and guard with a substituted token verifier and database. They distinguish invalid tokens (401) from verification dependency failures (503).                                                                     |
| Deny missing or inactive profiles; resolve identity, roles and store assignments on the server | The authentication HTTP tests check profile denial, ignore browser-supplied identity and role values, and confirm that changed permissions or deactivation take effect on subsequent requests.                                                                                                                |
| Restrict Store and Support reads to assigned stores; Warehouse reads to the assigned assessor  | [Claim read-scope tests](../apps/api/test/claim-read-scope.spec.ts) check scope construction, including empty assignments and unexpected roles. [Claim database tests](../apps/api/test/claim-list.integration.test.ts) exercise cross-store denial and warehouse assignment restrictions against PostgreSQL. |
| Deny a second store access to the first store's claim                                          | The [real journey suite](../tests/journeys/claim-workflow.journey.spec.ts) uses real Supabase Auth and NestJS to check UI denial and 404 responses from claim detail, history and attachment-list endpoints. It also checks unauthenticated detail access returns 401.                                        |

### Browser session refresh follow-up

The agent added [five browser refresh checks](../tests/e2e/auth-session-refresh.spec.ts), using the actual browser Auth SDK with fictional sessions and intercepted Auth/API responses. They cover automatic refresh in an open workspace, restoring an expired stored session, permanent refresh rejection with a fresh sign-in, and recovery after either a network failure or HTTP 503. Successful refresh checks assert that the new token is used to reload permissions; transient failures retain the session while retrying.

The first three checks and the existing authentication browser suite passed together: **23 tests**. After adding the two transient-failure cases, all **five refresh tests** passed. Lint, formatting and whitespace checks also passed. An initial timer-test failure was corrected by installing the simulated clock before loading the SDK; no production authentication code was changed. The successful final browser runs exited cleanly using normal process permissions after restricted runs stalled during teardown.

Remaining session limitations: live Supabase token rotation, prolonged outages and immediate invalidation of an already-issued token after Auth session revocation were not established by these checks. Mocked recovery does not prove hosted-provider behaviour.

## Coverage review

The following reviews inspected implementation and existing test assertions. Existing-suite pass results are reported above; reviewing an assertion is distinct from rerunning its test. No additional required fix was found in the reviewed policy, transition, automation or attachment paths. The AI wording issue and new refresh coverage are recorded separately.

| Area                                        | Reviewed evidence                                                                                                                                                                                                                                                                                 | Scope and limits                                                                                                                                                                                                                                                                                                                           |
| ------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Policy dates and eligibility                | [Return tests](../apps/api/test/return-eligibility.spec.ts), [warranty tests](../apps/api/test/warranty-eligibility.spec.ts), [claim-type enforcement](../apps/api/test/assert-claim-eligible.spec.ts) and [claim submission database tests](../apps/api/test/claims-service.integration.test.ts) | Purchase/deadline inclusion, future purchases, independent return and warranty rules, configured durations, month-end/leap-year clamping and Malaysian business midnight. Audit instants use UTC; eligibility uses Asia/Kuala_Lumpur calendar dates.                                                                                       |
| Transitions, rollback and competing updates | [Claim transaction tests](../apps/api/test/claim-list.integration.test.ts), [workflow rules](claim-workflow.md) and the four real journeys                                                                                                                                                        | Stale versions, competing assignment/start/completion/decision requests, related-write rollback and matching history. Rejection resolves directly; repair/replacement require action completion.                                                                                                                                           |
| Automation failures and duplicates          | [Outbox database tests](../apps/api/test/outbox.integration.test.ts), [admin retry tests](../apps/api/test/automation-admin.integration.test.ts), [webhook client tests](../apps/api/test/n8n-webhook-client.spec.ts) and [worker tests](../apps/api/test/outbox-worker.spec.ts)                  | Timeouts, bounded retries, expired leases, competing workers, one preview per event and audited manual retries. SMTP can resend after lost acknowledgements; exactly-once email delivery is not claimed. Earlier local n8n/Mailpit evidence is in [staff email automation](staff-email-automation.md); it was not repeated in this review. |
| Private attachment access and cleanup       | [Attachment database tests](../apps/api/test/attachment.integration.test.ts), [photo access orchestration tests](../apps/api/test/attachment-photo-access.spec.ts) and [signed URL adapter tests](../apps/api/test/attachment-storage-signed-url.spec.ts)                                         | Claim scope before signing, cross-store denial, failed uploads, cleanup retries and competing finalisation. Database tests substitute Storage; signed URLs remain usable by their holders until expiry. Hosted gallery observation is recorded below.                                                                                      |
| AI access, failures and human review        | [Reply preparation tests](../apps/api/test/reply-draft-service.spec.ts), [Gemini reply tests](../apps/api/test/gemini-reply-draft-generator.spec.ts) and [reply database tests](../apps/api/test/reply-draft.integration.test.ts)                                                                 | Authorisation before generation, controlled provider failures, available source references, explicit saving/review, stale versions and edit/review races. Editing clears approval. Structure/reference checks do not establish factual accuracy or immunity to prompt injection.                                                           |
| Browser session refresh                     | Five refresh checks described above                                                                                                                                                                                                                                                               | Successful rotation, restored sessions, rejected refresh and temporary-failure recovery use mocked Auth responses. Live rotation remains unverified.                                                                                                                                                                                       |

## Latest live observations

- **Gallery cache:** the developer inspected Network requests while reopening an existing claim photo and reported an access-URL request and a blob URL, then confirmed the expected behaviour. This is developer-reported evidence of fresh authorisation and in-memory display in that observed flow, rather than an automated Storage/CORS check. It does not repeat every role, upload or expiry boundary. See [private-photo behaviour and limitations](private-attachments.md).
- **Reply wording:** an observed Gemini reply quoted "Nothing found" accurately but called the decision status resolved. The prompt was revised to `reply-draft-v4` to distinguish claim status from decision outcome. All **20 targeted Gemini reply-generator tests** passed, including a new provider-request check for the distinction; lint, formatting and whitespace checks passed. The developer then shared a new live reply stating "Your claim is now resolved, with a recorded outcome of rejection" and preserving the finding/reason without unsupported promises. This passes the wording check for that observed case only; the mocked test checks what is sent to the provider, not live model adherence.

## Remaining limitations and closing review

- Live token refresh/rotation and prolonged outage recovery remain unverified; already-issued JWT revocation behaviour has not been established.
- Broader AI factual accuracy and adversarial-input evaluation remain limited. Prompt instructions, JSON validation and available references cannot establish that every statement is supported. Human review remains required. See [AI evidence and limitations](ai-assistance.md).
- Private attachment cleanup uses mocked Storage in automated database checks; the live gallery observation does not verify all hosted Storage failure modes.
- SMTP delivery can be duplicated. Mailpit results demonstrate local capture rather than external customer delivery; real recipient routing is not configured.
- The Vite bundle-size warning remains open, and initial-load performance has not been measured.
- Hosted application PostgreSQL, deployed services and deployment smoke checks remain Milestone 10 work. Passing local tests does not establish deployed behaviour.

The closing review concluded that the recorded evidence supports completing Milestone 9 for the local portfolio scope, with the limitations above carried forward. Milestone 10 will address deployment and its verification. This record does not claim exhaustive security coverage or completion of deployment.
