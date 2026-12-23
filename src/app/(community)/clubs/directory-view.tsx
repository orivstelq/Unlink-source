"use client";
import { useState, useSyncExternalStore, type ReactNode } from "react";
import s from "../network.module.css";
const preference = () => {
  try {
    const value = localStorage.getItem("unlink:club-view");
    if (value === "compact" || value === "detailed") return value === "compact";
  } catch {}
  return matchMedia("(max-width: 760px)").matches;
};
function watch(update: () => void) {
  const media = matchMedia("(max-width: 760px)");
  media.addEventListener("change", update);
  window.addEventListener("storage", update);
  return () => {
    media.removeEventListener("change", update);
    window.removeEventListener("storage", update);
  };
}
export function DirectoryView({ children }: { children: ReactNode }) {
  const [selected, set] = useState<boolean>();
  const saved = useSyncExternalStore(watch, preference, () => undefined);
  const compact = selected ?? saved;
  return (
    <section
      aria-label="Club directory"
      className={compact ? s.compactDirectory : compact === undefined ? s.autoDirectory : undefined}
    >
      <div className={s.row} role="group" aria-label="Directory view">
        {["Detailed", "Compact"].map((text, i) => (
          <button
            key={text}
            className={s.action}
            aria-pressed={compact === !!i}
            onClick={() => {
              set(!!i);
              try {
                localStorage.setItem("unlink:club-view", text.toLowerCase());
              } catch {}
            }}
          >
            {text}
          </button>
        ))}
      </div>
      {children}
    </section>
  );
}
