"use client";
import { usePathname, useSearchParams } from "next/navigation";
import { ReadingHistory } from "./reading-history";
import type { ReactNode } from "react";
const views: Record<string, string[]> = {
  discover: ["weekly","people", "solved", "spotlight", "worth"],
  linked: ["reveal", "questions", "people", "worth"],
  trending: ["solved", "worth", "questions", "spotlight"],
  "/rooms": ["questions", "people", "spotlight"],
  "/interviews": ["worth", "questions", "people"],
  "/companies": ["questions", "worth", "reveal"],
  "/explore": ["people", "worth", "solved", "questions"],
};
export function ContextSections({ sections }: { sections: Record<string, ReactNode> }) {
  const route = usePathname(),
    query = useSearchParams();
  const key = route === "/feed" ? (query.get("view") ?? "") : route;
  const order = views[key] ?? ["poll","worth", "weekly", "spotlight", "questions", "people"];
  return (
    <>
      {order
        .filter((k) => !!sections[k])
        .slice(0, 3)
        .map((k) => (
          <div key={k}>{sections[k]}</div>
        ))}
      {(route !== "/feed" || key === "discover") && <ReadingHistory />}
    </>
  );
}
