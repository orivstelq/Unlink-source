"use client";

import { appendUpdate, updateBreak } from "@/lib/follow-ups";
import { useId, useRef, useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { LOOP_LABELS, discussionInput, type OpenLoop } from "@/lib/discussion-policy";
import controls from "./engagement.module.css";
import styles from "./discussion.module.css";

async function submitDiscussion(id: string, profileId: string, body: Record<string, unknown>) {
  const response = await fetch(`/api/posts/${id}/loop`, {
    method: "POST",
    headers: { "Content-Type": "application/json", "X-Unlinked-Profile": profileId },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(15000),
  });
  if (!response.ok) {
    const result = await response.json();
    throw new Error(result.message ?? "The discussion change could not be confirmed.");
  }
  return response.json() as Promise<{ version?: number }>;
}

export function FollowDiscussion({
  id,
  profileId,
  following,
}: {
  id: string;
  profileId: string;
  following: boolean;
}) {
  const [active, setActive] = useState(following);
  const [pending, setPending] = useState(false);
  const [feedback, setFeedback] = useState("");
  const busy = useRef(false);

  async function change() {
    if (busy.current) return;
    busy.current = true;
    setPending(true);
    setFeedback("");
    try {
      await submitDiscussion(id, profileId, { action: "follow", following: !active });
      setActive(!active);
      window.dispatchEvent(new CustomEvent("unlink:reply-subscription-changed",{detail:id}));
      try {const channel=new BroadcastChannel("unlink:reply-reads:"+profileId);channel.postMessage(id);channel.close();} catch { /* Other tabs refresh on focus. */ }
      setFeedback(active ? "Discussion unlinked." : "Linked. Updates will appear in Activity.");
    } catch (error) {
      setFeedback(error instanceof Error ? error.message : "Could not change this follow.");
    } finally {
      busy.current = false;
      setPending(false);
    }
  }
  return (
    <div className={styles.row}>
      <button
        type="button"
        className={controls.button}
        disabled={pending}
        aria-pressed={active}
        onClick={change}
      >
        {active ? "Unlink discussion" : "Link discussion"}
      </button>
      <span className={styles.feedback} role="status">
        {feedback}
      </span>
    </div>
  );
}

export function LoopEditor({
  id,
  profileId,
  loop,
  crossroads,
}: {
  id: string;
  profileId: string;
  loop: OpenLoop | null;
  crossroads: boolean;
}) {
  const router = useRouter();
  const [state, setState] = useState(loop?.state ?? "pending");
  const [expanded, setExpanded] = useState(false);
  const editorId = useId();
  const [adding, append] = useState(false);
  const [entry, write] = useState("");
  const [note, setNote] = useState(loop?.note ?? "");
  const [version, setVersion] = useState(loop?.version ?? 0);
  const [pending, setPending] = useState(false);
  const [feedback, setFeedback] = useState<{ text: string; failed?: boolean } | null>(null);
  const busy = useRef(false);
  const notice = useRef<HTMLParagraphElement>(null);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy.current) return;
    const body = {
      action: "update",
      version,
      state,
      note: state === "pending" ? "" : adding ? appendUpdate(note, entry) : note,
    };
    busy.current = true;
    setPending(true);
    setFeedback(null);
    try {
      discussionInput(body);
      const result = await submitDiscussion(id, profileId, body);
      // Identical submissions are safe. Reload canonical state after a successful save.
      if (typeof result.version === "number") setVersion(result.version);
      setNote(body.note);
      append(false);
      write("");
      setExpanded(false);
      setFeedback({ text: "Discussion status saved." });
      router.refresh();
    } catch (error) {
      setFeedback({
        text: error instanceof Error ? error.message : "Could not save the discussion status.",
        failed: true,
      });
    } finally {
      busy.current = false;
      setPending(false);
      requestAnimationFrame(() => notice.current?.focus());
    }
  }

  return (
    <div>
      <button
        type="button"
        className={controls.button}
        aria-expanded={expanded}
        aria-controls={editorId}
        onClick={() => {
          append(false);
          setExpanded(!expanded || adding);
        }}
      >
        {crossroads ? "Mark this decision as pending" : loop ? "Edit follow-up" : "Add a follow-up"}
      </button>
      {!crossroads && loop && (
        <button
          type="button"
          className={controls.button}
          disabled={pending}
          aria-expanded={adding && expanded}
          onClick={() => {
            if (adding && expanded) {
              setExpanded(false);
              append(false);
              return;
            }
            setState("updated");
            append(true);
            setExpanded(true);
          }}
        >
          Add an update
        </button>
      )}
      <div id={editorId}>
        {expanded && (
          <form className={styles.form} onSubmit={submit} aria-busy={pending}>
            {crossroads ? (
              <p className={styles.meta}>Publish your outcome from the existing Crossroads editor.</p>
            ) : (
              <>
                <div className={styles.row}>
                  {(["Still working on it", "Tried this", "Changed my mind", "Solved"] as const).map(
                    (hint) => (
                      <button
                        type="button"
                        className={controls.button}
                        key={hint}
                        disabled={pending}
                        onClick={() => {
                          setState(hint === "Solved" ? "resolved" : "updated");
                          const prefix = {
                            "Still working on it": "Still working on it. ",
                            "Changed my mind": "I changed my mind because ",
                            "Tried this": "I tried ",
                            Solved: "What worked for me was ",
                          }[hint];
                          if (adding && !entry) write(prefix);
                          else if (!adding && !note) setNote(prefix);
                        }}
                      >
                        {hint}
                      </button>
                    ),
                  )}
                </div>
                <label>
                  Discussion status
                  <select
                    aria-label="Discussion status"
                    disabled={pending}
                    value={state}
                    onChange={(event) => setState(event.target.value as OpenLoop["state"])}
                  >
                    {Object.entries(LOOP_LABELS).map(([key, label]) => (
                      <option key={key} value={key}>
                        {label}
                      </option>
                    ))}
                  </select>
                </label>
                {state !== "pending" && (
                  <label>
                    {adding ? "What changed?" : "Follow-up (optional)"}
                    <textarea
                      name="note"
                      required={adding}
                      maxLength={adding && note ? Math.max(0, 1000 - note.length - updateBreak.length) : 1000}
                      value={adding ? entry : note}
                      onChange={(event) => (adding ? write : setNote)(event.target.value)}
                      disabled={pending}
                    />
                  </label>
                )}
                <p className={styles.meta}>
                  {state === "pending" && note
                    ? "Saving as pending removes your public follow-up."
                    : adding
                      ? "This adds to your public follow-up. " +
                        Math.max(0, 1000 - appendUpdate(note, entry).length) +
                        " characters left."
                      : "Follow-ups are public. Leave out private details."}
                </p>
              </>
            )}
            <button
              className={controls.button}
              disabled={pending || (adding && (!entry.trim() || state === "pending"))}
            >
              {crossroads ? "Mark pending" : adding ? "Share update" : "Save follow-up"}
            </button>
          </form>
        )}
      </div>
      <p className={styles.feedback} ref={notice} tabIndex={-1} role={feedback?.failed ? "alert" : "status"}>
        {feedback?.text}
      </p>
    </div>
  );
}

export function MarkDiscussionRead({
  id,
  profileId,
  version,
  unread,
  onRead,
}: {
  id: string;
  profileId: string;
  version: number;
  unread: boolean;
  onRead: () => Promise<unknown>;
}) {
  const [pending, setPending] = useState(false);
  const [failed, setFailed] = useState(false);
  const [marked, setMarked] = useState(false);
  const notice = useRef<HTMLSpanElement>(null);
  async function mark() {
    setPending(true);
    setFailed(false);
    try {
      await submitDiscussion(id, profileId, { action: "read", version });
      setMarked(true);
      requestAnimationFrame(() => notice.current?.focus());
      await onRead();
    } catch {
      setFailed(true);
    } finally {
      setPending(false);
    }
  }
  return (
    <div className={styles.row}>
      {unread && !marked && (
        <button type="button" className={controls.button} onClick={mark} disabled={pending}>
          Mark as read
        </button>
      )}
      {marked && (
        <span ref={notice} tabIndex={-1} role="status">
          Marked as read.
        </span>
      )}
      {failed && <span role="alert">Could not mark this notification as read.</span>}
    </div>
  );
}
