import { betaEffectiveDate } from "@/lib/beta-terms";

export const dynamic = "force-dynamic";
export const metadata = { title: "Community guidelines · Unlink" };
export default function Guidelines() {
  const configuredDate = process.env.UNLINKED_BETA_EFFECTIVE_DATE;
  const effectiveDate = betaEffectiveDate(configuredDate);
  return (
    <>
      <h1>Community guidelines</h1>
      <ol>
        {[
          "Share your own ideas and work. Credit collaborators and sources.",
          "Use AI for editing, translation or presentation. Own the ideas and check the result.",
          "Keep publishing human. No automated posts, mass generation or engagement farming.",
          "Give readers something to discuss. Explain the problem, attempt or trade-off.",
          "Cite evidence for technical claims. Separate hypotheses, observations and opinions.",
          "Represent your experience honestly. Never invent qualifications, research, jobs or achievements.",
          "Challenge ideas with care. Harassment and personal attacks have no place here.",
          "Protect privacy. Leave out private, identifying, confidential and proprietary material.",
          "Participate fairly. No plagiarism, vote trading, artificial referrals or coordinated scoring.",
          "Take responsibility for what you post. Correct mistakes and use Report to flag concerns.",
        ].map((rule) => (
          <li key={rule}>
            <p>{rule}</p>
          </li>
        ))}
      </ol>
      <h2 id="beta">Beta terms</h2>
      <p>Unlink, an independently operated platform.</p>
      <p>{effectiveDate ? <>Effective <time dateTime={configuredDate}>{effectiveDate}</time> for the beta terms and privacy notice.</> : "The effective date will be set when the beta opens."}</p>
      <p>
        The initial Unlink beta is for adults aged 18 or older who have received an individual invitation.
        Keep your invitation and account details private. Share only material you have permission to
        publish. The moderator may remove content, restrict accounts or pause enrollment when needed.
        Report concerns in the application or contact Unlink at <a href="mailto:unlink.community@gmail.com">unlink.community@gmail.com</a>.
      </p>
      <h2 id="privacy">Privacy notice</h2>
      <p>
        Your email address is private. We use it for sign-in, verification and account recovery.
        Essential session cookies keep you signed in. Authentication records, moderation records and
        security checks help protect accounts and prevent abuse. Railway hosts the website, Supabase
        hosts the database, and Resend delivers account email.
      </p>
      <p>
        Posts, replies, snippet revisions, club membership, Relays and profile details are public. External
        links may identify you. Links between people are visible to the people involved. Blocks restrict Links
        and Relays. Public pages remain public.
      </p>
      <p>
        Insider uses separate discussion aliases. Your words can still identify you.
        Reading status, saves and collections stay private. Explicitly linked discussion notifications and reply read receipts help you return to conversations. Reply read receipts become eligible for expiry after 90 days. You can dismiss recommendations or mute topics and reset those private choices. We record qualifying actions to calculate Credits. Club leaders
        see membership requests. Operators review club reports and friend invitation requests. A request sends
        no email.
      </p>
      <p>
        Optional visit counts are private, grouped by UTC day and trimmed to the most recent 90 days on each
        Feed visit. Counts can remain longer if you stop visiting. Turn them off on your profile to erase
        them. Drafts and reading positions can stay in this browser. Optional reading history remembers
        up to six public discussions and your last Activity visit for 30 days in your account’s browser-local history. This history is stored on the device. You can turn it off and clear it in account settings.
      </p>
      <p>
        Eligible reviewers see Blind Review submissions without a byline. Moderators can inspect requests
        and feedback. Publishing adds your username and removes the private feedback. Editing or deleting
        a reply cannot remove text someone else quoted in their own post.
      </p>
      <p>
        Account deletion removes your contributions, portfolio, club roles, links, saved items, referrals and
        private usage history, discussion read receipts and discovery preferences. Reports and limited audit records may remain under the existing retention
        policy. Copies made by others can persist. See the <a href="#retention">retention details</a> below.
      </p>
      <h3 id="retention">Retention details</h3>
      <p>
        The following periods are enforced as eligibility for cleanup. Records may remain longer until
        cleanup runs or pending moderation work is resolved.
      </p>
      <ul>
        <li>Closed post and Insider reports become eligible for removal 90 days after closure. Pending reports remain available for review.</li>
        <li>Moderation and moderator-access audit records, including Insider action records, become eligible for removal 365 days after creation.</li>
        <li>Club reports and club decisions remain available for review. An automated expiry schedule for these records is pending.</li>
        <li>Account-deletion retry proofs expire after 24 hours. Limited, keyed deletion records used for recovery reconciliation become eligible for removal after 400 days.</li>
        <li>Deleted-account email reservations expire after two hours and username reservations after 365 days.</li>
      </ul>
      <p>
        Encrypted recovery backups may contain earlier records. Our recovery procedure requires
        account-deletion reconciliation before a restored database is used. Backup retention depends
        on the verified backup configuration. For privacy or deletion questions, use the support
        address above.
      </p>
      <h2 id="library">Founding library</h2>
      <p>
        Unlink published a collection of original posts, stories and replies under fictional profiles.
        Their projects and experiences are illustrations. These profiles cannot sign in, hold club seats,
        earn Credits or appear in Standings. You can reply,
        Signal, save and Relay their posts.
      </p>
    </>
  );
}
