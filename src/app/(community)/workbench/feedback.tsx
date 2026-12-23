import {LineLink} from "./line-link";
import {ReviewRange} from "./range";
import { reviewedLines } from "@/lib/review-lines";
import { requests, reviews } from "@/server/community/contributions";
import { Action } from "../member-controls";
import s from "../network.module.css";
import { LocalTime } from "@/components/local-time";
import { Comparison } from "./comparison";
export async function Feedback({
  id,
  author,
  owner,
  self,
  versions,
  times,
}: {
  id: string;
  author: string;
  owner?: string;
  self: boolean;
  versions: string[];
  times: string[];
}) {
  const [items, open] = await Promise.all([reviews(id), requests()]);
  const prompt = open.find((x) => x.id === id);
  return (
    <section className={s.section} id="feedback">
      <LineLink versions={versions} times={times}/>
      <h2 id={"revision-"+versions.length+"-source"}>Revision {versions.length}</h2>
      <small>
        <a href={"#revision-"+versions.length+"-source"}>Revision link</a> · @{author} · {times.at(-1) ? <LocalTime value={times.at(-1)!} /> : "Date unavailable"}
      </small>
      {versions.length > 1 && <Comparison versions={versions} times={times} author={author} />}
      {prompt && (
        <p>
          <strong>Review requested</strong> · {prompt.prompt}
        </p>
      )}
      {owner &&
        (self ? (
          <details className={s.toggle}>
            <summary>Request feedback</summary><small>Public peer review shows your name and revisions. Blind Review is separate.</small>
            <Action op="ask-review" owner={owner} label="Request review" data={{ id }}>
              <label>
                What should reviewers check?
                <textarea name="body" required minLength={10} maxLength={400} />
              </label>
            </Action>
            {prompt && <Action op="ask-review" owner={owner} label="Close request" data={{ id, body: "" }} />}
          </details>
        ) : (
          <details className={s.toggle}>
            <summary>Review code</summary><small>Ask a public question about one line or a range.</small>
            <Action owner={owner} op="review-code" label="Post review" data={{ id }}>
              <ReviewRange versions={versions}/>
              <label>
                Public feedback
                <textarea minLength={60} maxLength={2000} name="body" required />
              </label>
            </Action>
          </details>
        ))}
      {items.map((x) => {
        const n = x.revision ?? 0,
          source = versions[n - 1],
          range = source && x.lines ? reviewedLines(source, x.lines) : null;
        return (
          <section key={x.reply} className={s.section}>
            {n < versions.length && source && (
              <p>
                Earlier revision · <a href={"#revision-" + n + "-source"}>View revision {n}</a>
                {times[n - 1] && (
                  <>
                    {" "}
                    · <LocalTime value={times[n - 1]} />
                  </>
                )}
              </p>
            )}
            {range&&<a href={"#revision-"+n+"-lines-"+x.lines}>Link to these lines</a>}
            {x.lines &&
              (range ? <pre className={s.reviewedRange}>{range}</pre> : <small>Original range unavailable</small>)}
            <p>
              <a href={"?reply="+x.reply+"#reply-" + x.reply}>
                Revision {x.revision}
                {x.lines && " · Lines " + x.lines}
              </a>{" "}
              · {x.body} {x.resolved ? " · Resolved" : " · Open"}
            </p>
          </section>
        );
      })}
      {owner &&
        self &&
        items
          .filter((i) => !i.resolved)
          .map((x) => (
            <Action
              key={x.reply}
              op="resolve-feedback"
              owner={owner}
              data={{ id, reply: x.reply }}
              label={"Resolve feedback on revision " + x.revision + (x.lines ? " · " + x.lines : "")}
            />
          ))}
    </section>
  );
}
