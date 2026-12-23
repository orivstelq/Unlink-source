import Link from "next/link";
import { ArrowDown, ArrowUpRight, Compass, Layers3, LockKeyhole, MessagesSquare } from "lucide-react";
import { Brand } from "@/components/brand";
import { ThemeControl } from "@/components/theme";
import navigation from "@/components/app-navigation.module.css";
import styles from "./entry.module.css";

const features = [
  {
    name: "Rooms",
    href: "/rooms",
    description: "Find discussions by field, from day-to-day work to your next move.",
    Icon: Layers3,
  },
  {
    name: "Interview Vault",
    href: "/interviews",
    description: "Explore firsthand interview experiences by role, stage, and outcome.",
    Icon: MessagesSquare,
  },
  {
    name: "Explore",
    href: "/explore",
    description: "Search public conversations, fields, and reviewed company pages.",
    Icon: Compass,
  },
  {
    name: "Insider",
    href: "/insider",
    description: "Member discussions with a separate alias for each conversation.",
    Icon: LockKeyhole,
  },
] as const;

export function EntryView({ signedIn, community }: { signedIn: boolean; community?: React.ReactNode }) {
  const inbox = process.env.UNLINKED_BETA_CONTACT_EMAIL?.trim();
  const request =
    inbox && /^[a-z0-9._+-]+@[a-z0-9-]+(?:\.[a-z0-9-]+)+$/i.test(inbox)
      ? `mailto:${inbox}?subject=Unlink%20beta%20invite`
      : undefined;

  return (
    <div className={styles.shell}>
      <header className={styles.header}>
        <a className={navigation.skip} href="#app-main">
          Skip to content
        </a>
        <div className={styles.identity}>
          <Brand signedIn={signedIn} />
          <span className={styles.beta}>Beta</span>
        </div>
        <div className={styles.headerActions}>
          <ThemeControl />
          {signedIn ? <Link href="/feed">Open Feed</Link> : <Link href="/sign-in">Sign in</Link>}
        </div>
      </header>
      <main id="app-main" tabIndex={-1} className={styles.main}>
        <div className={styles.entry}>
          <section className={styles.hero} aria-labelledby="entry-heading">
            <h1 id="entry-heading">
              What are you
              <br />
              working on?
            </h1>
            <p>Share what you&apos;re building, learning or trying to figure out.</p>
            <div className={styles.actions}>
              {request && !signedIn && (
                <a className={styles.primary} href="#request-invite">
                  Request an invite <ArrowDown size={16} aria-hidden="true" />
                </a>
              )}
              <Link className={request && !signedIn ? styles.secondary : styles.primary} href="/feed">
                Explore Unlink <ArrowUpRight size={16} aria-hidden="true" />
              </Link>
            </div>
            {!signedIn && (
              <Link className={styles.publicFeed} href="/sign-up">
                Redeem an invite
              </Link>
            )}
          </section>
          {community ?? (
            <section className={styles.preview} aria-labelledby="preview-heading">
              <h2 id="preview-heading">Inside Unlink</h2>
              <ul>
                {features.map(({ name, href, description, Icon }) => (
                  <li key={href}>
                    <Link href={href} prefetch={href === "/insider" ? false : undefined}>
                      <Icon size={19} strokeWidth={1.6} aria-hidden="true" />
                      <span>
                        <strong>{name}</strong>
                        <span>{description}</span>
                      </span>
                      <ArrowUpRight size={16} aria-hidden="true" />
                    </Link>
                  </li>
                ))}
              </ul>
            </section>
          )}
        </div>
        {!signedIn &&
          (request ? (
            <section
              id="request-invite"
              className={styles.invite}
              tabIndex={-1}
              aria-labelledby="invite-heading"
            >
              <h2 id="invite-heading">Request an invite</h2>
              <p>Use the email you’ll sign up with.</p>
              <a className={styles.secondary} href={request}>
                Email the beta team <ArrowUpRight size={16} aria-hidden="true" />
              </a>
            </section>
          ) : (
            <p className={styles.closed}>Invite requests are currently closed.</p>
          ))}
      </main>
      <footer className={styles.footer}>
        <p>Public posts and profiles are visible to visitors. Your account email stays private.</p>
        <Link href="/guidelines">Community guidelines</Link>
      </footer>
    </div>
  );
}
