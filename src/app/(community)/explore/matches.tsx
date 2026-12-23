"use client";
import { useEffect, useState } from "react";
import Link from "next/link";
import { recentIds } from "@/components/reading-history";
import styles from "../discovery.module.css";
export function Matches({
  rows,
  query,
}: {
  query: string;
  rows: { id: string; root?: string; title: string; where: string; summary: string; url: string }[];
}) {
  const [read, set] = useState<string[]>([]),
    [hide, toggle] = useState(false);
  useEffect(() => {
    const check = () => set(recentIds());
    const id = requestAnimationFrame(check);
    window.addEventListener("storage", check);
    window.addEventListener("unlink:reading-change", check);
    return () => {
      cancelAnimationFrame(id);
      window.removeEventListener("storage", check);
      window.removeEventListener("unlink:reading-change", check);
    };
  }, []);
  const words = new Set(query.toLowerCase().match(/[\p{L}\p{N}_]+/gu) ?? []);
  function highlight(text: string) {
    const parts = text.split(/([\p{L}\p{N}_]+)/gu);
    return parts.map((p, i) => (i % 2 && words.has(p.toLowerCase()) ? <mark key={i}>{p}</mark> : p));
  }
  function clip(text: string) {
    const at = text.toLowerCase().indexOf(query.toLowerCase().split(" ")[0]);
    const i = at > 150 ? Math.max(0, text.lastIndexOf(" ", at - 60)) : 0;
    return (
      (i ? "…" : "") +
      Array.from(text.slice(i)).slice(0, 230).join("") +
      (Array.from(text.slice(i)).length > 230 ? "…" : "")
    );
  }
  const visible = rows.filter((r) => !hide || !read.includes(r.root ?? ""));
  return (
    <>
      {rows.some((r) => read.includes(r.root ?? "")) ? (
        <button className={styles.button} aria-pressed={hide} onClick={() => toggle(!hide)}>
          {hide ? "Include recently read" : "Hide recently read"}
        </button>
      ) : null}
      {!visible.length && <p>You’ve read these results. Include recently read to see them again.</p>}
      <ol className={styles.results} aria-label="Search results">
        {visible.map((r) => (
          <li key={r.id}>
            <p className={styles.metadata}>{r.where}</p>
            <h2>
              {r.where === "Reply" ? (
                <a href={r.url}>{highlight(r.title)}</a>
              ) : (
                <Link href={r.url} prefetch={false}>
                  {highlight(r.title)}
                </Link>
              )}
            </h2>
            <p className={styles.summary}>{highlight(clip(r.summary))}</p>
          </li>
        ))}
      </ol>
    </>
  );
}
