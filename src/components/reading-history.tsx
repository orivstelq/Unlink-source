"use client";
import Link from "next/link";
import { useEffect, useState } from "react";
import { LocalTime } from "./local-time";
import s from "./reading-history.module.css";
import {readingKey,scopeChanged,storyPositionKey} from "./reading-scope";

// Explicit member opt-in on this device. Public profile namespace, public IDs and offsets only.
// Legacy shared browser history remains untouched and is never assigned to a member.
type Visit = { id: string; top: number; at: number };
const change = "unlink:reading-change";
function get(): Visit[] | null {
  try {
    const storage=readingKey();if(!storage)return null;
    const rows = JSON.parse(localStorage.getItem(storage) ?? "null");
    if (Array.isArray(rows))
      return rows
        .slice(0, 6)
        .filter(
          (r) =>
            r &&
            typeof r.id === "string" &&
            /^[0-9a-f-]{36}$/.test(r.id) &&
            Number.isSafeInteger(r.top) &&
            Number.isSafeInteger(r.at) &&
            r.at > Date.now() - 30 * 86400000 &&
            r.at <= Date.now(),
        );
  } catch {}
  return null;
}
function save(rows: Visit[] | null) {
  const storage=readingKey();if(!storage)throw Error();
  if (!rows?.length) {
    previousDiscussion = "";
    localStorage.removeItem(storage + ":latest");
    localStorage.removeItem(storage + ":activity");
    sessionStorage.removeItem(storyPositionKey());
    sessionStorage.removeItem(storyPositionKey()+":recent");
  }
  if (rows) localStorage.setItem(storage, JSON.stringify(rows));
  else localStorage.removeItem(storage);
  window.dispatchEvent(new Event(change));
}
export function ReadingHistory({ controls = false }: { controls?: boolean }) {
  const [items, set] = useState<Visit[] | null>(null),
    [error, report] = useState("");
  useEffect(() => {
    const read = () => set(get());
    const frame = requestAnimationFrame(read);
    window.addEventListener("storage", read);
    window.addEventListener(change, read);
    window.addEventListener(scopeChanged,read);
    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener("storage", read);
      window.removeEventListener(change, read);
      window.removeEventListener(scopeChanged,read);
    };
  }, []);
  function update(rows: Visit[] | null) {
    try {
      save(rows);
      report("");
    } catch {
      report("Browser storage is unavailable.");
    }
  }
  if (!controls && !items?.length) return null;
  return (
    <div className={s.memory}>
      {controls && (
        <>
          <p>
            Remember six public discussions, your place and your last Activity visit for 30 days in this
            browser for your account. The history is stored on this device.
          </p>
          <button type="button" onClick={() => update(items ? null : [])}>
            {items ? "Turn off and clear" : "Remember discussions"}
          </button>
        </>
      )}
      {items && items.length > 0 && (
        <>
          <Link href={"/posts/" + items[0].id + "#resume"} prefetch={false}>
            Continue reading <LocalTime short value={new Date(items[0].at).toISOString()} />
          </Link>
          <details>
            <summary>Recently viewed</summary>
            {items.map((item) => (
              <Link key={item.id} href={"/posts/" + item.id + "#resume"} prefetch={false}>
                Discussion · <LocalTime value={new Date(item.at).toISOString()} />
              </Link>
            ))}
            <button type="button" onClick={() => update([])}>
              Clear reading history
            </button>
          </details>
        </>
      )}
      {error && <span role="alert">{error}</span>}
    </div>
  );
}
// Keep only the last public discussion in memory for same-document navigation.
let previousDiscussion = "";
let previousScope: string|null=null;
export function RememberDiscussion({ id }: { id: string }) {
  useEffect(() => {
    previousDiscussion = id;
    const storage=readingKey();previousScope=storage;
    const items = get();
    if (!items) return;
    let top = location.hash === "#resume" ? (items.find((x) => x.id === id)?.top ?? 0) : 0;
    const remember = () => {
      if(storage!==readingKey())return;
      const current = get();
      if (!current) return;
      try {
        save([{ id, top, at: Date.now() }, ...current.filter((x) => x.id !== id)].slice(0, 6));
      } catch {}
    };
    const frame = requestAnimationFrame(() => {
      if (top) window.scrollTo({ top, behavior: "instant" });
      remember();
    });
    let changed = false;
    const record = () => {
      top = Math.round(window.scrollY);
      changed = true;
    };
    const flush = () => {
      if (changed) {
        changed = false;
        remember();
      }
    };
    window.addEventListener("scroll", record, { passive: true });
    window.addEventListener("pagehide", flush);
    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener("scroll", record);
      window.removeEventListener("pagehide", flush);
      flush();
    };
  }, [id]);
  return null;
}
export function SinceVisit({ posts }: { posts: string[] }) {
  const [count, show] = useState(0);
  useEffect(() => {
    const storage=readingKey();if(!storage||!posts[0]||!get())return;
    try {
      const key = storage + ":latest";
      const last = localStorage.getItem(key);
      const n = last ? posts.indexOf(last) : -1;
      const f = requestAnimationFrame(() => {
        if(storage!==readingKey())return;
        show(Math.max(0, n));
        localStorage.setItem(key, posts[0]);
      });
      return () => cancelAnimationFrame(f);
    } catch {}
  }, [posts]);
  return count > 0 ? (
    <p className={s.summary}>
      {count} new {count === 1 ? "discussion" : "discussions"} since your last visit
    </p>
  ) : null;
}

export function ResumeStory() {
  const [url, set] = useState("");
  useEffect(() => {
    const clear = () => set("");
    window.addEventListener(change, clear);
    window.addEventListener(scopeChanged,clear);
    let frame = 0;
    try {
      const saved = JSON.parse(sessionStorage.getItem(storyPositionKey()) ?? "null");
      if (typeof saved?.url === "string" && /^\/stories(?:\?[a-zA-Z0-9%=&_.-]{1,1024})?$/.test(saved.url))
        frame = requestAnimationFrame(() => set(saved.url));
    } catch {}
    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener(change, clear);
      window.removeEventListener(scopeChanged,clear);
    };
  }, []);
  return url ? <Link href={url}>Resume Stories</Link> : null;
}
export function QueueState({ id, updated, finished }: { id: string; updated: string; finished: boolean }) {
  const [visit, set] = useState<Visit | undefined>();
  useEffect(() => {
    const read = () => set(get()?.find((row) => row.id === id));
    const frame = requestAnimationFrame(read);
    window.addEventListener(change, read);
    window.addEventListener(scopeChanged,read);
    window.addEventListener("storage", read);
    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener(change, read);
      window.removeEventListener(scopeChanged,read);
      window.removeEventListener("storage", read);
    };
  }, [id]);
  const changed = visit && Date.parse(updated) > visit.at;
  return (
    <small>
      {changed
        ? "Updated since last read"
        : finished
          ? "Finished"
          : visit
            ? "In progress"
            : "Saved for later"}
      {visit && !finished && visit.top > 0 && (
        <>
          {" "}
          · <Link href={"/posts/" + id + "#resume"}>Continue reading</Link>
        </>
      )}
    </small>
  );
}
export function skipRepeats() {
  return [previousScope===readingKey()?previousDiscussion:"", ...recentIds()].filter(Boolean);
}
export function recentIds() {
  return get()?.map((r) => r.id) ?? [];
}

export function lastActivityVisit() {
  try {
    const n = Number(localStorage.getItem((readingKey()??"unlink:history-unavailable") + ":activity"));
    return get() && n <= Date.now() && n > Date.now() - 30 * 86400000 ? n : 0;
  } catch {
    return 0;
  }
}
export function ReturnLinks({ items }: { items: { href: string; text: string; at: string }[] }) {
  const [since, update] = useState<number | null>(null);
  useEffect(() => {
    const storage=readingKey();if(!storage)return;
    const key = storage + ":activity";
    const clear = () => {
      if (!get()?.length) update(null);
    };
    window.addEventListener(change, clear);
    window.addEventListener(scopeChanged,clear);
    window.addEventListener("storage", clear);
    let frame = 0;
    try {
      if (get()) {
        const now = Date.now(),
          prior = Number(localStorage.getItem(key));
        frame = requestAnimationFrame(() => {
          if(storage!==readingKey())return;
          if (prior > now - 30 * 86400000 && prior <= now) update(prior);
          try {
            if (get()) localStorage.setItem(key, String(now));
          } catch {}
        });
      }
    } catch {}
    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener(change, clear);
      window.removeEventListener(scopeChanged,clear);
      window.removeEventListener("storage", clear);
    };
  }, []);
  const fresh = items.filter((x) => since && Date.parse(x.at) > since);
  return fresh.length ? (
    <section>
      <h2>Since your last visit to Activity</h2>
      {fresh.map((r) => (
        <p key={r.href}>
          {r.href.includes("#reply-")?<a href={r.href}>{r.text}</a>:<Link href={r.href}>{r.text}</Link>}
        </p>
      ))}
    </section>
  ) : null;
}
export function lastDiscussionVisit(id:string){return get()?.find(r=>r.id===id)?.at??0}
