"use client";

import { Ellipsis } from "lucide-react";
import { useRef, useEffect, useState, type ReactNode } from "react";
import styles from "./reading.module.css";

export function MoreActions({ children, label = "More actions" }: { children: ReactNode; label?: string }) {
  const menu = useRef<HTMLDetailsElement>(null);
  const summary = useRef<HTMLElement>(null);
  const panel = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const details = menu.current;
    if (!details) return;
    const viewport = window.visualViewport;
    const position = () => {
      if (!details.open || !summary.current || !panel.current) return;
      const trigger = summary.current.getBoundingClientRect();
      const top = viewport?.offsetTop ?? 0;
      const bottom = top + (viewport?.height ?? innerHeight);
      const header = document.querySelector("header")?.getBoundingClientRect();
      const navigation = document.querySelector('nav[aria-label="Quick links"]')?.getBoundingClientRect();
      const upper = header?.height && header.top <= top ? Math.max(top, header.bottom) : top;
      const lower = navigation?.height ? Math.min(bottom, navigation.top) : bottom;
      const above = Math.max(0, trigger.top - upper - 8);
      const below = Math.max(0, lower - trigger.bottom - 8);
      const desired = Math.min(panel.current.scrollHeight + 2, 480, (bottom - top) * 0.6);
      const opensAbove = below < desired && above > below;
      details.dataset.placement = opensAbove ? "above" : "below";
      panel.current.style.setProperty("--menu-space", `${Math.max(44, Math.floor(opensAbove ? above : below))}px`);
    };
    const stopWatching = () => {
      window.removeEventListener("resize", position);
      window.removeEventListener("scroll", position);
      viewport?.removeEventListener("resize", position);
      viewport?.removeEventListener("scroll", position);
    };
    const onToggle = () => {
      stopWatching();
      if (!details.open) return;
      position();
      window.addEventListener("resize", position);
      window.addEventListener("scroll", position, {passive:true});
      viewport?.addEventListener("resize", position);
      viewport?.addEventListener("scroll", position, {passive:true});
    };
    const closeOutside = (event: PointerEvent) => {
      if (menu.current?.open && event.target instanceof Node && !menu.current.contains(event.target)) {
        menu.current.open = false;
      }
    };
    details.addEventListener("toggle", onToggle);
    if (details.open) onToggle();
    document.addEventListener("pointerdown", closeOutside);
    return () => {
      stopWatching();
      details.removeEventListener("toggle", onToggle);
      document.removeEventListener("pointerdown", closeOutside);
    };
  }, []);

  return <details ref={menu} data-more-actions name="contribution-actions" className={styles.moreActions} onKeyDown={event => {
    if (event.key === "Escape" && menu.current?.open && !(event.target as HTMLElement).closest("dialog[open]")) {
      event.preventDefault();
      event.stopPropagation();
      menu.current.open = false;
      summary.current?.focus();
    }
  }}>
    <summary ref={summary} aria-label={label} title={label}>
      <Ellipsis size={19} aria-hidden="true" />
    </summary>
    <div ref={panel} className={styles.morePanel} data-more-panel>{children}</div>
  </details>;
}

export function CopyLink({ path }: { path: string }) {
  const [message, setMessage] = useState("");
  return <>
    <button type="button" className={styles.flatButton} onClick={async () => {
      const url = new URL(path, location.origin).href;
      try {
        await navigator.clipboard.writeText(url);
        setMessage("Link copied.");
      } catch {
        setMessage(url);
      }
    }}>Copy link</button>
    {message && <small className={styles.copyStatus} role="status">{message}</small>}
  </>;
}
