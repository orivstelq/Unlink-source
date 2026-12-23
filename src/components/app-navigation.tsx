"use client";
import {Encounters} from "./encounters";
import Link from "next/link";
import { usePathname, useSearchParams } from "next/navigation";
import { setReadingScope } from "./reading-scope";
import { UUID_PATTERN } from "@/lib/post-policy";
import { useHomeFeed } from "./feed-preference";
import { QuickSearch } from "./quick-search";
import { useEffect, useId, useLayoutEffect, useRef, useState, useSyncExternalStore } from "react";
import {
  Users,
  Trophy,
  BarChart3,
  Bell,
  Bookmark,
  Building2,
  Compass,
  House,
  Layers3,
  List,
  LockKeyhole,
  Menu,
  MessageSquare,
  MessagesSquare,
  SquarePen,
  Code2,
  CircleUserRound,
  PanelLeft,
  Hash,
  X,
  Newspaper,
  ChevronUp,
  Plus,
} from "lucide-react";
import { Avatar } from "./identity-mark";
import type { PublicRoom } from "@/types/public";
import { Brand } from "./brand";
import { ThemeControl } from "./theme";
import styles from "./app-navigation.module.css";
export type NavigationState =
  | { kind: "member"; username: string; profileId: string }
  | { kind: "guest" | "onboarding" | "unavailable" };
function subscribeSidebar(f: () => void) {
  window.addEventListener("storage", f);
  return () => window.removeEventListener("storage", f);
}
function readSidebar() {
  try {
    return localStorage.getItem("unlink:compact") === "1";
  } catch {
    return false;
  }
}
const secondary = [
  ["/standings", "Standings", Trophy],
  ["/pulse", "Daily Pulse", BarChart3],
  ["/weekly-question", "Weekly Question", MessageSquare],
  ["/weekly-reveal", "Weekly Reveal", Newspaper],
] as const;
const career = [
  ["/interviews", "Interview Vault", MessagesSquare],
  ["/insider", "Insider", LockKeyhole],
  ["/companies", "Companies", Building2],
] as const;
const discovery = new Set(["/feed", "/rooms", "/explore", "/interviews", "/companies"]);
const authenticationPages = new Set([
  "/sign-in",
  "/sign-up",
  "/forgot-password",
  "/verify-email",
  "/reset-password",
  "/onboarding",
]);
export function AppNavigation({
  initial,
  rooms = [],
  children,
  contentClassName,
  contextual = false,
  picks,
}: {
  picks?: React.ReactNode;
  initial: NavigationState;
  rooms?: PublicRoom[];
  children?: React.ReactNode;
  contentClassName?: string;
  contextual?: boolean;
}) {
  const pathname = usePathname();
  const [state, setState] = useState(initial),
    [expanded, setExpanded] = useState(false);
  const drawer = useRef<HTMLDialogElement>(null),
    opener = useRef<HTMLButtonElement>(null),
    header = useRef<HTMLElement>(null),
    main = useRef<HTMLElement>(null),
    sidebar = useRef<HTMLElement>(null);
  const navigating = useRef(false),
    restoreOnClose = useRef(true),
    previousPath = useRef(pathname);
  const community = children !== undefined && !authenticationPages.has(pathname);
  const menuId = useId();
  const search = useSearchParams(),
    [preference, toggle] = useState<boolean>();
  const savedCompact = useSyncExternalStore(subscribeSidebar, readSidebar, () => false);
  const compact = preference ?? savedCompact;
  const user = state.kind === "member" ? state.username : null;
  useLayoutEffect(()=>{setReadingScope(state.kind==="member"?state.profileId:null)},[state]);
  const positions = useRef(new Map<string, number>()),
    returning = useRef("");
  const address = pathname + (search.size ? "?" + search.toString() : "");
  useLayoutEffect(() => {
    function capture(event: MouseEvent) {
      const link = event.target instanceof Element ? event.target.closest("a") : null;
      if (
        !link ||
        link.origin !== location.origin ||
        event.button !== 0 ||
        event.metaKey ||
        event.ctrlKey ||
        event.altKey ||
        event.shiftKey ||
        (link.hash && link.pathname === location.pathname && link.search === location.search)
      )
        return;
      if (/^\/(feed|clubs|u|explore|rooms)(\/|\?|$)/.test(address)) {
        if (positions.current.size > 30) positions.current.clear();
        positions.current.set(address, window.scrollY);
      }
      returning.current = link.closest("nav[aria-label='Quick links']") ? link.pathname + link.search : "";
    }
    const events = new AbortController();
    document.addEventListener("click", capture, { capture: true, signal: events.signal });
    // Native restoration may run while Next is still rendering the short route fallback.
    // Mark only a previously visited public list, before the router handles Back/Forward.
    window.addEventListener(
      "popstate",
      () => {
        const query = new URLSearchParams(location.search);
        const target = location.pathname + (query.size ? "?" + query.toString() : "");
        returning.current = !location.hash && positions.current.has(target) ? target : "";
      },
      { capture: true, signal: events.signal },
    );
    const top = positions.current.get(address) ?? 0;
    if (returning.current === address && !location.hash) {
      returning.current = "";
      let frame = 0;
      let settled = 0;
      let stopped = false;
      function schedule() {
        if (!stopped && !frame) frame = requestAnimationFrame(scroll);
      }
      function scroll() {
        frame = 0;
        if (stopped) return;
        // A streamed route can still be showing a viewport-sized fallback.
        // Wait for its resize instead of attempting to scroll every frame.
        if (document.documentElement.scrollHeight - window.innerHeight < top - 1) return;
        window.scrollTo({ top, behavior: "instant" });
        settled = Math.abs(window.scrollY - top) < 2 ? settled + 1 : 0;
        if (settled < 3) schedule();
        else stop();
      }
      const watch = new ResizeObserver(schedule);
      const timer = window.setTimeout(stop, 1800);
      function stop() {
        stopped = true;
        clearTimeout(timer);
        cancelAnimationFrame(frame);
        watch.disconnect();
      }
      watch.observe(document.body);
      schedule();
      for (const type of ["pointerdown", "touchstart", "wheel", "keydown"])
        window.addEventListener(type, stop, { signal: events.signal, passive: true });
      events.signal.addEventListener("abort", stop);
    }
    return () => events.abort();
  }, [address]);
  const profile = user ? "/u/" + user.toLowerCase() : "/sign-in";
  const create = user ? "/feed?compose=post#compose-heading" : "/sign-in";
  const context = contextual && discovery.has(pathname);
  useLayoutEffect(() => {
    try {
      document.documentElement.dataset.quiet = String(localStorage.getItem("unlink:quiet") === "true");
    } catch {}
  }, []);
  // The account read may finish after navigation. Discard stale responses;
  // explicitly aborting this fetch during a WebKit route change raises a native load error.
  useEffect(() => {
    let active = true;
    let sequence = 0;
    function refreshAccount() {
      const request = ++sequence;
      fetch("/api/me", { cache: "no-store", keepalive: true })
        .then(async (response) => {
          if (response.status === 401) return { kind: "guest" } as NavigationState;
          if (!response.ok) return { kind: "unavailable" } as NavigationState;
          const data = await response.json();
          if (typeof data.username === "string" && /^[A-Za-z0-9][A-Za-z0-9_]{2,29}$/.test(data.username) && typeof data.id==="string" && UUID_PATTERN.test(data.id))
            return { kind: "member", username: data.username, profileId:data.id } as NavigationState;
          return { kind: data.onboardingRequired === true ? "onboarding" : "unavailable" } as NavigationState;
        })
        .then((value) => {
          if (active && request === sequence) setState(value);
        })
        .catch(() => {
          if (active && request === sequence) setState({ kind: "unavailable" });
        });
    }
    const visible = () => {
      if (document.visibilityState === "visible") refreshAccount();
    };
    refreshAccount();
    const sessionChanged=()=>{setReadingScope(null);setState({kind:"unavailable"});positions.current.clear();returning.current="";refreshAccount();};
    window.addEventListener("unlinked:session-changed", sessionChanged);
    window.addEventListener("focus", refreshAccount);
    document.addEventListener("visibilitychange", visible);
    return () => {
      active = false;
      sequence++;
      window.removeEventListener("unlinked:session-changed", sessionChanged);
      window.removeEventListener("focus", refreshAccount);
      document.removeEventListener("visibilitychange", visible);
    };
  }, [pathname]);
  useLayoutEffect(() => {
    if (previousPath.current === pathname) return;
    previousPath.current = pathname;
    drawer.current?.close();
    for (const container of [sidebar.current, drawer.current])
      container?.querySelectorAll("details").forEach((item) => {
        item.open = false;
      });
    if (navigating.current) {
      (main.current ?? document.getElementById("app-main"))?.focus({ preventScroll: true });
      navigating.current = false;
    }
  }, [pathname]);
  useEffect(() => {
    if (!community) return;
    const desktop = matchMedia("(min-width: 960px)");
    const resize = () => {
      if (desktop.matches) drawer.current?.close();
    };
    desktop.addEventListener("change", resize);
    return () => desktop.removeEventListener("change", resize);
  }, [community]);
  function current(href: string): "page" | "location" | undefined {
    if (href === "/feed") return pathname === "/feed" ? "page" : undefined;
    if (pathname === href) return "page";
    if (href === "/settings/account" && pathname.startsWith("/settings/")) return "location";
    return pathname.startsWith(href + "/") ? "location" : undefined;
  }
  function routeClick(event: React.MouseEvent<HTMLElement>) {
    const link = event.target instanceof Element ? event.target.closest("a") : null;
    if (
      !link ||
      event.defaultPrevented ||
      event.button !== 0 ||
      event.metaKey ||
      event.ctrlKey ||
      event.shiftKey ||
      event.altKey
    )
      return;
    navigating.current = link.pathname !== pathname;
    restoreOnClose.current = !navigating.current;
    drawer.current?.close();
    if (link.hash === "#compose-heading")
      requestAnimationFrame(() =>
        document.querySelector<HTMLElement>("#compose-heading")?.dispatchEvent(new Event("compose")),
      );
  }
  const homeFeed = useHomeFeed();
  const primary = [
    [user ? homeFeed : "/", "Home", House],
    ...(!user ? [["/feed", "Feed", List] as const] : []),
    ["/explore", "Discover", Compass],
    ["/clubs", "Clubs", Users],
    ["/stories", "Stories", Layers3],
    ["/workbench", "Workbench", Code2],
    ["/rooms", "Rooms", Hash],
  ] as const;
  const tabs = [
    [user ? homeFeed : "/", "Home", House],
    ["/explore", "Discover", Compass],
    [create, "Create", Plus],
    ["/clubs", "Clubs", Users],
    [profile, "Profile", CircleUserRound],
  ] as const;
  function navigation() {
    return (
      <nav className={styles.nav} aria-label="Application" onClickCapture={routeClick}>
        <div className={styles.destinations}>
          {[
            primary,
            [
              ...(user
                ? ([
                    ["/notifications", "Activity", Bell],
                    [profile, "Profile", CircleUserRound],
                    ["/saved", "Reading Queue", Bookmark],
                    ["/my-posts", "My posts", List],
                  ] as const)
                : []),
            ] as const,
          ].map((group, i) =>
            group.length ? (
              <div className={styles.group} key={i}>
                {i !== 0 && <small>{["", "Personal"][i]}</small>}
                {group.map(([href, label, Icon]) => (
                  <Link
                    key={label}
                    href={href}
                    title={label}
                    aria-label={label}
                    prefetch={false}
                    aria-current={
                      label === "Home" && user ? current("/feed") : current(href)
                    }
                  >
                    <Icon size={19} aria-hidden="true" strokeWidth={1.7} />
                    <span>{label}</span>
                  </Link>
                ))}
              </div>
            ) : null,
          )}
          <SecondaryNav key={"community:"+pathname} current={current} />
          <SecondaryNav key={"careers:"+pathname} current={current} items={career} label="Careers" storageKey="unlink:careers-expanded" Icon={Building2}/>
          {pathname.startsWith("/rooms") && rooms.length > 0 && (
            <div className={styles.group}>
              <small>Open Rooms</small>
              {rooms.map((r) => (
                <Link
                  href={"/rooms/" + r.slug}
                  key={r.id}
                  title={r.name}
                  aria-label={r.name}
                  aria-current={current("/rooms/" + r.slug)}
                >
                  <Hash size={17} aria-hidden="true" />
                  <span>{r.name}</span>
                </Link>
              ))}
            </div>
          )}
        </div>
        <details className={styles.account}>
          <summary aria-label={user ? "@" + user + " account menu" : "Your account"}>
            {user ? <Avatar name={user} size={27} /> : <CircleUserRound size={20} aria-hidden="true" />}
            <span>{user ? "@" + user : "Your account"}</span>
            <ChevronUp size={16} aria-hidden="true" />
          </summary>
          <div>
            {user ? (
              <>
                <Link href={profile}>Public profile</Link>
                <Link href="/me" prefetch={false}>
                  Your space
                </Link>
                <Link href="/settings/profile">Profile settings</Link>
                <Link href="/settings/account">Account settings</Link>
              </>
            ) : state.kind === "onboarding" ? (
              <Link href="/onboarding">Choose a username</Link>
            ) : state.kind === "guest" ? (
              <>
                <Link href="/sign-in">Sign in</Link>
                <Link href="/sign-up">Create an account</Link>
              </>
            ) : (
              <Link href="/me">Check account</Link>
            )}
            <Link href="/guidelines">Community guidelines</Link>
          </div>
        </details>
      </nav>
    );
  }
  return (
    <div data-compact={compact} className={styles.frame}>
      <header ref={header} className={styles.header}>
        <a className={styles.skip} href="#app-main">
          Skip to content
        </a>
        <div className={styles.identity}>
          <Brand
            feed={user ? homeFeed : "/feed"}
            signedIn={state.kind === "member" || state.kind === "onboarding"}
          />
          <span>Beta</span>
          {community && (
            <button
              className={styles.fold}
              aria-label={compact ? "Expand sidebar" : "Collapse sidebar"}
              aria-expanded={!compact}
              onClick={() => {
                toggle(!compact);
                try {
                  localStorage.setItem("unlink:compact", compact ? "0" : "1");
                } catch {}
              }}
            >
              <PanelLeft size={18} aria-hidden="true" />
            </button>
          )}
        </div>
        <Encounters route={address}/>{community && <QuickSearch />}
        <div className={styles.headerControls}>
          {community &&
            (user ? (
              (pathname !== "/feed" || search.get("view") !== null) && <Link href={create} className={styles.write} onClick={routeClick}>
                <SquarePen size={16} aria-hidden="true" />
                New post
              </Link>
            ) : (
              <Link href={state.kind === "onboarding" ? "/onboarding" : "/sign-in"} className={styles.write}>
                {state.kind === "onboarding" ? "Continue" : "Sign in"}
              </Link>
            ))}
          <ThemeControl />
          {community && (
            <button
              ref={opener}
              type="button"
              className={styles.menuButton}
              aria-label="Menu"
              aria-controls={menuId}
              aria-expanded={expanded}
              onClick={() => {
                if (!drawer.current?.open) {
                  navigating.current = false;
                  restoreOnClose.current = true;
                  drawer.current?.showModal();
                  setExpanded(true);
                }
              }}
            >
              <Menu size={21} aria-hidden="true" />
            </button>
          )}
        </div>
        {community && (
          <noscript>
            <details>
              <summary>Menu</summary>
              {navigation()}
            </details>
          </noscript>
        )}
      </header>
      {community ? (
        <div className={styles.layout + " " + (context ? styles.hasContext : "")}>
          <aside ref={sidebar} className={styles.sidebar}>
            {navigation()}
          </aside>
          <main
            ref={main}
            id="app-main"
            tabIndex={-1}
            data-screen={pathname.split("/")[1]}
            className={contentClassName}
          >
            {children}
          </main>
          {context && (
            <aside className={styles.context} aria-label="Discover">
              {picks}
            </aside>
          )}
        </div>
      ) : (
        <main
          ref={main}
          id="app-main"
          tabIndex={-1}
          className={(contentClassName ?? "") + " " + styles.authMain}
        >
          {children}
        </main>
      )}
      {community && (
        <nav className={styles.bottom} aria-label="Quick links" onClickCapture={routeClick}>
          {tabs.map(([href, label, Icon]) => (
            <Link
              key={label}
              href={href}
              prefetch={false}
              scroll={label === "Create" || (!user && label === "Profile")}
              aria-current={label === "Home" && (user || pathname === "/feed") ? current("/feed") : current(href)}
              aria-label={!user && (label === "Profile" || label === "Create") ? "Sign in · " + label : label}
            >
              <Icon size={21} strokeWidth={1.7} aria-hidden="true" />
              {label}
            </Link>
          ))}
        </nav>
      )}
      <dialog
        ref={drawer}
        id={menuId}
        className={styles.drawer}
        aria-labelledby={menuId + "-title"}
        onKeyDown={(event) => {
          if (event.key !== "Tab" || event.defaultPrevented || event.ctrlKey || event.metaKey) return;
          // Chromium can move focus into browser chrome at either edge of a
          // modal. Recompute the ends because the account menu can expand.
          const controls = Array.from(
            event.currentTarget.querySelectorAll<HTMLElement>("a[href],button:enabled,summary"),
          ).filter((node) =>
            node.tabIndex >= 0 &&
            !node.closest("details:not([open]) > div") &&
            node.getClientRects().length > 0
          );
          const first = controls[0], last = controls.at(-1);
          if (!first || !last) return;
          if (event.target === (event.shiftKey ? first : last)) {
            event.preventDefault();
            (event.shiftKey ? last : first).focus();
          }
        }}
        onClick={(event) => {
          if (event.target === event.currentTarget) {
            const r = event.currentTarget.getBoundingClientRect();
            if (
              event.clientX < r.left ||
              event.clientX > r.right ||
              event.clientY < r.top ||
              event.clientY > r.bottom
            )
              event.currentTarget.close();
          }
        }}
        onClose={() => {
          setExpanded(false);
          if (restoreOnClose.current)
            (opener.current?.getClientRects().length
              ? opener.current
              : header.current?.querySelector<HTMLAnchorElement>("a.brand")
            )?.focus({ preventScroll: true });
        }}
      >
        <div className={styles.drawerHeading}>
          <h2 id={menuId + "-title"}>Navigation</h2>
          <button type="button" onClick={() => drawer.current?.close()} aria-label="Close menu">
            <X size={20} aria-hidden="true" />
          </button>
        </div>
        {navigation()}
      </dialog>
    </div>
  );
}

function SecondaryNav({ current,items=secondary,label="Community",storageKey="unlink:community-expanded",Icon=Layers3 }: { current: (url: string) => "page" | "location" | undefined; items?: ReadonlyArray<readonly [string,string,typeof Layers3]>;label?:string;storageKey?:string;Icon?:typeof Layers3 }) {
  const [open, show] = useState(() => items.some(([href]) => current(href)));
  const id = useId();
  const opener=useRef<HTMLButtonElement>(null);
  const active=items.some(([href])=>current(href));
  useEffect(()=>{const frame=requestAnimationFrame(()=>{try{show(active||localStorage.getItem(storageKey)==="yes")}catch{show(active)}});return ()=>cancelAnimationFrame(frame)},[active,storageKey]);
  function toggleGroup(value:boolean){show(value);try{localStorage.setItem(storageKey,value?"yes":"no")}catch{}}
  return (
    <div className={styles.more} onKeyDown={e=>{if(e.key==="Escape"&&open){e.preventDefault();e.stopPropagation();toggleGroup(false);opener.current?.focus()}}}>
      <button
        type="button"
        title={label}
        aria-label={label}
        aria-expanded={open}
        aria-controls={id}
        ref={opener} onClick={() => toggleGroup(!open)}
      >
        <Icon size={18} aria-hidden="true" />
        <span>{label}</span>
        <ChevronUp size={15} aria-hidden="true" />
      </button>
      <div id={id} hidden={!open}>
        {items.map(([href, label, Icon]) => (
          <Link
            key={label}
            href={href}
            title={label}
            aria-label={label}
            aria-current={current(href)}
            prefetch={false}
          >
            <Icon size={18} aria-hidden="true" />
            <span>{label}</span>
          </Link>
        ))}
      </div>
    </div>
  );
}
