
import { v2 as cloudinary } from "cloudinary";

const required = [
  "CLOUDINARY_CLOUD_NAME",
  "CLOUDINARY_API_KEY",
  "CLOUDINARY_API_SECRET",
  "BUNNY_STORAGE_ZONE",
  "BUNNY_STORAGE_PASSWORD",
  "BUNNY_STORAGE_ENDPOINT",
];

for (const key of required) {
  if (!process.env[key]) {
    throw new Error(`Missing environment variable: ${key}`);
  }
}

cloudinary.config({
  cloud_name: process.env.CLOUDINARY_CLOUD_NAME,
  api_key: process.env.CLOUDINARY_API_KEY,
  api_secret: process.env.CLOUDINARY_API_SECRET,
  secure: true,
});

const zone = process.env.BUNNY_STORAGE_ZONE;
const password = process.env.BUNNY_STORAGE_PASSWORD;
const endpoint = process.env.BUNNY_STORAGE_ENDPOINT.replace(/\/+$/, "");

const prefix = "car-battery-service";
const uploadMode = process.argv.includes("--upload");

async function getAllAssets(resourceType) {
  const assets = [];
  let nextCursor;

  do {
    const result = await cloudinary.api.resources({
      type: "upload",
      resource_type: resourceType,
      prefix,
      max_results: 500,
      ...(nextCursor ? { next_cursor: nextCursor } : {}),
    });

    assets.push(...result.resources);
    nextCursor = result.next_cursor;
  } while (nextCursor);

  return assets;
}

function getStoragePath(asset) {
  let publicId = asset.public_id;

  // Cloudinary raw public IDs can already include extensions.
  if (!/\.[a-z0-9]{2,8}$/i.test(publicId) && asset.format) {
    publicId += `.${asset.format}`;
  }

  return publicId;
}

function encodePath(path) {
  return path.split("/").map(encodeURIComponent).join("/");
}

async function uploadAsset(asset) {
  const source = await fetch(asset.secure_url);

  if (!source.ok) {
    throw new Error(
      `Cloudinary download failed: ${asset.public_id} (${source.status})`
    );
  }

  const file = Buffer.from(await source.arrayBuffer());
  const storagePath = getStoragePath(asset);

  const targetUrl =
    `${endpoint}/${encodeURIComponent(zone)}/${encodePath(storagePath)}`;

  const response = await fetch(targetUrl, {
    method: "PUT",
    headers: {
      AccessKey: password,
      "Content-Type":
        source.headers.get("content-type") || "application/octet-stream",
    },
    body: file,
  });

  if (!response.ok) {
    const message = await response.text();
    throw new Error(
      `Bunny upload failed: ${storagePath} (${response.status}) ${message}`
    );
  }

  return file.length;
}

async function main() {
  console.log("\nCloudinary → Bunny Migration");
  console.log("Mode:", uploadMode ? "UPLOAD" : "DRY RUN");
  console.log("Storage Zone:", zone);
  console.log("Folder:", prefix);

  const types = ["image", "video", "raw"];
  const allAssets = [];

  for (const type of types) {
    console.log(`\nReading ${type} assets...`);
    const assets = await getAllAssets(type);
    console.log(`${type}: ${assets.length}`);
    allAssets.push(...assets);
  }

  const totalBytes = allAssets.reduce(
    (sum, asset) => sum + (asset.bytes || 0),
    0
  );

  console.log("\n========== INVENTORY ==========");
  console.log("Total assets:", allAssets.length);
  console.log("Total size (MiB):", (totalBytes / 1024 / 1024).toFixed(2));
  console.log("================================\n");

  if (!uploadMode) {
    console.log("DRY RUN complete. No files were uploaded.");
    console.log("Review the inventory before running with --upload.");
    return;
  }

  let completed = 0;
  let failed = 0;
  let uploadedBytes = 0;

  for (const asset of allAssets) {
    try {
      const bytes = await uploadAsset(asset);
      completed++;
      uploadedBytes += bytes;

      console.log(
        `[${completed + failed}/${allAssets.length}] Uploaded: ${getStoragePath(asset)}`
      );
    } catch (error) {
      failed++;
      console.error(
        `[FAILED] ${asset.public_id}:`,
        error.message
      );
    }
  }

  console.log("\n========== UPLOAD REPORT ==========");
  console.log("Successful:", completed);
  console.log("Failed:", failed);
  console.log("Uploaded (MiB):", (uploadedBytes / 1024 / 1024).toFixed(2));
  console.log("===================================\n");

  if (failed > 0) {
    process.exitCode = 1;
  }
}

main().catch((error) => {
  console.error("\nMigration stopped:", error);
  process.exitCode = 1;
});
