import {NewReplies} from "../../new-replies";
import {member,publicDb} from "@/server/community/network";
import {Action} from "../../member-controls";
import {PinControl} from "../../showcase";
import {Related,KeepReading} from "../../related";
import {updates} from "@/lib/follow-ups";
import Link from "next/link";
import reading from "../../reading.module.css";
import { headers } from "next/headers";
import { notFound } from "next/navigation";
import { UUID_PATTERN, PostInputError } from "@/lib/post-policy";
import { currentPublicProfile, AccountAccessError } from "@/server/auth/identity";
import { ownStructured } from "@/server/community/structured-posts";
import { ownInterview } from "@/server/community/interview-editing";
import { getPublicPost } from "@/server/db/content";
import { runtimeDatabaseTarget } from "@/server/db/clients";
import { replyPage, withViewer } from "@/server/community/social";
import { CommunityError } from "@/server/community/errors";
import { discussionFollowing, readOpenLoop } from "@/server/community/discussions";
import { LOOP_LABELS } from "@/lib/discussion-policy";
import { LocalTime } from "@/components/local-time";
import { PostCard } from "../../post-card";
import {RememberDiscussion} from "@/components/reading-history";
import { Thread } from "../../thread";
import { type Viewer } from "../../community-controls";
import { FollowDiscussion, LoopEditor } from "../../discussion-controls";
import discussion from "../../discussion.module.css";
import type { Search } from "../../feed-view";
export default async function PostDetail({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Search }) {
 const { id } = await params; if (!UUID_PATTERN.test(id)) notFound();
 const [post, loop] = await Promise.all([getPublicPost(id, runtimeDatabaseTarget()), readOpenLoop(id)]); if (!post) notFound();
 const requestHeaders = await headers(); let profile = null; let viewer: Viewer = "unavailable";
 try { profile = await currentPublicProfile(requestHeaders); viewer = profile ? "member" : "onboarding"; } catch(error) { if (error instanceof AccountAccessError && error.status === 401) viewer = "guest"; }
 const query = new URLSearchParams(); for (const [key,value] of Object.entries(await searchParams)) { if (Array.isArray(value)) for (const item of value) query.append(key,item); else if(value !== undefined) query.set(key,value); }
 const surprise=query.get("surprise")==="1";if(surprise)query.delete("surprise");
 const anchor=query.get("reply")??undefined;if(anchor&&query.getAll("reply").length===1&&!query.has("cursor"))query.delete("reply");
 let page;
 try { page = await replyPage(id, query, requestHeaders, anchor); } catch(error) {
  if(error instanceof CommunityError && error.status === 404) notFound();
  if(error instanceof PostInputError) return <><h1>Refresh the conversation.</h1><p>{error.message}</p><Link href={`/posts/${id}`}>First replies</Link></>; throw error;
 }
 let canEdit=false;if(post.interview&&profile?.id===post.author.id){try{await ownInterview(requestHeaders,id);canEdit=true;}catch{/* The protected context, not a browser flag, determines edit access. */}}
 if(post.structured&&profile?.id===post.author.id){try{await ownStructured(requestHeaders,id);canEdit=true;}catch{/* SQL owns edit authorization. */}}
 const item = (await withViewer(requestHeaders,[post]))[0];
 const network=profile?await member():null;
 const latest=profile&&post.replyCount>0?(await (await publicDb()).$queryRaw<{id:string;created:Date}[]>`
 SELECT p.id,p.created_at AS created FROM community.posts p JOIN community.profiles a ON a.id=p.profile_id
 WHERE p.root_post_id=${id}::uuid AND p.is_reply AND p.listed AND p.thread_removed_at IS NULL AND NOT a.archived
 AND p.profile_id<>${profile.id}::uuid AND p.catalog_key IS NULL AND a.username<>ALL(${network?.state?.blocked??[]}::text[])
 AND community.public_item_visible(p.id) ORDER BY p.created_at DESC,p.id DESC LIMIT 1`)[0]:null;
 const manageClub=profile && post.club && ["captain","deputy"].includes(network?.state?.roles[post.club]??"");
 const owner = profile?.id === post.author.id;
 const crossroads = post.structured?.kind === "crossroads";
 const following = profile && !owner ? await discussionFollowing(requestHeaders,id).catch(() => null) : null;
 return <><RememberDiscussion id={id}/><nav className={reading.breadcrumb} aria-label="Room navigation"><Link href="/rooms">Rooms</Link><span aria-hidden="true">/</span><Link href={`/rooms/${post.room.slug}`}>Back to {post.room.name}</Link></nav><PostCard post={item} viewer={viewer} profileId={profile?.id} detail canEdit={canEdit}/>
 {manageClub&&profile&&post.club&&<Action owner={profile.id} op="club-feature" label="Feature in club" data={{club:post.club,id}}/>}
 {owner&&profile&&<PinControl id={id} owner={profile.id}/>}
 {(loop || profile) && <section className={discussion.panel} id="outcome" aria-labelledby="discussion-outcome">
   <h2 id="discussion-outcome">Discussion follow-up</h2>{owner&&!loop&&!crossroads&&<p>What happened next?</p>}
   {loop && <>{loop.note&&<p><a href={`#title-${id}`}>{post.title}</a></p>}<p className={discussion.meta}>{LOOP_LABELS[loop.state]} · <LocalTime value={loop.updatedAt} /></p>
     {loop.note && (updates(loop.note).length>1?<ol aria-label="Author updates" className={discussion.timeline}>{updates(loop.note).map((part,i)=><li key={i} className={discussion.note}>{part}</li>)}</ol>:<p className={discussion.note}>{loop.note}</p>)}</>}
   {profile && owner && (!crossroads || (!loop && canEdit)) &&
     <LoopEditor key={profile.id} id={id} profileId={profile.id} loop={loop} crossroads={crossroads}/>}
   {profile && !owner && following !== null &&
     <FollowDiscussion key={profile.id} id={id} profileId={profile.id} following={following}/>}
   {!profile && viewer === "guest" && <p><Link href="/sign-in">Sign in</Link> to Link this discussion.</p>}
 </section>}
 <Related post={post} owner={profile?.id}/>
 {profile&&<NewReplies id={id} owner={profile.id} latest={latest?{id:latest.id,created:latest.created.toISOString()}:null}/>}
 <Thread context={anchor ? {anchor,title:post.title}:undefined} key={id+":"+profile?.id+":"+(anchor??query.get("cursor")??"")} authorId={post.author.id} rootId={id} replies={page.replies} viewer={viewer} profileId={profile?.id}/>
 {page.nextCursor && <Link rel="next" href={`/posts/${id}?limit=${query.get("limit") ?? "20"}&cursor=${page.nextCursor}#replies`}>Later replies</Link>}
 {page.earlier && <p><a href={`/posts/${id}#replies`}>Read from the first reply</a></p>}
 <KeepReading post={post} surprise={surprise}/>
 </>;
}
