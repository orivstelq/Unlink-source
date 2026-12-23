"use client";
import { useCodeWrap } from "../use-code-wrap";
import { useEffect, useState, useRef, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Code } from "../code";
import { change } from "../member-controls";
import { activePublicProfile } from "@/lib/interview-recovery-client";
import s from "../network.module.css";
const languages = [
  "Text",
  "Python",
  "JavaScript",
  "TypeScript",
  "C",
  "C++",
  "Java",
  "Rust",
  "Go",
  "SQL",
  "Swift",
];
type Draft = { code: string; lang: string; notes: string; title: string; repo: string };
const empty = { code: "", lang: "Python", notes: "", title: "", repo: "" };
import { split } from "@/lib/review-lines";
export { split };
export function Editor({
  owner,
  rooms,
  clubs,
  source,
  post,
  versions = [],
}: {
  owner?: string;
  rooms?: string[];
  clubs?: string[];
  source?: { title: string; body: string };
  post?: string;
  versions?: string[];
}) {
  const [draft, set] = useState<Draft>({
    ...empty,
    ...(source ? { title: source.title, ...split(source.body) } : {}),
  });
  const [message, notify] = useState(""),
    [pending, start] = useTransition(),
    [revision, compare] = useState(-1);
  const router = useRouter();
  const key = "unlink:workbench:" + (owner ?? "guest") + ":" + (post ?? "new");
  const retry = useRef({ payload: "", id: "" });
  const [saved, checkpoint] = useState(draft),
    [wrap, setWrap, auto] = useCodeWrap(),
    [indent, setIndent] = useState(false),
    [preview, setPreview] = useState(false),
    [focus, showFocus] = useState(false);
  const [autosave, autoSave] = useState(false);
  const [accountChanged, setAccountChanged] = useState(false);
  const dialog = useRef<HTMLDialogElement>(null);
  const dirty = JSON.stringify(saved) !== JSON.stringify(draft);
  useEffect(() => {
    if (!dirty) return;
    function unload(event: BeforeUnloadEvent) {
      event.preventDefault();
      event.returnValue = true;
    }
    function leave(event: MouseEvent) {
      const link = event.target instanceof Element ? event.target.closest("a") : null;
      if (
        link &&
        link.target !== "_blank" &&
        !event.metaKey &&
        !event.ctrlKey &&
        link.pathname !== location.pathname &&
        !window.confirm("Leave without saving your changes?")
      ) {
        event.preventDefault();
        event.stopPropagation();
      }
    }
    window.addEventListener("beforeunload", unload);
    document.addEventListener("click", leave, true);
    return () => {
      window.removeEventListener("beforeunload", unload);
      document.removeEventListener("click", leave, true);
    };
  }, [dirty]);
  useEffect(() => {
    if (!owner) return;
    let alive = true;
    let generation = 0;
    async function check() {
      const request = ++generation;
      try {
        if ((await activePublicProfile()) !== owner && alive && request === generation) {
          dialog.current?.close();
          setAccountChanged(true);
          set(empty);
          checkpoint(empty);
        }
      } catch {
        /* All draft access and publishing still validate the current owner. */
      }
    }
    function visible() {
      if (!document.hidden) void check();
    }
    window.addEventListener("unlinked:session-changed", check);
    window.addEventListener("focus", check);
    document.addEventListener("visibilitychange", visible);
    return () => {
      alive = false;
      window.removeEventListener("unlinked:session-changed", check);
      window.removeEventListener("focus", check);
      document.removeEventListener("visibilitychange", visible);
    };
  }, [owner]);
  // Explicit opt-in for this editor instance. Never replace the manual checkpoint.
  const recovery = "unlink:work-in-tab:" + key + ":" + versions.length;
  useEffect(() => {
    if (!owner || !autosave || !dirty || pending || accountChanged) return;
    let active = true;
    const timer = setTimeout(async () => {
      try {
        if ((await activePublicProfile()) !== owner || !active) return;
        sessionStorage.setItem(recovery, JSON.stringify({ at: Date.now(), draft }));
        checkpoint(draft);
        notify("Autosaved in this tab.");
      } catch {
        if (active) notify("Autosave unavailable. Save a draft before leaving.");
      }
    }, 1500);
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [owner, autosave, dirty, pending, accountChanged, draft, recovery]);
  async function verifyDraftOwner() {
    if (accountChanged) return false;
    if (!owner) return true;
    try {
      if ((await activePublicProfile()) === owner) return true;
      notify("Your sign-in changed. Reload Workbench to use your drafts.");
    } catch {
      notify("Couldn’t verify your account. Try again.");
    }
    return false;
  }
  async function save() {
    if (!(await verifyDraftOwner())) return;
    try {
      localStorage.setItem(key, JSON.stringify(draft));
      checkpoint(draft);
      notify("Draft saved on this device.");
    } catch {
      notify("Storage unavailable.");
    }
  }
  async function restore(automatic = false) {
    if (!(await verifyDraftOwner())) return;
    try {
      const row = automatic ? JSON.parse(sessionStorage.getItem(recovery) ?? "null") : null;
      if (
        automatic &&
        (!Number.isSafeInteger(row?.at) || row.at > Date.now() || Date.now() - row.at > 86400000)
      )
        throw Error();
      const data = automatic ? row.draft : JSON.parse(localStorage.getItem(key) ?? "null");
      if (
        !data ||
        !languages.includes(data.lang) ||
        Object.keys(data).sort().join(",") !== "code,lang,notes,repo,title" ||
        Object.values(data).some((x) => typeof x !== "string" || x.length > 5000)
      )
        throw Error();
      set(data);
      checkpoint(data);
      notify("Draft restored.");
    } catch {
      notify("No valid draft in this browser.");
    }
  }
  function area(large = false) {
    return (
      <>
        <div className={s.row}>
          <button type="button" className={s.action} aria-pressed={wrap} onClick={() => setWrap(!wrap)}>
            Wrap lines
          </button>
          <button
            type="button"
            className={s.action}
            aria-pressed={indent}
            title="Press Escape in the editor to release Tab"
            onClick={() => setIndent(!indent)}
          >
            Tab indents
          </button>
          {large ? (
            <button type="button" className={s.primary} onClick={() => dialog.current?.close()}>
              Exit focus
            </button>
          ) : (
            <button
              type="button"
              className={s.action}
              onClick={() => {
                showFocus(true);
                dialog.current?.showModal();
              }}
            >
              Focus mode
            </button>
          )}
        </div>
        <label className={s.editLabel}>
          {draft.lang === "Text" ? "Draft text" : "Code"}
          <span className={s.editor} data-auto={auto || undefined}>
            {!wrap && (
              <span className={s.numbers} aria-hidden="true">
                {draft.code
                  .split("\n")
                  .map((_, i) => i + 1)
                  .join("\n")}
              </span>
            )}
            <textarea
              aria-label={draft.lang === "Text" ? "Draft text" : "Code"}
              className={s.source}
              value={draft.code}
              maxLength={5000}
              required
              spellCheck={false}
              autoCapitalize="off"
              autoCorrect="off"
              wrap={wrap ? "soft" : "off"}
              onScroll={(e) => {
                const gutter = e.currentTarget.previousElementSibling;
                if (gutter) gutter.scrollTop = e.currentTarget.scrollTop;
              }}
              onKeyDown={(e) => {
                if (e.key === "Escape" && indent) {
                  e.stopPropagation();
                  e.preventDefault();
                  setIndent(false);
                }
                if (e.key === "Tab" && indent && !e.shiftKey) {
                  e.preventDefault();
                  const el = e.currentTarget;
                  if (el.value.length - el.selectionEnd + el.selectionStart <= 4998) {
                    el.setRangeText("  ", el.selectionStart, el.selectionEnd, "end");
                    set({ ...draft, code: el.value });
                  }
                }
              }}
              onChange={(e) => set({ ...draft, code: e.target.value })}
            />
          </span>
        </label>
        <small>
          {dirty ? "Unsaved changes · " : ""}⌘ / Ctrl + S saves a local draft.
          {indent && " Escape releases Tab."}
        </small>
      </>
    );
  }
  if (accountChanged)
    return (
      <p role="status">
        Your account changed.{" "}
        <button className={s.action} onClick={() => location.reload()}>
          Reload Workbench
        </button>
      </p>
    );
  return (
    <form
      onKeyDown={(e) => {
        if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "s") {
          e.preventDefault();
          save();
        }
      }}
      className={s.form}
      onSubmit={(event) => {
        event.preventDefault();
        if (!owner || pending) return;
        const form = new FormData(event.currentTarget);
        const { repo, notes, lang, code, title } = draft;
        if (repo && !/^https:\/\/github\.com\/[\w.-]+\/[\w.-]+\/?$/.test(repo))
          return notify("Enter a public GitHub repository URL.");
        if (!code.trim() || code.includes("```")) return notify("Enter your code without Markdown fences.");
        const body = [notes.trim(), repo, "```" + lang + "\n" + code + "\n```"].filter(Boolean).join("\n\n");
        if ([...body].length > 5000) return notify("Keep the whole snippet under 5,000 characters.");
        const payload = JSON.stringify([title, body, form.get("room"), form.get("club")]);
        if (retry.current.payload !== payload) retry.current = { payload, id: crypto.randomUUID() };
        start(async () => {
          try {
            const result = await change(
              owner,
              post ? "revise" : "write",
              post
                ? { id: post, body, revision: String(versions.length) }
                : {
                    request: retry.current.id,
                    format: "Snippet",
                    title,
                    body,
                    room: String(form.get("room")),
                    club: String(form.get("club") ?? ""),
                  },
            );
            checkpoint(draft);
            try {
              sessionStorage.removeItem(recovery);
              localStorage.removeItem(key);
            } catch {
              /* Publishing already succeeded. */
            }
            notify(post ? "Revision saved." : "Posted.");
            if (result.id) router.push("/posts/" + result.id);
            router.refresh();
          } catch (e) {
            notify(e instanceof Error ? e.message : "Unable to post.");
          }
        });
      }}
    >
      {!post && (
        <label>
          Title
          <input
            required
            maxLength={150}
            value={draft.title}
            onChange={(e) => set({ ...draft, title: e.target.value })}
          />
        </label>
      )}
      <label>
        Language
        <select value={draft.lang} onChange={(e) => set({ ...draft, lang: e.target.value })}>
          {languages.map((l) => (
            <option key={l}>{l}</option>
          ))}
        </select>
      </label>
      {draft.lang === "Text" && <small>Share an abstract, proposal, project plan or writing draft.</small>}
      {!focus && area()}
      <dialog className={s.fullCode} ref={dialog} aria-label="Focus mode" onClose={() => showFocus(false)}>
        {focus && (
          <>
            {area(true)}
            <p role="status">{message}</p>
          </>
        )}
      </dialog>
      <button type="button" className={s.action} aria-expanded={preview} onClick={() => setPreview(!preview)}>
        {preview ? "Hide preview" : draft.lang === "Text" ? "Preview text" : "Preview code"}
      </button>
      {versions.length > 0 && (
        <label>
          Compare with
          <select value={revision} onChange={(e) => compare(Number(e.target.value))}>
            <option value="-1">Current draft</option>
            {versions.map((_, i) => (
              <option key={i} value={i}>
                Revision {i + 1}
              </option>
            ))}
          </select>
        </label>
      )}
      {revision >= 0 ? (
        <div className={s.compare}>
          <section>
            <h3>Revision {revision + 1}</h3>
            <p>{split(versions[revision]).notes}</p>
            <Code
              lang={split(versions[revision]).lang}
              source={split(versions[revision]).code}
              against={draft.code}
              previous
            />
          </section>
          <section>
            <h3>Current draft</h3>
            <p>{draft.notes}</p>
            <Code source={draft.code} lang={draft.lang} against={split(versions[revision]).code} />
          </section>
        </div>
      ) : (
        preview && <Code lang={draft.lang} source={draft.code} />
      )}
      <label>
        Notes (Markdown)
        <textarea
          value={draft.notes}
          maxLength={2000}
          onChange={(e) => set({ ...draft, notes: e.target.value })}
        />
      </label>
      <label>
        GitHub repository (optional)
        <input type="url" value={draft.repo} onChange={(e) => set({ ...draft, repo: e.target.value })} />
      </label>
      {!post && owner && (
        <>
          <label>
            Room
            <select name="room" defaultValue="dev-room">
              {rooms?.map((x) => (
                <option key={x}>{x}</option>
              ))}
            </select>
          </label>
          <label>
            Club
            <select aria-label="Club" name="club">
              <option value="">No club</option>
              {clubs?.map((x) => (
                <option key={x}>{x}</option>
              ))}
            </select>
          </label>
        </>
      )}
      <small>
        Drafts stay in this browser. Avoid shared devices and private details. A repository link may identify
        you. Published revisions are public.
      </small>
      <div className={s.row}>
        {owner && (
          <>
            <button
              type="button"
              className={s.action}
              aria-pressed={autosave}
              onClick={() => autoSave(!autosave)}
            >
              Autosave in tab · {autosave ? "On" : "Off"}
            </button>
            <button type="button" className={s.action} onClick={() => restore(true)}>
              Recover autosave
            </button>
          </>
        )}
        <button type="button" className={s.action} onClick={save}>
          Save draft
        </button>
        <button type="button" className={s.action} onClick={() => restore()}>
          Load draft
        </button>
        <button
          type="button"
          className={s.action}
          onClick={async () => {
            if (!(await verifyDraftOwner())) return;
            try {
              sessionStorage.removeItem(recovery);
              localStorage.removeItem(key);
              checkpoint({ ...empty, ...(source ? { title: source.title, ...split(source.body) } : {}) });
            } catch {
              return notify("Storage unavailable.");
            }
            autoSave(false);
            notify("Saved draft cleared.");
          }}
        >
          Clear saved draft
        </button>
        {owner && (
          <button disabled={pending} className={s.primary}>
            {pending
              ? "Saving…"
              : post
                ? "Save revision"
                : draft.lang === "Text"
                  ? "Post draft"
                  : "Post snippet"}
          </button>
        )}
      </div>
      <span role="status">{message}</span>
    </form>
  );
}
