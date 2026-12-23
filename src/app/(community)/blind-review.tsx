"use client";
import Link from "next/link";
import { useRef, useState } from "react";
import s from "./network.module.css";

export function Review({ id }: { id: string }) {
  const retry = useRef({ text: "", key: "" });
  const [pending, wait] = useState(false);
  const [message, notify] = useState("");
  const [done, complete] = useState(false);
  if (done)
    return (
      <p role="status">
        Review posted. <Link href={"/posts/" + id + "#replies"}>See the author and discussion</Link>
      </p>
    );
  return (
    <form
      className={s.form}
      onSubmit={async (event) => {
        event.preventDefault();
        if (pending) return;
        const text = String(new FormData(event.currentTarget).get("feedback") ?? "").trim();
        if (text.length < 60) {
          notify("Give the author at least 60 characters of feedback.");
          return;
        }
        if (text !== retry.current.text) retry.current = { text, key: crypto.randomUUID() };
        wait(true);
        notify("");
        try {
          const response = await fetch("/api/posts/" + id + "/replies", {
            method: "POST",
            headers: { "Content-Type": "application/json", "Idempotency-Key": retry.current.key },
            body: JSON.stringify({ body: text }),
            signal: AbortSignal.timeout(20000),
          });
          if (!response.ok) {
            notify("Could not post this review. Check your session and try again.");
            return;
          }
          complete(true);
        } catch {
          notify("Could not confirm your reply. Retry with the same text.");
        } finally {
          wait(false);
        }
      }}
    >
      <label>
        What works and what would you change?
        <textarea name="feedback" required minLength={60} maxLength={2000} disabled={pending} />
      </label>
      <small>
        Your feedback is a public reply under your username. References in the text may identify the author.
      </small>
      <button type="submit" className={s.primary} disabled={pending}>
        {pending ? "Posting…" : "Post review"}
      </button>
      <span role="status">{message}</span>

    </form>
  );
}
