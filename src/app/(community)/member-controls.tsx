"use client";
import { useRouter } from "next/navigation";
import { useState, useRef, useTransition, type ReactNode } from "react";
import { Repeat2 } from "lucide-react";
import s from "./network.module.css";
import { useInteractive } from "@/components/use-interactive";

export async function change(owner: string, op: string, data: Record<string, string>) {
  const r = await fetch("/api/community", {
    method: "POST",
    headers: { "content-type": "application/json", "x-unlinked-profile": owner },
    body: JSON.stringify({ op, ...data }),
    signal: AbortSignal.timeout(15000),
  });
  const result = await r.json();
  if (!r.ok) throw Error(result.message ?? "Could not save. Try again.");
  return result as { id?: string };
}
const optimistic: Record<string, string> = {
  link: "Linked",
  unlink: "Link",
  follow: "Linked",
  unfollow: "Link",
  join: "Joining…",
  leave: "Leaving…",
  finish: "Read",
  unfinish: "Unread",
};
export function Action({
  owner,
  op,
  data = {},
  label,
  children,
  primary = false,
}: {
  owner: string;
  op: string;
  data?: Record<string, string>;
  label: string;
  children?: ReactNode;
  primary?: boolean;
}) {
  const [confirming, confirm] = useState(false);
  const [waiting, start] = useTransition(),
    [message, setMessage] = useState("");
  const retry = useRef({ key: "", id: "" });
  const interactive = useInteractive();
  const router = useRouter();
  return (
    <form
      method="post"
      className={children ? s.form : s.actions}
      onSubmit={(event) => {
        event.preventDefault();
        if (waiting) return;
        if (
          [
            "unlink",
            "unfollow",
            "leave",
            "remove",
            "transfer","club-withdraw","club-unfeature",
            "withdraw",
            "remove-project","remove-blind","discard-blind","release-blind",
            "complete",
          ].includes(op) &&
          !confirming
        ) {
          confirm(true);
          return;
        }
        confirm(false);
        const values = { ...data, ...Object.fromEntries(new FormData(event.currentTarget)) } as Record<
          string,
          string
        >;
        const key = JSON.stringify(values);
        if (op === "draft"||op==="edit-week"||op==="club-draft"||op==="club-edit") {
          for (const field of ["starts", "deadline"])
            if (values[field]) values[field] = new Date(values[field]).toISOString();
          if (values.clubs)
            values.clubs = values.clubs
              .split(",")
              .map((x) => x.trim())
              .filter(Boolean)
              .join(",");
        }
        if (["relay", "write", "draft","club-draft","submit-blind", "assess", "entry", "review-code"].includes(op)) {
          if (retry.current.key !== key) retry.current = { key, id: crypto.randomUUID() };
          values.request = retry.current.id;
        }
        setMessage("");
        start(async () => {
          try {
            const result = await change(owner, op, values);
            if (op !== "draft" && op!=="club-draft") retry.current.key = "";
            setMessage(
              op === "join"
                ? "Request saved."
                : op === "report"
                  ? "Reported."
                  : op === "referral"
                    ? "Request sent."
                    : op === "link" || op === "follow"
                      ? "Linked."
                      : op === "unlink" || op === "unfollow"
                        ? "Unlinked."
                        : op === "unpin"
                          ? "Unpinned."
                          : op === "pin"
                            ? "Pinned."
                            : op === "draft"
                              ? "Draft saved. Review it below."
                              : "Saved.",
            );
            if (result.id) router.push("/posts/" + result.id);
            else router.refresh();
          } catch (e) {
            setMessage(e instanceof Error ? e.message : "Please retry.");
          }
        });
      }}
    >
      {children}
      <button
        type="submit"
        className={primary ? s.primary : s.action}
        aria-label={!confirming && op === "unlink" ? "Linked · Unlink" : undefined}
        disabled={!interactive || waiting}
      >
        {op === "relay" && <Repeat2 size={15} aria-hidden="true" />}
        {waiting ? (
          (optimistic[op] ?? "Saving…")
        ) : confirming ? (
          "Confirm " + label.toLowerCase()
        ) : op === "unlink" ? (
          <>
            <span className={s.connected}>Linked</span>
            <span className={s.disconnect}>Unlink</span>
          </>
        ) : (
          label
        )}
      </button>
      {confirming && (
        <button type="button" className={s.action} onClick={() => confirm(false)}>
          Cancel
        </button>
      )}
      <small role="status">{message}</small>
    </form>
  );
}
export function Relay({ owner, id, relayed }: { owner: string; id: string; relayed?: boolean }) {
  return relayed ? (
    <Action owner={owner} op="unrelay" data={{ id }} label="Undo Relay" />
  ) : (
    <details className={s.relay}>
      <summary>
        <Repeat2 size={16} aria-hidden="true" />
        Relay
      </summary>
      <Action owner={owner} op="relay" label="Relay post" data={{ id }}>
        <label>
          Commentary (optional public reply)
          <textarea name="body" maxLength={2000} />
        </label>
        <label>
          Club or Room (choose one, or leave blank for your profile)
          <input placeholder="Club address, e.g. kernel" name="club" maxLength={40} />
        </label>
        <label>
          Room address, e.g. dev-room
          <input name="room" maxLength={40} />
        </label>
      </Action>
    </details>
  );
}
