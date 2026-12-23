import { readFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { validatePostInput } from "../src/lib/post-policy";
import { pulseAdminInput, storyCategory, storyInput } from "../src/lib/engagement-policy";
import { validateStructuredInput } from "../src/lib/structured-post-policy";

const formats = {
  d: "Discussion",
  q: "Question",
  r: "Research",
  c: "Career",
  x: "Challenge",
  s: "Story",
  a: "Editorial",
};
const lines = (file: string) =>
  readFileSync(`data/community/${file}.txt`, "utf8")
    .trim()
    .split(/\r?\n/)
    .map((line) => {
      if (!line.trim() || line.includes("—")) throw Error("Invalid catalog line");
      return line.replaceAll("\\n", "\n").split("|");
    });
const {keys,categories}: {keys: Record<string,string>;categories:Record<string,string>}=JSON.parse(readFileSync("data/community/stable.json","utf8"));
function catalogKey(title:string){
 return Object.hasOwn(keys,title)?keys[title]:"v2:" + digest(title).slice(0,24);
}
const digest = (value: string) => createHash("sha256").update(value).digest("hex");
export function catalog() {
  const clubs: { slug: string; name: string; interests: string; description: string }[] = [];
  const people: { name: string; club: string; bio: string; portfolio: Record<string, string> }[] = [];
  const posts: {
    key: string;
    club: string;
    author: string;
    title: string;
    body: string;
    room: string;
    format: string;
    category?: string;
    career?: unknown;
  }[] = [];
  const replies: { key: string; author: string; body: string; root: string; parent: string | null }[] = [];
  let club = "";
  for (const [code, title, body, ...tail] of lines("catalog")) {
    if (code.startsWith("# ")) {
      const name = code.slice(2);
      club = name.toLowerCase();
      clubs.push({ slug: club, name, interests: title, description: body });
    } else if (code.startsWith("@")) {
      people.push({
        name: code.slice(1),
        club,
        bio: title,
        portfolio: { skills: body, projects: tail[0], interests: clubs.at(-1)!.interests },
      });
    } else {
      const format = formats[code[0] as keyof typeof formats];
      const group = people.filter((p) => p.club === club);
      const index = Number(code[1]) - 1;
      if (!format || group.length !== 4 || !group[index]) throw Error("Unknown author or format");
      const author = group[index].name;
      const key = catalogKey(title);
      const room =
        format === "Career"
          ? "next-move"
          : format === "Story"
            ? "breakroom"
            : ["kernel", "latent", "syntax", "parallax"].includes(club)
              ? "dev-room"
              : format === "Question"
                ? "waiting-room"
                : "breakroom";
      const content = { roomSlug: room, title, body };
      validatePostInput(content);
      const entry: (typeof posts)[number] = { key, author, title, body, room, club, format };
      if (format === "Career") {
        const crossroads = {
          fieldId: null,
          question: null,
          choices: [
            { name: tail[0], tradeoffs: tail[1] },
            { name: tail[2], tradeoffs: tail[3] },
          ],
        };
        validateStructuredInput({ ...content, kind: "crossroads", crossroads });
        entry.career = crossroads;
      } else if (format === "Story") {
        const category = storyCategory(
          categories[key] ?? (/lost|forgot|wrong|missing|accident|mistake|blamed/i.test(body)
            ? "confessions"
            : /meeting|reader|someone|colleague|friend|people|team/i.test(body)
              ? "culture"
              : /changed|decided|stopped|replaced|rescheduled/i.test(body)
                ? "decisions"
                : "day-in-the-life"),
        );
        storyInput({ ...content, category });
        entry.category = category;
      } else {
        tail.forEach((reply, i) =>
          replies.push({
            key: key + "/" + i,
            root: key,
            parent: i ? key + "/0" : null,
            author: i ? author : group[(index + 1) % 4].name,
            body: reply,
          }),
        );
      }
      posts.push(entry);
    }
  }
  for (const [author, lang, title, note, code] of lines("snippets")) {
    const body = note + "\n\n```" + lang + "\n" + code + "\n```";
    validatePostInput({ roomSlug: "dev-room", title, body });
    posts.push({
      key: catalogKey(title),
      author,
      club: people.find((p) => p.name === author)!.club,
      room: "dev-room",
      title,
      body,
      format: "Snippet",
    });
  }
  const polls = lines("pulse").map(([question, ...options]) => {
    pulseAdminInput({ action: "save", day: "2030-01-01", version: null, question, options });
    return { key: catalogKey(question), question, options };
  });
  const counts = {
    clubs: clubs.length,
    profiles: people.length,
    questions: polls.length,
    replies: replies.length,
    ...Object.fromEntries(
      [...Object.values(formats), "Snippet"].map((k) => [k, posts.filter((p) => p.format === k).length]),
    ),
  };
  for (const [key, n] of Object.entries({
    clubs: 10,
    profiles: 40,
    questions: 90,
    Discussion: 100,
    Question: 40,
    Research: 30,
    Career: 30,
    Snippet: 25,
    Challenge: 20,
    Story: 100,
    Editorial: 20,
  })) {
    if (counts[key as keyof typeof counts] !== n) throw Error("Check " + key);
  }
  for (const values of [
    people.map((p) => p.name),
    people.map((p) => p.portfolio.projects),
    posts.map((p) => p.title),
    posts.map((p) => p.body),
    polls.map((p) => p.question),
    replies.map((p) => p.body),
  ]) {
    if (new Set(values).size !== values.length || values.some((x) => !x?.trim()))
      throw Error("Duplicate or missing content");
  }
  return {
    clubs,
    people,
    posts,
    replies,
    polls,
    counts,
    hash: digest(JSON.stringify({ clubs, people, posts, replies, polls })),
  };
}
