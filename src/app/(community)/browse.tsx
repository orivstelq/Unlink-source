import Link from "next/link";
import { redirect } from "next/navigation";
import { selection, member } from "@/server/community/network";
import { FeedNav } from "./feed-nav";
import { Stream } from "./network";
import {PrivateReview} from "./private-review";
import { Review } from "./blind-review";
import { Prose } from "./prose";
import s from "./network.module.css";
export const views = {
  linked: "Linked",
  trending: "Trending",
  underrated: "Underrated",
  unanswered: "Unanswered",
  late: "Late Night",
  review: "Blind Review",
  random: "Random",
  research: "Research",
  projects: "Build Logs",
  capsules: "Time Capsule",
  reading: "Editorial",
};
export function BrowseLinks() {
  return (
    <details className={s.toggle}>
      <summary>More ways to explore</summary>
      <nav className={s.controls}>
        {Object.entries(views).map(([view, label]) => (
          <Link key={view} prefetch={false} href={"/feed?view=" + view}>
            {label}
          </Link>
        ))}
      </nav>
    </details>
  );
}
export async function Browse({ view,club }: { view: keyof typeof views;club?:string }) {
  const { profile } = await member();
  const options =
    view === "research"
      ? { format: "Research" }
      : view === "projects"
        ? { format: "Build log" }
        : view === "reading"
          ? { format: "Editorial" }
          : { view,club:view==="unanswered"?club:undefined };
  if (view === "random") {
    const [p] = await selection({ view, limit: 1 });
    if (p) redirect("/posts/" + p.id);
  }
  return (
    <>
      <FeedNav view={view} />
      <h1 className={view === "linked" || view === "trending" ? "visually-hidden" : s.section}>
        {views[view]}
      </h1>
      {view !== "linked" && view !== "trending" && <Link href="/feed">Reset to latest</Link>}
      {(view === "linked" || view === "capsules") && !profile ? (
        <div className={s.section}><p>{view==="linked"?"Posts from people and clubs you link appear here.":"Return to your time capsules."}</p><Link href="/sign-in">Sign in to continue</Link> · <Link href="/feed">Browse latest</Link></div>
      ) : view === "review" ? (
        <>
          {profile?<PrivateReview owner={profile.id}/>:<Link href="/sign-in">Sign in for private reviews</Link>}
          <h2 className={s.section}>Public posts · Byline hidden</h2>
          <p>These posts already show the author elsewhere. Feedback here is public.</p>
          {(await selection(options))
            .filter((p) => p.author.id !== profile?.id)
            .map((post) => (
              <article key={post.id} className={s.section}>
                <h2>{post.title}</h2>
                <Prose text={post.body} />
                {profile ? <Review id={post.id} /> : <Link href="/sign-in">Sign in to give feedback</Link>}
              </article>
            ))}
          <p>
            <Link href={profile ? "/feed?compose=peer-review#compose-heading" : "/sign-in"}>Request public peer review</Link>
          </p>
        </>
      ) : (
        <Stream options={options} />
      )}
    </>
  );
}
