// The exit-code convention every gate CLI shares: a usage error exits 2, a FAIL exits 1,
// not measured exits 2, and the first stdout line always starts "<GATE> <target>:".
import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { spawnSync } from "node:child_process";

const here = dirname(fileURLToPath(import.meta.url));
const KIT = join(here, "..", "kit");
const node = (file, args = [], env = {}) => spawnSync(process.execPath, [file, ...args], { encoding: "utf8", env: { ...process.env, ...env } });
const first = (r) => r.stdout.split("\n")[0];
// A PATH with no ffmpeg, ffprobe or whisper on it.
const BARE = { PATH: mkdtempSync(join(tmpdir(), "bare-path-")) };

const CLIS = [
  ["KIT", join(KIT, "run.mjs")],
  ["BRAND-FROM-SCRAPE", join(here, "brand-from-scrape.mjs")],
  ["CONCEPT", join(here, "concept-check.mjs")],
  ["CONTACT-SHEET", join(here, "contact-sheet.mjs")],
  ["CSS COLLISION", join(here, "css-collision.mjs")],
  ["MIX", join(here, "mix.mjs")],
  ["MOTION FLOOR", join(here, "motion-floor.mjs")],
  ["MOTION PIXELS", join(here, "motion-pixels.mjs")],
  ["REVIEW-PACK", join(here, "review-pack.mjs")],
  ["REVIEW-VERDICT", join(here, "review-verdict.mjs")],
  ["SCENE-SIMILARITY", join(here, "scene-similarity.mjs")],
  ["SCRAPE", join(here, "scrape.mjs")],
  ["SFX", join(here, "sfx.mjs")],
  ["STILLS", join(here, "stills-check.mjs")],
  ["UNFILLED", join(here, "unfilled.mjs")],
  ["VO", join(here, "vo-check.mjs")],
];

for (const [gate, file] of CLIS) {
  test(`${gate}: no arguments is a usage error, exit 2, first line "${gate} usage: FAIL"`, () => {
    const r = node(file);
    assert.equal(r.status, 2, r.stdout + r.stderr);
    assert.equal(first(r), `${gate} usage: FAIL`);
  });
}

test("VO usage lists --piece", () => {
  assert.match(node(join(here, "vo-check.mjs")).stderr, /--piece/);
});

test("VO: no whisper model is not measured, exit 2", () => {
  const vo = mkdtempSync(join(tmpdir(), "vo-nm-"));
  writeFileSync(join(vo, "lines.json"), JSON.stringify({ lines: [{ id: "a", text: "hi" }] }));
  const r = node(join(here, "vo-check.mjs"), [vo, "--lines", join(vo, "lines.json"), "--terms", "hi"], { HOME: mkdtempSync(join(tmpdir(), "home-")) });
  assert.equal(r.status, 2, r.stdout + r.stderr);
  assert.match(first(r), /^VO .*: not measured/);
});

test("STILLS: no stills, or no ffmpeg, is not measured, exit 2", () => {
  const empty = mkdtempSync(join(tmpdir(), "st-empty-"));
  const a = node(join(here, "stills-check.mjs"), [empty]);
  assert.equal(a.status, 2, a.stdout + a.stderr);
  assert.match(first(a), /^STILLS .*: not measured \(no stills found\)/);
  const one = mkdtempSync(join(tmpdir(), "st-one-"));
  writeFileSync(join(one, "a.png"), "x");
  const b = node(join(here, "stills-check.mjs"), [one], BARE);
  assert.equal(b.status, 2, b.stdout + b.stderr);
  assert.match(first(b), /^STILLS .*: not measured/);
});

test("MOTION PIXELS: no ffprobe is not measured, exit 2", () => {
  const piece = mkdtempSync(join(tmpdir(), "mp-nm-"));
  mkdirSync(join(piece, "composition"));
  writeFileSync(join(piece, "style.md"), "**Style from the roster:** Launch Film.\n");
  writeFileSync(join(piece, "composition", "index.html"), '<section id="beat-1" class="clip" data-start="0" data-duration="3"></section>');
  writeFileSync(join(piece, "film.mp4"), "x");
  const r = node(join(here, "motion-pixels.mjs"), [join(piece, "film.mp4"), "--piece", piece], BARE);
  assert.equal(r.status, 2, r.stdout + r.stderr);
  assert.match(first(r), /^MOTION PIXELS .*: not measured/);
});

test("MOTION FLOOR: an animation map that crashes is not measured, exit 2", () => {
  const piece = mkdtempSync(join(tmpdir(), "mf-nm-"));
  mkdirSync(join(piece, "composition"));
  writeFileSync(join(piece, "style.md"), "**Style from the roster:** Announcement Card.\n");
  writeFileSync(join(piece, "boards.md"), "| # | Start | Role | Content | Camera | Entrance | State change | Transition out |\n|---|---|---|---|---|---|---|---|\n| 1 | 0.0s | card | held card | hold | press-release-spring | none | cut |\n");
  writeFileSync(join(piece, "composition", "index.html"), '<section id="beat-1" class="clip" data-start="0" data-duration="11"><h1 id="h1" data-rule="press-release-spring">x</h1></section>');
  const r = node(join(here, "motion-floor.mjs"), ["--piece", piece, "--animation-map", join(here, "fixtures", "fake-animation-map.mjs")], { FAKE_MAP_MODE: "crash" });
  assert.equal(r.status, 2, r.stdout + r.stderr);
  assert.match(first(r), /^MOTION FLOOR Announcement Card: not measured/);
});

test("KIT: no Blender is not measured, exit 2", () => {
  const out = mkdtempSync(join(tmpdir(), "kit-nm-"));
  const scene = join(KIT, "fixtures", "test-scene");
  const r = node(join(KIT, "run.mjs"), [scene, join(scene, "example.json"), "--out", out, "--blender", "/nonexistent/blender"]);
  assert.equal(r.status, 2, r.stdout + r.stderr);
  assert.match(first(r), /^KIT .*test-scene: not measured/);
});

test("BRAND-FROM-SCRAPE: no tokens and no capture to sample is not measured, exit 2", () => {
  const d = mkdtempSync(join(tmpdir(), "bfs-nm-"));
  writeFileSync(join(d, "manifest.json"), JSON.stringify({ url: "https://ossaby.test", tokens: [] }));
  const r = node(join(here, "brand-from-scrape.mjs"), [d, "--name", "Ossaby", "--out", join(d, "b.md")]);
  assert.equal(r.status, 2, r.stdout + r.stderr);
  assert.match(first(r), /^BRAND-FROM-SCRAPE .*: not measured/);
});

test("SFX: a derive from a missing sound is a FAIL with its first line, exit 1", () => {
  const lib = mkdtempSync(join(tmpdir(), "sfx-"));
  const r = node(join(here, "sfx.mjs"), ["derive", "--from", "nope", "--name", "tick", "--lib", lib]);
  assert.equal(r.status, 1, r.stdout + r.stderr);
  assert.match(first(r), /^SFX tick: FAIL/);
});
