"use client";

import {
  ChevronDown,
  ChevronUp,
  ImagePlus,
  Loader2,
  Trash2,
  UploadCloud,
} from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { compressImageForUpload } from "@/lib/media/compressImage";

export interface CloudinaryGalleryAsset {
  publicId: string;
  secureUrl: string;
  width: number;
  height: number;
  format: string;
  bytes: number;
  resourceType: "image";
  alt: string;
}

interface CloudinaryImageGalleryProps {
  value: CloudinaryGalleryAsset[];
  onChange: (value: CloudinaryGalleryAsset[]) => void;
  folder: string;
  maxImages?: number;
  disabled?: boolean;
}

const MAX_IMAGE_SIZE = 4 * 1024 * 1024;
const ALLOWED_TYPES = ["image/jpeg", "image/png", "image/webp", "image/avif"];

export default function CloudinaryImageGallery({
  value,
  onChange,
  folder,
  maxImages = 12,
  disabled = false,
}: CloudinaryImageGalleryProps) {
  const inputRef = useRef<HTMLInputElement>(null);
  const latestValueRef = useRef<CloudinaryGalleryAsset[]>(value);
  const [isUploading, setIsUploading] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    latestValueRef.current = value;
  }, [value]);

  const canUploadMore = value.length < maxImages;

  async function handleFiles(files: FileList | null) {
    if (!files?.length) return;
    const selected = Array.from(files);
    setError("");

    if (selected.length > maxImages - latestValueRef.current.length) {
      setError(`You can upload only ${maxImages - latestValueRef.current.length} more image(s).`);
      return;
    }
    for (const file of selected) {
      if (!ALLOWED_TYPES.includes(file.type)) {
        setError("Only JPG, PNG, WebP and AVIF images are allowed.");
        return;
      }
      if (file.size > MAX_IMAGE_SIZE) {
        setError(`${file.name} exceeds the 4 MB limit.`);
        return;
      }
    }

    setIsUploading(true);
    try {
      for (const selectedFile of selected) {
        const file = await compressImageForUpload(selectedFile);
        const formData = new FormData();
        formData.append("file", file);
        formData.append("folder", folder);
        const response = await fetch("/api/admin/bunny/upload", {
          method: "POST",
          body: formData,
        });
        const result = await response.json();
        if (!response.ok || !result.success) {
          throw new Error(result.message || `Unable to upload ${file.name}.`);
        }

        let width = 0;
        let height = 0;
        try {
          const bitmap = await createImageBitmap(file);
          width = bitmap.width;
          height = bitmap.height;
          bitmap.close();
        } catch {
          // Image dimensions are optional metadata.
        }

        const asset: CloudinaryGalleryAsset = {
          publicId: result.publicId,
          secureUrl: result.secureUrl,
          width,
          height,
          format: result.format,
          bytes: result.bytes,
          resourceType: "image",
          alt: "",
        };
        const current = latestValueRef.current;
        if (!current.some((image) => image.publicId === asset.publicId)) {
          const next = [...current, asset];
          latestValueRef.current = next;
          onChange(next);
        }
      }
    } catch (uploadError) {
      setError(uploadError instanceof Error ? uploadError.message : "Unable to upload images.");
    } finally {
      setIsUploading(false);
      if (inputRef.current) inputRef.current.value = "";
    }
  }

  function commit(next: CloudinaryGalleryAsset[]) {
    latestValueRef.current = next;
    onChange(next);
  }

  function moveImage(index: number, direction: "up" | "down") {
    const nextIndex = direction === "up" ? index - 1 : index + 1;
    const next = [...latestValueRef.current];
    if (nextIndex < 0 || nextIndex >= next.length) return;
    [next[index], next[nextIndex]] = [next[nextIndex], next[index]];
    commit(next);
  }

  function updateAlt(index: number, alt: string) {
    const next = [...latestValueRef.current];
    if (!next[index]) return;
    next[index] = { ...next[index], alt };
    commit(next);
  }

  return (
    <div className="space-y-4">
      {error && (
        <p role="alert" className="rounded-xl border border-red-200 bg-red-50 p-3 text-xs text-red-700">
          {error}
        </p>
      )}

      {value.length > 0 && (
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {value.map((image, index) => (
            <div key={image.publicId} className="overflow-hidden rounded-2xl border border-slate-200 bg-white">
              <div className="relative aspect-[4/3] overflow-hidden bg-slate-100">
                <img src={image.secureUrl} alt={image.alt || `Gallery image ${index + 1}`} className="h-full w-full object-cover" />
                <div className="absolute left-2 top-2 flex h-7 min-w-7 items-center justify-center rounded-lg bg-[#061A2B]/90 px-2 text-xs font-bold text-white">
                  {index + 1}
                </div>
              </div>
              <div className="space-y-3 p-3">
                <div>
                  <label htmlFor={`gallery-alt-${index}`} className="mb-1.5 block text-[11px] font-semibold text-slate-600">
                    Image Alt Text
                  </label>
                  <input
                    id={`gallery-alt-${index}`}
                    value={image.alt}
                    onChange={(event) => updateAlt(index, event.target.value)}
                    placeholder="Describe this image"
                    maxLength={200}
                    disabled={disabled}
                    className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs text-slate-900 outline-none transition placeholder:text-slate-400 focus:border-[#0D6E91] focus:ring-4 focus:ring-[#0D6E91]/10 disabled:opacity-60"
                  />
                </div>
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-1">
                    <button type="button" disabled={disabled || index === 0} onClick={() => moveImage(index, "up")} aria-label={`Move image ${index + 1} up`} className="flex h-8 w-8 items-center justify-center rounded-lg border border-slate-200 text-slate-500 hover:border-[#0D6E91] hover:text-[#0D6E91] disabled:opacity-30">
                      <ChevronUp className="h-4 w-4" />
                    </button>
                    <button type="button" disabled={disabled || index === value.length - 1} onClick={() => moveImage(index, "down")} aria-label={`Move image ${index + 1} down`} className="flex h-8 w-8 items-center justify-center rounded-lg border border-slate-200 text-slate-500 hover:border-[#0D6E91] hover:text-[#0D6E91] disabled:opacity-30">
                      <ChevronDown className="h-4 w-4" />
                    </button>
                  </div>
                  <button type="button" disabled={disabled} onClick={() => commit(latestValueRef.current.filter((_, itemIndex) => itemIndex !== index))} aria-label={`Remove gallery image ${index + 1}`} className="flex h-8 w-8 items-center justify-center rounded-lg border border-red-100 text-red-500 hover:bg-red-50 disabled:opacity-30">
                    <Trash2 className="h-4 w-4" />
                  </button>
                </div>
              </div>
            </div>
          ))}
        </div>
      )}

      {canUploadMore && (
        <>
          <input
            ref={inputRef}
            type="file"
            accept="image/jpeg,image/png,image/webp,image/avif"
            multiple
            hidden
            disabled={disabled || isUploading}
            onChange={(event) => handleFiles(event.target.files)}
          />
          <button
            type="button"
            disabled={disabled || isUploading}
            onClick={() => inputRef.current?.click()}
            className="flex min-h-32 w-full flex-col items-center justify-center rounded-2xl border-2 border-dashed border-slate-200 bg-slate-50/70 px-5 py-7 text-center transition hover:border-[#0D6E91] hover:bg-[#0D6E91]/5 disabled:opacity-60"
          >
            {isUploading ? (
              <>
                <Loader2 className="h-7 w-7 animate-spin text-[#0D6E91]" />
                <span className="mt-2 text-sm font-bold text-slate-800">Uploading to Bunny...</span>
                <span className="mt-1 text-xs text-slate-500">Please wait while your images upload</span>
              </>
            ) : (
              <>
                <span className="flex h-11 w-11 items-center justify-center rounded-xl bg-white shadow-sm">
                  <UploadCloud className="h-5 w-5 text-[#0D6E91]" />
                </span>
                <span className="mt-2 flex items-center gap-2 text-sm font-bold text-slate-800">
                  <ImagePlus className="h-4 w-4 text-[#0D6E91]" /> Add Gallery Images
                </span>
                <span className="mt-1 text-xs text-slate-500">{value.length} / {maxImages} images · Max 4 MB each</span>
              </>
            )}
          </button>
        </>
      )}

      {!canUploadMore && (
        <div className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-xs font-medium text-amber-800">
          Maximum of {maxImages} gallery images reached.
        </div>
      )}
    </div>
  );
}
