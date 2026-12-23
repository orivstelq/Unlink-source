import "server-only";
import { cache } from "react";
import { headers } from "next/headers";
import { currentIdentity } from "../auth/identity";
import { getSafetyDatabase, runtimeDatabaseTarget } from "../db/clients";
import { member, publicDb } from "./network";
export type Brief = {
  post: string;
  title: string;
  kind: "weekly" | "challenge";
  starts: string;
  deadline: string;
  objective: string;
  requirements: string;
  clubs: string[];
  homepage: boolean;
  outcome: string | null;
  state: string;
  count: number;
};
export type Draft = Omit<Brief, "post" | "state" | "count"> & {
  id: string;
  description: string;
  post: string | null;
  completed: string | null;
  archived: boolean;
  version:number;
  withdrawn: boolean;
};
export type Pin = { id: string; slot: number; title: string };
export type Project = {
  slot: string;
  title: string;
  description: string;
  skills?: string;
  repository?: string;
  url?: string;
  dates?: string;
  collaborators?: string;
};
type ProfileData = { projects: Project[]; pins: Pin[]; recognition: string[] };
type Review = {
  reply: string;
  body: string;
  revision: number | null;
  lines: string;
  resolved: boolean;
  club: string | null;
};
type Recap = {
  week: number;
  posts: number;
  replies: number;
  received: number;
  helpful: number;
  signals: number;
  resolved: number;
  club: number;
  entries: number;
  best: { id: string; title: string } | null;
  history: { id: string; title: string; date: string; signals: number }[];
  events?: {reason:string; amount:number;date:string}[];
  credits: { reason: string; amount: number; date: string }[];
  referral: string | null;
};
export const briefs = cache(async () =>
  (await (await publicDb()).$queryRaw<{ data: Brief }[]>`SELECT community.brief_list() data`).map(
    (x) => x.data,
  ),
);
export const showcase = cache(
  async (id: string) =>
    (
      await (
        await publicDb()
      ).$queryRaw<{ data: ProfileData | null }[]>`SELECT community.showcase(${id}::uuid) data`
    )[0]?.data,
);
export const requests = cache(
  async () =>
    (await publicDb()).$queryRaw<
      { id: string; title: string; prompt: string; revision: number }[]
    >`SELECT * FROM community.code_requests()`,
);
export async function reviews(post: string) {
  const [db, { profile }] = await Promise.all([publicDb(), member()]);
  const rows = await db.$queryRaw<{ data: Review; own: boolean }[]>`
    SELECT data, coalesce(p.profile_id=${profile?.id ?? null}::uuid,false) AS own
    FROM community.review_list(${post}::uuid) AS data
    JOIN community.posts p ON p.id=(data->>'reply')::uuid
    ORDER BY p.created_at,p.id`;
  return rows.map(({ data, own }) => ({ ...data, own }));
}
export const recap = cache(async (days: number) => {
  const { sessionId } = await currentIdentity(await headers());
  const db = await getSafetyDatabase(runtimeDatabaseTarget());
  return (
    await db.$queryRaw<{ data: Recap }[]>`SELECT community.recap(${sessionId}::uuid,${days}::int) data`
  )[0].data;
});
