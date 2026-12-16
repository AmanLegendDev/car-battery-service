import { mkdir, readFile, writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import mongoose from "mongoose";

const REQUIRED = ["MONGODB_URI", "BUNNY_STORAGE_ZONE", "BUNNY_CDN_HOSTNAME"];
for (const key of REQUIRED) {
  if (!process.env[key]?.trim()) throw new Error(`Missing environment variable: ${key}`);
}

const zone = process.env.BUNNY_STORAGE_ZONE.trim();
const hostname = process.env.BUNNY_CDN_HOSTNAME.trim()
  .replace(/^https?:\/\//i, "").replace(/\/+$/, "");
const prefix = "car-battery-service";
const manifestPath = resolve(process.cwd(), process.env.BUNNY_ASSET_MANIFEST || ".migration/bunny-assets.json");
const outputDir = resolve(process.cwd(), ".migration");
const csvPath = resolve(outputDir, "cloudinary-to-bunny-url-mapping.csv");
const jsonPath = resolve(outputDir, "cloudinary-to-bunny-url-mapping.json");
const backupPath = resolve(outputDir, "cloudinary-url-cutover-backup.json");
const apply = process.argv.includes("--apply");
const rollback = process.argv.includes("--rollback");

const csvCell = (value) => {
  const text = value == null ? "" : String(value);
  return /[",\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
};
const encodePath = (path) => path.split("/").map(encodeURIComponent).join("/");
const bunnyUrl = (path) => `https://${hostname}/${encodeURIComponent(zone)}/${encodePath(path)}`;

function readAssetPathFromCloudinaryUrl(value) {
  let url;
  try { url = new URL(value); } catch { return null; }
  if (url.protocol !== "https:" || url.hostname !== "res.cloudinary.com") return null;

  const parts = url.pathname.split("/").filter(Boolean).map((part) => {
    try { return decodeURIComponent(part); } catch { return part; }
  });
  const uploadAt = parts.indexOf("upload");
  if (uploadAt < 0) return null;
  const projectAt = parts.indexOf(prefix, uploadAt + 1);
  if (projectAt < 0) return null;
  return parts.slice(projectAt).join("/");
}

function loadManifest(manifest) {
  if (!manifest || !Array.isArray(manifest.assets) ||
      manifest.storageZone !== zone || manifest.prefix !== prefix ||
      manifest.totalAssets !== manifest.assets.length) {
    throw new Error("Manifest is invalid or does not match the configured Bunny zone/project.");
  }

  const byPath = new Map();
  for (const asset of manifest.assets) {
    if (!asset.storagePath?.startsWith(prefix + "/") ||
        asset.storagePath.split("/").includes("..") ||
        !asset.secureUrl || !Number.isSafeInteger(asset.bytes) || asset.bytes <= 0) {
      throw new Error(`Invalid manifest asset: ${asset.storagePath || "(missing path)"}`);
    }
    if (byPath.has(asset.storagePath)) throw new Error(`Duplicate storage path: ${asset.storagePath}`);
    const source = new URL(asset.secureUrl);
    if (source.protocol !== "https:" || source.hostname !== "res.cloudinary.com") {
      throw new Error(`Unexpected source URL: ${asset.secureUrl}`);
    }
    byPath.set(asset.storagePath, asset);
  }
  return byPath;
}

function findUrls(value) {
  const matches = [];
  const pattern = /https:\/\/res\.cloudinary\.com\/[^\s"'<>]+/gi;
  for (const match of value.matchAll(pattern)) {
    const raw = match[0];
    const trailing = raw.match(/[)\]},.;]+$/)?.[0] || "";
    const url = trailing ? raw.slice(0, -trailing.length) : raw;
    matches.push({ start: match.index, end: match.index + raw.length, raw, url, trailing });
  }
  return matches;
}

function walk(value, parts, callback) {
  if (typeof value === "string") {
    callback(value, parts);
    return;
  }
  if (Array.isArray(value)) {
    value.forEach((item, index) => walk(item, [...parts, String(index)], callback));
    return;
  }
  if (value && typeof value === "object" &&
      (Object.getPrototypeOf(value) === Object.prototype || Object.getPrototypeOf(value) === null)) {
    for (const [key, item] of Object.entries(value)) {
      if (key === "_id" || key === "__v") continue;
      walk(item, [...parts, key], callback);
    }
  }
}

function mongoId(id) {
  if (id?._bsontype === "ObjectId") return { value: id.toString(), type: "objectId" };
  if (typeof id === "string") return { value: id, type: "string" };
  throw new Error("Unsupported MongoDB document _id type; refusing unsafe update.");
}
function restoreId(id) {
  if (id.type === "objectId") return new mongoose.Types.ObjectId(id.value);
  if (id.type === "string") return id.value;
  throw new Error("Unsupported backup ID type.");
}

async function verifyAsset(asset) {
  const url = bunnyUrl(asset.storagePath);
  let response = await fetch(url, { method: "HEAD", headers: { "Accept-Encoding": "identity" }, redirect: "follow" });
  let length = Number(response.headers.get("content-length") || 0);
  let lengthCheck = length === 0 ? "not-returned" : length === asset.bytes ? "match" : "mismatch";

  // Some Bunny responses omit Content-Length. In that case, download the
  // object once and compare its actual byte length before allowing cutover.
  if (response.ok && lengthCheck !== "match") {
    const bodyResponse = await fetch(url, { method: "GET", headers: { "Accept-Encoding": "identity" }, redirect: "follow" });
    response = bodyResponse;
    if (bodyResponse.ok) {
      const bytes = await bodyResponse.arrayBuffer();
      length = bytes.byteLength;
      lengthCheck = length === asset.bytes ? "match" : "mismatch";
    } else {
      lengthCheck = "mismatch";
    }
  }

  return {
    url,
    status: response.status,
    ok: response.ok,
    expectedBytes: asset.bytes,
    receivedBytes: length || null,
    sizeCheck: lengthCheck,
    verified: response.ok && lengthCheck === "match",
  };
}

async function main() {
  await mkdir(outputDir, { recursive: true });
  const manifest = JSON.parse(await readFile(manifestPath, "utf8"));
  const assetsByPath = loadManifest(manifest);

  await mongoose.connect(process.env.MONGODB_URI, {
    ...(process.env.MONGODB_DB ? { dbName: process.env.MONGODB_DB } : {}),
  });
  const db = mongoose.connection.db;
  if (!db) throw new Error("MongoDB connection did not expose a database.");

  if (rollback) {
    const backup = JSON.parse(await readFile(backupPath, "utf8"));
    if (!Array.isArray(backup.documents)) throw new Error("Rollback backup is invalid.");
    let restored = 0;
    for (const item of backup.documents) {
      const originalValues = Object.fromEntries(item.fields.map(({ path, original }) => [path, original]));
      const result = await db.collection(item.collection).updateOne(
        { _id: restoreId(item.id) },
        { $set: originalValues }
      );
      if (result.matchedCount !== 1) {
        throw new Error(`Rollback stopped: expected one document in ${item.collection} with ID ${item.id.value}.`);
      }
      restored++;
    }
    console.log(`Rollback complete — restored ${restored} documents from ${backupPath}.`);
    return;
  }

  const collections = (await db.listCollections().toArray()).filter((item) => !item.name.startsWith("system."));
  const documentsToUpdate = [];
  const dbUrlRows = [];
  const uniqueDbUrls = new Map();
  let scannedDocuments = 0;
  let cloudinaryOccurrences = 0;
  let unmappedOccurrences = 0;

  for (const info of collections) {
    const collection = db.collection(info.name);
    for await (const doc of collection.find({})) {
      scannedDocuments++;
      const fields = [];
      walk(doc, [], (value, pathParts) => {
        const matches = findUrls(value);
        if (!matches.length) return;

        let next = value;
        let changed = false;
        for (const match of [...matches].reverse()) {
          cloudinaryOccurrences++;
          const storagePath = readAssetPathFromCloudinaryUrl(match.url);
          const asset = storagePath ? assetsByPath.get(storagePath) : null;
          if (!asset) {
            unmappedOccurrences++;
            dbUrlRows.push({
              collection: info.name, documentId: doc._id.toString(), fieldPath: pathParts.join("."),
              oldUrl: match.url, newUrl: "", storagePath: storagePath || "",
              expectedBytes: "", mappingStatus: "UNMAPPED", occurrences: 1,
            });
            continue;
          }
          const replacement = bunnyUrl(asset.storagePath);
          next = next.slice(0, match.start) + replacement + match.trailing + next.slice(match.end);
          changed = true;

          const key = match.url;
          const existing = uniqueDbUrls.get(key);
          if (existing) {
            existing.occurrences++;
            existing.locations.push({ collection: info.name, documentId: doc._id.toString(), fieldPath: pathParts.join(".") });
          } else {
            uniqueDbUrls.set(key, {
              oldUrl: match.url, newUrl: replacement, storagePath: asset.storagePath,
              expectedBytes: asset.bytes, occurrences: 1,
              locations: [{ collection: info.name, documentId: doc._id.toString(), fieldPath: pathParts.join(".") }],
              asset,
            });
          }
        }

        if (changed) fields.push({ path: pathParts.join("."), original: value, replacement: next });
      });

      if (fields.length) {
        documentsToUpdate.push({ collection: info.name, id: mongoId(doc._id), fields });
      }
    }
  }

  const assetChecks = new Map();
  for (const asset of assetsByPath.values()) {
    assetChecks.set(asset.storagePath, await verifyAsset(asset));
  }

  const manifestRows = [];
  for (const asset of assetsByPath.values()) {
    const check = assetChecks.get(asset.storagePath);
    manifestRows.push({
      collection: "", documentId: "", fieldPath: "",
      oldUrl: asset.secureUrl, newUrl: bunnyUrl(asset.storagePath),
      storagePath: asset.storagePath, expectedBytes: asset.bytes,
      mappingStatus: check.verified ? "BUNNY_VERIFIED" : "BUNNY_VERIFY_FAILED",
      occurrences: 0,
    });
  }

  const actualRows = [...uniqueDbUrls.values()].map((item) => {
    const check = assetChecks.get(item.storagePath);
    return {
      collection: item.locations.map((x) => x.collection).join(";"),
      documentId: item.locations.map((x) => x.documentId).join(";"),
      fieldPath: item.locations.map((x) => x.fieldPath).join(";"),
      oldUrl: item.oldUrl, newUrl: item.newUrl, storagePath: item.storagePath,
      expectedBytes: item.expectedBytes,
      mappingStatus: check?.verified ? "DB_URL_VERIFIED" : "DB_URL_VERIFY_FAILED",
      occurrences: item.occurrences,
    };
  });

  const csvRows = [
    ...manifestRows,
    ...actualRows,
    ...dbUrlRows,
  ];
  const headers = ["collection","documentId","fieldPath","oldUrl","newUrl","storagePath","expectedBytes","mappingStatus","occurrences"];
  const csv = [headers.join(","), ...csvRows.map((row) => headers.map((key) => csvCell(row[key])).join(","))].join("\r\n") + "\r\n";

  const allVerified = [...assetChecks.values()].every((check) => check.verified);
  const failedChecks = [...assetChecks.values()].filter((check) => !check.verified);
  const mapping = {
    generatedAt: new Date().toISOString(),
    database: db.databaseName,
    storageZone: zone,
    cdnHostname: hostname,
    manifestAssetCount: assetsByPath.size,
    scannedCollections: collections.length,
    scannedDocuments,
    cloudinaryOccurrences,
    uniqueDatabaseCloudinaryUrls: uniqueDbUrls.size,
    mappedDatabaseDocuments: documentsToUpdate.length,
    unmappedOccurrences,
    allBunnyAssetsVerified: allVerified,
    failedBunnyChecks: failedChecks,
    databaseUrlMappings: [...uniqueDbUrls.values()].map(({ asset, ...row }) => row),
    documentsToUpdate,
  };

  await writeFile(csvPath, csv, "utf8");
  await writeFile(jsonPath, JSON.stringify(mapping, null, 2) + "\n", "utf8");

  console.log("\nCloudinary → Bunny URL mapping audit");
  console.log("Manifest assets:", assetsByPath.size);
  console.log("Collections scanned:", collections.length);
  console.log("Documents scanned:", scannedDocuments);
  console.log("Cloudinary URL occurrences in DB:", cloudinaryOccurrences);
  console.log("Unique exact Cloudinary URLs in DB:", uniqueDbUrls.size);
  console.log("Documents with replacements:", documentsToUpdate.length);
  console.log("Unmapped URL occurrences:", unmappedOccurrences);
  console.log("Bunny assets verified:", assetsByPath.size - failedChecks.length, "/", assetsByPath.size);
  console.log("CSV mapping:", csvPath);
  console.log("JSON audit/plan:", jsonPath);

  if (!apply) {
    console.log("\nDRY RUN ONLY — MongoDB has NOT been modified.");
    console.log("Review the CSV and audit JSON. Then run with --apply after a fresh database backup.");
    return;
  }

  if (unmappedOccurrences > 0) throw new Error("CUTOVER BLOCKED: one or more Cloudinary URLs have no exact manifest asset mapping.");
  if (!allVerified) throw new Error("CUTOVER BLOCKED: one or more Bunny files failed URL/size verification.");

  const backup = {
    createdAt: new Date().toISOString(),
    database: db.databaseName,
    storageZone: zone,
    cdnHostname: hostname,
    documents: documentsToUpdate.map((doc) => ({
      collection: doc.collection,
      id: doc.id,
      fields: doc.fields.map(({ path, original }) => ({ path, original })),
    })),
  };
  await writeFile(backupPath, JSON.stringify(backup, null, 2) + "\n", "utf8");
  console.log("Rollback backup written:", backupPath);

  let updated = 0;
  for (const doc of documentsToUpdate) {
    const set = Object.fromEntries(doc.fields.map(({ path, replacement }) => [path, replacement]));
    const result = await db.collection(doc.collection).updateOne(
      { _id: restoreId(doc.id) },
      { $set: set }
    );
    if (result.matchedCount !== 1) {
      throw new Error(`CUTOVER STOPPED: expected exactly one document for ${doc.collection}/${doc.id.value}; restore from ${backupPath} if needed.`);
    }
    updated++;
  }

  console.log(`CUTOVER COMPLETE — updated ${updated} documents.`);
  console.log("Backup for rollback:", backupPath);
  console.log("Cloudinary originals were not deleted.");
}

main()
  .catch((error) => {
    console.error("\nURL mapping/cutover failed:", error);
    process.exitCode = 1;
  })
  .finally(async () => {
    await mongoose.disconnect().catch(() => {});
  });
