"use client";

import { useEffect, useState } from "react";

const OPEN_MINUTES = 7 * 60; // 7:00 AM
const CLOSE_MINUTES = 21 * 60; // 9:00 PM
const HOURS_LABEL = "7 Days · 7 AM – 9 PM";

function isOpenInMelbourne(now: Date) {
  const parts = new Intl.DateTimeFormat("en-AU", {
    timeZone: "Australia/Melbourne",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).formatToParts(now);

  const hour = Number(parts.find((p) => p.type === "hour")?.value);
  const minute = Number(parts.find((p) => p.type === "minute")?.value);
  const current = hour * 60 + minute;

  return current >= OPEN_MINUTES && current < CLOSE_MINUTES;
}

/**
 * Shows "Open Now" during business hours (Melbourne time).
 * Computed in the browser so cached pages never show a stale status;
 * the server render shows the neutral hours label.
 */
export default function BusinessStatusLabel({ className }: { className?: string }) {
  const [open, setOpen] = useState<boolean | null>(null);

  useEffect(() => {
    const update = () => setOpen(isOpenInMelbourne(new Date()));
    update();
    const timer = window.setInterval(update, 60_000);
    return () => window.clearInterval(timer);
  }, []);

  return <span className={className}>{open ? "Open Now" : HOURS_LABEL}</span>;
}
