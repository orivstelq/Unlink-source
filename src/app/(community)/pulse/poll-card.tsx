"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import type { PulsePoll } from "@/lib/engagement-policy";
import styles from "../engagement.module.css";

export function PollCard({ poll, profileId }: { poll: PulsePoll; profileId: string }) {
  const router = useRouter();
  const [voted, setVoted] = useState(poll.voted);
  const [choice,selectChoice]=useState<number|null>(null);
  const [remaining,setRemaining]=useState<number|null>(null);
  useEffect(()=>{
    if(!poll.active)return;
    const stop=Date.parse(poll.day+"T00:00:00Z")+86400000;
    const update=()=>setRemaining(Math.max(0,Math.ceil((stop-Date.now())/60000)));
    const frame=requestAnimationFrame(update);
    const timer=window.setInterval(update,15000);
    return ()=>{cancelAnimationFrame(frame);clearInterval(timer)};
  },[poll.active,poll.day]);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const busy = useRef(false);
  const feedback = useRef<HTMLParagraphElement>(null);

  async function vote(choice: number) {
    if (busy.current || voted) return;
    busy.current = true;
    setPending(true);
    setError("");
    try {
      const response = await fetch("/api/pulse/vote", {
        method: "POST", headers: { "Content-Type": "application/json", "X-Unlinked-Profile": profileId },
        body: JSON.stringify({ pollId: poll.id, choice }), signal: AbortSignal.timeout(15000),
      });
      if (!response.ok) throw new Error((await response.json()).message);
      setVoted(true);
      router.refresh();
    } catch (cause) {
      setError(cause instanceof Error && cause.message ? cause.message : "Your vote could not be confirmed. Try the same answer again.");
    } finally {
      busy.current = false;
      setPending(false);
      requestAnimationFrame(() => feedback.current?.focus());
    }
  }

  return <article className={styles.poll} aria-labelledby={`pulse-${poll.id}`}>
    <time className={styles.label} dateTime={poll.day}>{poll.active ? "Today’s Pulse" : poll.day + " UTC"}</time>
    {poll.active&&remaining!==null&&<p className={styles.muted}>{remaining>0?`Next question in ${Math.floor(remaining/60)}h ${remaining%60}m`:"The poll has closed. Refresh for the next question."}</p>}
    <h2 id={`pulse-${poll.id}`}>{poll.question}</h2>
    {poll.active && !voted && !poll.voted && <>
      <p className={styles.muted}>Choose one answer. Your vote is final.</p>
      <div className={styles.choices} aria-busy={pending}>
        {poll.options.map((option, index) => <button key={option} type="button" className={styles.choice} aria-pressed={choice===index+1} disabled={pending||remaining===0} onClick={() => selectChoice(index+1)}>{option}</button>)}
      </div>
      <button type="button" className={styles.button} disabled={choice===null||pending||remaining===0} onClick={()=>choice!==null&&void vote(choice)}>Submit vote</button>
    </>}
    {!poll.active && <ul className={styles.results} aria-label={poll.results ? "Rounded results" : "Poll answers"}>
      {poll.options.map((option, index) => <li key={option} className={styles.result}>
        <span>{option}</span>
        {poll.results && <><strong>{poll.results[index]}%</strong><span className={styles.bar} aria-hidden="true"><span style={{ width: `${poll.results[index]}%` }}/></span></>}
      </li>)}
    </ul>}
    <p className={styles.feedback} ref={feedback} tabIndex={-1} role={error ? "alert" : "status"}>
      {error || (pending?"Recording vote…":poll.active && (voted || poll.voted) ? "Vote recorded. Check the archive after the poll closes." :
        !poll.active && !poll.results ? "Results are private because participation was too low." : "")}
    </p>
  </article>;
}
