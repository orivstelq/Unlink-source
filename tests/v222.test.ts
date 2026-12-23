import { test } from "node:test";
import assert from "node:assert/strict";
import { excerpt } from "../src/lib/excerpt";

for (const [input, expected] of [
  ["Try this\n\n```js\nconst secret = 2\n```\nDone.", "Try this Done."],
  ["~~~py\nprint(1)", "Code snippet"],
  ["### Heading\n> **Now**\n- `snake_case`\n1. _yes_", "Heading Now snake_case yes"],
  ["[notes](https://example.org/a(b)) + ![diagram](images.png)", "notes + diagram"],
  ["[partial](https://example.com/long", "partial"],
  ["https://example.org/" + "x".repeat(600), "example.org"],
  ["<img src=x onerror=alert(1)>A < B & C", "A < B & C"],
  ["[tip](javascript:alert(1))", "tip"],
  ["\n中文\r\n  Δ & C++", "中文 Δ & C++"],
  ["Note\n```js\nlet", "Note"],
  ["Option<Plant> or a + b?", "Option<Plant> or a + b?"],
])
  test("plain excerpt " + expected, () => assert.equal(excerpt(input), expected));

test("clip without splitting words or graphemes", () => {
  assert.equal(excerpt("hello world", 9), "hello…");
  assert.equal(excerpt("a👩🏾‍💻b", 5), "a…");
});
import { welcome } from "../src/lib/recommendations";
test("welcome uses a different club and author at each step and rotates ties", () => {
  const rows = ["Question", "Discussion", "Discussion", "Career", "Research"].map((format, i) => ({
    format,
    username: String(i),
    title: "How do you do it?",
    club: String(i),
    example: true,
  }));
  const first = welcome(rows, 0);
  assert.deepEqual(
    first.map((r) => r.format),
    ["Discussion", "Career", "Question"],
  );
  assert.notDeepEqual(first, welcome(rows, 2));
  assert.equal(new Set(first.map((r) => r.club)).size, 3);
  assert.equal(welcome([], 0).length, 0);
  assert.equal(welcome(rows.slice(0, 1), 0).length, 1);
});

test("an everyday situation beats a specialized question even when both address the reader", () => {
  const base = { format: "Discussion", club: null, example: true };
  const api = { ...base, title: "Would you expose an iterator here?", username: "api" };
  const everyday = {
    ...base,
    title: "Was it worth it?",
    excerpt: "The train to campus takes an hour.",
    username: "student",
  };
  assert.equal(welcome([api, everyday], 0)[0], everyday);
  assert.equal(welcome([api], 0)[0], api);
});
