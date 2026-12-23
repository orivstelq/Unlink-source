"use client";
import { useRef, useState, useEffect } from "react";
import { useRouter, usePathname } from "next/navigation";
import { Search, X, Clock3, ArrowUpRight } from "lucide-react";
import s from "./app-navigation.module.css";
const store = "unlink:public-search:v1";
const enabledKey = store + ":enabled";
function canRemember() {
  try {
    return localStorage.getItem(enabledKey) === "1";
  } catch {
    return false;
  }
}
const targets = [
  ["posts", "Discussions"],
  ["profiles", "People"],
  ["replies", "Replies"],
  ["projects", "Projects"],
  ["rooms", "Rooms"],
  ["companies", "Companies"],
  ["fields", "Fields"],
];
const actions = [
  ["/feed?view=discover", "For you"],
  ["/clubs", "Browse clubs"],
  ["/explore?view=pending", "Open Loops"],
  ["/explore", "Discover"],
  ["/feed?view=random", "Random discussion"],
];
export function QuickSearch() {
  const dialog = useRef<HTMLDialogElement>(null),
    input = useRef<HTMLInputElement>(null),
    back = useRef<HTMLElement | null>(null);
  const [remember, setRemember] = useState(false);
  const [recent, update] = useState<string[]>([]),
    [value, set] = useState(""),
    [index, select] = useState(0);
  const router = useRouter();
  const searching = usePathname() === "/explore";
  function open() {
    if (document.querySelector("dialog:modal")) return;
    back.current = document.activeElement as HTMLElement;
    try {
      const enabled = canRemember();
      setRemember(enabled);
      const saved: unknown = enabled ? JSON.parse(localStorage.getItem(store) ?? "[]") : [];
      update(
        Array.isArray(saved) ? saved.filter((x) => typeof x === "string" && x.length <= 80).slice(0, 5) : [],
      );
    } catch {
      update([]);
    }
    select(0);
    set("");
    dialog.current?.showModal();
    input.current?.focus();
  }
  useEffect(() => {
    function shortcut(e: KeyboardEvent) {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        open();
      }
    }
    document.addEventListener("keydown", shortcut);
    return () => document.removeEventListener("keydown", shortcut);
  }, []);
  const term = value.trim();
  const url = (q: string, type = "posts") => "/explore?" + new URLSearchParams({ q, type });
  const choices = term
    ? [...targets.map(([type, label]) => [url(term, type), label + " · " + term])]
    : [...recent.map((x) => [url(x), x]), ...actions];
  const persist = (items: string[]) => {
    update(items);
    try {
      if (items.length) localStorage.setItem(store, JSON.stringify(items));
      else localStorage.removeItem(store);
    } catch {}
  };
  function visit(n: number) {
    if (!choices[n]) return;
    if (remember && canRemember() && term && !term.includes("@") && !term.includes("://"))
      persist([term, ...recent.filter((q) => q !== term)].slice(0, 5));
    dialog.current?.close();
    router.push(choices[n][0]);
  }
  return (
    <>
      <button
        className={s.search}
        data-active={searching || undefined}
        aria-label="Search Unlink"
        aria-haspopup="dialog"
        aria-keyshortcuts="Meta+k Control+k"
        onClick={open}
      >
        <Search size={18} aria-hidden="true" />
        <span>Search Unlink</span>
        <kbd aria-hidden="true" />
      </button>
      <dialog
        className={s.find}
        ref={dialog}
        aria-label="Search Unlink"
        onClose={() => back.current?.focus({ preventScroll: true })}
        onClick={(e) => {
          if (e.target === e.currentTarget) e.currentTarget.close();
        }}
      >
        <section>
          <div className={s.query}>
            <Search size={20} aria-hidden="true" />
            <input
              type="search"
              autoComplete="off"
              aria-label="Search public posts and profiles"
              placeholder="Search Unlink"
              maxLength={80}
              ref={input}
              value={value}
              role="combobox"
              aria-expanded="true"
              aria-controls="quick-choices"
              aria-activedescendant={"choice-" + index}
              onChange={(e) => {
                set(e.target.value);
                select(0);
              }}
              onKeyDown={(e) => {
                if (e.nativeEvent.isComposing) return;
                if (e.key === "Escape") {
                  e.preventDefault();
                  dialog.current?.close();
                }
                if (["ArrowDown", "ArrowUp"].includes(e.key)) {
                  e.preventDefault();
                  const n = (index + (e.key === "ArrowDown" ? 1 : -1) + choices.length) % choices.length;
                  select(n);
                  document.getElementById("choice-" + n)?.scrollIntoView({ block: "nearest" });
                }
                if (e.key === "Enter") {
                  e.preventDefault();
                  visit(index);
                }
              }}
            />
            <button
              type="button"
              aria-label={value ? "Clear search" : "Close search"}
              onClick={() => {
                if (value) {
                  set("");
                  select(0);
                  input.current?.focus();
                } else dialog.current?.close();
              }}
            >
              <X size={18} aria-hidden="true" />
            </button>
          </div>
          <div id="quick-choices" role="listbox" aria-label="Public search options">
            {choices.map(([path, label], i) => (
              <button
                type="button"
                role="option"
                key={path}
                id={"choice-" + i}
                aria-selected={i === index}
                tabIndex={-1}
                onPointerMove={() => select(i)}
                onClick={() => visit(i)}
              >
                {!term && i < recent.length ? (
                  <Clock3 size={16} aria-hidden="true" />
                ) : (
                  <ArrowUpRight size={16} aria-hidden="true" />
                )}
                {label}
              </button>
            ))}
          </div>
          <footer>
            <label>
              <input type="checkbox" checked={remember} onChange={(event) => {
                const enabled = event.target.checked;
                if (!enabled) {
                  persist([]);
                  select(0);
                }
                try {
                  if (enabled) {localStorage.removeItem(store);update([]);localStorage.setItem(enabledKey, "1");}
                  else localStorage.removeItem(enabledKey);
                  setRemember(enabled);
                } catch {
                  setRemember(false);
                }
              }}/>
              Remember searches on this device
            </label>
            {recent.length > 0 && (
              <button
                type="button"
                onClick={() => {
                  persist([]);
                  select(0);
                  input.current?.focus();
                }}
              >
                Clear history
              </button>
            )}
          </footer>
        </section>
      </dialog>
    </>
  );
}
