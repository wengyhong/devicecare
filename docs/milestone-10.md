# Milestone 10: deployment and portfolio presentation

Documentation checkpoint: **24 December 2026**. The application is deployed and presentation material is available. Milestone closure remains pending the final review of evidence and outstanding work below.

## Delivered

- API/frontend Docker builds, local Compose orchestration and a separate one-off migration target; see [local containers](local-containers.md).
- GitHub Actions for static checks/builds, backend tests, isolated PostgreSQL tests and mocked browser tests. Real-service journeys have separate configuration and are not the ordinary CI browser job.
- Render frontend and Docker API, with Supabase PostgreSQL/Auth/private Storage and server-side Gemini. Hosted database migration ownership and runtime permissions are separated; see [deployment](hosted-deployment.md).
- Portfolio README with screenshots, architecture/workflow diagrams and the developer's [YouTube demo](https://youtu.be/OngDHwHVmQI). The recording is user-reported; its complete contents and duration have not been independently reviewed by the assistant.
- [Demo walkthrough](demo-script.md), [case study](case-study.md), [API reference](api-reference.md), [local setup](local-development.md) and [demo-account instructions](demo-accounts.md).

## Evidence and its scope

The [Milestone 9 review](milestone-9.md) records local automated evidence, including real-service Repair, Replacement, Rejection and cross-store journeys. The [hosted checkpoint](hosted-deployment.md#verification-evidence) separately records the manual hosted Repair, photo and AI-draft checks reported during deployment. The [staff-email record](staff-email-automation.md) documents local n8n/Mailpit delivery and failure recovery. Submission event delivery and email arrival were reported again during preparation for the recording.

The later documentation pass inspected repository source to catalogue routes, request validation, response mapping, permissions and failure behaviour. Formatting, local-link and example-structure checks are documentation checks; they are not a fresh application regression run or independent review of the video. Earlier test totals remain tied to their recorded revisions.

The replacement n8n screenshot was visually checked on 24 December: the submission branch now reads `Email admin` and `Confirm admin email`. This confirms the displayed labels, not a new runtime delivery check.

On 24 December, the developer confirmed reviewing the recorded demo: passwords/tokens/credential values are hidden, local automation and hosted application segments are distinguished, the interface and actions are readable, and AI replies are presented as drafts requiring human review. This is developer-reported video review, not independent assistant verification of the recording.

## Remaining review and limitations

- Review the published README as a viewer and confirm each diagram renders on GitHub. The developer's video review is recorded above.
- n8n is local and disconnected from the hosted API. Mailpit captures development staff emails; customer messaging is not implemented. SMTP retries can duplicate email.
- Hosted Replacement/Rejection, Store/Support and cross-store permission journeys remain outside the recorded hosted checkpoint. Local evidence does not fill those hosted gaps.
- Backup/restore and full fresh-project reproduction remain unverified. Free-tier sleeping, project pauses and quotas limit availability. Hosted migration delivery remains an explicit operation.
- Store creation and staff-role/store-assignment management screens/APIs remain planned. The account guide describes setup operations, not implemented management features.
- Bundle performance and sustained load have not been established. AI still requires human review; provider/schema tests do not prove factual correctness.
- Review the final changes and run any checks justified by subsequent application changes before declaring a release checkpoint. Commit, push and PR actions remain separate authorised steps.

The first-release scope excludes real refunds/payments, public customer registration and autonomous AI decisions. No production-readiness or exactly-once SMTP guarantee is claimed.
