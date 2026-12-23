import test from "node:test";
import assert from "node:assert/strict";
import { reviewedLines } from "../src/lib/review-lines";
import { varied } from "../src/lib/recommendations";
import { readFileSync } from "node:fs";
import { catalog } from "../scripts/community-catalog";
import { spawnSync } from "node:child_process";

test("historic references select only the referenced lines including whitespace", () => {
  const body = "Note\n\n```Python\na\n  b\nc\n```";
  assert.equal(reviewedLines(body, "2-3"), "2    b\n3  c");
  for (const r of ["0", "4", "3-1", "x", "1-9"]) assert.equal(reviewedLines(body, r), null);
});
test("home selection rotates equivalent choices and prioritizes people and subjects", () => {
  const rows = ["a", "a", "b", "c", "d"].map((club, i) => ({ title: String(i), club, example: true }));
  const first = varied(rows, 0, 3);
  assert.equal(new Set(first.map((p) => p.club)).size, 3);
  assert.notDeepEqual(first, varied(rows, 2, 3));
  assert.deepEqual(first, varied(rows, 0, 3));
  assert.equal(varied([...rows, { club: "z", title: "real", example: false }], 2, 3)[0].title, "real");
});
test("editorial whitelist and audit inventory match the release", () => {
  const data = catalog();
  const keys = [...data.posts, ...data.replies, ...data.polls].map((r) => r.key);
  assert.equal(new Set(keys).size, 499);
  const result = spawnSync(
    process.execPath,
    ["--import", "tsx", "scripts/revise-library.ts", "--inventory"],
    { encoding: "utf8" },
  );
  assert.equal(result.status, 0);
  assert.equal(result.stdout, readFileSync("docs/v2.3.4-inventory.csv", "utf8"));
  assert.equal(result.stdout.trim().split("\n").length, 550);
});
test("local editor cannot select a managed host or a mismatched port", () => {
  for (const args of [
    ["--apply", "managed"],
    ["--restore", "55437"],
    ["--dry-run", "55438"],
  ]) {
    const child = spawnSync(process.execPath, ["--import", "tsx", "scripts/revise-library.ts", ...args], {
      env: {
        NODE_ENV: "test",
        PATH: process.env.PATH,
        DOTENV_CONFIG_PATH: "/dev/null",
        UNLINKED_DATABASE_TARGET: "managed",
      },
    });
    assert.notEqual(child.status, 0);
  }
});

test("reversing guarded edits reconstructs the complete V2.2.2 and V2.2.1 libraries", async () => {
  const { createHash } = await import("node:crypto");
  const { clubs, people, posts, replies, polls } = catalog();
  for (const [file, n, expected] of [
    ["234", 25, "d225dbce0f8090cd590158a8fa5dc364db39d28f4287eede0d33fafded39bbbf"],
    ["232", 14, "a4e6f4b886a222ee7addbcc151f355fb66d0cf880c999782672a0b26213479ba"],
    ["231", 98, "18b46a83ec022727dd48eeaa8d531cc64f270900649d898094f1d43b6dff395a"],
    ["23", 117, "2eabd6354c81a00b8e915aa8680ff3030b0a7eeeaec7c94e879e9f53ec3f3b5d"],
    ["222", 218, "fd9e8491972acfc34109f7ca9c05972d5a1475e50872c61ac30e23c8ca8a2057"],
  ] as const) {
    const before = JSON.parse(readFileSync("data/community/before-" + file + ".json", "utf8")) as Record<
      string,
      Record<string, string> & {options?: string[]}
    >;
    assert.equal(Object.keys(before).length, n);
    for (const club of clubs) {
      const old = before["club/" + club.slug];
      if (old) club.description = old.description;
    }
    for (const person of people) {
      const old = before["profile/" + person.name];
      if (old) {
        person.bio = old.bio;
        person.portfolio.projects = old.projects;
      }
    }
    for (const post of posts) {
      const old = before[post.key];
      if (!old) continue;
      if (post.format === "Snippet")
        assert.equal(post.body.slice(post.body.indexOf("```")), old.body.slice(old.body.indexOf("```")));
      post.title = old.title;
      post.body = old.body;
      if (old.category) post.category = old.category;
    }
    for (const reply of replies) if (before[reply.key]) reply.body = before[reply.key].body;
    for (const poll of polls) if (before[poll.key]) {poll.question=before[poll.key].question;if(before[poll.key].options)poll.options=before[poll.key].options!;}
    // The predecessor digest also binds fields outside the edit whitelist,
    // including authors, parents, categories, poll options and career metadata.
    assert.equal(
      createHash("sha256").update(JSON.stringify({ clubs, people, posts, replies, polls })).digest("hex"),
      expected,
    );
  }
});

import { perspective, welcome } from "../src/lib/recommendations";
import { excerpt } from "../src/lib/excerpt";
test("clip at sentence boundaries without a second ellipsis", () => {
  assert.equal(excerpt("Don't move the tripod. A cable is loose.", 26), "Don't move the tripod.");
  assert.equal(excerpt("A long pause... then nothing", 16), "A long pause…");
  assert.equal(excerpt("Try a pencil or borrow chalk", 17), "Try a pencil…");
});
test("a second perspective needs a shared concept and a different club and author", () => {
  const post = { id: "1", username: "a", club: "hardware", title: "Wheels on carpet", body: "" };
  const other = {
    ...post,
    id: "2",
    username: "b",
    club: "buildings",
    title: "Ramps at the station",
    excerpt: "",
  };
  assert.equal(perspective(post, [other])?.match.id, "2");
  assert.equal(
    perspective(post, [
      { ...other, club: post.club },
      { ...other, username: "a" },
      { ...other, title: "Lunch" },
    ]),
    undefined,
  );
});
test("vary the cadence of featured titles and preserve Story assignments", () => {
  const rows = ["Why?", "What?", "First day", "How?"].map((title, i) => ({
    title,
    username: String(i),
    club: String(i),
    format: ["Discussion", "Career", "Career", "Research"][i],
    example: true,
  }));
  assert.equal(welcome(rows, 0)[1].title, "First day");
  const stories = catalog().posts.filter((p) => p.format === "Story");
  assert.equal(stories.length, 100);
  assert.equal(stories.find((p) => p.title === "First lap")?.category, "experiments");
  assert.equal(stories.find((p) => p.title === "Pencil test")?.category, "discoveries");
});

import { ExposureWindow } from "../src/lib/encounters";
test("public encounters are bounded and a brief appearance cannot replace a longer read", () => {
  const window = new ExposureWindow();
  for (let n = 0; n < 70; n++) window.record(String(n), "visible", 0);
  assert.equal(window.recent(0).length, 64);
  assert.equal(window.recent(0)[0], "6");
  window.record("7", "read", 0);
  window.record("7", "visible", 1000);
  window.record("8", "saved", 0);
  window.record("9", "opened", 0);
  assert.deepEqual(window.recent(11 * 60000), ["7", "8"]);
  assert.deepEqual(window.recent(16 * 60000), ["7"]);
  assert.deepEqual(window.recent(20 * 60000), []);
  window.record("other", "opened", 0);
  window.clear();
  assert.deepEqual(window.recent(1), []);
});

import { readingDates } from "../src/lib/reading-dates";
test("reading dates cross midnight, a year boundary and both daylight saving changes", () => {
  const midnight = new Date("2026-01-01T02:15:00Z");
  for (const [zone, expected] of [
    ["America/Chicago", "Dec 31, 2025"],
    ["America/Los_Angeles", "Dec 31, 2025"],
    ["UTC", "Jan 1, 2026"],
    ["Asia/Kolkata", "Jan 1, 2026"],
  ]) {
    assert.equal(readingDates(zone, "en-US").full.format(midnight), expected);
  }
  const dates = readingDates("America/Chicago", "en-US");
  assert.match(dates.exact.format(new Date("2026-03-08T07:59Z")), /1:59/);
  assert.match(dates.exact.format(new Date("2026-03-08T08:00Z")), /3:00/);
  assert.notEqual(
    dates.exact.format(new Date("2026-11-01T06:30Z")),
    dates.exact.format(new Date("2026-11-01T07:30Z")),
  );
});

import { discoveryMix } from "../src/lib/recommendations";
test("For you preserves scarce rows and diversifies a crowded founding batch",()=>{
 const rows=Array.from({length:40},(_,i)=>({id:String(i),club:String(i%8),username:"a"+i%16,title:"Samples "+i,example:true}));
 const recent=new Set(rows.slice(0,20).map(p=>p.id));
 assert.deepEqual(discoveryMix([],recent,16),[]);
 assert.deepEqual(discoveryMix([rows[0],rows[0]],recent,16),[rows[0]]);
 const picks=discoveryMix(rows,recent,10);
 assert.equal(new Set(picks.map(p=>p.username)).size,10);
 assert.equal(new Set(picks.map(p=>p.club)).size,8);
 assert.equal(picks.filter(p=>recent.has(p.id)).length,0);
 const member={...rows[0],id:"member",example:false};
 assert.equal(discoveryMix([...rows,member],recent,10)[0],member);
});
