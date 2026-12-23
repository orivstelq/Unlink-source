import { Preferences } from "../../../(community)/preferences";
import { ReadingHistory } from "@/components/reading-history";
import Link from "next/link";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { accountDeletionEnabled } from "@/lib/account-lifecycle-policy";
import { AccountAccessError, currentIdentity } from "@/server/auth/identity";
import styles from "../../account.module.css";
import { SignOutButtons } from "../../account-forms";
import { AccountDeletionForm } from "./deletion-form";
export default async function AccountSettings() {
  try {
    await currentIdentity(await headers());
  } catch (error) {
    if (error instanceof AccountAccessError && error.status === 401) redirect("/sign-in");
    throw error;
  }
  return (
    <>
      <h1>Account settings</h1>
      <section id="appearance">
        <h2>Appearance</h2>
        <p>Set Light, Dark or System in the header. Quiet mode hides Standings and public counters.</p>
        <Preferences />
      </section>
      <section id="privacy">
        <h2>Privacy</h2>
        <ReadingHistory controls />
        <p>
          <Link href="/settings/interests">Private interests</Link> ·{" "}
          <Link href="/notifications">Discussion notifications</Link>
        </p>
      </section>
      <section aria-labelledby="sessions-heading">
        <h2 id="sessions-heading">Sessions</h2>
        <p>Sign out on this device or end all active sessions.</p>
        <SignOutButtons />
      </section>
      <section className={styles.section} aria-labelledby="deletion-heading">
        <h2 id="deletion-heading">Delete account</h2>
        <p>
          Deletion removes your private account details, public profile and authored posts/replies, likes and
          saved records from the primary database, and signs you out on every device.
        </p>
        <p>
          Threads on your removed posts close publicly; other people’s replies remain under the 90-day
          closed-thread redaction policy. Report explanations and identity references are cleared. Unlink
          safety history may remain for up to 365 days and protected deletion fingerprints for 400 days.
          Backups and copies others saved may persist; this is not a promise of immediate permanent erasure.
        </p>
        <p>
          Your public username cannot be reused for 365 days. Your email cannot be registered for two hours.
          Browser-local preview posts, likes and saves stay on this device.
        </p>
        <p>
          For your protection, sign in within the last 15 minutes and enter your current password again to
          delete.
        </p>
        <p>
          <Link href="/sign-in">Sign in again</Link> · <Link href="/me">Back to your space</Link>
        </p>
        {accountDeletionEnabled(process.env) ? (
          <AccountDeletionForm />
        ) : (
          <p>Account deletion is not enabled in this environment.</p>
        )}
      </section>
    </>
  );
}
