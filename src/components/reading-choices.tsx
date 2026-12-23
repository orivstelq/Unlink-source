"use client";
import { useLayoutEffect, useState, type ReactNode } from "react";
import { encountered, mainPostsChanged } from "./encounters";
import { skipRepeats } from "./reading-history";

// The server supplies only visible candidates. Never reorder a live list as the reader scrolls.
export function ReadingChoices({
  items,
  limit,
  interlude,
  heading,
}: {
  heading?: string;
  interlude?: ReactNode;
  items: { id: string; updated?: boolean; node: ReactNode }[];
  limit: number;
}) {
  const [seen, set] = useState<string[]>([]);
  const [excluded, exclude] = useState<string[]>([]);
  useLayoutEffect(() => {
    function refresh() {
      const read =
        document.documentElement.dataset.quiet === "true" ? [] : [...skipRepeats(), ...encountered()];
      const posts = heading
        ? Array.from(
            document.querySelectorAll<HTMLElement>("main article[data-post]"),
            (el) => el.dataset.post!,
          )
        : [];
      queueMicrotask(() => {
        set(read);
        exclude(posts);
      });
    }
    refresh();
    if (!heading) return;
    window.addEventListener(mainPostsChanged, refresh);
    return () => window.removeEventListener(mainPostsChanged, refresh);
  }, [heading]);
  const stale = (x: (typeof items)[number]) => !x.updated && seen.includes(x.id);
  const pool = items.filter((x) => !excluded.includes(x.id));
  const choices = [...pool.filter((x) => !stale(x)), ...pool.filter(stale)]
    .slice(0, limit)
    .map((x) => x.node);
  if (interlude) choices.splice(3, 0, interlude);
  if (heading)
    return choices.length ? (
      <section>
        <h2>{heading}</h2>
        {choices}
      </section>
    ) : null;
  return choices;
}
