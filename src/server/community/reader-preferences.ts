import "server-only";
import { cache } from "react";
import { headers } from "next/headers";
import { currentIdentity, assertExpectedPublicProfile, AccountAccessError } from "../auth/identity";
import { getSafetyDatabase, getWriterDatabase, runtimeDatabaseTarget } from "../db/clients";
import { postIdentifier } from "@/lib/moderation-policy";
import { discoveryInput, emptyDiscovery, replyIds, replyReadInput, type DiscoveryPreferences, type ReplyState } from "@/lib/reader-preferences";
import { socialFailure } from "./social";

export async function getReplyState(h: Headers, root: string, ids: string[]): Promise<ReplyState> {
  postIdentifier(root);
  const pageIds=replyIds(ids);
  const { sessionId } = await currentIdentity(h);
  await assertExpectedPublicProfile(h);
  const db = await getSafetyDatabase(runtimeDatabaseTarget());
  try {
    const [row] = await db.$queryRaw<{first_reply:string|null;latest_reply:string|null;unread:number;visible_unread:string[]}[]>
      `SELECT * FROM community.discussion_reply_state(${sessionId}::uuid,${root}::uuid,${pageIds}::uuid[])`;
    return {first:row.first_reply,latest:row.latest_reply,unread:row.unread,visibleUnread:row.visible_unread};
  } catch (error) { return socialFailure(error); }
}

export async function acknowledgeReplies(h: Headers, root: string, value: Record<string, unknown>) {
  postIdentifier(root);
  const input = replyReadInput(value);
  const { sessionId } = await currentIdentity(h);
  await assertExpectedPublicProfile(h);
  const db = await getWriterDatabase(runtimeDatabaseTarget());
  try {
    await db.$executeRaw`SELECT community.acknowledge_discussion_replies(${sessionId}::uuid,${root}::uuid,${input.replies}::uuid[],${input.all}::boolean)`;
    return { ok: true };
  } catch (error) { return socialFailure(error); }
}

export async function replyInbox(h: Headers) {
  const { sessionId } = await currentIdentity(h);
  const db = await getSafetyDatabase(runtimeDatabaseTarget());
  return db.$queryRaw<{post_id:string;title:string;first_reply:string;latest_reply:string;unread:number}[]>
    `SELECT * FROM community.discussion_reply_inbox(${sessionId}::uuid)`;
}

export async function getDiscoveryPreferences(h: Headers): Promise<DiscoveryPreferences> {
  const { sessionId } = await currentIdentity(h);
  await assertExpectedPublicProfile(h);
  const db = await getSafetyDatabase(runtimeDatabaseTarget());
  try {
    return (await db.$queryRaw<DiscoveryPreferences[]>`SELECT * FROM community.discovery_preferences(${sessionId}::uuid)`)[0] ?? emptyDiscovery;
  } catch (error) { return socialFailure(error); }
}
export const discoveryPreferences = cache(async () => {
  try { return await getDiscoveryPreferences(await headers()); }
  catch (error) { if (error instanceof AccountAccessError && error.status === 401) return emptyDiscovery; throw error; }
});

export async function changeDiscoveryPreferences(h: Headers, value: Record<string, unknown>) {
  const input = discoveryInput(value);
  const { sessionId } = await currentIdentity(h);
  await assertExpectedPublicProfile(h);
  const db = await getWriterDatabase(runtimeDatabaseTarget());
  try {
    await db.$executeRaw`SELECT community.change_discovery_preferences(${sessionId}::uuid,${input.action}::text,${input.id}::uuid,${input.topic}::text)`;
    return getDiscoveryPreferences(h);
  } catch (error) { return socialFailure(error); }
}
