"use client";
import { useState, useSyncExternalStore } from "react";
function subscribe(change: () => void) {
  const query = matchMedia("(max-width: 700px), (max-height:480px) and (pointer:coarse)");
  query.addEventListener("change", change);
  return () => query.removeEventListener("change", change);
}
export function useCodeWrap() {
  const mobile = useSyncExternalStore(
    subscribe,
    () => matchMedia("(max-width: 700px), (max-height:480px) and (pointer:coarse)").matches,
    () => undefined,
  );
  const [override, set] = useState<boolean>();
  return [override ?? mobile ?? false, set,override===undefined && mobile===undefined] as const;
}
