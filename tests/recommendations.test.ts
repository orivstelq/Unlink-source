import { test } from "node:test";
import assert from "node:assert/strict";
import { topicWords, unexpected, diverse } from "../src/lib/recommendations";
test("topic search accepts Unicode words and omits search operators", () => {
  assert.deepEqual(topicWords("Which distribution? histogram | histogram && 測量原理"), [
    "distribution",
    "histogram",
    "測量原理",
  ]);
  assert.equal(topicWords("different ".repeat(1000)).length, 1);
});
test("keep reading favors distinct authors and cross-club results", () => {
  const rows = ["aa", "aa", "me", "bb", "cc", "dd"].map((username, i) => ({
    username,
    id: String(i),
    club: i === 5 ? "art" : "biology",
  }));
  assert.deepEqual(
    diverse(rows, "me", "biology").map((r) => r.username),
    ["aa", "bb", "dd"],
  );
  assert.equal(diverse([], "me").length, 0);
});
test("Surprise me avoids immediate repeats and prefers unread outside interests", () => {
  const rows = ["a", "b", "c", "d"].map((id) => ({ id, interest: id === "c" }));
  assert.deepEqual(unexpected(rows, ["b"], "a"), ["d"]);
  assert.deepEqual(unexpected(rows, ["b", "d"], "a"), ["c"]);
  assert.deepEqual(unexpected(rows.slice(0, 1), [], "a"), []);
});
import { unified } from "../src/lib/code-diff";
test("unified revision lines preserve order, insertions, deletions and repeated lines", () => {
  for (const [before, after] of [
    ["a\nb\nc", "a\nx\nb\nc"],
    ["a\na\na", "b\na\na"],
    ["x\ny\nz", "y"],
    ["", "x\ny"],
    ["a\n".repeat(501), "b\n".repeat(501)],
  ]) {
    const result = unified(before, after);
    assert.equal(
      result
        .filter((x) => x.type !== "Added")
        .map((x) => x.line)
        .join("\n"),
      before,
    );
    assert.equal(
      result
        .filter((x) => x.type !== "Removed")
        .map((x) => x.line)
        .join("\n"),
      after,
    );
  }
});
