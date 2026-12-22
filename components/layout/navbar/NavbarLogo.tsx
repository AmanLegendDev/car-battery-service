
"use client";

import Image from "next/image";
import Link from "next/link";

import { NAVBAR_BRAND } from "./navbarData";

interface NavbarLogoProps {
  onClick?: () => void;
}

export default function NavbarLogo({
  onClick,
}: NavbarLogoProps) {
  return (
    <Link
      href="/"
      onClick={onClick}
      aria-label={`${NAVBAR_BRAND.name} - Home`}
      className="group flex min-w-0 items-center gap-3 rounded-lg focus:outline-none focus-visible:ring-2 focus-visible:ring-[#FFD400]/50"
    >
      {/* Floating logo */}
      <span
        className="relative z-20 -my-3 flex h-[84px] w-[84px] shrink-0 items-center justify-center overflow-visible [perspective:700px] mcs-logo-float transition-transform duration-300 group-hover:scale-[1.08]"
      >
        {/* Ambient glow */}
        <span
          aria-hidden="true"
          className="pointer-events-none absolute inset-1 rounded-full bg-sky-400/20 blur-xl mcs-logo-glow"
        />

        {/* 3D logo rotation */}
        <span
          className="relative flex h-[78px] w-[78px] items-center justify-center mcs-logo-spin"
          style={{
            transformStyle: "preserve-3d",
            filter:
              "drop-shadow(0 5px 3px rgba(0,0,0,0.5)) drop-shadow(0 0 8px rgba(14,165,233,0.18))",
          }}
        >
         <Image
  src={NAVBAR_BRAND.logoSrc}
  alt=""
  width={78}
  height={78}
  sizes="78px"
  loading="eager"
  className="h-[78px] w-[78px] object-contain"
/>
        </span>
      </span>

      {/* Brand information */}
      <span className="min-w-0 leading-none">
        <span className="block truncate text-[16px] font-black tracking-[-0.035em] text-[#F8FAFC] sm:text-[17px]">
          {NAVBAR_BRAND.name}
        </span>

        <span className="mt-1.5 block truncate text-[9px] font-bold uppercase tracking-[0.19em] text-[#A8BBC8] sm:text-[10px]">
          {NAVBAR_BRAND.tagline}
        </span>
      </span>
    </Link>
  );
}
