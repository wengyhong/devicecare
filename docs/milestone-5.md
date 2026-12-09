# Milestone 5: private claim photos

Review date: **8 December 2026**. All claims, staff fixtures, devices, and policies used for verification are fictional.

## Outcome and checkpoint status

The implemented slice supports authorised photo uploads and viewing through the claim-details screen. A claim can have multiple attachments, uploaded one at a time. The developer has reported successful live uploads/viewing and the access-denial checks detailed in [the attachment policy and evidence](private-attachments.md).

The checkpoint review is complete: backend, database, browser, build, type, and lint checks passed, and no functional blocker was identified in the attachment review. The formatting failure reported on 8 December was resolved by the line-ending follow-up below. Live abandoned-object deletion/recovery remains unverified and is not implied by passing mocked-provider tests.

## Implemented behaviour and boundaries

- NestJS authenticates active staff and resolves roles/store assignments before applying claim scope to upload, list, and signing operations. Cross-store records are hidden with 404 responses. Frontend visibility does not establish permission.
- JPEG, PNG, and WebP files are accepted from 1 through 5,242,880 bytes. The frontend checks size for feedback; NestJS enforces limits and inspects file signatures. The hosted private bucket has matching restrictions. Signature detection does not guarantee a fully valid or safe image.
- Uploads are allowed before resolution for admin/store staff and the assigned warehouse staff. Permitted viewing, including support access, continues after resolution.
- The upload form prevents concurrent submissions and automatic write retries. Unconfirmed results block further submission; confirmed results refresh only the photo list and offer an explicit action for another photo.
- Lists contain available public metadata, newest first. A selected photo is downloaded through a 60-second signed URL. Signing responses use `no-store`; links are kept in memory, and image requests omit the referrer. Expiry does not erase downloaded images or revoke links before their deadline.
- PostgreSQL reserves pending metadata before Storage I/O. Claim locking and conditional finalisation coordinate with resolution. Available records are preserved after ambiguous commit responses. Only available attachments are listed or signed.
- The development cleanup command recovers stale pending records, applies grace periods, and attempts batches of up to 20 eligible objects. Provider failures retain metadata for retry, and per-item failures do not stop the batch. There is no scheduler, public cleanup endpoint, or user-facing delete operation.

Application-owned metadata uses the local development PostgreSQL database and Prisma migrations. Auth and private object storage use the hosted development Supabase project. Browser clients have no Storage object policies granting direct access; backend credentials stay server-side.

## Automated checks run for this checkpoint

| Check                            | Result                                                                                                             |
| -------------------------------- | ------------------------------------------------------------------------------------------------------------------ |
| Backend Jest/Supertest suite     | **1,833 tests passed across 89 suites**; includes the API TypeScript build                                         |
| PostgreSQL integration suite     | **365 tests passed across 12 suites**, including 101 attachment cases                                              |
| Migration replay                 | All **11 migrations** applied successfully to the clean isolated test database                                     |
| Complete Playwright suite        | **950 tests passed**, including the latest upload integration                                                      |
| Workspace type checks            | Both applications passed                                                                                           |
| Frontend production build        | Passed; emitted JavaScript is approximately 640 kB before gzip                                                     |
| Repository ESLint                | Passed on rerun after the initial results-directory race described below                                           |
| Changed/new-file formatting      | Passed                                                                                                             |
| Repository-wide formatting       | Passed on 9 December after the line-ending follow-up; the earlier failure was caused by CRLF/LF configuration      |
| Git whitespace check             | Passed; Git also emitted informational LF/CRLF conversion warnings                                                 |
| Credential-pattern/ignore review | No matching secret-key/private-key patterns in changed/new files; real environment files are ignored and untracked |

Backend/database tests use mocked Storage when exercising external operations. Browser tests intercept external services and use fictional sessions, API responses, and image downloads; they are not a real-service end-to-end suite. The initial ESLint process collided with Playwright deleting/recreating `test-results`; rerunning lint after browser startup passed. Avoid that simultaneous startup when reproducing the commands. The secret-pattern scan is a bounded review aid, not a guarantee that every possible secret format has been detected.

## Line-ending follow-up: 9 December 2026

Review of all 200 files reported as modified after running Prettier confirmed they were byte-for-byte identical to their committed blobs, with no content diff. The earlier formatting failure came from Git's `core.autocrlf=true` checkout behaviour conflicting with Prettier's LF output; it was incorrectly described as existing code-formatting debt.

A root `.gitattributes` now specifies `* text=auto eol=lf`. Git confirms automatic text detection and LF checkout for text files. Repository formatting, lint, and both workspace type checks passed on 9 December. The full backend, database, and browser test counts above are the 8 December checkpoint results; those suites were not rerun for the line-ending-only follow-up.

## Live developer-reported checks

The developer configured the private bucket and reported:

- Upload returned 201, automatically refreshed the list, and allowed photo viewing/reload.
- Ordinary public access was denied, and a copied signed URL failed after expiry.
- `storage.objects` RLS is enabled, with no object policies; direct signed-in browser download was denied.
- An anonymous NestJS URL request returned 401.
- Store staff assigned only to `PG001` received 404/not-found when viewing or uploading to an existing `KL001` claim.

These are developer-run live checks, distinct from assistant-run automated checks. The assistant provisioned the second supplied Auth UUID as active local store staff and verified its assignment to `PG001`, preserving the original `KL001` staff assignment. No passwords, privileged keys, session tokens, or signed URLs are included in documentation.

## Remaining work and limitations

- Live deletion/recovery of a deliberately abandoned Storage object has not been exercised. Real database tests verify the lifecycle with a mocked provider; no live cleanup was run during this checkpoint.
- The remaining live role/status combinations are covered by automated backend/database and mocked-browser checks, rather than an exhaustive manual hosted-service walkthrough.
- A full Playwright journey against real external services, hosted application PostgreSQL, deployment/operational hardening, CI, and application Docker images remain later work.
- User-facing photo deletion remains outside the first-release slice. There is no background cleanup scheduler, automatic URL renewal, or exactly-once external deletion claim.

This checkpoint updates documentation and records evidence; it does not commit, push, deploy, or publish changes. The next feature milestone is the operational dashboard after the checkpoint findings are addressed or explicitly accepted.
