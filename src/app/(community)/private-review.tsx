import { headers } from "next/headers";
import { currentIdentity } from "@/server/auth/identity";
import { getModerationDatabase, getWriterDatabase, runtimeDatabaseTarget } from "@/server/db/clients";
import { Action } from "./member-controls";
import s from "./network.module.css";

type Request = { id: string; title: string; body: string; notes?: string[] };
type Queue = { mine: Request[]; queue: Request[] };

export async function PrivateReview({ owner, moderate = false }: { owner: string; moderate?: boolean }) {
  const { sessionId } = await currentIdentity(await headers());
  const db = await (moderate ? getModerationDatabase : getWriterDatabase)(runtimeDatabaseTarget());
  if (moderate) {
    const [{ items }] = await db.$queryRaw<
      { items: Request[] }[]
    >`SELECT community.blind(${sessionId}::uuid,'inspect','{}') AS items`;
    return (
      <>
        <h1>Private review moderation</h1>
        {!items.length && <p>No open requests.</p>}
        {items.map((r) => (
          <article className={s.section} key={r.id}>
            <h2>{r.title}</h2>
            <p>{r.body}</p>
            {r.notes?.map((n, i) => (
              <p key={i}>{n}</p>
            ))}
            <Action owner={owner} op="remove-blind" data={{ id: r.id }} label="Remove request and feedback" />
          </article>
        ))}
      </>
    );
  }
  const [{ items }] = await db.$queryRaw<
    { items: Queue }[]
  >`SELECT community.blind(${sessionId}::uuid,'queue','{}') AS items`;
  return (
    <>
      <p>
        Only eligible members can review. We hide names and exclude linked members and clubmates. Your words
        can still give you away.
      </p>
      <details className={s.toggle} key={items.mine.length}>
        <summary>Request blind feedback</summary>
        <Action owner={owner} op="submit-blind" label="Submit for review">
          <label>
            Title
            <input name="title" required minLength={3} maxLength={140} />
          </label>
          <label>
            What would you like reviewed?
            <textarea required name="body" minLength={60} maxLength={2000} />
          </label>
          <small>
            Leave out links, names and handles. Moderators can inspect requests and feedback. Nothing goes
            public unless you choose to publish after review.
          </small>
        </Action>
      </details>
      {items.mine.map((r) => (
        <section key={r.id} className={s.section}>
          <small>Your request</small>
          <h2>{r.title}</h2>
          {r.notes?.length ? (
            <>
              {r.notes.map((n, i) => (
                <p key={i}>{n}</p>
              ))}
              <p>
                Publishing shares your original text under your username. Private feedback will be erased.
              </p>
              <Action owner={owner} op="release-blind" label="Publish with byline" data={{ id: r.id }} />
            </>
          ) : (
            <p>Waiting for feedback.</p>
          )}
          <Action owner={owner} op="discard-blind" label="Delete private request" data={{ id: r.id }} />
        </section>
      ))}
      {items.queue.map((r) => (
        <article className={s.section} key={r.id}>
          <h2>{r.title}</h2>
          <p style={{ whiteSpace: "pre-wrap" }}>{r.body}</p>
          <Action owner={owner} op="note-blind" data={{ id: r.id }} label="Send private feedback">
            <label>
              What works and what would you change?
              <textarea name="body" required minLength={60} maxLength={2000} />
            </label>
            <small>One response per person. Leave out identifying details and links.</small>
          </Action>
        </article>
      ))}
      {!items.queue.length && <p>No private requests for you right now.</p>}
    </>
  );
}
