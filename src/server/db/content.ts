import "server-only";
import type { Prisma } from "../../generated/prisma/client";
import type { PublicPost, PublicPostCursor, PublicRoom } from "../../types/public";
import type { DatabaseTarget } from "../../../scripts/database-env";
import { encodeFeedCursor, FEED_PAGE_MAX, validateRoomSlug, type FeedQuery } from "../../lib/feed-policy";
import { getContentDatabase } from "./clients";

const roomSelect = { id: true, slug: true, name: true, description: true } as const;
const interviewSelect = { roleTitle:true,unlistedCompany:true,experienceType:true,stages:true,format:true,topics:true,preparation:true,experienceMonth:true,outcome:true,editedAt:true } as const;
function interviewProjection(row:Prisma.InterviewExperienceGetPayload<{select:typeof interviewSelect}>|null):Pick<PublicPost,"interview"|"editedAt"> {
 if(!row)return {};const {editedAt,...fields}=row;
 return {interview:fields as import("../../lib/interview-policy").InterviewExperience,...(editedAt?{editedAt:editedAt.toISOString()}:{})};
}
const postSelect = {
  roomId:true,companyId:true,
  id: true, title: true, body: true, createdAt: true, updatedAt: true,
  profile: { select: { id: true, username: true } },
} satisfies Prisma.PostSelect;

// Prisma issues sibling relation reads concurrently. On one repeatable-read
// pg connection, fetch those relations in sequential batches, never per post.
async function readPosts(tx:Prisma.TransactionClient,options:Pick<Prisma.PostFindManyArgs,"where"|"take"|"orderBy">){
 const rows=await tx.post.findMany({...options,select:postSelect});
 if(!rows.length)return [];
 const rooms=await tx.room.findMany({where:{id:{in:[...new Set(rows.map(p=>p.roomId))]},isOpen:true},select:roomSelect});
 const ids=rows.flatMap(p=>p.companyId?[p.companyId]:[]);
 const companies=ids.length?await tx.company.findMany({where:{id:{in:ids}},select:{id:true,slug:true,name:true,status:true}}):[];
 const interviews=await tx.interviewExperience.findMany({where:{postId:{in:rows.map(p=>p.id)}},select:{postId:true,...interviewSelect}});
 const roomById=new Map(rooms.map(r=>[r.id,r]));
 const companyById=new Map(companies.map(r=>[r.id,r]));
 const interviewById=new Map(interviews.map(({postId,...data})=>[postId,data]));
 return rows.flatMap(p=>{
  const room=roomById.get(p.roomId);
  return room?[{...p,room,company:p.companyId?companyById.get(p.companyId):null,interview:interviewById.get(p.id)??null}]:[];
 });
}
export async function listPublicRooms(target: DatabaseTarget = "development"): Promise<PublicRoom[]> {
  const db = await getContentDatabase(target);
  return db.room.findMany({ where: { isOpen: true }, select: roomSelect, orderBy: { slug: "asc" } });
}

export async function listPublicPosts(
  options: { showOutcomes?: boolean; limit?: number; cursor?: PublicPostCursor; roomSlug?: string; profileId?: string; companyId?:string; ids?:string[] } = {},
  target: DatabaseTarget = "development",
): Promise<PublicPost[]> {
  const { limit = 20, cursor } = options;
  if (!Number.isInteger(limit) || limit < 1 || limit > 100) throw new Error("Post limit must be an integer from 1 to 100");
  if (cursor && (
    typeof cursor.id !== "string" || !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(cursor.id) ||
    typeof cursor.createdAt !== "string" || !Number.isFinite(Date.parse(cursor.createdAt)) ||
    new Date(cursor.createdAt).toISOString() !== cursor.createdAt
  )) throw new Error("Invalid post cursor");
  if (options.profileId !== undefined && !/^[0-9a-f-]{36}$/i.test(options.profileId)) throw new Error("Invalid public profile ID");
  if (options.companyId !== undefined && !/^[0-9a-f-]{36}$/i.test(options.companyId)) throw new Error("Invalid company ID");
  if (options.roomSlug !== undefined) validateRoomSlug(options.roomSlug);
  if (options.ids && (options.ids.length > 51 || options.ids.some(id => !/^[0-9a-f-]{36}$/i.test(id)))) throw new Error("Invalid post batch");
  const db = await getContentDatabase(target);
  const posts = await db.$transaction(tx=>readPosts(tx,{
    take: limit,
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    where: { listed:true, ...(options.ids ? {id:{in:options.ids}} : {}), ...(options.companyId ? {companyId:options.companyId} : {}), ...(options.profileId ? { profileId: options.profileId } : {}), isReply: false, hiddenAt: null, deletedAt: null, purgedAt: null, room: { isOpen: true, ...(options.roomSlug !== undefined ? { slug: options.roomSlug } : {}) }, ...(cursor ? { OR: [
      { createdAt: { lt: new Date(cursor.createdAt) } },
      { createdAt: new Date(cursor.createdAt), id: { lt: cursor.id } },
    ] } : {}) },
  }),{isolationLevel:"RepeatableRead",maxWait:2000,timeout:5000});
  const result = posts.map((post) => ({
    ...interviewProjection(post.interview),
    company: post.company??null,
    likeCount: 0, replyCount: 0,
    id: post.id,
    title: post.title,
    body: post.body,
    createdAt: post.createdAt.toISOString(),
    updatedAt: post.updatedAt.toISOString(),
    author: { id: post.profile.id, username: post.profile.username },
    room: { id: post.room.id, slug: post.room.slug, name: post.room.name, description: post.room.description },
  }));
  return addImages(await addTotals(result, target), target, options.showOutcomes);
}

export async function getPublicRoom(slug: string, target: DatabaseTarget): Promise<PublicRoom | null> {
  const db = await getContentDatabase(target);
  const row=await db.room.findFirst({where:{slug,isOpen:true},select:{...roomSelect,rules:true}});
  if(!row)return null;const {rules,...room}=row;return {...room,...(rules?{rules}:{})};
}

export async function getPublicPost(id: string, target: DatabaseTarget): Promise<PublicPost | null> {
  const db = await getContentDatabase(target);
  // Prisma batches related rows; use one snapshot across narrative and metadata reads.
  const [post] = await db.$transaction(tx=>readPosts(tx,{ where: { id, isReply: false, hiddenAt: null, deletedAt: null, purgedAt: null, room: { isOpen: true } }, take:1 }),{isolationLevel:"RepeatableRead",maxWait:2000,timeout:5000});
  const result: PublicPost[] = post ? [{
    ...interviewProjection(post.interview),
    company: post.company??null,
    likeCount: 0, replyCount: 0,
    id: post.id, title: post.title, body: post.body,
    createdAt: post.createdAt.toISOString(), updatedAt: post.updatedAt.toISOString(),
    author: { id: post.profile.id, username: post.profile.username },
    room: { id: post.room.id, slug: post.room.slug, name: post.room.name, description: post.room.description },
  }] : [];
  return (await addImages(await addTotals(result, target), target))[0] ?? null;
}

export async function getPublicFeed(query: FeedQuery & {showOutcomes?:boolean;format?:string|null;scope?:string}, target: DatabaseTarget, roomSlug?: string) {
  if (!Number.isInteger(query.limit) || query.limit < 1 || query.limit > FEED_PAGE_MAX) throw new Error("Invalid feed limit");
  let posts:PublicPost[];
  if(query.format){
   const db=await getContentDatabase(target);
   const rows=await db.$transaction(async tx=>{await tx.$executeRaw`SET LOCAL statement_timeout='1500ms'`;return tx.$queryRaw<{id:string;created_at:Date}[]>`SELECT id,created_at FROM community.structured_page(NULL,${query.format}::text,NULL,${roomSlug??null}::text,${query.cursor?.createdAt??null}::timestamptz,${query.cursor?.id??null}::uuid,${query.limit+1}::integer)`;},{maxWait:2000,timeout:3000});
   const more=rows.length>query.limit;if(more)rows.pop();const last=rows.at(-1);
   posts=rows.length?await listPublicPosts({ids:rows.map(row=>row.id),limit:51,showOutcomes:query.showOutcomes},target):[];
   return {posts,nextCursor:more&&last?encodeFeedCursor({id:last.id,createdAt:last.created_at.toISOString()},query.scope??`${roomSlug??'all'}:${query.format}`):null};
  }
  const db=await getContentDatabase(target);
  const ids=await db.$queryRaw<{id:string}[]>`SELECT community.feed_ids(${roomSlug??null}::text,${query.cursor?.createdAt??null}::timestamptz,${query.cursor?.id??null}::uuid,${query.limit+1}::int) AS id`;
  posts = ids.length?await listPublicPosts({ ...query, ids:ids.map(row=>row.id),limit:query.limit+1, roomSlug }, target):[];
  const hasMore = posts.length > query.limit;
  if (hasMore) posts.pop();
  const last = posts.at(-1);
  return { posts, nextCursor: hasMore && last ? encodeFeedCursor(last, roomSlug ?? "all") : null };
}

export async function addTotals<T extends { id: string; likeCount: number; replyCount: number }>(items: T[], target: DatabaseTarget): Promise<T[]> {
  if (!items.length) return items;
  const db = await getContentDatabase(target);
  // Conversation length includes published library replies. Database rankings,
  // Credits and activity still use the genuine-only item_totals result.
  const ids = items.map(item => item.id);
  const rows = await db.$queryRaw<{ id: string; like_count: bigint; reply_count: bigint }[]>`SELECT t.id,t.like_count,t.reply_count + coalesce(e.n,0) AS reply_count
  FROM community.item_totals(${ids}::uuid[]) t
  LEFT JOIN (SELECT root_post_id,count(*) n FROM community.posts
    WHERE root_post_id=ANY(${ids}::uuid[]) AND is_reply AND catalog_key IS NOT NULL
      AND listed AND thread_removed_at IS NULL AND community.public_item_visible(id)
    GROUP BY root_post_id) e ON e.root_post_id=t.id`;
  const totals = new Map(rows.map((row) => [row.id, { likeCount: Number(row.like_count), replyCount: Number(row.reply_count) }]));
  return items.map((item) => ({ ...item, ...totals.get(item.id) }));
}


export async function addImages<T extends {id:string}>(posts:T[],target:DatabaseTarget,showOutcomes=false){
 if(!posts.length)return posts;
 const db=await getContentDatabase(target);
 type Row={post_id:string;position:number;attachment:import('../../lib/video-policy').PublicAttachment};
 const rows:Row[]=[];
 for(let offset=0;offset<posts.length;offset+=51)rows.push(...await db.$queryRaw<Row[]>`SELECT * FROM community.post_attachments(${posts.slice(offset,offset+51).map(p=>p.id)}::uuid[])`);
 const media=new Map<string,import('../../lib/video-policy').PublicAttachment[]>();
 for(const row of rows){const list=media.get(row.post_id)??[];list.push(row.attachment);media.set(row.post_id,list);}
 const structured=await db.$queryRaw<{id:string;outcome:"updated"|"resolved"|null;example:boolean;club_slug:string|null;format:string|null;deadline:Date|null;title:string;body:string;created_at:Date;updated_at:Date;structured:import('../../lib/structured-post-policy').StructuredContent|null}[]>`
 SELECT CASE WHEN ${showOutcomes} THEN (SELECT state FROM community.read_loop(p.id) WHERE state IN ('updated','resolved')) END AS outcome,
 p.id,p.catalog_key IS NOT NULL AS example,p.club_slug,p.format,p.deadline,p.title,p.body,p.created_at,p.updated_at,
 CASE WHEN s.post_id IS NULL THEN NULL ELSE jsonb_build_object('kind',s.kind,(CASE WHEN s.kind='field-note' THEN 'fieldNote' ELSE 'crossroads' END),s.metadata,'editedAt',s.edited_at,'followUpCreatedAt',s.follow_up_created_at,'followUpEditedAt',s.follow_up_edited_at,'field',CASE WHEN f.status='active' THEN jsonb_build_object('id',f.id,'slug',f.slug,'name',f.name) ELSE NULL END) END AS structured
 FROM community.posts p LEFT JOIN community.structured_posts s ON s.post_id=p.id LEFT JOIN community.fields f ON f.id=s.field_id
 WHERE p.id=ANY(${posts.map(p=>p.id)}::uuid[]) AND community.public_item_visible(p.id)`;
 const metadata=new Map(structured.map(row=>[row.id,row]));
 return posts.filter(original=>metadata.has(original.id)).map(original=>{const row=metadata.get(original.id)!;const item=row.structured;const post={...original,...(row.outcome?{loopState:row.outcome}:{}),...(row.example?{example:true}:{}),...(row.club_slug?{club:row.club_slug}:{}),...(row.format?{format:row.format}:{}),...(row.deadline?{deadline:row.deadline.toISOString()}:{}),...(item?{title:row.title,body:row.body,createdAt:row.created_at.toISOString(),updatedAt:row.updated_at.toISOString(),structured:item,...(item.editedAt?{editedAt:item.editedAt}:{})}:{})};const attachments=media.get(post.id);if(!attachments)return post;const images=attachments.filter(m=>m.kind==='image').map(({id,width,height,alt})=>({id,width,height,alt}));return {...post,...(images.length?{images}:{}),...(attachments.some(m=>m.kind==='video')?{attachments}:{})};});
}
