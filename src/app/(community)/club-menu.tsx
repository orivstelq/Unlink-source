"use client";
import { Ellipsis } from "lucide-react";
import { type ReactNode, useRef, useEffect } from "react";

export function ClubMenu({ active, children }: { active: boolean; children: ReactNode }) {
  const menu = useRef<HTMLDetailsElement>(null);
  useEffect(() => {
    const close = (e: Event) => {
      if (menu.current?.open && !menu.current.contains(e.target as Node)) menu.current.open = false;
    };
    // WebKit can move focus to main between pointerdown and click.
    // Wait for activation before dismissing the link under the pointer.
    const onTab = (event: KeyboardEvent) => {
      if (event.key === "Tab") close(event);
    };
    document.addEventListener("click", close);
    document.addEventListener("keyup", onTab);
    return () => {
      document.removeEventListener("click", close);
      document.removeEventListener("keyup", onTab);
    };
  }, []);
  return (
    <details
      ref={menu}
      data-active={active}
      onKeyDown={(e) => {
        if (e.key === "Escape") {
          e.currentTarget.open = false;
          e.currentTarget.querySelector("summary")?.focus();
        }
      }}
    >
      <summary aria-label="More" title="More">
        <span>More</span>
        <Ellipsis aria-hidden="true" size={19} />
      </summary>
      <div>{children}</div>
    </details>
  );
}
