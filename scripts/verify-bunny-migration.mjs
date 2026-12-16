import { readFile } from "node:fs/promises";
import { resolve } from "node:path";

const hostname = process.env.BUNNY_CDN_HOSTNAME?.trim();
if (!hostname) {
  throw new Error("Missing BUNNY_CDN_HOSTNAME. Set it to your Pull Zone hostname, without https://.");
}

const storageZone = process.env.BUNNY_STORAGE_ZONE?.trim();
if (!storageZone) {
  throw new Error("Missing BUNNY_STORAGE_ZONE. Set it to your Bunny Storage Zone name.");
}

const manifestPath = resolve(process.cwd(), ".migration/bunny-assets.json");
const manifest = JSON.parse(await readFile(manifestPath, "utf8"));
const baseUrl = `https://${hostname.replace(/^https?:\/\//, "").replace(/\/+$/, "")}`;

let verified = 0;
let failed = 0;

for (let index = 0; index < manifest.assets.length; index++) {
  const asset = manifest.assets[index];
  const url = `${baseUrl}/${encodeURIComponent(storageZone)}/${asset.storagePath.split("/").map(encodeURIComponent).join("/")}`;

  try {
    const response = await fetch(url, { method: "HEAD", redirect: "follow" });
    const contentLength = Number(response.headers.get("content-length") || 0);
    if (!response.ok || (asset.bytes > 0 && contentLength !== asset.bytes)) {
      failed++;
      console.error(`[FAILED] ${asset.storagePath}: HTTP ${response.status}, expected ${asset.bytes} bytes, received ${contentLength || "unknown"}`);
      continue;
    }
    verified++;
    console.log(`[${index + 1}/${manifest.assets.length}] Verified: ${asset.storagePath}`);
  } catch (error) {
    failed++;
    console.error(`[FAILED] ${asset.storagePath}: ${error instanceof Error ? error.message : String(error)}`);
  }
}

console.log("\n========== CDN VERIFICATION ==========");
console.log("Verified:", verified);
console.log("Failed:", failed);
console.log("Total:", manifest.assets.length);
console.log("======================================");

if (failed > 0) process.exitCode = 1;
