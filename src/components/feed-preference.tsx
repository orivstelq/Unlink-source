"use client";
import { feedPath, feedViews } from "@/lib/feed-views";
import { useSyncExternalStore } from "react";

const key = "unlink:home-view";
function subscribe(refresh: () => void) {
  window.addEventListener("storage", refresh);
  window.addEventListener(key, refresh);
  return () => {
    window.removeEventListener("storage", refresh);
    window.removeEventListener(key, refresh);
  };
}
function value() {
  try {
    const saved = localStorage.getItem(key);
    return feedViews.find(([v]) => v === saved)?.[0] ?? "";
  } catch {
    return "";
  }
}
function useView() {
  return useSyncExternalStore<ReturnType<typeof value>>(subscribe, value, () => "");
}
export function useHomeFeed() {
  const view = useView();
  return feedPath(view);
}
export function FeedPreference() {
  const view = useView();
  return (
    <label>
      Home feed on this device{" "}
      <select
        value={view}
        onChange={(e) => {
          try {
            localStorage.setItem(key, e.target.value);
            window.dispatchEvent(new Event(key));
          } catch {
            e.target.value = view;
          }
        }}
      >
        {feedViews.map(([id, label]) => (
          <option key={id} value={id}>
            {label}
          </option>
        ))}
      </select>
    </label>
  );
}
