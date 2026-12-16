import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { v2 as cloudinary } from "cloudinary";

const REQUIRED_ENV = [
  "CLOUDINARY_CLOUD_NAME",
  "CLOUDINARY_API_KEY",
  "CLOUDINARY_API_SECRET",
  "BUNNY_STORAGE_ZONE",
  "BUNNY_STORAGE_PASSWORD",
  "BUNNY_STORAGE_ENDPOINT",
];

for (const key of REQUIRED_ENV) {
  if (!process.env[key]?.trim()) {
    throw new Error(`Missing environment variable: ${key}`);
  }
}

cloudinary.config({
  cloud_name: process.env.CLOUDINARY_CLOUD_NAME,
  api_key: process.env.CLOUDINARY_API_KEY,
  api_secret: process.env.CLOUDINARY_API_SECRET,
  secure: true,
});

const zone = process.env.BUNNY_STORAGE_ZONE.trim();
const password = process.env.BUNNY_STORAGE_PASSWORD;
const endpoint = process.env.BUNNY_STORAGE_ENDPOINT.replace(/\/+$/, "");
const prefix = "car-battery-service";
const uploadMode = process.argv.includes("--upload");
const force = process.argv.includes("--force");
const workDir = resolve(process.cwd(), ".migration");
const inventoryPath = resolve(workDir, "bunny-assets.json");
const statePath = resolve(workDir, "bunny-upload-state.json");
const MAX_ATTEMPTS = 5;
const RETRY_BASE_MS = 1_000;

const sleep = (ms) => new Promise((resolveSleep) => setTimeout(resolveSleep, ms));

async function readJson(path, fallback) {
  try {
    return JSON.parse(await readFile(path, "utf8"));
  } catch (error) {
    if (error?.code === "ENOENT") return fallback;
    throw error;
  }
}

async function writeJsonAtomic(path, value) {
  await mkdir(dirname(path), { recursive: true });
  const temporaryPath = `${path}.tmp`;
  await writeFile(temporaryPath, `${JSON.stringify(value, null, 2)}\n`, "utf8");
  await rename(temporaryPath, path);
}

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

  if (!publicId || publicId.startsWith("/") || publicId.split("/").includes("..")) {
    throw new Error(`Unsafe Cloudinary public_id: ${publicId}`);
  }

  // Image/video public IDs normally omit their extension; raw IDs often include it.
  if (asset.resource_type !== "raw" && asset.format && !/\.[a-z0-9]{2,8}$/i.test(publicId)) {
    publicId += `.${asset.format}`;
  }

  return publicId;
}

function encodePath(path) {
  return path.split("/").map(encodeURIComponent).join("/");
}

function assetKey(asset) {
  return `${asset.resource_type}:${asset.public_id}`;
}

function assetSignature(asset) {
  return {
    key: assetKey(asset),
    version: asset.version ?? null,
    bytes: asset.bytes ?? 0,
    storagePath: getStoragePath(asset),
  };
}

function isRetryableStatus(status) {
  return status === 408 || status === 425 || status === 429 || status >= 500;
}

async function fetchWithRetry(url, options, label) {
  let lastError;

  for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt++) {
    try {
      const response = await fetch(url, options);
      if (response.ok || !isRetryableStatus(response.status) || attempt === MAX_ATTEMPTS) {
        return response;
      }

      const detail = await response.text().catch(() => "");
      lastError = new Error(`${label}: HTTP ${response.status} ${detail.slice(0, 300)}`);
    } catch (error) {
      lastError = error;
      if (attempt === MAX_ATTEMPTS) break;
    }

    const delay = RETRY_BASE_MS * 2 ** (attempt - 1);
    console.warn(`Retry ${attempt}/${MAX_ATTEMPTS - 1} for ${label} in ${delay}ms`);
    await sleep(delay);
  }

  throw lastError ?? new Error(`${label}: request failed`);
}

async function uploadAsset(asset) {
  const sourceUrl = new URL(asset.secure_url);
  if (sourceUrl.protocol !== "https:" || sourceUrl.hostname !== "res.cloudinary.com") {
    throw new Error(`Refusing unexpected source URL for ${asset.public_id}`);
  }

  const source = await fetchWithRetry(sourceUrl, {}, `Cloudinary download ${asset.public_id}`);
  if (!source.ok) {
    const detail = await source.text().catch(() => "");
    throw new Error(`Cloudinary download failed (${source.status}): ${detail.slice(0, 300)}`);
  }

  const file = Buffer.from(await source.arrayBuffer());
  if (asset.bytes && file.length !== asset.bytes) {
    throw new Error(`Source size mismatch for ${asset.public_id}: expected ${asset.bytes}, received ${file.length}`);
  }

  const storagePath = getStoragePath(asset);
  const targetUrl = `${endpoint}/${encodeURIComponent(zone)}/${encodePath(storagePath)}`;
  const response = await fetchWithRetry(
    targetUrl,
    {
      method: "PUT",
      headers: {
        AccessKey: password,
        "Content-Type": source.headers.get("content-type") || "application/octet-stream",
        "Content-Length": String(file.length),
      },
      body: file,
    },
    `Bunny upload ${storagePath}`
  );

  if (!response.ok) {
    const detail = await response.text().catch(() => "");
    throw new Error(`Bunny upload failed (${response.status}): ${detail.slice(0, 500)}`);
  }

  return { bytes: file.length, storagePath };
}

async function main() {
  console.log("\nCloudinary → Bunny Storage migration");
  console.log(`Mode: ${uploadMode ? "UPLOAD" : "DRY RUN"}`);
  console.log(`Storage Zone: ${zone}`);
  console.log(`Folder: ${prefix}`);

  const allAssets = [];
  for (const type of ["image", "video", "raw"]) {
    console.log(`\nReading ${type} assets...`);
    const assets = await getAllAssets(type);
    console.log(`${type}: ${assets.length}`);
    allAssets.push(...assets);
  }

  const inventory = allAssets.map((asset) => ({
    ...assetSignature(asset),
    resourceType: asset.resource_type,
    format: asset.format ?? "",
    secureUrl: asset.secure_url,
    contentType: asset.resource_type === "video"
      ? `video/${asset.format || "mp4"}`
      : asset.resource_type === "image"
        ? `image/${asset.format || "octet-stream"}`
        : "application/octet-stream",
  }));

  const totalBytes = allAssets.reduce((sum, asset) => sum + (asset.bytes || 0), 0);
  await writeJsonAtomic(inventoryPath, {
    generatedAt: new Date().toISOString(),
    cloudName: process.env.CLOUDINARY_CLOUD_NAME,
    storageZone: zone,
    prefix,
    totalAssets: allAssets.length,
    totalBytes,
    assets: inventory,
  });

  console.log("\n========== INVENTORY ==========");
  console.log("Total assets:", allAssets.length);
  console.log("Total size (MiB):", (totalBytes / 1024 / 1024).toFixed(2));
  console.log("Manifest:", inventoryPath);
  console.log("================================");

  if (!uploadMode) {
    console.log("\nDRY RUN complete. No files were uploaded.");
    console.log("After reviewing, run with --upload to transfer files.");
    return;
  }

  const state = await readJson(statePath, {
    startedAt: new Date().toISOString(),
    completed: {},
    failed: {},
  });

  let uploaded = 0;
  let skipped = 0;
  let failed = 0;
  let uploadedBytes = 0;

  for (let index = 0; index < allAssets.length; index++) {
    const asset = allAssets[index];
    const signature = assetSignature(asset);
    const key = signature.key;
    const previous = state.completed[key];

    if (!force && previous?.version === signature.version && previous?.bytes === signature.bytes) {
      skipped++;
      console.log(`[${index + 1}/${allAssets.length}] Already completed: ${signature.storagePath}`);
      continue;
    }

    try {
      const result = await uploadAsset(asset);
      uploaded++;
      uploadedBytes += result.bytes;
      state.completed[key] = {
        version: signature.version,
        bytes: signature.bytes,
        uploadedBytes: result.bytes,
        storagePath: result.storagePath,
        completedAt: new Date().toISOString(),
      };
      delete state.failed[key];
      await writeJsonAtomic(statePath, state);
      console.log(`[${index + 1}/${allAssets.length}] Uploaded: ${result.storagePath}`);
    } catch (error) {
      failed++;
      state.failed[key] = {
        storagePath: signature.storagePath,
        message: error instanceof Error ? error.message : String(error),
        failedAt: new Date().toISOString(),
      };
      await writeJsonAtomic(statePath, state);
      console.error(`[FAILED] ${signature.storagePath}: ${state.failed[key].message}`);
    }
  }

  console.log("\n========== UPLOAD REPORT ==========");
  console.log("Uploaded this run:", uploaded);
  console.log("Skipped from checkpoint:", skipped);
  console.log("Failed this run:", failed);
  console.log("Uploaded this run (MiB):", (uploadedBytes / 1024 / 1024).toFixed(2));
  console.log("Checkpoint:", statePath);
  console.log("===================================");

  if (failed > 0) process.exitCode = 1;
  else console.log("\nAll assets are recorded as uploaded. Run the CDN verification script before database cutover.");
}

main().catch((error) => {
  console.error("\nMigration stopped:", error);
  process.exitCode = 1;
});
