"use client";
import { useEffect, useRef, useState } from "react";
import { searchKinds } from "@/lib/search-kinds";
import { SEARCH_TYPES, type SearchType } from "@/types/discovery";
import type { PublicField } from "@/types/fields";
import styles from "../discovery.module.css";
export function DiscoveryFilters({
  initial,
  club,
  author,
  kind,
  clubs,
  field,
  fields,
  format,
}: {
  initial: SearchType | "projects" | "replies";
  club: string;
  author: string;
  kind: string;
  clubs: { slug: string; name: string }[];
  field: string | null;
  fields: PublicField[];
  format: string | null;
}) {
  const [type, setType] = useState(initial);
  const selector = useRef<HTMLSelectElement>(null);
  useEffect(() => {
    let frame = 0;
    const restore = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        selector.current?.form?.reset();
        setType(initial);
      });
    };
    const navigation = performance.getEntriesByType("navigation")[0] as
      | PerformanceNavigationTiming
      | undefined;
    if (navigation?.type === "back_forward") restore();
    let locationKey = location.pathname + location.search;
    const historyChanged = () => {
      const next = location.pathname + location.search;
      if (next !== locationKey) {
        locationKey = next;
        restore();
      }
    };
    const pageRestored = (event: PageTransitionEvent) => {
      if (event.persisted) restore();
    };
    window.addEventListener("pageshow", pageRestored);
    window.addEventListener("popstate", historyChanged);
    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener("pageshow", pageRestored);
      window.removeEventListener("popstate", historyChanged);
    };
  }, [initial]);
  return (
    <SearchOptions active={type !== "posts" || !!field || !!format || !!club || !!kind || !!author}>
      {type === "posts" && (
        <label>
          Post format
          <select name="format" defaultValue={format ?? ""}>
            <option value="">All posts</option>
            <option value="field-note">Field Notes</option>
            <option value="crossroads">Crossroads</option>
          </select>
        </label>
      )}
      <label>
        Result type
        <span className={styles.selectControl}>
          <select
            className={styles.fieldControl}
            ref={selector}
            name="type"
            value={type}
            onChange={(event) => setType(event.target.value as typeof initial)}
          >
            {[...SEARCH_TYPES, "replies", "projects"].map((type) => (
              <option key={type} value={type}>
                {type[0].toUpperCase() + type.slice(1)}
              </option>
            ))}
          </select>
        </span>
      </label>
      {(type === "posts" || type === "rooms") && (
        <label>
          Field
          <span className={styles.selectControl}>
            <select className={styles.fieldControl} name="field" defaultValue={field ?? ""}>
              <option value="">All fields</option>
              {fields.map((item) => (
                <option key={item.id} value={item.slug}>
                  {item.name}
                </option>
              ))}
            </select>
          </span>
        </label>
      )}
      {(type === "posts" || type === "replies") && (
        <details open={!!club || !!author || !!kind} className={styles.refine}>
          <summary>Club, author or type</summary>
          <div>
            <label>
              Club
              <select name="club" defaultValue={club}>
                <option value="">All clubs</option>
                {clubs.map((c) => (
                  <option key={c.slug} value={c.slug}>
                    {c.name}
                  </option>
                ))}
              </select>
            </label>
            <label>
              Author
              <input name="author" placeholder="@username" defaultValue={author} maxLength={31} />
            </label>
            <label>
              Contribution type
              <select name="kind" defaultValue={kind}>
                <option value="">Any type</option>
                {searchKinds.map((k) => (
                  <option key={k}>{k}</option>
                ))}
              </select>
            </label>
          </div>
        </details>
      )}
    </SearchOptions>
  );
}

function SearchOptions({ children, active }: { children: React.ReactNode; active: boolean }) {
  const panel = useRef<HTMLDialogElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const [compact, set] = useState(false);
  useEffect(() => {
    const button = trigger.current!;
    const observer = new ResizeObserver(() => {
      const narrow = button.offsetWidth > 0;
      if (!narrow && panel.current?.matches(":modal")) panel.current.close();
      set(narrow);
    });
    observer.observe(button);
    return () => observer.disconnect();
  }, []);
  return (
    <>
      <button
        className={styles.filterTrigger}
        type="button"
        ref={trigger}
        aria-haspopup="dialog"
        onClick={() => {
          const dialog = panel.current;
          if (!dialog || dialog.matches(":modal")) return;
          if (dialog.open) dialog.removeAttribute("open");
          set(true);
          dialog.showModal();
        }}
      >
        Search filters{active ? " · Applied" : ""}
      </button>
      <dialog
        ref={panel}
        className={styles.options}
        aria-label="Search filters"
        open={compact ? undefined : true}
        onClose={() => {
          if (trigger.current?.offsetWidth) trigger.current.focus({ preventScroll: true });
        }}
      >
        <div className={styles.optionGrid}>{children}</div>
        {compact && (
          <button className={styles.button} type="button" onClick={() => panel.current?.close()}>
            Done
          </button>
        )}
      </dialog>
    </>
  );
}
