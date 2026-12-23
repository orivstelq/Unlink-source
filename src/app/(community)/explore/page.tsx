import { Opinions } from "../opinions";
import { excerpt } from "@/lib/excerpt";
import { FeedNav } from "../feed-nav";

import { directory } from "@/server/community/network";
import Link from "next/link";
import { notFound } from "next/navigation";
import { fieldDirectory, activeField } from "@/server/db/fields";
import { CommunityError } from "@/server/community/errors";
import {Daily} from "./daily";
import { DiscoveryFilters } from "./filters";
import { searchLibrary } from "@/server/community/explore";
import { Matches } from "./matches";
import { runtimeDatabaseTarget } from "@/server/db/clients";

import { PostInputError } from "@/lib/post-policy";
import { loopDiscoveryView } from "@/lib/discussion-policy";
import { OpenLoopHighlights } from "./open-loops";
import type { Search } from "../feed-view";
import styles from "../discovery.module.css";
export default async function Explore({ searchParams }: { searchParams: Search }) {
  const query = new URLSearchParams();
  for (const [key, value] of Object.entries(await searchParams)) {
    if (Array.isArray(value)) for (const item of value) query.append(key, item);
    else if (value !== undefined) query.set(key, value);
  }
  let options;
  let page;
  let view;
  try {
    if (query.getAll("view").length > 1) throw new PostInputError("Choose one discovery view.");
    view = loopDiscoveryView(query.get("view"));
    query.delete("view");

    if (view && query.size) throw new PostInputError("Open Loops views are separate from search results.");
    page = await searchLibrary(query);
    options = page.options;
  } catch (error) {
    if (error instanceof CommunityError && error.status === 404) notFound();
    if (error instanceof PostInputError)
      return (
        <div className={styles.page}>
          <FeedNav rail={false} view="explore" />
          <h1 className={styles.title}>Search</h1>
          <p role="alert">{error.message}</p>
          <Link href="/explore">Start a new search</Link>
        </div>
      );
    throw error;
  }
  const fields = (await fieldDirectory(new URLSearchParams({ limit: "50" }), runtimeDatabaseTarget())).items;
  if (options.field && !fields.some((field) => field.slug === options.field)) {
    const selected = await activeField(options.field, runtimeDatabaseTarget());
    if (selected) fields.unshift(selected);
  }
  const allClubs = await directory();
  const words = options.q.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? [];
  const clubs = (
    options.q && options.type === "posts" && !options.club && !options.author && !options.kind ? allClubs : []
  ).filter((c) => words.length>0 && words.every(word=>[c.name,c.slug,c.interests].join(" ").toLowerCase().includes(word)));
  const next = new URLSearchParams(query);
  if (page.nextCursor) next.set("cursor", page.nextCursor);
  const searching = !!(options.q || options.author || options.club || options.kind);
  const filtered = !!(
    options.type !== "posts" ||
    options.author ||
    options.club ||
    options.kind ||
    options.format ||
    options.field
  );
  return (
    <div className={styles.page}>
      <FeedNav rail={false} view="explore" />
      <h1 className="visually-hidden">Search</h1>
      <form action="/explore" method="get" className={styles.searchForm}>
        <div className={styles.searchRow}>
          <label>
            Search public conversations
            <input
              type="search"
              name="q"
              defaultValue={options.q}
              maxLength={80}
              aria-describedby="search-help"
              placeholder="Discussions, profiles, Rooms and more"
            />
          </label>
          <button className={styles.button}>Search</button>
        </div>
        <DiscoveryFilters
          clubs={allClubs.map(({ slug, name }) => ({ slug, name }))}
          club={options.club}
          author={options.author}
          kind={options.kind}
          key={query.toString()}
          initial={options.type}
          format={options.format}
          field={options.field}
          fields={fields}
        />
        <p id="search-help" className={searching?"visually-hidden":styles.help}>
          Use up to eight words. Leave out private details.
        </p>
      </form>
      {!searching&&!filtered&&!view&&<Daily/>}
      {filtered && (
        <div className={styles.activeFilters}>
          <span>{[options.type, options.club, options.author && "@"+options.author, options.field, options.format, options.kind].filter(Boolean).join(" · ")}</span>
          <Link href={options.q ? "/explore?" + new URLSearchParams({ q: options.q }) : "/explore"}>
            Remove filters
          </Link>
        </div>
      )}
      {options.q && options.type === "posts" && (
        <nav className={styles.actions} aria-label="Also search">
          <Link
            href={
              "/explore?" +
              new URLSearchParams({
                q: options.q,
                type: "replies",
                ...(options.club ? { club: options.club } : {}),
              })
            }
          >
            Search replies
          </Link>
          <Link href={"/explore?" + new URLSearchParams({ q: options.q, type: "projects" })}>
            Search projects
          </Link>
        </nav>
      )}
      {clubs.map((c) => (
        <p key={c.slug}>
          <Link href={"/clubs/" + c.slug}>Club · {c.name}</Link> · {c.interests}
        </p>
      ))}
      {!searching ? (filtered ? <p>Enter a search term to search with these filters. <Link href="/explore">Clear filters</Link>.</p> : null) : !page.results.length ? (
        <p className={styles.empty} role="status">
          <span>
            {options.q ? (
              <>
                No public {options.type} matched “{options.q}”. Try fewer or different terms.
              </>
            ) : (
              "No public results for these filters."
            )}
          </span>{" "}
          <Link href="/explore">Clear search</Link>
        </p>
      ) : (
        <>
          <h2 className={filtered ? "visually-hidden" : styles.resultHeading}>Matching {options.type}</h2>
          <Matches
            query={options.q}
            rows={page.results.map((r) => ({
              id: r.id,
              root: r.root,
              where: r.where,
              url: r.url,
              title:
                (options.type === "profiles" || options.type === "projects" ? "@" : "") +
                excerpt(r.title, 220),
              summary: excerpt(r.summary, options.type === "replies" ? 2000 : 450),
            }))}
          />
        </>
      )}
      {options.q && options.type === "posts" && !page.results.length && (
        <nav aria-label="Search alternatives" className={styles.actions}>
          <Link href={`/explore?${new URLSearchParams({ q: options.q, type: "fields" })}`}>
            Search fields for “{options.q}”
          </Link>
          <Link href="/rooms">Browse Rooms</Link>
        </nav>
      )}
      {page.nextCursor && (
        <Link rel="next" href={`/explore?${next}`}>
          More results
        </Link>
      )}
      {!searching && !view && <Opinions />}
      {!searching && <OpenLoopHighlights view={view ?? "pending"} />}
    </div>
  );
}
