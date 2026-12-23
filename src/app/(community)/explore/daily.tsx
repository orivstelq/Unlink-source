import Link from "next/link";
import { ReadingChoices } from "@/components/reading-choices";
import { suggestions } from "@/server/community/recommendations";
import { varied } from "@/lib/recommendations";
import { excerpt } from "@/lib/excerpt";
import s from "../network.module.css";

export async function Daily() {
  const day = Math.floor(new Date().getTime() / 86400000);
  const pool = varied(
    (await suggestions()).filter((p) => !p.resolved && p.format !== "Snippet" && p.format !== "Story"),
    day + 13,
    8,
  );
  const used = new Set<string>();
  const authors = new Set<string>();
  const picks = pool.filter((p) => {
    if (!p.club || used.has(p.club) || authors.has(p.username)) return false;
    used.add(p.club);
    authors.add(p.username);
    return true;
  });
  if (!picks.length) return null;
  return (
    <section className={s.section}>
      <h2>Today’s picks</h2>
      <p><Link prefetch={false} href={"/posts/"+picks[0].id}>{excerpt(picks[0].title)}</Link></p>
      {picks.length>1&&<details>
      <summary>More picks</summary>
      <ReadingChoices
        limit={3}
        items={picks.slice(1).map((p) => ({
          id: p.id,
          updated: p.resolved,
          node: (
            <p key={p.id}>
              <Link href={"/posts/" + p.id} prefetch={false}>
                <strong>{excerpt(p.title)}</strong>
              </Link>
              <br />
              <span className={s.meta}>{excerpt(p.excerpt, 104)}</span>
            </p>
          ),
        }))}
      />
    </details>}</section>
  );
}
