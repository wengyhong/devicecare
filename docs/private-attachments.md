# Private claim photos

Milestone 5 first-release policy, agreed on **7 December 2026**. Implementation evidence was recorded on **8 December 2026**, with a line-ending correction on **9 December 2026**. Backend upload, listing, signed access URLs, internal cleanup, and the frontend photo workflow are implemented. The developer has manually verified live uploads, viewing, expiry, and the access-denial cases recorded below. The [milestone checkpoint](milestone-5.md) records passing functional checks, the resolved line-ending mismatch, and verification limits.

Use fictional device photos without real customer information. Application metadata remains in local Docker PostgreSQL; Auth identities and private photo objects use the hosted development Supabase project.

## Permissions

Every operation requires verified active staff access. NestJS resolves roles and assignments from application data and checks the owning claim; browser-supplied identities or roles do not establish permission.

| Operation     | Store staff           | Warehouse staff | Support staff         | Admin      |
| ------------- | --------------------- | --------------- | --------------------- | ---------- |
| Upload photos | Assigned-store claims | Assigned claims | No                    | All claims |
| View photos   | Assigned-store claims | Assigned claims | Assigned-store claims | All claims |

Store scope follows the claim's purchase and the staff member's current store assignments. Warehouse scope requires the claim's current assessor to match the authenticated staff profile. Admin access does not bypass file validation or claim-status rules. These scopes follow the existing [permission baseline](permissions.md).

Uploads are permitted only before **Resolved**. Permitted viewing continues after resolution. NestJS enforces these rules for upload, list, and access-link requests; frontend visibility is only a convenience. Inaccessible and nonexistent claims or attachments both return 404, rather than disclosing the existence of another store's records.

## File limits and validation

- Accept JPEG (`image/jpeg`), PNG (`image/png`), and WebP (`image/webp`). Other file types, including SVG, are outside this slice.
- Maximum file size: **5 MiB (5,242,880 bytes)** per file. Empty files are rejected; the maximum is inclusive.
- The file picker checks size immediately, and the form checks it again before submission. Each request contains one multipart field named `file`, with one file and no text fields. A claim can have multiple photos uploaded separately.
- NestJS limits multipart upload size and inspects file signatures using `file-type`. Browser filenames, extensions, and declared MIME types are untrusted and cannot establish the file type. Signature detection is not full image decoding or malware scanning.
- These are DeviceCare's initial policy limits, not claims about Supabase's maximum supported upload size. The developer verified matching private-bucket restrictions: `file_size_limit = 5242880` and the three MIME types above.

## Private storage and viewing

The development bucket is `devicecare-claim-photos`, configured as private. NestJS authorises claim access before issuing a signed download URL valid for **60 seconds**. A signed URL grants access to anyone holding it until it expires; signing out or changing permissions does not immediately revoke an already issued URL. Expiry controls subsequent Storage requests, not an image already downloaded or displayed. Do not store signed URLs as permanent attachment metadata or log them.

NestJS generates paths in the form `claims/<claim UUID>/<attachment UUID>.<detected extension>` and uploads with `upsert: false`. Original filenames do not determine storage paths. The server-only `SUPABASE_STORAGE_SECRET_KEY` remains in the ignored `apps/api/.env`; the frontend uses its publishable key and user session instead. Storage RLS is enabled, and the developer reported no policies on `storage.objects`. Direct browser access is therefore not granted through an object policy; the backend's privileged client performs operations after application permission checks.

The access-URL endpoint returns `Cache-Control: no-store`, and its frontend request uses `cache: 'no-store'`. Signed URLs are kept in component memory. The image uses `referrerPolicy="no-referrer"`.

### API and frontend behaviour

| Endpoint                                                        | Behaviour                                               |
| --------------------------------------------------------------- | ------------------------------------------------------- |
| `POST /api/claims/:claimId/attachments`                         | Validate and upload one photo; return metadata with 201 |
| `GET /api/claims/:claimId/attachments`                          | Return permitted available metadata, newest first       |
| `GET /api/claims/:claimId/attachments/:attachmentId/access-url` | Authorise the attachment and return a 60-second URL     |

The photos panel appears above claim history and remains available on resolved claims. An accessible claim without available photos returns an empty list. Internal bucket names and object paths are not included in list or upload responses.

The frontend lists all available attachments and displays one selected photo at a time. It requests access only after selection. Loading, empty, permission, dependency, and image-download failure states are handled, with manual photo reload rather than automatic renewal. Claims or session changes abort reads and prevent stale results from being shown.

The upload form is visible to admin/store staff and the assigned warehouse staff before resolution; support staff have viewing only. A confirmed upload refreshes the photo list without resetting the form's confirmation. **Upload another photo** clears the native file input and React state after success. Duplicate submissions are blocked. Network errors, invalid success responses, or unexpected server errors are treated as unconfirmed outcomes: check the photo list before attempting another upload. There is no automatic upload retry.

Supabase documents private-bucket access and time-limited signed URLs in its [Storage bucket guidance](https://supabase.com/docs/guides/storage/buckets/fundamentals). Its [standard-upload guidance](https://supabase.com/docs/guides/storage/uploads/standard-uploads) recommends that method for small files no larger than 6 MB; DeviceCare's selected limit fits that range.

## Metadata and failure handling

PostgreSQL stores attachment metadata linking each photo to its claim and uploader, with its unique storage reference, verified content type, byte size, and timestamps. Prisma migrations manage application-owned metadata tables; Supabase Storage configuration is managed separately.

PostgreSQL and Storage do not share one atomic transaction. The implemented lifecycle is:

1. Check upload permission and claim status, validate bytes, and reserve `PENDING` metadata.
2. Upload the object outside a database transaction. Storage requests use a 30-second timeout; a timeout can leave the remote outcome uncertain.
3. In a database transaction, lock the claim, recheck access/status, and conditionally change the attachment to `AVAILABLE` with its availability timestamp. This coordinates with concurrent claim resolution.
4. If upload or finalisation fails, conditionally mark still-pending metadata `CLEANUP_PENDING`. An attachment that already became available is preserved, including when a commit succeeded but its response was lost.

Only `AVAILABLE` attachments are listed or signed. Uploads do not change claim status or increment the claim workflow version. Database constraints enforce supported metadata sizes/types and consistent status/availability timestamps.

### Internal cleanup

Cleanup is an explicit development command, with no HTTP delete endpoint or automatic scheduler:

```powershell
npm.cmd run cleanup:attachments -w @devicecare/api
```

The command requires development configuration and the local `devicecare_dev` database at `127.0.0.1:55432`, plus Storage configuration. The database guard does not establish that the configured hosted Storage project is a development project. Confirm the project and review candidate metadata before executing; this command deletes eligible objects, rather than providing a dry run. It has not been run against live Storage as part of the recorded verification.

Pending records whose update timestamp is at least one hour old are marked for cleanup. Marking updates their timestamp, starting a further one-hour grace period. Up to 20 eligible cleanup records are selected per invocation, oldest first with ID tie-breaking. Cleanup removes the saved Storage object, then conditionally deletes its metadata. Available attachments are excluded.

A failed removal retains metadata for retry. If metadata deletion fails after object removal, a later run can retry removal and deletion. Per-item failures are counted and do not prevent other items in the batch from being attempted. The command reports `marked`, `cleaned`, `skipped`, and `failed`; item failures or command errors produce a nonzero exit code. Overlapping workers can attempt the same external removal; exactly-once deletion is not claimed.

## Scope and verification

### Automated evidence recorded during implementation

- Final backend checkpoint: **1,833 tests across 89 suites passed**, including mocked HTTP/SDK tests. These mocks do not establish live Supabase behaviour.
- Full database checkpoint: **365 tests across 12 suites passed**, including **101 attachment tests**, after all 11 migrations replayed into the clean isolated test database. Attachment cases cover constraints, permissions, resolved-claim rules, locking/concurrency, finalisation, and cleanup recovery with mocked Storage operations.
- Full frontend checkpoint after upload integration: **950 browser tests passed**. This supersedes the earlier 857-test checkpoint and includes upload-form, multipart request, schema, file-size boundary, refresh, stale-response, and role/status checks. External services remain mocked.
- Both applications' type checks, API/frontend builds, repository ESLint on rerun, changed-file formatting, and Git whitespace checks passed. The frontend build emitted approximately 640 kB of JavaScript before gzip. Repository-wide formatting initially failed because of checkout line endings. On 9 December, all 200 files reported after running Prettier were confirmed identical to committed content. The root `.gitattributes` now aligns Git with Prettier using `* text=auto eol=lf`; formatting, lint, and both workspace type checks passed. Full test suites were not rerun for that line-ending-only follow-up.

### Manual live evidence reported by the developer

The following results were performed and reported by the developer, not independently observed by the assistant through browser automation:

| Check                               | Reported result                                                                 |
| ----------------------------------- | ------------------------------------------------------------------------------- |
| Bucket configuration                | Private; 5,242,880-byte limit; JPEG, PNG, and WebP allowed                      |
| Upload through DeviceCare           | POST returned 201 and the attachment appeared after automatic list refresh      |
| Photo viewing and reload            | Reported working                                                                |
| Ordinary public object URL          | Rejected with `NoSuchBucket`; private object was not displayed                  |
| Copied signed URL after expiry      | Rejected with `InvalidJWT` and an expired `exp` timestamp                       |
| Storage object policies and RLS     | No object policies returned; `storage.objects` RLS enabled                      |
| Direct signed-in Storage download   | `downloaded: false`, with object-not-found response                             |
| Anonymous NestJS access-URL request | 401 Unauthorized                                                                |
| Cross-store NestJS photo access     | Store staff assigned only to `PG001` received 404 for an existing `KL001` photo |
| Cross-store NestJS upload           | The same account received `not_found` when uploading to the `KL001` claim       |

The public/direct-download checks used the existing uploaded object's path. A not-found response to an inaccessible private object does not establish that the bucket or object is absent.

### Remaining work and limits

- Live deletion/recovery of a deliberately abandoned Storage object remains unverified; the cleanup lifecycle has automated database and mocked-provider coverage.
- The manual checks above do not independently verify every role/status combination against hosted services; those boundaries also have automated backend/database and mocked-browser coverage.
- User-facing deletion remains outside this slice. Available photos have no delete operation.
- These results concern local application services with hosted development Auth/Storage, not a deployed production application or hosted application database.

This is an AI-assisted learning project: implementation and tests include assistant contributions reviewed through the recorded checks, alongside developer-run live verification. No credentials, passwords, or signed URLs are recorded here. Supabase Auth/Storage setup remains separate from Prisma application migrations; review current project quotas and costs before provisioning or selecting paid resources.
