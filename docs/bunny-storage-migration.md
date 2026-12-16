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

## Safety / cutover

- The scripts never delete Cloudinary assets.
- They never connect to or modify MongoDB.
- Do not update production database URLs until the upload report has zero failures, CDN verification has zero failures, and a separate MongoDB backup has been taken.
- Blog HTML embedded image URLs and structured media fields require a separate reviewed database migration.
- Runtime admin uploads and booking uploads still use Cloudinary until a separate application cutover is implemented and deployed. Do not remove Cloudinary environment variables yet.
