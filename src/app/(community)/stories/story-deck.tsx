"use client";

import { Children, useEffect, useEffectEvent, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import styles from "../engagement.module.css";

import Link from "next/link";
import { replyInput } from "@/lib/social-policy";
import { storyPositionKey } from "@/components/reading-scope";
import { useInteractive } from "@/components/use-interactive";
import type { Reply } from "@/types/social";
import { ArrowUp, ArrowDown, MessageCircle, X } from "lucide-react";
import { useRouter } from "next/navigation";
import { STORY_CATEGORIES } from "@/lib/engagement-policy";
export function StoryCategory({ current }: { current: string }) {
  const router = useRouter();
  return (
    <select
      aria-label="Story category"
      value={current}
      onChange={(e) => router.push(e.target.value ? "/stories?category=" + e.target.value : "/stories")}
    >
      <option value="">All stories</option>
      {Object.entries(STORY_CATEGORIES).map(([key, label]) => (
        <option key={key} value={key}>
          {label}
        </option>
      ))}
    </select>
  );
}
export function StoryDeck({ children, category, owner }: { children: ReactNode; category: string | null; owner?:string }) {
  const stories = Children.toArray(children);
  const viewport = useRef<HTMLDivElement>(null);
  const [current, setCurrent] = useState(0);

  useLayoutEffect(() => {
    const region = viewport.current;
    if (!region) return;
    const key = storyPositionKey(owner??null);
    const url=location.pathname+location.search;
    const positionsKey = key + ":recent";
    const slides = Array.from(region.children) as HTMLElement[];
    const id = (slide?: HTMLElement) => slide?.querySelector("article")?.dataset.story;
    // During Back, location can already point to a different batch.
    const batch = id(slides[0]);
    try {
      const recent = JSON.parse(sessionStorage.getItem(positionsKey) ?? "[]");
      const saved =
        (Array.isArray(recent) ? recent.find((x) => x?.category === category && x?.batch === batch) : null) ??
        JSON.parse(sessionStorage.getItem(key) ?? "null");
      const slide = saved?.category === category ? slides.find((node) => id(node) === saved?.id) : null;
      region.scrollTop = 0;
      if (slide && Number.isFinite(saved.offset))
        region.scrollTop =
          slide.offsetTop + Math.max(0, Math.min(saved.offset, slide.offsetHeight - region.clientHeight));
    } catch {
      /* Storage is optional. */
    }
    let position = "",
      rememberedIndex = -1;
    const remember = () => {
      try {
        if (position) {
          sessionStorage.setItem(key, position);
          const old = JSON.parse(sessionStorage.getItem(positionsKey) ?? "[]");
          const rest = Array.isArray(old)
            ? old.filter((x) => x?.category !== category || x?.batch !== batch).slice(0, 7)
            : [];
          sessionStorage.setItem(positionsKey, JSON.stringify([JSON.parse(position), ...rest]));
        }
      } catch {
        /* Session only. */
      }
    };
    const update = () => {
      // The router can hide the entire deck before detaching it. A zero-height
      // slide cannot establish which story was on screen when the reader left.
      if (!region.clientHeight || !region.isConnected || !slides.length || !slides[0].offsetHeight) return;
      const visible = slides.findIndex(
        (slide) => slide.offsetTop + slide.offsetHeight > region.scrollTop + region.clientHeight / 2,
      );
      const index = visible < 0 ? slides.length - 1 : visible;
      position = JSON.stringify({
        category,
        batch,
        url,
        id: id(slides[index]),
        offset: region.scrollTop - slides[index].offsetTop,
      });
      if (index !== rememberedIndex) {
        rememberedIndex = index;
        remember();
      }
      setCurrent(index);
    };
    region.addEventListener("scrollend", remember);
    region.addEventListener("scroll", update, { passive: true });
    const resize = new ResizeObserver(update);
    resize.observe(region);
    update();
    window.addEventListener("pagehide", remember);
    return () => {
      remember();
      window.removeEventListener("pagehide", remember);
      region.removeEventListener("scrollend", remember);
      region.removeEventListener("scroll", update);
      resize.disconnect();
    };
  }, [category,owner]);

  const navigateByKey = useEffectEvent((event: KeyboardEvent) => {
    const region = viewport.current;
    const target = event.target;
    if (!region || !(target instanceof HTMLElement) || event.defaultPrevented ||
      event.altKey || event.ctrlKey || event.metaKey || event.shiftKey ||
      (target !== document.body && target !== region.closest("main") && !region.contains(target)) ||
      target.closest("a,button,input,textarea,select,summary,dialog,[contenteditable]") ||
      document.querySelector("dialog:modal") || window.getSelection()?.type === "Range") return;
    const step = event.key === "ArrowDown" ? 1 : event.key === "ArrowUp" ? -1 : 0;
    if (!step) return;
    const slide=region.children.item(current) as HTMLElement | null;
    if (!slide) return;
    const inside = step > 0
      ? region.scrollTop + region.clientHeight < slide.offsetTop + slide.offsetHeight - 2
      : region.scrollTop > slide.offsetTop + 2;
    if (inside && region.contains(target)) return;
    if (inside) {
      event.preventDefault();
      region.focus({preventScroll:true});
      region.scrollBy(0,step*48);
    } else if(current+step>=0 && current+step<stories.length){
      event.preventDefault();
      go(current+step);
    }
  });
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => navigateByKey(event);
    document.addEventListener("keydown",onKey);
    return () => document.removeEventListener("keydown",onKey);
  }, []);

  function go(index: number) {
    const region = viewport.current;
    const slide = region?.children.item(index);
    if (!region || !(slide instanceof HTMLElement)) return;
    region.scrollTo({ top: slide.offsetTop, behavior: "instant" });
    region.dispatchEvent(new Event("scroll"));
    const heading = slide.querySelector("h2") ?? slide;
    heading.focus({ preventScroll: true });
    setCurrent(index);
  }

  return (
    <section aria-label="Story reader">
      <div className={styles.deckTools}>
        <button
          type="button"
          className={styles.button}
          disabled={current === 0}
          onClick={() => go(current - 1)}
          aria-label="Previous"
        >
          <ArrowUp size={18} aria-hidden="true" />
        </button>
        <progress max={stories.length} value={current + 1} aria-label="Story position" />
        <span aria-live="polite" className={styles.label}>
          {current + 1} of {stories.length}
        </span>
        <button
          type="button"
          className={styles.button}
          disabled={current >= stories.length - 1}
          onClick={() => go(current + 1)}
          aria-label="Next"
        >
          <ArrowDown size={18} aria-hidden="true" />
        </button>
      </div>
      <div
        ref={viewport}
        className={styles.viewport}
        aria-label="Stories"
        role="region"
        tabIndex={0}
        aria-keyshortcuts="ArrowUp ArrowDown"
      >
        {stories.map((story, index) => (
          <div className={styles.slide} tabIndex={-1} key={index}>
            {story}
          </div>
        ))}
      </div>
    </section>
  );
}

export function CloseStories() {
  const router = useRouter();
  useEffect(() => {
    const leave = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !document.querySelector("dialog[open]") && !e.defaultPrevented)
        router.push("/feed");
    };
    window.addEventListener("keydown", leave);
    return () => window.removeEventListener("keydown", leave);
  }, [router]);
  return (
    <Link className={styles.button} aria-label="Close Stories" href="/feed">
      <X size={17} aria-hidden />
    </Link>
  );
}
export function StoryReplies({
  id,
  owner,
  initialCount,
}: {
  id: string;
  owner?: string;
  initialCount: number;
}) {
  const interactive=useInteractive();
  const [count, update] = useState(initialCount);
  const [draft, write] = useState(""),
    [message, say] = useState(""),
    [pending, set] = useState(false);
  const retry = useRef({ body: "", key: "" }),
    busy = useRef(false),
    sequence = useRef(0);
  async function reply(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!owner || busy.current) return;
    busy.current = true;
    set(true);
    say("");
    try {
      const { body } = replyInput({ body: draft });
      if (body !== retry.current.body) retry.current = { body, key: crypto.randomUUID() };
      const res = await fetch("/api/posts/" + id + "/replies", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "Idempotency-Key": retry.current.key,
          "X-Unlinked-Profile": owner,
        },
        body: JSON.stringify({ body }),
        signal: AbortSignal.timeout(20000),
      });
      if (!res.ok) throw Error((await res.json()).message || "Reply failed. Try again.");
      retry.current = { body: "", key: "" };
      write("");
      say("Reply published.");
      if (dialog.current?.open) void load();
      update((n) => n + 1);
    } catch (err) {
      say(err instanceof Error ? err.message : "Retry the same reply safely.");
    } finally {
      busy.current = false;
      set(false);
    }
  }
  const dialog = useRef<HTMLDialogElement>(null);
  const [replies, show] = useState<Reply[] | null>(null),
    [failed, error] = useState(false);
  const load = async () => {
    const generation = ++sequence.current;
    show(null);
    error(false);
    try {
      const result = await fetch("/api/posts/" + id + "/replies?limit=5", {
        cache: "no-store",
        signal: AbortSignal.timeout(10000),
      });
      if (!result.ok) throw Error();
      const page = await result.json();
      if (generation === sequence.current) show(page.replies);
    } catch {
      if (generation === sequence.current) error(true);
    }
  };
  return (
    <>
      <Link href={"/posts/" + id + "#replies"}>
        {count ? count + (count === 1 ? " reply" : " replies") : "Reply"}
      </Link>
      <button
        className={styles.button}
        disabled={!interactive}
        aria-label="Preview replies"
        aria-haspopup="dialog"
        onClick={() => {
          dialog.current?.showModal();
          void load();
        }}
      >
        <MessageCircle size={17} aria-hidden />
      </button>
      <dialog
        ref={dialog}
        className={styles.replies}
        aria-label="Story replies"
        onClose={() => {
          sequence.current++;
          show(null);
        }}
      >
        <div className={styles.header}>
          <h3>Replies</h3>
          <button
            className={styles.button}
            aria-label="Close replies"
            onClick={() => dialog.current?.close()}
          >
            <X size={18} aria-hidden />
          </button>
        </div>
        {failed ? (
          <button onClick={load}>Retry</button>
        ) : !replies ? (
          <p role="status">Loading replies…</p>
        ) : replies.length ? (
          replies.map((r) => (
            <p key={r.id}>
              {r.unavailable ? (
                "Reply unavailable"
              ) : (
                <>
                  <a href={"/posts/" + id + "?reply=" + r.id + "#reply-" + r.id}>
                    {r.author?.example && "Founding reply · "}@{r.author?.username}
                  </a>{" "}
                  {r.body}
                </>
              )}
            </p>
          ))
        ) : (
          <p>No replies yet.</p>
        )}
        {owner && (
          <form onSubmit={reply}>
            <label>
              Add a reply
              <textarea
                disabled={pending}
                required
                maxLength={2000}
                value={draft}
                onChange={(e) => write(e.target.value)}
              />
            </label>
            <button className={styles.button} disabled={pending || !draft.trim()}>
              {pending ? "Publishing…" : "Publish reply"}
            </button>
            <span role="status">{message}</span>
          </form>
        )}
        <Link href={"/posts/" + id + "#replies"}>Open discussion</Link>
      </dialog>
    </>
  );
}
