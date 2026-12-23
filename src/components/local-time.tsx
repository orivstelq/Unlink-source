"use client";
import { useSyncExternalStore } from "react";

import { readingDates } from "@/lib/reading-dates";
const dates = readingDates();
const subscribe = () => () => {};
const time = () => Math.floor(Date.now() / 60000);
const server = () => 0;

export function LocalTime({
  value,
  short = false,
  dateOnly = false,
}: {
  value: string;
  short?: boolean;
  dateOnly?: boolean;
}) {
  const now = useSyncExternalStore(subscribe, time, server),
    d = new Date(value);
  const exact = now ? dates.exact.format(d) : d.toISOString();
  const minutes = now - Math.floor(d.getTime() / 60000);
  const today = new Date(now * 60000),
    yesterday = new Date(today);
  yesterday.setDate(today.getDate() - 1);
  const stamp =
    minutes >= 0 && minutes < 1
      ? "Just now"
      : minutes >= 1 && minutes < 60
        ? minutes + "m"
        : minutes >= 60 && minutes < 1440
          ? Math.floor(minutes / 60) + "h"
          : d.toDateString() === yesterday.toDateString()
            ? "Yesterday"
            : (d.getFullYear() === today.getFullYear() ? dates.short : dates.full).format(d);
  return (
    <time dateTime={d.toISOString()} title={exact}>
      <span className="visually-hidden">{exact}</span>
      <span aria-hidden="true">
        {!now ? (
          <span style={{ visibility: "hidden" }}>
            {short ? "00 00" : dateOnly ? "00 00 0000" : "00 00 0000 00:00"}
          </span>
        ) : dateOnly ? (
          dates.full.format(d)
        ) : short ? (
          stamp
        ) : (
          exact
        )}
      </span>
    </time>
  );
}
