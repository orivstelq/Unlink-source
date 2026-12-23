"use client";
import Link from "next/link";
import network from "./network.module.css";
import { Bookmark, Radio } from "lucide-react";
import { useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import type { InteractionState } from "@/types/social";
import type { Viewer } from "./community-controls";
import styles from "./community.module.css";
import reading from "./reading.module.css";
export function InteractionControls({
  id,
  likeCount: initialCount,
  liked: initialLiked,
  saved: initialSaved,
  viewer,
  reply = false,
  unavailable = false,
  compact = false,
}: {
  id: string;
  likeCount: number;
  viewer: Viewer;
  reply?: boolean;
  unavailable?: boolean;
  compact?: boolean;
} & InteractionState) {
  const router = useRouter();
  const busy = useRef(false);
  const notice = useRef<HTMLParagraphElement>(null);
  const [intent, setIntent] = useState<{ kind: string; state: boolean } | null>(null);
  const pending = !!intent;
  const liked = intent?.kind === "like" ? intent.state : initialLiked;
  const saved = intent?.kind === "saved" ? intent.state : initialSaved;
  const likeCount = Math.max(0, initialCount + Number(liked) - Number(initialLiked));
  const [refreshing, refresh] = useTransition();
  const [message, setMessage] = useState("");
  async function desired(kind: "like" | "saved", state: boolean) {
    const removingFromSaved = kind === "saved" && !state && window.location.pathname === "/saved";
    if (busy.current || refreshing) return;
    busy.current = true;
    setIntent({ kind, state });
    setMessage("");
    let removed = false;
    try {
      const response = await fetch(`/api/${reply ? "replies" : "posts"}/${id}/${kind}`, {
        method: state ? "PUT" : "DELETE",
        headers: { "Content-Type": "application/json" },
        body: "{}",
        signal: AbortSignal.timeout(20000),
      });
      const result = await response.json();
      if (!response.ok)
        throw new Error(result.message ?? "The operation could not be confirmed. Retry safely.");
      removed = removingFromSaved;
      setMessage(
        kind === "like"
          ? state
            ? "Signaled."
            : "Signal removed."
          : state
            ? "Added to Reading Queue."
            : "Removed from Reading Queue.",
      );
      refresh(() => {
        router.refresh();
        setIntent(null);
      });
    } catch (error) {
      setIntent(null);
      setMessage(error instanceof Error ? error.message : "Please retry the same operation.");
      requestAnimationFrame(() => notice.current?.focus());
    } finally {
      busy.current = false;
      if (removed) requestAnimationFrame(() => document.getElementById("feed-heading")?.focus());
    }
  }
  const button = compact ? reading.flatButton : `${styles.button} ${styles.secondary}`;
  return (
    <div className={compact ? reading.interactions : undefined}>
      <div className={compact ? reading.inlineControls : styles.tools}>
        {!unavailable && likeCount > 0 && viewer !== "member" && (
          <span className={network.metric}>
            {likeCount} {likeCount === 1 ? "Signal" : "Signals"}
          </span>
        )}
        {viewer === "member" ? (
          <>
            {!unavailable && (
              <button
                className={button}
                title={liked ? "Remove Signal" : "Signal"}
                aria-label={`${liked ? "Remove Signal" : "Signal"} ${reply ? "reply" : "post"}`}
                aria-pressed={liked === true}
                disabled={liked === null}
                aria-disabled={pending || refreshing || liked === null}
                onClick={() => desired("like", !liked)}
              >
                {compact && <Radio size={16} aria-hidden="true" />}
                {likeCount > 0 && <span className={network.metric}>{likeCount}</span>}
                <span className={compact ? reading.actionLabel : undefined}>Signal</span>
                {!compact && (reply ? " reply" : " post")}
              </button>
            )}
            {!reply && (
              <button
                className={button}
                title={saved ? "Unsave" : "Save"}
                aria-label={saved ? "Unsave post" : "Save post"}
                aria-pressed={saved === true}
                disabled={saved === null}
                aria-disabled={pending || refreshing || saved === null}
                onClick={() => desired("saved", !saved)}
              >
                {compact && <Bookmark size={16} aria-hidden="true" />}
                {compact ? (
                  <span className={reading.actionLabel}>{saved ? "Unsave" : "Save"}</span>
                ) : saved ? (
                  "Unsave post"
                ) : (
                  "Save post"
                )}
              </button>
            )}

            {((!unavailable && liked === null) || (!reply && saved === null)) && (
              <span>Interaction state unavailable. Refresh to retry.</span>
            )}
          </>
        ) : viewer === "guest" ? (
          !reply && (
            <Link href="/sign-in" aria-label="Sign in to save" title="Sign in to save">
              <Bookmark size={16} aria-hidden="true" />
            </Link>
          )
        ) : viewer === "onboarding" ? (
          <Link href="/onboarding">Choose a username to interact</Link>
        ) : (
          <span>Interactions are temporarily unavailable.</span>
        )}
      </div>
      <p className={compact ? reading.status : undefined} ref={notice} role="status" tabIndex={-1}>
        {pending || refreshing ? "Saving…" : message}
      </p>
    </div>
  );
}
