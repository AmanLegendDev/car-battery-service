# Cloudinary → Bunny Storage migration

## Runtime uploads (this PR)

Admin image uploads and public booking media uploads now go through server-side Vercel routes and are stored in the existing Bunny Storage Zone. The Bunny Storage password is never sent to the browser.

Storage layout:

- Admin images: `car-battery-service/admin/<existing-admin-category>/`
- Booking images and videos: `car-battery-service/booking/`

Limits are enforced by both the browser and server:

- Admin images: 4 MB per file
- Booking images: 4 MB per file
- Booking videos: 4 MB per file

The 4 MB cap keeps each multipart request below Vercel Functions' standard 4.5 MB request-body limit. When the site is later moved to Hostinger, the upload route can be adapted for larger uploads without exposing the Bunny password.

## Required Vercel environment variables

Set these in the Vercel project (Production, Preview and Development as needed):

```env
BUNNY_STORAGE_ZONE=mobile-car-services-media-au
BUNNY_STORAGE_PASSWORD=
BUNNY_STORAGE_ENDPOINT=https://sg.storage.bunnycdn.com
BUNNY_CDN_HOSTNAME=mobile-car-services-media-au.b-cdn.net
```

Use the Storage Zone's main API password, not its read-only password. Do not add the password to any `NEXT_PUBLIC_*` variable. Redeploy after setting or changing environment variables.

The resulting public URL follows this format:

```
https://mobile-car-services-media-au.b-cdn.net/mobile-car-services-media-au/car-battery-service/admin/...
https://mobile-car-services-media-au.b-cdn.net/mobile-car-services-media-au/car-battery-service/booking/...
```

## Existing library migration

The existing inventory, upload, verification and guarded MongoDB URL-cutover scripts remain separate operations. They do not run automatically during deployment. Review the manifest, verify every Bunny URL, back up MongoDB, and only then run the guarded URL migration script with `--apply`.

Cloudinary originals are not deleted by this runtime upload change. Existing database URLs remain unchanged until the separate guarded URL migration is deliberately applied.

## Generate the exact Cloudinary → Bunny URL map and cut over MongoDB

The mapping/cutover tool scans every non-system MongoDB collection and every nested string field. It writes these local files (inside the ignored `.migration/` directory):

- `cloudinary-to-bunny-url-mapping.csv`: one row for every asset in the reviewed manifest plus each exact Cloudinary URL found in MongoDB, its Bunny URL, database locations, expected bytes and verification status.
- `cloudinary-to-bunny-url-mapping.json`: the detailed audit and update plan.
- `cloudinary-url-cutover-backup.json`: original field values, written before any database update.

Run a dry audit first from the project root (Node 22 supports `--env-file`):

```powershell
node --env-file=.env.local scripts/audit-cloudinary-bunny-url-map.mjs
```

The dry run does not modify MongoDB. It checks every manifest Bunny URL and compares the actual file byte count with the manifest. Review the CSV and JSON. The cutover is blocked if any Cloudinary URL is unmapped or any Bunny file fails verification.

Only after reviewing the mapping and taking/confirming a fresh MongoDB backup, run:

```powershell
node --env-file=.env.local scripts/audit-cloudinary-bunny-url-map.mjs --apply
```

The apply run repeats the full scan and Bunny checks, writes the rollback backup, and then updates only the exact fields containing mapped Cloudinary URLs. Cloudinary originals are never deleted. Keep the generated `.migration/` files private; they may contain internal asset URLs and database document identifiers.

If a rollback is required after cutover, use the saved backup:

```powershell
node --env-file=.env.local scripts/audit-cloudinary-bunny-url-map.mjs --rollback
```

This restores the original values captured in `.migration/cloudinary-url-cutover-backup.json`. Do not delete that backup until the site and admin media have been checked after cutover.
