# Milestone 8: AI assistance closing checkpoint

Review date: **16 December 2026**. All verification records and policies are fictional. This closes the local implementation checkpoint; deployment and Milestone 9 hardening remain separate work.

## Implemented outcome

Staff can generate scoped claim summaries. Authorised Support staff and Admin can generate, read, edit, and explicitly review saved customer replies. NestJS performs authentication, scope checks, fact selection, provider calls, validation, and persistence. Provider credentials remain server-side. Mock mode is available without a Gemini key.

The selected model is `gemini-3.1-flash-lite`, using the pinned `@google/genai` SDK. The current prompts are `claim-summary-v3` and `reply-draft-v4` (updated during Milestone 9); reply generation receives the fictional excerpt `devicecare-sample-v1`. See [AI setup, behaviour, and evaluation](ai-assistance.md) for details.

Summaries are transient. Reply generation now produces a temporary preview, and staff explicitly select Save draft to persist it. Saved drafts retain current content, structured references, generating staff ID, mode/model/prompt/policy metadata, source claim version, draft version, current review attribution, and timestamps. Multiple drafts for a claim can be reviewed independently. There is no selected final reply or message-delivery operation.

## Business and permission boundaries

### Frontend follow-up: draft deletion and history cards (17 December 2026)

Saved drafts now have a Delete draft action with an irreversible-action confirmation. Admin and scoped Support staff can delete pending, reviewed or outdated drafts. The API checks the inspected draft version, removes content transactionally, and keeps a minimal deletion receipt to prevent replayed Save requests from recreating it. The migration was applied to local development and isolated test databases; deployed database changes and live-provider testing were not part of this follow-up. See [draft lifecycle details](ai-assistance.md#review-lifecycle).

Claim history now uses timeline cards with action icons, timestamps, actor attribution, status badges and expandable changes with readable field labels. Newest-first ordering and audit data are preserved. Long values were checked at 375px and 1280px.

Verification passed: 122 targeted backend unit/HTTP/startup checks, 92 isolated PostgreSQL draft checks, and 52 browser checks for deletion, saved drafts, claim-screen integration and history. Five clipboard checks also passed in the preceding browser run. Both builds, lint, formatting and whitespace checks passed. The existing main-bundle size advisory remains.

- Summary access follows claim read scope. Draft operations require active Support staff within assigned stores or Admin across claims. NestJS enforces access on every operation; frontend visibility is a convenience.
- New drafts start as `PENDING_REVIEW`. Human review checks the inspected draft version, records the verified staff ID and server time, and increments the draft version.
- Editing increments the version, clears reviewer/time, and returns content to `PENDING_REVIEW`. Conditional updates reject competing edits/reviews instead of overwriting or approving unseen content.
- A changed claim makes earlier drafts outdated. The API rejects editing/review until regeneration. The UI shows this condition, disables editing, and removes review controls. Previously recorded attribution remains historical rather than approval against the latest claim state.
- Generation runs outside database transactions, then locks and rechecks the claim before saving. Editing/review lock the same claim row and check claim freshness and draft versions. The latest-20 list uses a Repeatable Read snapshot.
- Strict schemas validate content, lengths, reference shapes, and request fields. Reference checks verify source availability; people verify whether wording accurately represents those sources.
- Neither generation nor review changes claim eligibility, decisions, workflow status, or audit history. No customer messages, payments, or refunds are sent or processed.

## Closing verification evidence

| Check                              | Result and source                                                                                                                                                               |
| ---------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Complete backend unit/HTTP suite   | Passed, reported by the developer. Final suite/test totals were not supplied.                                                                                                   |
| Complete isolated PostgreSQL suite | Passed, reported by the developer. Final suite/test totals were not supplied.                                                                                                   |
| Complete browser suite             | **1,355 passed**, run by the assistant after correcting the shared mock fixture.                                                                                                |
| Repository ESLint                  | Passed, reported by the developer; changed mock files also passed assistant-run lint.                                                                                           |
| Repository formatting              | Passed, verified by the assistant after the single context-service formatting issue was corrected. Closing documentation was also checked.                                      |
| Both workspace type checks         | Passed, reported by the developer.                                                                                                                                              |
| Both production builds             | Passed in assistant-run API/frontend builds during implementation; the developer also reported the closing build completed. The existing frontend bundle-size advisory remains. |
| Git whitespace check               | No output, reported by the developer. Closing documentation also passed an assistant-run whitespace check.                                                                      |

Earlier targeted assistant-run checks included **81 PostgreSQL draft tests**, **82 API/controller/review-schema tests**, and **80 browser checks** for review requests and related UI regressions. These are implementation checkpoints, not disjoint counts to add to the full suites. Database coverage includes constraints, cross-store denial, rollback, simultaneous edits/reviews, and edit-versus-review races.

Unit/HTTP tests mock dependencies as appropriate. Database tests use guarded isolated local PostgreSQL. Browser tests intercept application/external services with fictional sessions and responses; they do not contact Gemini or establish a deployed end-to-end result. Live walkthroughs below are developer-reported evidence.

## Full-suite regression corrected

The initial full browser run reported 69 failures. Every failure report included an unexpected `GET /api/claims/:id/reply-drafts`: mounting the panel introduced a read that older Admin/Support tests' shared fixture did not recognise. The assistant had omitted that fixture update during implementation.

The correction added an explicit GET handler with an empty-list default and request tracking, plus two regression tests. Unexpected-request assertions remain strict, and unconfigured draft writes are not silently accepted. Application behaviour and the older tests' assertions were unchanged. The 65 targeted checks passed, followed by the full **1,355-test** browser run.

## Local live walkthroughs

The developer reported these results and shared representative generated output:

- A permitted mock summary returned HTTP 200; a cross-store summary request returned 404. Gemini summaries were checked against submitted, resolved-rejection, and Decision Pending cases. An instruction embedded in assessment text was ignored in the observed summary case.
- Gemini generated a saved pending-review reply with source references and generation/source-version metadata. UI generation automatically refreshed the list. A live list read returned the newer v3 draft before an older v1 draft.
- Editing returned HTTP 200, retained the draft ID, incremented its version, displayed changed wording, and refreshed the list.
- Review returned HTTP 200, recorded reviewer/time, incremented the draft version, and displayed `Reviewed` automatically.
- Editing reviewed content cleared approval and required another explicit review.
- Advancing a disposable claim made an older draft outdated and prevented editing or another review.

Draft walkthroughs were reported on **16 December 2026**. They demonstrate the exercised authorised account and records; separate live walkthroughs for every role and cross-store draft operation were not reported. Automated API/database tests provide separate permission-boundary evidence.

## Prompt evaluation and assistance

Summary output initially changed `Nothing found` into missing findings or unsupported defect conclusions. Clarifying instructions and preserving vague wording produced a better subsequent example. Reply v1 added an unsupported notification promise. Reply v2 prohibited that promise without a supplied commitment, but another generation failed validation on a malformed reference. Safe diagnostics identified the stage and reference path without logging generated content. Explicit reference examples in v3 produced a valid subsequent reply without the promise.

These are observed improvements, not guarantees. The developer supplied fictional records, ran live requests, and confirmed behaviour. The assistant reviewed output, explained choices, implemented requested code/tests/documentation, and ran the checks attributed above. AI-assisted work requires human review; structural validation cannot prove factual correctness.

## Limitations and next milestone

- Broader repeatable factual evaluation and adversarial testing remain necessary. One ignored injection attempt does not prove general protection, and summary results do not establish reply-generator behaviour for the same attack.
- Live provider timeout/quota recovery and deployed behaviour are unverified. Automated substitutes cover failures; quota errors currently use generic feedback.
- Browser cancellation does not guarantee cancellation of server-side generation or committed writes. Uncertain responses require reading saved state before retrying; the frontend does not automatically repeat writes.
- Drafts store current text and review attribution, not an immutable history of every edit and approval. Freshness is evaluated when fetched; the UI does not subscribe to remote claim changes.
- The browser suite uses mocked services. A complete real-service Playwright claim journey remains unverified. Application PostgreSQL is local; hosted application tables, production provisioning, deployment, CI, and operational checks follow later.
- The frontend bundle-size advisory remains. This checkpoint does not claim production readiness or exactly-once external behaviour.

Milestone 9 reviews verification and hardening across the completed features, using this evidence to identify meaningful gaps and document unresolved limitations.
