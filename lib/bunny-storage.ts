import "server-only";

const MAX_UPLOAD_BYTES = 4 * 1024 * 1024;

const IMAGE_EXTENSIONS: Record<string, string> = {
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
  "image/avif": "avif",
};

const VIDEO_EXTENSIONS: Record<string, string> = {
  "video/mp4": "mp4",
  "video/quicktime": "mov",
  "video/webm": "webm",
};

type UploadArea = "admin" | "booking";
type UploadKind = "image" | "video";

export interface BunnyUploadResult {
  publicId: string;
  secureUrl: string;
  bytes: number;
  format: string;
  resourceType: UploadKind;
}

function getBunnyConfig() {
  const zone = process.env.BUNNY_STORAGE_ZONE?.trim();
  const password = process.env.BUNNY_STORAGE_PASSWORD?.trim();
  const endpoint = process.env.BUNNY_STORAGE_ENDPOINT?.trim().replace(/\/+$/, "");
  const cdnHost = process.env.BUNNY_CDN_HOSTNAME?.trim()
    .replace(/^https?:\/\//i, "")
    .replace(/\/+$/, "");

  if (!zone || !password || !endpoint || !cdnHost) {
    throw new Error(
      "Bunny Storage is not configured. Set BUNNY_STORAGE_ZONE, BUNNY_STORAGE_PASSWORD, BUNNY_STORAGE_ENDPOINT and BUNNY_CDN_HOSTNAME."
    );
  }

  if (!/^https:\/\//i.test(endpoint)) {
    throw new Error("BUNNY_STORAGE_ENDPOINT must use HTTPS.");
  }

  return { zone, password, endpoint, cdnHost };
}

function normaliseAdminFolder(folder: string) {
  let value = folder.trim().replace(/\\/g, "/").toLowerCase();

  value = value.replace(/^car-battery-service\//, "");
  value = value.replace(/^admin\//, "");

  const segments = value.split("/");
  if (
    !value ||
    segments.some((segment) => !segment || segment === "." || segment === "..") ||
    !/^[a-z0-9_-]+(?:\/[a-z0-9_-]+)*$/.test(value)
  ) {
    throw new Error("Invalid admin upload folder.");
  }

  return segments.join("/");
}

export async function uploadToBunnyStorage(
  file: File,
  area: UploadArea,
  folder?: string
): Promise<BunnyUploadResult> {
  if (!(file instanceof File) || file.size === 0) {
    throw new Error("Please select a valid file.");
  }

  if (file.size > MAX_UPLOAD_BYTES) {
    throw new Error("Each file must be 4 MB or smaller.");
  }

  const extensionMap =
    area === "booking" && file.type.startsWith("video/")
      ? VIDEO_EXTENSIONS
      : IMAGE_EXTENSIONS;

  const extension = extensionMap[file.type];
  if (!extension) {
    throw new Error(
      area === "booking"
        ? "Allowed formats: JPG, PNG, WebP, AVIF, MP4, MOV and WEBM."
        : "Allowed image formats: JPG, PNG, WebP and AVIF."
    );
  }

  const resourceType: UploadKind =
    extensionMap === VIDEO_EXTENSIONS ? "video" : "image";

  if (area === "admin" && resourceType !== "image") {
    throw new Error("Admin uploads only support images.");
  }

  const { zone, password, endpoint, cdnHost } = getBunnyConfig();
  const subfolder =
    area === "admin"
      ? `admin/${normaliseAdminFolder(folder ?? "")}`
      : "booking";

  const objectPath =
    `car-battery-service/${subfolder}/${crypto.randomUUID()}.${extension}`;
  const encodedPath = objectPath
    .split("/")
    .map((segment) => encodeURIComponent(segment))
    .join("/");

  const response = await fetch(
    `${endpoint}/${encodeURIComponent(zone)}/${encodedPath}`,
    {
      method: "PUT",
      headers: {
        AccessKey: password,
        "Content-Type": file.type,
      },
      body: await file.arrayBuffer(),
      cache: "no-store",
    }
  );

  if (!response.ok) {
    const detail = (await response.text().catch(() => "")).slice(0, 300);
    console.error("Bunny Storage upload failed:", response.status, detail);
    throw new Error("Bunny Storage could not save this file. Please try again.");
  }

  return {
    publicId: objectPath,
    secureUrl: `https://${cdnHost}/${zone}/${objectPath}`,
    bytes: file.size,
    format: extension,
    resourceType,
  };
}
