"use client";
import {Prose} from "./prose";
import {excerpt} from "@/lib/excerpt";
import Link from "next/link";
import { useEffect, useState, useRef, type ReactNode } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { ChevronLeft, ChevronRight, SlidersHorizontal, ArrowUp, X, Share2 } from "lucide-react";
import { Emblem } from "@/components/identity-mark";
import s from "./social.module.css";

export function Rail({ clubs }: { clubs: { name: string; slug: string }[] }) {
  const ref = useRef<HTMLDivElement>(null);
  const active = useSearchParams().get("club");
  const [edge, set] = useState([false, false]);
  useEffect(() => {
    const node = ref.current;
    if (!node) return;
    const update = () => {
      set([node.scrollLeft > 3, node.scrollWidth - node.scrollLeft > node.clientWidth + 3]);
    };
    const watch = new ResizeObserver(update);
    node
      .querySelector<HTMLElement>("[aria-current]")
      ?.scrollIntoView({ block: "nearest", inline: "nearest" });
    watch.observe(node);
    node.addEventListener("scroll", update, { passive: true });
    update();
    return () => {
      watch.disconnect();
      node.removeEventListener("scroll", update);
    };
  }, [active, clubs.length]);
  function turn(direction: number) {
    const node = ref.current;
    if (node) node.scrollBy({ left: node.clientWidth * direction });
  }
  if (!clubs.length) return null;
  return (
    <nav className={s.rail} aria-label="Clubs">
      {
        <button aria-label="Previous clubs" disabled={!edge[0]} onClick={() => turn(-1)}>
          <ChevronLeft size={17} aria-hidden="true" />
        </button>
      }
      <div
        ref={ref}
        onKeyDown={(e) => {
          if (!["ArrowLeft", "ArrowRight"].includes(e.key)) return;
          e.preventDefault();
          const item = e.target as HTMLAnchorElement;
          const sibling = e.key === "ArrowLeft" ? item.previousElementSibling : item.nextElementSibling;
          if (sibling instanceof HTMLElement) sibling.focus();
        }}
      >
        {clubs.map((c) => (
          <Link
            prefetch={false}
            key={c.slug}
            aria-current={c.slug === active ? "page" : undefined}
            href={"/clubs/" + c.slug}
          >
            <Emblem slug={c.slug} size={21} />
            {c.name}
          </Link>
        ))}
        <Link href="/clubs">All clubs</Link>
      </div>
      {
        <button aria-label="More clubs" disabled={!edge[1]} onClick={() => turn(1)}>
          <ChevronRight size={17} aria-hidden="true" />
        </button>
      }
    </nav>
  );
}
export function Filters({ children }: { children: ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null);
  return (
    <>
      <button
        className={s.filter}
        aria-haspopup="dialog"
        aria-label="Filter feed"
        onClick={() => ref.current?.showModal()}
      >
        <SlidersHorizontal size={17} aria-hidden="true" />
        <span>Filter</span>
      </button>
      <dialog
        ref={ref}
        className={s.sheet}
        aria-label="Feed filters"
        onClick={(e) => {
          if (e.target === e.currentTarget || (e.target as Element).closest("a")) ref.current?.close();
        }}
      >
        <section>
          <header>
            <strong>Feed filters</strong>
            <button aria-label="Close filters" onClick={() => ref.current?.close()}>
              <X size={18} aria-hidden="true" />
            </button>
          </header>
          {children}
        </section>
      </dialog>
    </>
  );
}
export function Fresh({ first, createdAt }: { first: string; createdAt: string }) {
  const [available, set] = useState(false);
  const router = useRouter();
  useEffect(() => {
    let last = Date.now();
    const controller = new AbortController();
    const check = async () => {
      if (document.hidden || Date.now() - last < 60000) return;
      last = Date.now();
      try {
        const r = await fetch("/api/posts?limit=1", { cache: "no-store", signal: controller.signal });
        if (r.ok) {
          const latest = (await r.json()).posts?.[0];
          set(
            Boolean(
              latest?.id && latest.id !== first && Date.parse(latest.createdAt) >= Date.parse(createdAt),
            ),
          );
        }
      } catch {}
    };
    window.addEventListener("focus", check);
    document.addEventListener("visibilitychange", check);
    return () => {
      controller.abort();
      window.removeEventListener("focus", check);
      document.removeEventListener("visibilitychange", check);
    };
  }, [first, createdAt]);
  return available ? (
    <button
      className={s.fresh}
      onClick={() => {
        set(false);
        router.refresh();
        window.scrollTo(0, 0);
      }}
    >
      <ArrowUp size={15} aria-hidden="true" />
      New posts available
    </button>
  ) : null;
}
export function Share({ id }: { id: string }) {
  const [message, set] = useState("");
  return (
    <>
      <button
        type="button"
        className={s.share}
        title="Share"
        aria-label="Share post"
        onClick={async () => {
          const url = location.origin + "/posts/" + id;
          try {
            if (navigator.share) await navigator.share({ url });
            else {
              await navigator.clipboard.writeText(url);
              set("Link copied");
              setTimeout(() => set(""), 2200);
            }
          } catch (e) {
            if (!(e instanceof Error && e.name === "AbortError")) set(url);
          }
        }}
      >
        <Share2 size={16} aria-hidden="true" />
      </button>
      <small role="status">{message}</small>
    </>
  );
}
export function ReadMore({ text }: { text: string }) {
  const [open, set] = useState(false);
  return (
    <>
      {open?<Prose text={text}/>:<div className={s.excerpt}>{excerpt(text,460)}</div>}
      <button type="button" aria-expanded={open} className={s.more} onClick={() => set(!open)}>
        {open ? "Show less" : "Read more"}
      </button>
    </>
  );
}
