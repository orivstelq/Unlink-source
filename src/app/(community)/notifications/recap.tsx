import {excerpt} from "@/lib/excerpt";
import Link from "next/link";
import { countLabel } from "@/lib/count-label";
import { recap } from "@/server/community/contributions";
import { scores } from "@/server/community/network";
import { LocalTime } from "@/components/local-time";
import { ReadingHistory, ResumeStory } from "@/components/reading-history";
import s from "../network.module.css";
export async function Recap({ range, name }: { range?: string | string[]; name: string }) {
  const days = typeof range === "string" && ["0", "7", "30", "90"].includes(range) ? Number(range) : 7;
  const [r, ...boards] = await Promise.all([recap(days), scores("week"), scores("previous"), scores("all")]);
  return (
    <section id="contributions" className={s.section}>
      <h2>Your contributions</h2>
      {!!r.week && <p>
        {countLabel(r.week, "contribution")} this week ·{" "}
        {countLabel(boards[0].find((x) => x.username === name)?.credits ?? 0, "Credit")}
      </p>}
      <nav aria-label="Contribution period" className={s.sections}>
        {[7, 30, 90, 0].map((n) => (
          <Link
            key={n}
            aria-current={n === days ? "page" : undefined}
            href={"/notifications?days=" + n + "#contributions"}
          >
            {n ? n + " days" : "All time"}
          </Link>
        ))}
      </nav>
      {(r.posts+r.replies+r.received+r.helpful+r.signals+r.resolved+r.club+r.entries)>0 && <dl className={s.stats}>
        {Object.entries({
          Posts: r.posts,
          "Replies written": r.replies,
          "Replies received": r.received,
          "Replies with Signals": r.helpful,
          "Signals earned": r.signals,
          Resolved: r.resolved,
          "Club contributions": r.club,
          "Challenge entries": r.entries,
        }).map(([k, v]) => (
          <div key={k}>
            <dt>{k}</dt>
            <dd>{v}</dd>
          </div>
        ))}
      </dl>}
      {r.best && (
        <p>
          Most signaled · <Link href={"/posts/" + r.best.id}>{excerpt(r.best.title)}</Link>
        </p>
      )}
      <details className={s.toggle}>
        <summary>Credit history</summary><p>Repeat posts don’t count twice. A helpful reply on a new day can count even if nobody Signals it.</p>
        {boards.map((rows, i) => {
          const score = rows.find((x) => x.username === name);
          return (
            <p key={i}>
              <strong>
                {["This week", "Previous week", "All time"][i]} · {countLabel(score?.credits ?? 0, "Credit")}
              </strong>
              {score && (
                <>
                  <br />
                  {countLabel(score.signals, "eligible Signal")} · {countLabel(score.helpful, "day")} helping
                  · {countLabel(score.reviewed, "reviewed contribution")} ·{" "}
                  {countLabel(score.days, "active day")}
                </>
              )}
            </p>
          );
        })}
        <small>
          Scores reflect contributions still visible today. Support counts once per person in each category.{" "}
          <Link href="/standings#credits">How Credits work</Link>
        </small>
        {!!r.events?.length && (
          <>
            <h3>Balance changes</h3>
            {r.events.map((x, i) => (
              <p key={i}>
                <LocalTime value={x.date} /> · {x.reason} · {x.amount > 0 ? "+" : ""}
                {x.amount}
              </p>
            ))}
          </>
        )}
        {!!r.credits.length && <h3>Current awards and adjustments</h3>}
        {r.credits.map((x, i) => (
          <p key={i}>
            <LocalTime value={x.date} short /> · {x.reason} · {x.amount > 0 ? "+" : ""}
            {x.amount}
          </p>
        ))}
        {r.referral && <p>Referral · {r.referral}</p>}
      </details>
      {!!r.history.length && (
        <details className={s.toggle}>
          <summary>Contribution history</summary>
          {r.history.map((item, i) => (
            <p key={i}>
              <LocalTime value={item.date} short /> · <Link href={"/posts/" + item.id}>{excerpt(item.title)}</Link>
              {!!item.signals && " · " + countLabel(item.signals, "Signal")}
            </p>
          ))}
        </details>
      )}
      <ReadingHistory />
      <ResumeStory />
      <div className={s.row}>
        <Link href="/saved">Reading Queue</Link>
        <Link href="/workbench">Snippets and drafts</Link>
      </div>
    </section>
  );
}
