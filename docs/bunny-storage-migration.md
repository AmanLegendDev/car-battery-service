# Cloudinary → Bunny Storage migration

This migration is intentionally split into separate stages. It does not change production application URLs or MongoDB documents.

## Required local environment

Keep all secrets in `.env.local` (never commit it):

```env
CLOUDINARY_CLOUD_NAME=
CLOUDINARY_API_KEY=
CLOUDINARY_API_SECRET=
BUNNY_STORAGE_ZONE=mobile-car-services-media-au
BUNNY_STORAGE_PASSWORD=
BUNNY_STORAGE_ENDPOINT=https://sg.storage.bunnycdn.com
BUNNY_CDN_HOSTNAME=
```

Use the Storage Zone's **main API password**, not its read-only password. The CDN hostname is the Pull Zone hostname (for example, `example.b-cdn.net`), without a scheme.

## 1. Inventory only

```powershell
node --env-file=.env.local scripts/migrate-cloudinary-to-bunny.mjs
```

This reads Cloudinary image, video and raw assets under `car-battery-service`, then writes a local manifest to `.migration/bunny-assets.json`. It does not upload or delete anything.

## 2. Upload

After reviewing the inventory:

```powershell
node --env-file=.env.local scripts/migrate-cloudinary-to-bunny.mjs --upload
```

The script uploads sequentially, retries transient HTTP/network errors, checks source byte counts, and writes a checkpoint after each successful upload. Re-running resumes from the checkpoint. Use `--force` only when you deliberately want to upload every asset again.

## 3. Verify via the Pull Zone

After the Pull Zone is configured and its hostname is added to `.env.local`:

```powershell
node --env-file=.env.local scripts/verify-bunny-migration.mjs
```

This checks every manifest URL with HEAD and compares its Content-Length with Cloudinary's recorded byte count. If the CDN does not return Content-Length for a file, verification fails safely rather than claiming success.

## 4. MongoDB URL cutover (separate, guarded operation)

The URL cutover uses the reviewed `.migration/bunny-assets.json` manifest. It scans non-system collections recursively, including nested media fields and blog HTML strings. Only Cloudinary URLs that match an exact asset path in the manifest are rewritten.

Add these local-only variables to `.env.local`:

```env
MONGODB_URI=
MONGODB_DB=car-battery-service
BUNNY_STORAGE_ZONE=mobile-car-services-media-au
BUNNY_CDN_HOSTNAME=mobile-car-services-media-au.b-cdn.net
```

Run the audit first. This is read-only:

```powershell
node --env-file=.env.local scripts/migrate-cloudinary-urls-to-bunny.mjs
```

Review the mapped/unmapped totals. Take a fresh MongoDB Atlas backup and verify the Bunny CDN URLs before applying:

```powershell
node --env-file=.env.local scripts/migrate-cloudinary-urls-to-bunny.mjs --apply
```

Before changing documents, the script saves each original field value to a timestamped JSON backup under `.migration/`. Keep this rollback file private. To restore the saved values, pass its exact filename:

```powershell
node --env-file=.env.local scripts/migrate-cloudinary-urls-to-bunny.mjs --rollback=.migration/<exact-backup-filename>.json
```

Apply is blocked when any Cloudinary URL occurrence cannot be matched to the reviewed manifest. Never run `--apply` until the dry run reports zero unmapped URLs and you have a fresh database backup.

## Safety / cutover

- The scripts never delete Cloudinary assets.
- They never connect to or modify MongoDB.
- Do not update production database URLs until the upload report has zero failures, CDN verification has zero failures, and a separate MongoDB backup has been taken.
- Blog HTML embedded image URLs and structured media fields are handled by the separate guarded URL migration script.
- Runtime admin uploads and booking uploads still use Cloudinary in this change. This PR does not silently change the upload provider or remove Cloudinary credentials.
