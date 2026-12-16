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

function contentTypeFor(asset) {
  if (asset.resourceType === "raw") return "application/octet-stream";
  if (asset.resourceType === "image") {
    if (asset.format === "jpg" || asset.format === "jpeg") return "image/jpeg";
    return asset.format ? `image/${asset.format}` : "application/octet-stream";
  }
  return asset.format ? `video/${asset.format}` : "video/mp4";
}

function validateManifest(manifest) {
  if (!manifest || typeof manifest !== "object" || !Array.isArray(manifest.assets)) {
    throw new Error("Manifest is missing or invalid. Run the dry run first.");
  }
  if (manifest.cloudName !== process.env.CLOUDINARY_CLOUD_NAME) {
    throw new Error("Manifest Cloudinary cloud name does not match the configured account.");
  }
  if (manifest.storageZone !== zone || manifest.prefix !== prefix) {
    throw new Error("Manifest storage zone or folder does not match this migration configuration.");
  }
  if (manifest.totalAssets !== manifest.assets.length) {
    throw new Error("Manifest totalAssets does not match its asset entry count.");
  }
  const totalBytes = manifest.assets.reduce((sum, asset) => sum + (Number(asset.bytes) || 0), 0);
  if (totalBytes !== manifest.totalBytes) {
    throw new Error("Manifest totalBytes does not match the sum of its asset sizes.");
  }

  const keys = new Set();
  const paths = new Set();
  for (const asset of manifest.assets) {
    if (!asset.key || !asset.storagePath || !asset.secureUrl || !Number.isSafeInteger(asset.bytes) || asset.bytes <= 0) {
      throw new Error("Manifest contains an asset with missing or invalid required fields.");
    }
    if (!["image", "video", "raw"].includes(asset.resourceType)) {
      throw new Error(`Unsupported resource type in manifest: ${asset.resourceType}`);
    }
    if (!asset.storagePath.startsWith(`${prefix}/`) || asset.storagePath.startsWith("/") || asset.storagePath.split("/").includes("..")) {
      throw new Error(`Unsafe Bunny storage path in manifest: ${asset.storagePath}`);
    }
    const sourceUrl = new URL(asset.secureUrl);
    if (sourceUrl.protocol !== "https:" || sourceUrl.hostname !== "res.cloudinary.com") {
      throw new Error(`Unexpected Cloudinary source URL in manifest: ${asset.secureUrl}`);
    }
    if (keys.has(asset.key)) throw new Error(`Duplicate manifest asset key: ${asset.key}`);
    if (paths.has(asset.storagePath)) throw new Error(`Duplicate manifest storage path: ${asset.storagePath}`);
    keys.add(asset.key);
    paths.add(asset.storagePath);
  }
}

async function uploadAsset(asset) {
  const sourceUrl = new URL(asset.secureUrl);
  const source = await fetchWithRetry(sourceUrl, {}, `Cloudinary download ${asset.key}`);
  if (!source.ok) {
    const detail = await source.text().catch(() => "");
    throw new Error(`Cloudinary download failed (${source.status}): ${detail.slice(0, 300)}`);
  }

  const file = Buffer.from(await source.arrayBuffer());
  if (file.length !== asset.bytes) {
    throw new Error(`Source size mismatch for ${asset.storagePath}: expected ${asset.bytes}, received ${file.length}`);
  }

  const targetUrl = `${endpoint}/${encodeURIComponent(zone)}/${encodePath(asset.storagePath)}`;
  const response = await fetchWithRetry(
    targetUrl,
    {
      method: "PUT",
      headers: {
        AccessKey: password,
        "Content-Type": contentTypeFor(asset),
        "Content-Length": String(file.length),
      },
      body: file,
    },
    `Bunny upload ${asset.storagePath}`
  );

  if (!response.ok) {
    const detail = await response.text().catch(() => "");
    throw new Error(`Bunny upload failed (${response.status}): ${detail.slice(0, 500)}`);
  }

  return { bytes: file.length, storagePath: asset.storagePath };
}

async function main() {
  console.log("\nCloudinary → Bunny Storage migration");
  console.log(`Mode: ${uploadMode ? "UPLOAD FROM REVIEWED MANIFEST" : "DRY RUN"}`);
  console.log(`Storage Zone: ${zone}`);
  console.log(`Folder: ${prefix}`);

  let manifest;
  if (uploadMode) {
    manifest = await readJson(inventoryPath, null);
    validateManifest(manifest);
    console.log(`\nLoaded reviewed manifest: ${inventoryPath}`);
  } else {
    const allAssets = [];
    for (const type of ["image", "video", "raw"]) {
      console.log(`\nReading ${type} assets...`);
      const assets = await getAllAssets(type);
      console.log(`${type}: ${assets.length}`);
      allAssets.push(...assets);
    }

    const assets = allAssets.map((asset) => ({
      ...assetSignature(asset),
      resourceType: asset.resource_type,
      format: asset.format ?? "",
      secureUrl: asset.secure_url,
      contentType: contentTypeFor({ resourceType: asset.resource_type, format: asset.format ?? "" }),
    }));
    const totalBytes = assets.reduce((sum, asset) => sum + asset.bytes, 0);
    manifest = {
      generatedAt: new Date().toISOString(),
      cloudName: process.env.CLOUDINARY_CLOUD_NAME,
      storageZone: zone,
      prefix,
      totalAssets: assets.length,
      totalBytes,
      assets,
    };
    validateManifest(manifest);
    await writeJsonAtomic(inventoryPath, manifest);
  }

  console.log("\n========== INVENTORY ==========");
  console.log("Total assets:", manifest.totalAssets);
  console.log("Total size (MiB):", (manifest.totalBytes / 1024 / 1024).toFixed(2));
  console.log("Manifest:", inventoryPath);
  console.log("================================");

  if (!uploadMode) {
    console.log("\nDRY RUN complete. No files were uploaded.");
    console.log("Review the manifest, then run with --upload to transfer these exact entries.");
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

  for (let index = 0; index < manifest.assets.length; index++) {
    const asset = manifest.assets[index];
    const previous = state.completed[asset.key];

    if (!force && previous?.version === asset.version && previous?.bytes === asset.bytes && previous?.storagePath === asset.storagePath) {
      skipped++;
      console.log(`[${index + 1}/${manifest.assets.length}] Already completed: ${asset.storagePath}`);
      continue;
    }

    try {
      const result = await uploadAsset(asset);
      uploaded++;
      uploadedBytes += result.bytes;
      state.completed[asset.key] = {
        version: asset.version,
        bytes: asset.bytes,
        uploadedBytes: result.bytes,
        storagePath: result.storagePath,
        completedAt: new Date().toISOString(),
      };
      delete state.failed[asset.key];
      await writeJsonAtomic(statePath, state);
      console.log(`[${index + 1}/${manifest.assets.length}] Uploaded: ${result.storagePath}`);
    } catch (error) {
      failed++;
      state.failed[asset.key] = {
        storagePath: asset.storagePath,
        message: error instanceof Error ? error.message : String(error),
        failedAt: new Date().toISOString(),
      };
      await writeJsonAtomic(statePath, state);
      console.error(`[FAILED] ${asset.storagePath}: ${state.failed[asset.key].message}`);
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
  else console.log("\nAll manifest assets are recorded as uploaded. Run the CDN verification script before database cutover.");
}
main().catch((error) => {
  console.error("\nMigration stopped:", error);
  process.exitCode = 1;
});
