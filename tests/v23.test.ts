import test from "node:test";
import assert from "node:assert/strict";
import { groupDevelopments } from "../src/lib/catch-up";
import { appendUpdate, updates } from "../src/lib/follow-ups";
import { discussionInput } from "../src/lib/discussion-policy";

test("catch-up keeps the latest development per discussion and ignores invalid timestamps", () => {
  const row = { id: "a", at: "2026-04-02T17:12:01.000Z", text: "Reply", href: "/posts/a" };
  const latest = { ...row, text: "Solved", at: "2026-04-04T17:12:00.000Z" };
  const other = { ...row, id: "b" };
  assert.deepEqual(groupDevelopments([row, other, latest, { ...row, id: "c", at: "invalid" }, latest]), [
    latest,
    other,
  ]);
});
test("follow-ups preserve paragraphs and use the existing version and character limit", () => {
  const original = "Tried both.\n\nThe shorter route was closed.";
  assert.deepEqual(updates(original), [original]);
  const note = appendUpdate(original, "  Found the opening hours. ");
  assert.deepEqual(updates(note), [original, "Found the opening hours."]);
  assert.equal(appendUpdate(note, "   "), note);
  const request = { action: "update", state: "resolved", version: 1, note };
  assert.equal(discussionInput(request).action, "update");
  assert.throws(() => discussionInput({ ...request, note: appendUpdate(note, "a".repeat(1000)) }));
  assert.throws(() => discussionInput({ ...request, state: "pending" }));
});
