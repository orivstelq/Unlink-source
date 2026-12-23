import {replyPreviews} from "@/server/community/recommendations";
import {suggestions} from "@/server/community/recommendations";
import {excerpt} from "@/lib/excerpt";
import {welcome} from "@/lib/recommendations";
import Link from "next/link";
import { redirect } from "next/navigation";
import { ArrowUpRight } from "lucide-react";
import { directory, member } from "@/server/community/network";
import {briefs} from "@/server/community/contributions";
import { NewYork } from "@/components/new-york";
import { Emblem } from "@/components/identity-mark";
import { EntryView } from "./entry-view";
import s from "./entry.module.css";
export const dynamic = "force-dynamic";
export default async function Home() {
  const { viewer } = await member();
  if (viewer === "member") redirect("/feed");
  const [posts, clubs] = await Promise.all([suggestions(), directory()]).catch(
    () => [[], []] as const,
  );
  const weekly=(await briefs().catch(()=>[])).find(b=>b.kind==="weekly"&&b.homepage&&b.state==="Open");
  const picks = welcome(posts.filter(p=>p.id!==weekly?.post),Math.floor(new Date().getTime()/21600000)%Math.max(1,posts.length));
  if(!weekly){
    const remaining=posts.filter(p=>!picks.some(x=>x.username===p.username||x.club===p.club)&&!["Career","Snippet"].includes(p.format??""));
    const extra=remaining.find(p=>!p.title.endsWith("?")||!picks.at(-1)?.title.endsWith("?"))??remaining[0];
    if(extra)picks.push(extra);
  }
  const preview=(await replyPreviews(picks).catch(()=>new Map())).values().next().value;
  return (
    <EntryView
      signedIn={viewer === "onboarding"}
      community={
        (picks.length||weekly) ? (
          <section className={s.preview} aria-labelledby="community-label">
            <div className={s.liveTitle}>
              <h2 id="community-label">In the community</h2>
              <NewYork />
            </div>
            <ul>
              {weekly&&<li><Link href={"/posts/"+weekly.post}><span>Weekly Question</span><strong>{weekly.title}</strong></Link></li>}
              {picks.map((p) => (
                <li key={p.id}>
                  <Link href={"/posts/" + p.id}>
                    <span className={s.byline}>
                      {p.club && <Emblem size={19} slug={p.club} />}
                      {clubs.find((c) => c.slug === p.club)?.name ?? p.format}{" "}
                      <span>
                        · @{p.username}

                      </span>
                    </span>
                    <strong>{excerpt(p.title)}</strong>
                    <p>{excerpt(p.excerpt,154)}</p>
                    <ArrowUpRight size={17} aria-hidden="true" />
                  </Link>{preview?.root===p.id&&<a className={s.response} href={"/posts/"+p.id+"?reply="+preview.id+"#reply-"+preview.id}>{preview.example?"Founding reply":"Reply"} · @{preview.username} · {excerpt(preview.excerpt,110)}</a>}
                </li>
              ))}
            </ul>
            <footer className={s.more}>{picks.some(p=>p.example) && <small><Link href="/guidelines#library">About the founding library</Link></small>}
            <Link className={s.all} href="/feed">
              All discussions <ArrowUpRight size={16} />
            </Link>
          </footer></section>
        ) : undefined
      }
    />
  );
}
