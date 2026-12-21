"use client";

import { ImagePlus, Loader2, Trash2, UploadCloud } from "lucide-react";
import { useRef, useState } from "react";
import { compressImageForUpload } from "@/lib/media/compressImage";

export interface CloudinaryImageAsset {
  publicId: string;
  secureUrl: string;
  width: number;
  height: number;
  format: string;
  bytes: number;
  resourceType: "image";
  alt: string;
}

interface CloudinaryImageUploadProps {
  value: CloudinaryImageAsset | null;
  onChange: (value: CloudinaryImageAsset | null) => void;
  folder: string;
  label?: string;
  description?: string;
  disabled?: boolean;
}

const MAX_IMAGE_SIZE = 4 * 1024 * 1024;
const ALLOWED_TYPES = ["image/jpeg", "image/png", "image/webp", "image/avif"];

export default function CloudinaryImageUpload({
  value,
  onChange,
  folder,
  label = "Image",
  description = "Upload an image.",
  disabled = false,
}: CloudinaryImageUploadProps) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [isUploading, setIsUploading] = useState(false);
  const [error, setError] = useState("");

  async function handleFile(selectedFile?: File) {
    if (!selectedFile) return;
    setError("");

    if (!ALLOWED_TYPES.includes(selectedFile.type)) {
      setError("Only JPG, PNG, WebP and AVIF images are allowed.");
      return;
    }

    const file = await compressImageForUpload(selectedFile);

    if (file.size > MAX_IMAGE_SIZE) {
      setError("Image size must not exceed 4 MB.");
      return;
    }

    setIsUploading(true);
    try {
      const formData = new FormData();
      formData.append("file", file);
      formData.append("folder", folder);

      const response = await fetch("/api/admin/bunny/upload", {
        method: "POST",
        body: formData,
      });
      const result = await response.json();

      if (!response.ok || !result.success) {
        throw new Error(result.message || "Image upload failed.");
      }

      let width = 0;
      let height = 0;
      try {
        const bitmap = await createImageBitmap(file);
        width = bitmap.width;
        height = bitmap.height;
        bitmap.close();
      } catch {
        // Dimensions are optional metadata; the uploaded CDN URL is authoritative.
      }

      onChange({
        publicId: result.publicId,
        secureUrl: result.secureUrl,
        width,
        height,
        format: result.format,
        bytes: result.bytes,
        resourceType: "image",
        alt: "",
      });
    } catch (uploadError) {
      setError(
        uploadError instanceof Error ? uploadError.message : "Unable to upload image."
      );
    } finally {
      setIsUploading(false);
      if (inputRef.current) inputRef.current.value = "";
    }
  }

  return (
    <div>
      <div className="mb-3">
        <div className="flex items-center gap-2">
          <ImagePlus className="h-4 w-4 text-[#0D6E91]" />
          <h3 className="text-sm font-bold text-slate-900">{label}</h3>
        </div>
        <p className="mt-1 text-xs leading-5 text-slate-500">{description}</p>
      </div>

      {error && (
        <p role="alert" className="mb-3 rounded-xl border border-red-200 bg-red-50 p-3 text-xs text-red-700">
          {error}
        </p>
      )}

      {value ? (
        <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white">
          <div className="relative aspect-video overflow-hidden bg-slate-100">
            <img src={value.secureUrl} alt={value.alt || label} className="h-full w-full object-cover" />
          </div>
          <div className="flex flex-col gap-3 p-3 sm:flex-row sm:items-center sm:justify-between">
            <div className="min-w-0">
              <p className="truncate text-xs font-semibold text-slate-800">{value.publicId}</p>
              <p className="mt-1 text-[11px] text-slate-400">
                {value.width} × {value.height} · {value.format.toUpperCase()} · {(value.bytes / 1024 / 1024).toFixed(2)} MB
              </p>
            </div>
            <button
              type="button"
              disabled={disabled || isUploading}
              onClick={() => onChange(null)}
              className="inline-flex w-full shrink-0 items-center justify-center gap-2 rounded-xl border border-red-100 px-3 py-2.5 text-xs font-bold text-red-600 transition hover:bg-red-50 disabled:cursor-not-allowed disabled:opacity-50 sm:w-auto"
            >
              <Trash2 className="h-4 w-4" /> Remove
            </button>
          </div>
        </div>
      ) : (
        <>
          <input
            ref={inputRef}
            type="file"
            accept="image/jpeg,image/png,image/webp,image/avif"
            hidden
            disabled={disabled || isUploading}
            onChange={(event) => handleFile(event.target.files?.[0])}
          />
          <button
            type="button"
            disabled={disabled || isUploading}
            onClick={() => inputRef.current?.click()}
            className="flex min-h-40 w-full flex-col items-center justify-center rounded-2xl border-2 border-dashed border-slate-200 bg-slate-50/70 px-5 py-8 text-center transition hover:border-[#0D6E91] hover:bg-[#0D6E91]/5 disabled:cursor-not-allowed disabled:opacity-60"
          >
            {isUploading ? (
              <>
                <Loader2 className="h-8 w-8 animate-spin text-[#0D6E91]" />
                <span className="mt-3 text-sm font-bold text-slate-800">Uploading to Bunny...</span>
                <span className="mt-1 text-xs text-slate-500">Please wait</span>
              </>
            ) : (
              <>
                <span className="flex h-12 w-12 items-center justify-center rounded-xl bg-white shadow-sm">
                  <UploadCloud className="h-6 w-6 text-[#0D6E91]" />
                </span>
                <span className="mt-3 text-sm font-bold text-slate-800">Upload Image</span>
                <span className="mt-1 text-xs text-slate-500">JPG, PNG, WebP or AVIF · Max 4 MB</span>
              </>
            )}
          </button>
        </>
      )}
    </div>
  );
}
