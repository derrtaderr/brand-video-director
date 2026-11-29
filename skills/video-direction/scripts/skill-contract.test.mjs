// skills/video-direction/scripts/skill-contract.test.mjs
// The skill contract: every gate built for first-completion quality is a named step in
// SKILL.md, so a future session cannot skip it by never hearing of it. Each script named
// here must also exist on disk, so the doc cannot point at a tool that was renamed away.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, existsSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const SKILL_DIR = join(dirname(fileURLToPath(import.meta.url)), "..");
const ROOT = join(SKILL_DIR, "..", "..");
const skill = readFileSync(join(SKILL_DIR, "SKILL.md"), "utf8");

// mention in SKILL.md -> file that must exist, relative to the plugin root
const REQUIRED = {
  "scrape.mjs": "skills/video-direction/scripts/scrape.mjs",
  "brand-from-scrape.mjs": "skills/video-direction/scripts/brand-from-scrape.mjs",
  "vo-check.mjs": "skills/video-direction/scripts/vo-check.mjs",
  "kit/run.mjs": "skills/video-direction/kit/run.mjs",
  "concept-check.mjs": "skills/video-direction/scripts/concept-check.mjs",
  "scene-similarity.mjs": "skills/video-direction/scripts/scene-similarity.mjs",
  "kit/past-scenes/": "skills/video-direction/kit/past-scenes",
  "css-collision.mjs": "skills/video-direction/scripts/css-collision.mjs",
  "unfilled.mjs": "skills/video-direction/scripts/unfilled.mjs",
  "sfx.mjs": "skills/video-direction/scripts/sfx.mjs",
  "mix.mjs": "skills/video-direction/scripts/mix.mjs",
  "stills-plan.mjs --full": "skills/video-direction/scripts/stills-plan.mjs",
  "contact-sheet.mjs": "skills/video-direction/scripts/contact-sheet.mjs",
  "review-pack.mjs": "skills/video-direction/scripts/review-pack.mjs",
  "review-verdict.mjs": "skills/video-direction/scripts/review-verdict.mjs",
  "templates/explainer-16x9": "templates/explainer-16x9/index.html",
};

for (const [mention, file] of Object.entries(REQUIRED)) {
  test(`SKILL.md names ${mention}`, () => {
    assert.ok(skill.includes(mention), `SKILL.md never mentions ${mention}`);
    assert.ok(existsSync(join(ROOT, file)), `${file} is missing on disk`);
  });
}

test("SKILL.md says a change re-runs every still", () => {
  assert.ok(skill.includes("never only the changed scenes"));
});

test("the second review runs fresh and its verdict is parsed, never eyeballed", () => {
  assert.match(skill, /fresh subagent/i);
  assert.match(skill, /never to the user/i);
});

test("the plugin version is 0.4.0 and the README badge agrees", () => {
  const plugin = JSON.parse(readFileSync(join(ROOT, ".claude-plugin", "plugin.json"), "utf8"));
  assert.equal(plugin.version, "0.4.0");
  const readme = readFileSync(join(ROOT, "README.md"), "utf8");
  assert.ok(readme.includes("version-0.4.0"), "README version badge is stale");
});

// Stage 6 runs in one order: the review sees the unbaked render, and nothing is recorded
// as shipped until the verdict passes.
test("stage 6 orders render < stills < sheets < blank < pixels < review-pack < verdict < bake < ledger", () => {
  const start = skill.indexOf("6. **QC**");
  const end = skill.indexOf("### Structure check", start);
  assert.ok(start !== -1 && end > start, "stage 6 not found");
  const s6 = skill.slice(start, end);
  const order = ["npx hyperframes render", "stills-plan.mjs", "contact-sheet.mjs", "stills-check.mjs", "motion-pixels.mjs", "review-pack.mjs", "review-verdict.mjs", "bake-poster.mjs", "style-ledger.md"];
  const at = order.map((k) => s6.indexOf(k));
  at.forEach((i, n) => assert.ok(i !== -1, `stage 6 never mentions ${order[n]}`));
  for (let n = 1; n < at.length; n++) assert.ok(at[n - 1] < at[n], `${order[n - 1]} must come before ${order[n]} in stage 6`);
  assert.match(s6, /--mp4/);
  assert.match(s6, /receipt/);
});

test("the handoff table's QC row lists the same order", () => {
  const row = skill.split("\n").find((l) => l.startsWith("| 6. QC |"));
  assert.ok(row);
  const at = ["npx hyperframes render", "stills-plan.mjs --full", "contact-sheet.mjs", "stills-check.mjs", "motion-pixels.mjs", "review-pack.mjs", "review-verdict.mjs", "bake-poster.mjs", "ledger"].map((k) => row.indexOf(k));
  for (let n = 1; n < at.length; n++) assert.ok(at[n - 1] !== -1 && at[n - 1] < at[n], `table row 6 out of order at ${n}`);
});

test("sfx --key-file and the keyless derive are documented", () => {
  assert.match(skill, /--key-file/);
  assert.match(skill, /derive[^.]*needs no key/);
});

test("music guidance: three palettes, ~100 BPM, one key, a composition plan with the arc, instrumental, negative styles, 47-48 s trimmed to the first transient", () => {
  const ref = readFileSync(join(SKILL_DIR, "references", "audio-elevenlabs.md"), "utf8");
  const music = ref.slice(ref.indexOf("## Music recipe"));
  for (const k of [/felt piano/i, /pluck|arp/i, /marimba|mallet/i, /100 BPM/, /one key/i, /composition_plan/, /motif from 0 s/i, /layers, not volume/i, /lift at the payoff/i, /tonic/i, /1\.5-2 s ring-out/, /force_instrumental/, /abrupt ending, vocals, drops, risers, dramatic dynamics/, /47-48 s/, /first transient/i, /gentle ending/]) assert.match(music, k, String(k));
  assert.match(skill, /Music \(stage 3, with the bed\)[\s\S]*audio-elevenlabs\.md/);
});
