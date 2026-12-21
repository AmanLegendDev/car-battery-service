/* ============================================================
   CLIENT-SIDE IMAGE COMPRESSION
   Next.js image optimisation is disabled for this site, so
   images are resized and re-encoded in the browser before
   upload. This keeps CDN images small and pages fast.
============================================================ */

const DEFAULT_MAX_WIDTH = 1600;
const DEFAULT_QUALITY = 0.82;
const SKIP_BELOW_BYTES = 250 * 1024;

interface CompressOptions {
  maxWidth?: number;
  quality?: number;
}

/**
 * Returns a resized WebP copy of the image when that makes it smaller.
 * Falls back to the original file if the browser cannot decode or encode it,
 * or if the original is already small enough.
 */
export async function compressImageForUpload(
  file: File,
  options: CompressOptions = {},
): Promise<File> {
  const maxWidth = options.maxWidth ?? DEFAULT_MAX_WIDTH;
  const quality = options.quality ?? DEFAULT_QUALITY;

  if (typeof window === "undefined" || !file.type.startsWith("image/")) {
    return file;
  }

  // Animated or vector formats are left alone.
  if (file.type === "image/gif" || file.type === "image/svg+xml") {
    return file;
  }

  let bitmap: ImageBitmap | null = null;

  try {
    bitmap = await createImageBitmap(file);

    if (bitmap.width <= maxWidth && file.size <= SKIP_BELOW_BYTES) {
      return file;
    }

    const scale = Math.min(1, maxWidth / bitmap.width);
    const width = Math.round(bitmap.width * scale);
    const height = Math.round(bitmap.height * scale);

    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;

    const context = canvas.getContext("2d");

    if (!context) return file;

    context.imageSmoothingQuality = "high";
    context.drawImage(bitmap, 0, 0, width, height);

    const blob = await new Promise<Blob | null>((resolve) =>
      canvas.toBlob(resolve, "image/webp", quality),
    );

    if (!blob || blob.type !== "image/webp" || blob.size >= file.size) {
      return file;
    }

    const baseName = file.name.replace(/\.[^.]+$/, "") || "image";

    return new File([blob], `${baseName}.webp`, {
      type: "image/webp",
      lastModified: Date.now(),
    });
  } catch {
    return file;
  } finally {
    bitmap?.close();
  }
}
