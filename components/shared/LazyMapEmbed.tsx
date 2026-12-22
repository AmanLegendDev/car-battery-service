"use client";

import { useState } from "react";
import { MapPin } from "lucide-react";

interface LazyMapEmbedProps {
  src: string;
  title: string;
  className?: string;
  iframeClassName?: string;
  referrerPolicy?: React.HTMLAttributeReferrerPolicy;
  label?: string;
}

/**
 * Google Maps embeds load ~600 KB of JavaScript. This shows a light
 * placeholder and only loads the real map when the visitor asks for it,
 * which keeps every page that shows a map (including the footer) fast.
 */
export default function LazyMapEmbed({
  src,
  title,
  className = "",
  iframeClassName = "",
  referrerPolicy = "strict-origin-when-cross-origin",
  label = "Show map",
}: LazyMapEmbedProps) {
  const [loaded, setLoaded] = useState(false);

  if (loaded) {
    return (
      <iframe
        src={src}
        title={title}
        className={iframeClassName}
        style={{ border: 0 }}
        allowFullScreen
        loading="lazy"
        referrerPolicy={referrerPolicy}
      />
    );
  }

  return (
    <button
      type="button"
      onClick={() => setLoaded(true)}
      aria-label={`${label}: ${title}`}
      className={[
        "group relative flex w-full items-center justify-center overflow-hidden",
        "bg-[#0B2A40] bg-[radial-gradient(circle_at_30%_30%,rgba(13,110,145,0.35),transparent_55%),linear-gradient(rgba(255,255,255,0.05)_1px,transparent_1px),linear-gradient(90deg,rgba(255,255,255,0.05)_1px,transparent_1px)]",
        "bg-[size:auto,40px_40px,40px_40px]",
        "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#FFD400]",
        className,
      ].join(" ")}
    >
      <span className="flex flex-col items-center gap-3 text-[#F8FAFC]">
        <span className="flex h-14 w-14 items-center justify-center rounded-full bg-[#FFD400] text-[#061A2B] shadow-lg transition-transform duration-300 group-hover:scale-110">
          <MapPin aria-hidden="true" className="h-6 w-6" strokeWidth={2} />
        </span>

        <span className="text-sm font-bold uppercase tracking-[0.12em]">
          {label}
        </span>
      </span>
    </button>
  );
}
