import { Returning } from "./returning";
import { Recap } from "./recap";
import type { Search } from "../feed-view";
import { Stream } from "../network";
import Link from "next/link";
import { headers } from "next/headers";
import { AccountAccessError, currentPublicProfile } from "@/server/auth/identity";
import { Inbox } from "./inbox";

export const metadata = { title: "Activity · Unlink", robots: { index: false, follow: false } };

export default async function Notifications({ searchParams }: { searchParams: Search }) {
  const requestHeaders = await headers();
  let profile;
  try {
    profile = await currentPublicProfile(requestHeaders);
  } catch (error) {
    if (error instanceof AccountAccessError && error.status === 401) {
      return (
        <>
          <h1>Activity</h1>
          <p>
            <Link href="/sign-in">Sign in</Link> to see your discussion updates.
          </p>
        </>
      );
    }
    throw error;
  }
  if (!profile)
    return (
      <>
        <h1>Activity</h1>
        <p>
          <Link href="/onboarding">Choose a username</Link> to Link discussions.
        </p>
      </>
    );
  return (
    <>
      <h1>Activity</h1>
      <Returning />
      <Inbox key={profile.id} profileId={profile.id} />
      <Recap name={profile.username} range={(await searchParams).days} />
      <h2>From your Links</h2>
      <Stream options={{ view: "linked", limit: 8 }} />
    </>
  );
}
