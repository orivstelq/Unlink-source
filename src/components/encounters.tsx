"use client";
import { useEffect } from "react";
import { ExposureWindow } from "@/lib/encounters";

export const mainPostsChanged = "unlink:main-posts-changed";
const recent = new ExposureWindow();
function quiet() {
  return document.documentElement.dataset.quiet === "true";
}
export function encountered() {
  if (quiet()) recent.clear();
  return recent.recent(Date.now());
}

export function Encounters({ route }: { route: string }) {
  useEffect(() => {
    const clear = () => recent.clear();
    window.addEventListener("unlinked:session-changed", clear);
    if (quiet()) clear();
    const timers = new Map<Element, number>();
    function cancel(el: Element) {
      clearTimeout(timers.get(el));
      timers.delete(el);
    }
    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          const el = entry.target as HTMLElement;
          cancel(el);
          const id = el.dataset.post || el.dataset.story;
          if (!id || entry.intersectionRatio < 0.45 || quiet() || document.hidden) continue;
          const detail = !!el.dataset.discussion;
          timers.set(
            el,
            window.setTimeout(() => {
              if (document.hidden || !el.isConnected || quiet()) return;
              recent.record(
                id,
                el.dataset.saved === "true" ? "saved" : detail ? "opened" : "visible",
                Date.now(),
              );
              if (detail)
                timers.set(
                  el,
                  window.setTimeout(() => {
                    if (el.isConnected && !document.hidden && !quiet()) recent.record(id, "read", Date.now());
                  }, 10000),
                );
            }, 1200),
          );
        }
      },
      { threshold: 0.45 },
    );
    const selector = "article[data-post],article[data-story]";
    function observe(el: Element) {
      if (el.matches(selector)) observer.observe(el);
      el.querySelectorAll(selector).forEach((node) => observer.observe(node));
    }
    const main = document.querySelector("main");
    // The layout persists across tabs and the new main list can stream in later.
    const notify = () => window.dispatchEvent(new Event(mainPostsChanged));
    const changes = new MutationObserver((records) => {
      let changed = false;
      for (const record of records) {
        for (const node of [...record.removedNodes, ...record.addedNodes]) {
          if (!(node instanceof Element)) continue;
          if (!node.matches(selector) && !node.querySelector(selector)) continue;
          changed = true;
          if (node.isConnected) observe(node);
        }
      }
      if (changed) notify();
    });
    if (main) {
      observe(main);
      notify();
      changes.observe(main, { childList: true, subtree: true });
    }
    const resetTimers = () => {
      if (document.hidden) timers.forEach(clearTimeout);
    };
    document.addEventListener("visibilitychange", resetTimers);
    return () => {
      window.removeEventListener("unlinked:session-changed", clear);
      document.removeEventListener("visibilitychange", resetTimers);
      changes.disconnect();
      observer.disconnect();
      timers.forEach(clearTimeout);
    };
  }, [route]);
  return null;
}
