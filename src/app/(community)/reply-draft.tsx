"use client";
import { useEffect, useState } from "react";
import { activePublicProfile, RECOVERY_CLEARED_EVENT } from "@/lib/interview-recovery-client";
import { replyInput } from "@/lib/social-policy";
import s from "./reading.module.css";
const key = "unlink:reply-in-tab";
export function discardReply(owner: string, root: string) {
  try {
    const current = JSON.parse(sessionStorage.getItem(key) ?? "null");
    if (current?.owner === owner && current?.root === root) sessionStorage.removeItem(key);
  } catch {}
}
export function ReplyDraft({
  owner,
  root,
  draft,
  parent,
  restore,
}: {
  owner: string;
  root: string;
  draft: string;
  parent?: string;
  restore: (text: string, id?: string) => boolean;
}) {
  const [found, show] = useState(false),
    [message, say] = useState("");
  useEffect(() => {
    function clear() {
      show(false);
      say("");
      try {
        sessionStorage.removeItem(key);
      } catch {}
    }
    window.addEventListener(RECOVERY_CLEARED_EVENT, clear);
    const frame = requestAnimationFrame(() => {
      try {
        const row = JSON.parse(sessionStorage.getItem(key) ?? "null");
        if (
          row &&
          (row.owner !== owner ||
            !Number.isSafeInteger(row.at) ||
            Date.now() - row.at > 86400000 ||
            row.at > Date.now())
        )
          clear();
        else show(row?.root === root);
      } catch {}
    });
    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener(RECOVERY_CLEARED_EVENT, clear);
    };
  }, [owner, root]);
  async function act(save: boolean) {
    try {
      if ((await activePublicProfile()) !== owner) throw Error();
      if (save) {
        const prior = JSON.parse(sessionStorage.getItem(key) ?? "null");
        if (
          prior?.owner === owner &&
          prior.root !== root &&
          !window.confirm("Replace the reply draft from another discussion in this tab?")
        )
          return;
        replyInput({ body: draft, parentId: parent });
        sessionStorage.setItem(key, JSON.stringify({ owner, root, text: draft, parent, at: Date.now() }));
        say("Draft saved in this tab for up to a day.");
        show(true);
      } else {
        const row = JSON.parse(sessionStorage.getItem(key) ?? "null");
        if (
          row?.owner !== owner ||
          row?.root !== root ||
          !Number.isSafeInteger(row.at) ||
          Date.now() - row.at > 86400000 ||
          row.at > Date.now()
        )
          throw Error();
        const input = replyInput({ body: row.text, parentId: row.parent });
        if (!restore(input.body, input.parentId ?? undefined)) {
          say("Open the original reply before continuing this draft.");
          return;
        }
        say("Draft restored.");
      }
    } catch {
      say("Couldn’t access the draft. Check your account and browser storage.");
    }
  }
  return (
    <div className={s.draft}>
      {draft.trim() && (
        <button type="button" className={s.flatButton} onClick={() => void act(true)}>
          Save in this tab
        </button>
      )}
      {found && (
        <>
          {!draft && (
            <button type="button" className={s.flatButton} onClick={() => void act(false)}>
              Continue reply
            </button>
          )}
          <button
            type="button"
            className={s.flatButton}
            onClick={() => {
              discardReply(owner, root);
              show(false);
              say("Draft cleared.");
            }}
          >
            Discard saved reply
          </button>
        </>
      )}
      <small role="status">{message}</small>
    </div>
  );
}
