"use client";

import { usePathname } from "next/navigation";
import type { ReactNode } from "react";

/**
 * Hides its children on routes that start with any of the given prefixes.
 * Used to keep the floating call button off the booking flow, where it
 * covers form controls on small screens (the booking page has its own call link).
 */
export default function HideOnRoutes({
  prefixes,
  children,
}: {
  prefixes: string[];
  children: ReactNode;
}) {
  const pathname = usePathname() || "";
  if (prefixes.some((prefix) => pathname.startsWith(prefix))) return null;
  return <>{children}</>;
}
