import { PostInputError, UUID_PATTERN } from "./post-policy";

export type ReplyState = { first: string | null; latest: string | null; unread: number; visibleUnread: string[] };
export type DiscoveryPreferences = { dismissed: string[]; muted: string[] };
export const emptyDiscovery: DiscoveryPreferences = { dismissed: [], muted: [] };

export function replyIds(value: unknown): string[] {
  if (!Array.isArray(value) || value.length > 50 ||
    value.some(id => typeof id !== "string" || !UUID_PATTERN.test(id))) throw new PostInputError("Choose up to 50 replies.");
  return [...new Set(value as string[])];
}

export function replyReadInput(value: Record<string, unknown>) {
  if (Object.keys(value).sort().join(",") !== "all,replies" || typeof value.all !== "boolean")
    throw new PostInputError("Choose replies to mark as read.");
  const replies = replyIds(value.replies);
  if (value.all && replies.length) throw new PostInputError("Choose individual replies or the entire discussion.");
  return { all: value.all, replies };
}

export function discoveryInput(value: Record<string, unknown>) {
  if (value.action === "reset" && Object.keys(value).length === 1) return { action: "reset", id: null, topic: null };
  if ((value.action === "dismiss" || value.action === "restore") &&
    Object.keys(value).sort().join(",") === "action,id" && typeof value.id === "string" && UUID_PATTERN.test(value.id))
    return { action: value.action, id: value.id, topic: null };
  if ((value.action === "mute" || value.action === "unmute") &&
    Object.keys(value).sort().join(",") === "action,topic" && typeof value.topic === "string" && /^(room|club):[a-z0-9-]{1,64}$/.test(value.topic))
    return { action: value.action, id: null, topic: value.topic };
  throw new PostInputError("Choose a recommendation or topic.");
}

export function recommendationTopic(post: { club?: string | null; room: { slug: string } }) {
  return post.club ? "club:" + post.club : "room:" + post.room.slug;
}
