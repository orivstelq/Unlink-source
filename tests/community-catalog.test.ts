import assert from "node:assert/strict";
import test from "node:test";
import { catalog } from "../scripts/community-catalog";

test("publication inventory contains original bodies, portraits and discussions in every club", () => {
  const c = catalog();
  assert.equal(c.hash, catalog().hash);
  assert.equal(c.posts.length, 365);
  assert.equal(c.people.length, 40);
  assert.equal(c.polls.length, 90);
  assert.equal(c.clubs.length, 10);
  for (const club of c.clubs) {
    const profiles = c.people.filter((p) => p.club === club.slug);
    const posts = c.posts.filter((p) => p.club === club.slug);
    assert.equal(profiles.length, 4);
    assert.equal(posts.filter((p) => p.format === "Challenge").length, 2);
    assert.equal(posts.filter((p) => p.format === "Story").length, 10);
    assert.ok(posts.some((p) => p.format === "Snippet"));
    assert.ok(c.replies.some((r) => r.parent && posts.some((p) => p.key === r.root)));
    for (const p of profiles) {
      assert.ok(posts.some((post) => post.author === p.name));
      assert.ok(p.bio && p.portfolio.projects && p.portfolio.skills);
      assert.ok(!p.portfolio.github);
    }
  }
  assert.equal(new Set(c.posts.map((p) => p.body)).size, 365);
  assert.ok(
    c.replies.every(
      (r) =>
        c.posts.some((p) => p.key === r.root) && (!r.parent || c.replies.some((p) => p.key === r.parent)),
    ),
  );
});

test("operator command rejects missing scope and accidental managed access", async () => {
  const { spawnSync } = await import("node:child_process");
  for (const args of [
    [],
    ["--apply"],
    ["--target", "production"],
    ["--target", "development", "--club", "kernel", "--prominence", "0"],
    ["--target", "managed", "--apply"],
    ["--target", "development", "--dry-run", "--apply"],
  ]) {
    const proc = spawnSync(
      process.execPath,
      ["--import", "tsx", "scripts/community-publication.ts", ...args],
      { env: { NODE_ENV: "test", PATH: process.env.PATH, DOTENV_CONFIG_PATH: "/dev/null" } },
    );
    assert.notEqual(proc.status, 0);
  }
});
test("the upgrade checks the historical baseline and refuses implicit approval", async () => {
  const { spawnSync } = await import("node:child_process");
  const { manifest } = await import("../scripts/v2-manifest");
  const { createHash } = await import("node:crypto");
  const history = manifest();
  assert.equal(history.length, 91);
  assert.equal(createHash("sha256").update(JSON.stringify(history.slice(0,81))).digest("hex"),"d91226744a49df9771873dfb57c5e0bf780e10fca98e6b6597e48e6bb621026e");
  assert.equal(
    createHash("sha256").update(JSON.stringify(history.slice(0, 76))).digest("hex"),
    "2db919fcfa6bc61b0e6bf5d6610f78197bf5d75d80f7158596be6ee46f8d1860",
  );
  assert.deepEqual(history.slice(76).map((row) => row.migration_name), [
    "20261221007700_contribution_workflows",
    "20261221007800_admission_and_eligibility",
    "20261221007900_review_and_publication",
    "20261221008000_credit_journal",
    "20261221008100_live_awards",
    "20261222008200_reader_context",
    "20261223008300_story_topics",
    "20261224008400_club_questions",
    "20261224008500_reply_edit",
    "20261224008600_atomic_admissions",
    "20261224008700_reader_preferences",
    "20261224008800_reader_visibility_update_times",
    "20261224008900_reader_visibility_guards",
    "20261224009000_update_timestamp_preservation",
    "20261224009100_profile_collaboration_fields",
  ]);
  for (const args of [[], ["--apply", "--target", "managed"], ["--target", "development", "--apply"]]) {
    const result = spawnSync(process.execPath, ["--import", "tsx", "scripts/v2-upgrade.ts", ...args], {
      env: { NODE_ENV: "test", PATH: process.env.PATH, DOTENV_CONFIG_PATH: "/dev/null" },
    });
    assert.notEqual(result.status, 0);
  }
});

test("managed upgrade rejects intermediate, completed and previously rolled back ledgers", async () => {
  const { manifest, migrationCount, requireUpgradeBaseline } = await import("../scripts/v2-manifest");
  const rows = manifest().map((item) => ({ ...item, finished_at: new Date(), rolled_back_at: null as Date | null }));
  const client = { query: async () => ({ rows }) } as unknown as import("pg").Client;
  requireUpgradeBaseline(86);
  for (const n of [68, 70, 71, 72, 84, 85, 87, 88, 89, 90, 91]) assert.throws(() => requireUpgradeBaseline(n));
  assert.equal(await migrationCount(client), 91);
  rows[71].rolled_back_at = new Date();
  await assert.rejects(migrationCount(client), /Migration mismatch/);
});
