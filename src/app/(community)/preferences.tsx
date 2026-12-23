"use client";
import { useState, useEffect } from "react";
import { change } from "./member-controls";
import s from "./network.module.css";
export function Preferences({ owner }: { owner?: string }) {
  const [quiet, set] = useState(false);
  useEffect(() => {
    try {
      const on = localStorage.getItem("unlink:quiet") === "true";
      document.documentElement.dataset.quiet = String(on);
      requestAnimationFrame(() => set(on));
      if (owner) void change(owner, "visit", {}).catch(() => {});
    } catch {}
  }, [owner]);
  return (
    <button
      className={s.action}
      aria-pressed={quiet}
      onClick={() => {
        const value = String(!quiet);
        set(!quiet);
        document.documentElement.dataset.quiet = value;
        try {
          localStorage.setItem("unlink:quiet", value);
        } catch {}
      }}
    >
      Quiet mode
    </button>
  );
}
