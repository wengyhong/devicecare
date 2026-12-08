# Private claim photos

Milestone 5 first-release policy, agreed on **7 December 2026**. These are **planned rules, not implemented or verified yet**. Use fictional device photos without real customer information.

## Permissions

Every operation requires verified active staff access. NestJS resolves roles and assignments from application data and checks the owning claim; browser-supplied identities or roles do not establish permission.

| Operation     | Store staff           | Warehouse staff | Support staff         | Admin      |
| ------------- | --------------------- | --------------- | --------------------- | ---------- |
| Upload photos | Assigned-store claims | Assigned claims | No                    | All claims |
| View photos   | Assigned-store claims | Assigned claims | Assigned-store claims | All claims |

Store scope follows the claim's purchase and the staff member's current store assignments. Warehouse scope requires the claim's current assessor to match the authenticated staff profile. Admin access does not bypass file validation or claim-status rules. These scopes follow the existing [permission baseline](permissions.md).

Uploads are permitted only before **Resolved**. Permitted viewing continues after resolution. NestJS must enforce these rules for every upload and access-link request; frontend visibility is only a convenience.

## File limits and validation

- Accept JPEG (`image/jpeg`), PNG (`image/png`), and WebP (`image/webp`). Other file types, including SVG, are outside this slice.
- Maximum file size: **5 MiB (5,242,880 bytes)** per file. Empty files are rejected; the maximum is inclusive.
- NestJS checks claim access, file size, and the actual file type from file contents. Browser filenames, extensions, and declared MIME types are untrusted and cannot establish the file type.
- These are DeviceCare's initial policy limits, not claims about Supabase's maximum supported upload size. Server and bucket restrictions must agree when configured.

## Private storage and viewing

Use a private Supabase Storage bucket. NestJS authorises claim access before issuing a signed download URL valid for **60 seconds**. A signed URL grants access to anyone holding it until it expires; signing out or changing permissions does not immediately revoke an already issued URL. Do not store signed URLs as permanent attachment metadata or log them.

NestJS generates unique object paths. Original filenames must not determine storage paths, and uploads must not overwrite existing photos. Privileged Storage credentials remain on the backend, outside source control. Direct browser access must not bypass NestJS claim checks.

Supabase documents private-bucket access and time-limited signed URLs in its [Storage bucket guidance](https://supabase.com/docs/guides/storage/buckets/fundamentals). Its [standard-upload guidance](https://supabase.com/docs/guides/storage/uploads/standard-uploads) recommends that method for small files no larger than 6 MB; DeviceCare's selected limit fits that range.

## Metadata and failure handling

PostgreSQL stores attachment metadata linking each photo to its claim and uploader, with its unique storage reference, verified content type, byte size, and timestamps. Prisma migrations manage application-owned metadata tables; Supabase Storage configuration is managed separately.

PostgreSQL and Storage do not share one atomic transaction. The implementation must account for partial failure:

- A failed or incomplete upload must not appear as an available photo.
- If an object uploads but metadata finalisation fails, it must be recoverable or removable as an abandoned object.
- Abandoned uploads and objects need a documented cleanup process that preserves available attachments.
- Dependency failures must produce useful errors without changing the claim's status or losing its existing data.

The upload lifecycle, retry behaviour, cleanup mechanism, and metadata schema will be designed and verified incrementally before this feature is considered complete.

## Scope and verification

User-facing deletion is outside this initial slice. Internal cleanup of failed or abandoned uploads is still required and must not expose an unrestricted delete operation.

Meaningful checks will cover file types and size boundaries, resolved-claim upload denial, role and assignment restrictions, cross-store access denial, short-lived viewing, failed uploads, and abandoned-object cleanup. Mocked tests and live Storage checks must be recorded separately.

This document does not provision a bucket, configure credentials, change database schemas, or establish that the Storage integration works. Review current project quotas and costs before provisioning or selecting paid resources.
