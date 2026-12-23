import {Recommendation, RecommendationPreferences, MuteTopic} from "./recommendation";
import { discoveryPreferences } from "@/server/community/reader-preferences";
import { emptyDiscovery, recommendationTopic } from "@/lib/reader-preferences";
import {ReadingChoices} from "@/components/reading-choices";
import {Opinions} from "../opinions";
import { PreviewReply } from "../preview-reply";
import { publicDb } from '@/server/community/network';
import { discoveryMix } from "@/lib/recommendations";
import { Surprise } from "../surprise";
import { suggestions, replyPreviews } from "@/server/community/recommendations";
import { listPublicPosts } from "@/server/db/content";
import { runtimeDatabaseTarget } from "@/server/db/clients";
import { CommunityPicks } from "@/components/community-picks";
import { FeedNav, formats } from "../feed-nav";
import { Stream } from "../network";
import s from "../social.module.css";
import { Browse, views } from "../browse";
import Link from "next/link";
import { headers } from "next/headers";
import { AccountAccessError, currentPublicProfile } from "@/server/auth/identity";
import { discoverDiscussions } from "@/server/community/discussions";
import { withViewer } from "@/server/community/social";
import type { PublicPost, PublicProfile } from "@/types/public";
import type { Viewer } from "../community-controls";
import { FeedView, type Search } from "../feed-view";
import { PostCard } from "../post-card";
import { RevealTeaser } from "../weekly-reveal/teaser";
import reading from "../reading.module.css";

export default async function Feed({ searchParams }: { searchParams: Search }) {
  const search = await searchParams;
  if (search.view === "filter") {
    const slug = (v: unknown) => (typeof v === "string" && /^[a-z0-9-]{1,64}$/.test(v) ? v : undefined);
    const options = {
      format: formats.find((f) => f === search.format),
      club: slug(search.club),
      field: slug(search.field),
      room: slug(search.room),
      days: ["1", "7", "30"].includes(String(search.days)) ? Number(search.days) : 0,
    };
    return (
      <>
        <FeedNav view="filter" key={JSON.stringify(options)} selected={options} />
        <h1 className={s.sectionTitle}>Filtered posts</h1>
        <p>
          {[
            options.format,
            options.club,
            options.room,
            options.field,
            options.days ? options.days + " days" : null,
          ]
            .filter(Boolean)
            .join(" · ")}{" "}
          <Link href="/feed">Reset</Link>
        </p>
        <Stream options={options} />
      </>
    );
  }
  if (typeof search.view === "string" && Object.hasOwn(views, search.view))
    return <Browse view={search.view as keyof typeof views} club={typeof search.club==="string"&&/^[a-z0-9-]{1,64}$/.test(search.club)?search.club:undefined} />;
  if (search.view !== "discover" || Object.keys(search).length !== 1)
    return <FeedView searchParams={searchParams} />;
  const requestHeaders = await headers();
  let profile: PublicProfile | null = null;
  let viewer: Viewer = "unavailable";
  try {
    profile = await currentPublicProfile(requestHeaders);
    viewer = profile ? "member" : "onboarding";
  } catch (error) {
    if (error instanceof AccountAccessError && error.status === 401) viewer = "guest";
  }
  const [ranked,picks,front,prefs]=await Promise.all([
    discoverDiscussions("ranked", profile ? requestHeaders : undefined), suggestions(),
    publicDb().then(db=>db.$queryRaw<{id:string}[]>`SELECT community.feed_ids(NULL,NULL,NULL,20) id`), profile?discoveryPreferences():emptyDiscovery
  ]);
  const latest=new Set(front.map(x=>x.id));
  const interest=new Set(picks.filter(p=>p.interest).map(p=>p.id));
  const eligible=ranked.filter(p=>!prefs.dismissed.includes(p.id)&&!prefs.muted.includes(recommendationTopic(p))&&!prefs.muted.includes("room:"+p.room.slug)).map(p=>({...p,username:p.author.username,interest:interest.has(p.id)}));
  // Add only already eligible founding rows. Never bypass member ranking or blocks.
  const library=picks.filter(p=>p.format!=="Story"&&!eligible.some(r=>r.id===p.id));
  const order=discoveryMix<{id:string;title:string;username:string;club?:string|null;format?:string|null;example?:boolean;interest?:boolean}>([...eligible,...library],latest,Math.max(ranked.length,12));
  const byId=new Map<string,PublicPost>(ranked.map(p=>[p.id,p]));
  const ids=order.filter(x=>!byId.has(x.id)).map(x=>x.id);
  if(ids.length) for(const p of await listPublicPosts({ids,limit:ids.length},runtimeDatabaseTarget())) byId.set(p.id,p);
  const mixed=order.flatMap(x=>byId.get(x.id)??[]);
  const posts = await withViewer(requestHeaders, mixed.slice(0, Math.max(ranked.length,12)));
  const previews = await replyPreviews(posts);
  return (
    <div className={reading.feed}>
      <FeedNav view="discover" />
      <h1 className="visually-hidden">For you</h1>
      <div className={s.discoverRow}>
        <Surprise items={picks.map(({ id, interest }) => ({ id, interest }))} />
        <Link href="/explore">Search</Link>
        {profile&&<RecommendationPreferences owner={profile.id} initial={prefs}/>}
        <details className={s.mobilePeople}>
          <summary>People</summary>
          <CommunityPicks peopleOnly />
          <Link href="/clubs">Browse clubs</Link>
        </details>
      </div>

      {profile && <RevealTeaser requestHeaders={requestHeaders} />}
      {posts.length ? (
        <ol className={reading.feedList} aria-label="Discovered discussions">
          <ReadingChoices interlude={<li key="opinions" className={reading.interlude}><Opinions omit={posts.map(p=>p.id)}/></li>} limit={posts.length} items={posts.map((post) => ({id:post.id,updated:("loopState" in post && !!post.loopState),node:(
            <Recommendation id={post.id} owner={profile?.id} key={post.id}>
              <PostCard post={post} profileId={profile?.id} viewer={viewer} extraActions={profile?<MuteTopic owner={profile.id} topic={recommendationTopic(post)}/>:null} preview={<PreviewReply id={post.id} previews={previews} />} />
            </Recommendation>
          )}))}/>

        </ol>
      ) : (
        <div className={reading.empty}>
          <p>No recent discussions yet.</p>
          <Link href="/explore">Explore topics</Link>
        </div>
      )}
      {!posts.length&&<Opinions/>}
    </div>
  );
}
