import Link from "next/link";
import {headers} from "next/headers";
import {currentIdentity} from "@/server/auth/identity";
import {publicDb} from "@/server/community/network";
import {getWriterDatabase,runtimeDatabaseTarget} from "@/server/db/clients";
import {Action} from "../member-controls";
import s from "../network.module.css";

const suggestions:Record<string,string>={
kernel:"Which file did you only start backing up after you lost it?",
latent:"What’s the strangest thing your model learned from the background?",
entropy:"Show us a diagram that made you change your mind.",
aperture:"Which frame did you almost cut from the final set?",
foundry:"What’s holding your prototype together right now?",
meridian:"Name a price that makes more sense once you’ve worked behind the counter.",
parallax:"What did your simulator leave out of the room?",
syntax:"Which error message would you rewrite if nobody had to approve it?",
blueprint:"Where do people actually sit in the building you’re drawing?",
outlier:"What’s the one thing you wish you’d written down on day one?"
};
type Draft={id:string;title:string;description:string;version:number;starts:string;post:string|null};
async function drafts(club:string){
 const {sessionId}=await currentIdentity(await headers());
 const db=await getWriterDatabase(runtimeDatabaseTarget());
 const [row]=await db.$queryRaw<{items:Draft[]}[]>`SELECT community.club_editor(${sessionId}::uuid,'club-list',jsonb_build_object('club',${club}::text)) items`;
 return row.items;
}
export async function Questions({club,owner,blocked}:{club:string;owner?:string;blocked:string[]}){
 const db=await publicDb();
 const [posts,items]=await Promise.all([
 db.$queryRaw<{id:string;title:string;version:number|null;active:boolean;username:string}[]>`
 WITH picks AS (SELECT * FROM community.club_weeks(${club}) UNION ALL SELECT community.club_feature(${club}),NULL::integer,false)
 SELECT p.id,p.title,w.version,w.active,a.username FROM picks w JOIN community.posts p ON p.id=w.post_id JOIN community.profiles a ON a.id=p.profile_id
 WHERE p.listed AND NOT a.archived AND a.username<>ALL(${blocked}::text[]) ORDER BY p.created_at DESC`,
 owner?drafts(club):[]]);
 const previous=posts.filter(p=>p.version!==null&&!p.active);
 const current=posts.find(p=>p.active);
 const highlight=posts.find(p=>p.version===null);
 if(!owner&&!posts.length)return null;
 function fields(d?:Draft){return <>
 <label>Question<input required name="title" minLength={3} maxLength={140} placeholder={suggestions[club]} defaultValue={d?.title}/></label>
 <label>Context<textarea required name="description" minLength={5} maxLength={1600} defaultValue={d?.description}/></label>
 <label>Week of (Monday UTC)<input type="date" name="starts" required defaultValue={d?.starts.slice(0,10)}/></label>
 </>}
 return <section className={s.section} aria-label="Club selections">
 {current&&<p>This week · <Link href={"/posts/"+current.id}>{current.title}</Link></p>}
 {highlight&&highlight.id!==current?.id&&<p>Club pick · <Link href={"/posts/"+highlight.id}>{highlight.title}</Link> · @{highlight.username}</p>}
 {previous.length>0&&<details><summary>Previous questions</summary>{previous.map(p=><p key={p.id}><Link href={"/posts/"+p.id}>{p.title}</Link></p>)}</details>}
 {owner&&<details className={s.toggle}><summary>Manage weekly questions and highlights</summary>
 <details><summary>New club question</summary>
 <p>Publishes under your name. Choose any day in the week. This week goes live on publication.</p>
 <Action owner={owner} op="club-draft" label="Save question draft" data={{club}}>{fields()}</Action></details>
 {items.map(d=>{const data={id:d.id,club,version:String(d.version)};return <section key={d.id+":"+d.version} className={s.section}>
 <small>{d.post?"Scheduled":"Draft preview"} · {d.starts.slice(0,10)} UTC</small>
 <h3>{d.title}</h3><p style={{whiteSpace:"pre-wrap"}}>{d.description}</p>
 <details><summary>{d.post?"Reschedule":"Edit draft"}</summary><Action owner={owner} op="club-edit" data={data} label="Save question">{fields(d)}</Action></details>
 {!d.post&&<Action owner={owner} op="club-publish" data={data} label="Publish question"/>}
 <Action owner={owner} op="club-withdraw" label="Withdraw question" data={data}/>
 </section>})}
 {current&&<Action owner={owner} op="club-withdraw" label="Withdraw current question" data={{club,id:current.id,version:String(current.version)}}/>}
 {highlight&&<Action owner={owner} op="club-unfeature" label="Remove highlight" data={{club,id:highlight.id}}/>}
 <small>Open a club discussion to feature it here.</small>
 </details>}
 </section>
}
