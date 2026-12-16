import { mkdir, readFile, writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import mongoose from "mongoose";

const REQUIRED_ENV = ["MONGODB_URI", "BUNNY_STORAGE_ZONE", "BUNNY_CDN_HOSTNAME"];
for (const key of REQUIRED_ENV) {
  if (!process.env[key]?.trim()) throw new Error(`Missing environment variable: ${key}`);
}

const zone = process.env.BUNNY_STORAGE_ZONE.trim();
const hostname = process.env.BUNNY_CDN_HOSTNAME
  .trim()
  .replace(/^https?:\/\//i, "")
  .replace(/\/+$/, "");
const prefix = "car-battery-service";
const manifestPath = resolve(
  process.cwd(),
  process.env.BUNNY_ASSET_MANIFEST || ".migration/bunny-assets.json"
);
const apply = process.argv.includes("--apply");
const rollbackArg = process.argv.find((arg) => arg.startsWith("--rollback="));

function encodePath(path) {
  return path.split("/").map(encodeURIComponent).join("/");
}

function bunnyUrl(storagePath) {
  return `https://${hostname}/${encodeURIComponent(zone)}/${encodePath(storagePath)}`;
}

function createAssetMap(manifest) {
  if (
    !manifest ||
    !Array.isArray(manifest.assets) ||
    manifest.storageZone !== zone ||
    manifest.prefix !== prefix
  ) {
    throw new Error("Manifest is invalid or does not match the configured Bunny zone/project prefix.");
  }

  const map = new Map();
  for (const asset of manifest.assets) {
    if (
      typeof asset.storagePath !== "string" ||
      !asset.storagePath.startsWith(`${prefix}/`) ||
      asset.storagePath.startsWith("/") ||
      asset.storagePath.split("/").includes("..") ||
      !asset.secureUrl
    ) {
      throw new Error("Manifest contains an invalid asset entry.");
    }
    let sourceUrl;
    try {
      sourceUrl = new URL(asset.secureUrl);
    } catch {
      throw new Error(`Manifest asset has an invalid source URL: ${asset.storagePath}`);
    }
    if (sourceUrl.protocol !== "https:" || sourceUrl.hostname !== "res.cloudinary.com") {
      throw new Error(`Manifest asset source is not a secure Cloudinary URL: ${asset.storagePath}`);
    }
    if (map.has(asset.storagePath)) {
      throw new Error(`Duplicate manifest storage path: ${asset.storagePath}`);
    }
    map.set(asset.storagePath, asset);
  }
  return map;
}

function mapCloudinaryUrl(value, assetsByPath) {
  let url;
  try {
    url = new URL(value);
  } catch {
    return null;
  }

  if (url.protocol !== "https:" || url.hostname !== "res.cloudinary.com") return null;

  const segments = url.pathname.split("/").filter(Boolean).map((part) => {
    try {
      return decodeURIComponent(part);
    } catch {
      return part;
    }
  });

  const uploadIndex = segments.indexOf("upload");
  if (uploadIndex < 0) return null;

  // Transformations/version segments can precede the project folder.
  // The reviewed Bunny manifest is authoritative for the final storage path.
  const projectIndex = segments.indexOf(prefix, uploadIndex + 1);
  if (projectIndex < 0) return null;

  const storagePath = segments.slice(projectIndex).join("/");
  const asset = assetsByPath.get(storagePath);
  return asset ? bunnyUrl(asset.storagePath) : null;
}

const cloudinaryUrlPattern = /https:\/\/res\.cloudinary\.com\/[^\s"'<>]+/gi;

function rewriteString(value, assetsByPath) {
  let matched = 0;
  let mapped = 0;
  let unmapped = 0;

  const output = value.replace(cloudinaryUrlPattern, (token) => {
    const punctuation = token.match(/[)\]},.;]+$/)?.[0] || "";
    const candidate = punctuation ? token.slice(0, -punctuation.length) : token;
    matched++;

    const target = mapCloudinaryUrl(candidate, assetsByPath);
    if (!target) {
      unmapped++;
      return token;
    }

    mapped++;
    return target + punctuation;
  });

  return { output, matched, mapped, unmapped };
}

function isPlainObject(value) {
  if (!value || typeof value !== "object") return false;
  const prototype = Object.getPrototypeOf(value);
  return prototype === Object.prototype || prototype === null;
}

function inspectDocument(document, assetsByPath) {
  const fields = [];
  const counts = { matched: 0, mapped: 0, unmapped: 0 };

  function visit(value, parts) {
    if (typeof value === "string") {
      const result = rewriteString(value, assetsByPath);
      counts.matched += result.matched;
      counts.mapped += result.mapped;
      counts.unmapped += result.unmapped;
      if (result.output !== value) {
        fields.push({ path: parts.join("."), original: value, replacement: result.output });
      }
      return;
    }

    if (Array.isArray(value)) {
      value.forEach((child, index) => visit(child, [...parts, String(index)]));
      return;
    }

    if (isPlainObject(value)) {
      for (const [key, child] of Object.entries(value)) {
        if (key === "_id" || key === "__v") continue;
        visit(child, [...parts, key]);
      }
    }
  }

  visit(document, []);
  return { fields, counts };
}

function encodeId(id) {
  if (id && id._bsontype === "ObjectId") {
    return { value: id.toString(), type: "objectId" };
  }
  if (typeof id === "string") return { value: id, type: "string" };
  throw new Error("Unsupported MongoDB _id type; refusing an update without a safe rollback identifier.");
}

function decodeId(id) {
  if (id.type === "objectId") return new mongoose.Types.ObjectId(id.value);
  if (id.type === "string") return id.value;
  throw new Error(`Unsupported rollback ID type: ${id.type}`);
}

async function rollback(db, backupPath) {
  const backup = JSON.parse(await readFile(backupPath, "utf8"));
  if (!Array.isArray(backup.documents)) throw new Error("Rollback file is invalid.");

  let restored = 0;
  for (const item of backup.documents) {
    const values = Object.fromEntries(item.fields.map((field) => [field.path, field.original]));
    const result = await db.collection(item.collection).updateOne(
      { _id: decodeId(item.id) },
      { $set: values }
    );
    if (result.matchedCount !== 1) {
      throw new Error(`Rollback stopped: missing document ${item.id.value} in ${item.collection}.`);
    }
    restored++;
  }

  console.log(`Rollback complete: restored ${restored} documents from ${backupPath}`);
}

async function main() {
  await mongoose.connect(process.env.MONGODB_URI, {
    ...(process.env.MONGODB_DB ? { dbName: process.env.MONGODB_DB } : {}),
  });
  const db = mongoose.connection.db;
  if (!db) throw new Error("MongoDB connection did not expose a database.");

  if (rollbackArg) {
    await rollback(db, resolve(process.cwd(), rollbackArg.slice("--rollback=".length)));
    return;
  }

  const manifest = JSON.parse(await readFile(manifestPath, "utf8"));
  const assetsByPath = createAssetMap(manifest);
  const collections = await db.listCollections().toArray();
  const plan = [];
  const totals = { collections: 0, documents: 0, matched: 0, mapped: 0, unmapped: 0 };

  for (const info of collections) {
    if (info.name.startsWith("system.")) continue;
    const collection = db.collection(info.name);
    let scanned = 0;

    for await (const document of collection.find({})) {
      scanned++;
      totals.documents++;
      const { fields, counts } = inspectDocument(document, assetsByPath);
      totals.matched += counts.matched;
      totals.mapped += counts.mapped;
      totals.unmapped += counts.unmapped;

      if (fields.length) {
        plan.push({
          collection: info.name,
          id: encodeId(document._id),
          fields,
        });
      }
    }

    totals.collections++;
    console.log(`${info.name}: scanned ${scanned} documents`);
  }

  console.log("\\nCloudinary → Bunny URL audit");
  console.log(`Collections: ${totals.collections}`);
  console.log(`Documents: ${totals.documents}`);
  console.log(`Cloudinary URL occurrences: ${totals.matched}`);
  console.log(`Mapped occurrences: ${totals.mapped}`);
  console.log(`Unmapped occurrences: ${totals.unmapped}`);
  console.log(`Documents to update: ${plan.length}`);

  if (!apply) {
    console.log("\\nDRY RUN: MongoDB was not modified.");
    console.log("Take a fresh Atlas backup, review this report, then rerun with --apply.");
    return;
  }

  if (totals.unmapped > 0) {
    throw new Error("Apply blocked: Cloudinary URLs exist that are not mapped by the reviewed Bunny manifest.");
  }

  const backupPath = resolve(
    process.cwd(),
    ".migration",
    `bunny-url-cutover-backup-${new Date().toISOString().replace(/[:.]/g, "-")}.json`
  );
  await mkdir(resolve(process.cwd(), ".migration"), { recursive: true });
  await writeFile(
    backupPath,
    JSON.stringify({
      createdAt: new Date().toISOString(),
      database: db.databaseName,
      storageZone: zone,
      cdnHostname: hostname,
      documents: plan.map((item) => ({
        collection: item.collection,
        id: item.id,
        fields: item.fields.map(({ path, original }) => ({ path, original })),
      })),
    }, null, 2) + "\\n",
    "utf8"
  );
  console.log(`Rollback values saved before changes: ${backupPath}`);

  let updated = 0;
  for (const item of plan) {
    const values = Object.fromEntries(
      item.fields.map(({ path, replacement }) => [path, replacement])
    );
    const result = await db.collection(item.collection).updateOne(
      { _id: decodeId(item.id) },
      { $set: values }
    );
    if (result.matchedCount !== 1) {
      throw new Error(`Cutover stopped: missing document ${item.id.value} in ${item.collection}. Roll back using the saved file.`);
    }
    updated++;
  }

  console.log(`Cutover complete: updated ${updated} documents.`);
  console.log(`Rollback file: ${backupPath}`);
}

main()
  .catch((error) => {
    console.error("\\nBunny URL migration failed:", error);
    process.exitCode = 1;
  })
  .finally(async () => {
    await mongoose.disconnect().catch(() => {});
  });
