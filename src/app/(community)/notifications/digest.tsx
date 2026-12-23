"use client";
import Link from "next/link";
import { useEffect, useState } from "react";
import { lastActivityVisit } from "@/components/reading-history";
import type { Development } from "@/lib/catch-up";
import s from "../network.module.css";

// Store only the last explicitly dismissed cutoff. No visit log.
export function Digest({ owner, items }: { owner: string; items: Development[] }) {
  const key = "unlink:dismissed:" + owner;
  const [cutoff, set] = useState<number | null>(null);
  useEffect(() => {
    const read = () => {
      try {
        const n = Number(localStorage.getItem(key));
        set(Math.max(lastActivityVisit(), n > 0 && n <= Date.now() + 60000 ? n : 0));
      } catch {
        set(0);
      }
    };
    const frame = requestAnimationFrame(read);
    window.addEventListener("storage", read);
    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener("storage", read);
    };
  }, [key]);
  const visible = items.filter((r) => cutoff !== null && Date.parse(r.at) > cutoff);
  if (!visible.length) return null;
  return (
    <section className={s.digest} aria-label="Since you were here">
      <div>
        <h2>Since you were here</h2>
        <Link href="/notifications">Activity</Link>
        <button
          type="button"
          onClick={() => {
            const stamp = Date.parse(visible[0].at);
            set(stamp);
            try {
              localStorage.setItem(key, String(stamp));
            } catch {}
          }}
        >
          Dismiss
        </button>
      </div>
      {visible.slice(0, 2).map((item) => (
        <Link key={item.id} prefetch={false} href={item.href}>
          {item.text}
        </Link>
      ))}
    </section>
  );
}
