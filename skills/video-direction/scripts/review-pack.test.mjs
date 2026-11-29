import test from "node:test";
import assert from "node:assert/strict";
import { join, dirname, basename } from "node:path";
import { fileURLToPath } from "node:url";
import { spawnSync } from "node:child_process";
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, readdirSync, existsSync, copyFileSync, symlinkSync, rmSync, utimesSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { writeReceipt } from "./receipts.mjs";
import { SAMPLE_PIECE, sampleRender, sampleSkip } from "./fixtures/samples.mjs";

const here = dirname(fileURLToPath(import.meta.url));
const CLI = join(here, "review-pack.mjs");
const REF = join(here, "..", "references");
const FFMPEG_OK = spawnSync("ffmpeg", ["-version"]).status === 0;
const run = (...a) => spawnSync(process.execPath, [CLI, ...a], { encoding: "utf8" });

const HTML = `<div data-composition-id="m" data-duration="6" data-width="320" data-height="180">
<section id="beat-1" class="clip" data-start="0" data-duration="3" data-track-index="0"></section>
<section id="beat-2" class="clip" data-start="3" data-duration="3" data-track-index="0"></section></div>`;

function piece({ mp4 = true, receipts = true } = {}) {
  const d = mkdtempSync(join(tmpdir(), "rp-"));
  mkdirSync(join(d, "composition"));
  mkdirSync(join(d, "renders"));
  mkdirSync(join(d, "vo"));
  writeFileSync(join(d, "composition", "index.html"), HTML);
  writeFileSync(join(d, "boards.md"), "# boards\nbeat 1\n");
  writeFileSync(join(d, "vo", "lines.json"), JSON.stringify([{ line: "hello" }]));
  if (mp4) {
    const r = spawnSync("ffmpeg", ["-y", "-v", "error", "-f", "lavfi", "-i", "testsrc=s=320x180:d=6:r=10", "-pix_fmt", "yuv420p", join(d, "renders", "p.mp4")]);
    assert.equal(r.status, 0);
  }
  if (receipts) for (const g of ["css-collision", "unfilled"]) writeReceipt(d, g, join(d, "composition"));
  motionReceipts(d);
  return d;
}

// The two motion gates run on every piece: the critic on index.html, the pixel gate on the render.
function motionReceipts(d, mp4 = join(d, "renders", "p.mp4")) {
  writeReceipt(d, "motion-floor", join(d, "composition", "index.html"));
  writeReceipt(d, "motion-pixels", mp4);
}

test("fix-notes seeds F1..F10, each with how it looks in a still", () => {
  const t = readFileSync(join(REF, "fix-notes.md"), "utf8");
  for (let i = 1; i <= 10; i++) assert.match(t, new RegExp(`\\bF${i}\\b`));
  assert.match(t, /looks like/i);
});

test("fix-notes carries F11..F18 from the first live sample run, and the explainer template states each as a build rule", () => {
  const t = readFileSync(join(REF, "fix-notes.md"), "utf8");
  const ids = [...t.matchAll(/^## (F\d+)\./gm)].map((m) => m[1]);
  for (let i = 11; i <= 18; i++) assert.ok(ids.includes(`F${i}`), `F${i}`);
  for (const block of t.split(/^## /m).slice(1)) {
    assert.match(block, /Looks like:/, block.slice(0, 40));
    assert.match(block, /Look at:/, block.slice(0, 40));
  }
  const readme = readFileSync(join(here, "..", "..", "..", "templates", "explainer-16x9", "README.md"), "utf8");
  const rules = readme.slice(readme.indexOf("## Build rules from review"));
  assert.ok(rules.length > 30, "README has a Build rules from review section");
  for (let i = 11; i <= 18; i++) assert.match(rules, new RegExp(`\\(F${i}\\)`), `README rule for F${i}`);
  for (const k of [/40px/, /verbatim/i, /cursor/i, /vertically centred/i, /3D/, /buyer/i, /phone/i]) assert.match(rules, k);
});

test("second-review.md demands per-F grading, the stranger test and the exact output format", () => {
  const t = readFileSync(join(REF, "second-review.md"), "utf8");
  assert.match(t, /stranger/i);
  assert.match(t, /what it is/i);
  assert.match(t, /who it is for/i);
  assert.match(t, /how to get it/i);
  assert.match(t, /NEW/);
  assert.match(t, /\bPASS\b/);
  assert.match(t, /cannot see|can't see/i);
});

test("CLI without args is a usage error, exit 2", () => {
  assert.equal(run().status, 2);
});

test("missing composition fails", () => {
  const d = mkdtempSync(join(tmpdir(), "rp-"));
  const r = run(d);
  assert.equal(r.status, 1);
  assert.match(r.stdout.split("\n")[0], /^REVIEW-PACK .*: FAIL$/);
});

test("pack from an mp4 writes sheets, boards, vo and prompt.md with F1 and F10", { skip: !FFMPEG_OK && "ffmpeg absent" }, () => {
  const d = piece();
  const r = run(d);
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.match(r.stdout.split("\n")[0], /^REVIEW-PACK .*: PASS$/);
  const rv = join(d, "review");
  assert.ok(readdirSync(rv).some((f) => /^sheet-\d+\.jpg$/.test(f)));
  assert.ok(existsSync(join(rv, "boards.md")));
  assert.ok(existsSync(join(rv, "vo-lines.json")));
  const p = readFileSync(join(rv, "prompt.md"), "utf8");
  assert.match(p, /\bF1\b/);
  assert.match(p, /\bF10\b/);
  assert.match(p, /PASS/);
});

test("no mp4 and no --stills fails (a reviewer must see the whole video)", () => {
  const d = piece({ mp4: false });
  const r = run(d);
  assert.equal(r.status, 1);
  assert.match(r.stdout, /FAIL/);
});

test("an incomplete stills dir fails rather than packing partial sheets", { skip: !FFMPEG_OK && "ffmpeg absent" }, () => {
  const d = piece({ mp4: false });
  const s = join(d, "partial");
  mkdirSync(s);
  spawnSync("ffmpeg", ["-y", "-v", "error", "-f", "lavfi", "-i", "testsrc=s=320x180:d=1:r=1", "-frames:v", "1", join(s, "first.png")]);
  const r = run(d, "--stills", s);
  assert.equal(r.status, 1);
  assert.match(r.stdout, /planned stills/);
});

test("ledger, tile citation and unverified-F1 rules are in the prompt", () => {
  const t = readFileSync(join(REF, "second-review.md"), "utf8");
  assert.match(t, /F<n>: pass\|fail/);
  assert.match(t, /F1: unverified — no product reference supplied/);
  assert.match(t, /plan\.tsv/);
  assert.match(t, /vo-lines\.json/);
});

test("--reference images are copied to review/reference; default is <piece>/scrape", { skip: !FFMPEG_OK && "ffmpeg absent" }, () => {
  const d = piece();
  mkdirSync(join(d, "scrape"));
  writeFileSync(join(d, "scrape", "home.png"), "x");
  assert.equal(run(d).status, 0);
  assert.ok(existsSync(join(d, "review", "reference", "home.png")));
  const e = piece();
  assert.equal(run(e).status, 0);
  assert.ok(!existsSync(join(e, "review", "reference")));
  const refs = mkdtempSync(join(tmpdir(), "refs-"));
  writeFileSync(join(refs, "a.jpg"), "x");
  assert.equal(run(e, "--reference", refs).status, 0);
  assert.ok(existsSync(join(e, "review", "reference", "a.jpg")));
});

test("reference images under scrape/ subfolders are packed with stable names and listed in prompt.md", { skip: !FFMPEG_OK && "ffmpeg absent" }, () => {
  const d = piece();
  mkdirSync(join(d, "scrape", "viewport"), { recursive: true });
  writeFileSync(join(d, "scrape", "home.png"), "x");
  for (const y of ["00000", "01080", "07020"]) writeFileSync(join(d, "scrape", "viewport", `vp-${y}.jpg`), "x");
  writeFileSync(join(d, "scrape", "viewport", "notes.txt"), "x");
  const r = run(d);
  assert.equal(r.status, 0, r.stdout + r.stderr);
  const ref = readdirSync(join(d, "review", "reference")).sort();
  assert.deepEqual(ref, ["home.png", "viewport-vp-00000.jpg", "viewport-vp-01080.jpg", "viewport-vp-07020.jpg"]);
  const p = readFileSync(join(d, "review", "prompt.md"), "utf8");
  for (const f of ref) assert.ok(p.includes(`reference/${f}`), f);
  assert.match(r.stdout, /4 reference images/);
});

test("more than 40 reference images are evenly sampled down to 40, first and last kept", { skip: !FFMPEG_OK && "ffmpeg absent" }, () => {
  const d = piece();
  mkdirSync(join(d, "scrape", "viewport"), { recursive: true });
  const names = Array.from({ length: 90 }, (_, i) => `vp-${String(i * 1080).padStart(5, "0")}.jpg`);
  for (const n of names) writeFileSync(join(d, "scrape", "viewport", n), "x");
  const r = run(d);
  assert.equal(r.status, 0, r.stdout + r.stderr);
  const ref = readdirSync(join(d, "review", "reference")).sort();
  assert.equal(ref.length, 40);
  assert.ok(ref.includes(`viewport-${names[0]}`));
  assert.ok(ref.includes(`viewport-${names.at(-1)}`));
  const p = readFileSync(join(d, "review", "prompt.md"), "utf8");
  assert.match(p, /40 of 90/);
});

test("a failed run does not leave an older review pack behind", { skip: !FFMPEG_OK && "ffmpeg absent" }, () => {
  const d = piece();
  assert.equal(run(d).status, 0);
  for (const f of readdirSync(join(d, "renders"))) writeFileSync(join(d, "renders", f), "");
  rmSync(join(d, "renders", "p.mp4"));
  assert.equal(run(d).status, 1);
  assert.ok(!existsSync(join(d, "review", "prompt.md")));
});

const SAMPLE = SAMPLE_PIECE;
const SAMPLE_MP4 = sampleRender();
test("integration: the sample piece packs", { skip: !FFMPEG_OK ? "ffmpeg absent" : sampleSkip(SAMPLE && join(SAMPLE, "composition", "index.html"), SAMPLE_MP4) }, () => {
  const tmp = mkdtempSync(join(tmpdir(), "rp-sample-"));
  const mp4 = basename(SAMPLE_MP4);
  mkdirSync(join(tmp, "renders"));
  mkdirSync(join(tmp, "composition"));
  copyFileSync(join(SAMPLE, "composition", "index.html"), join(tmp, "composition", "index.html"));
  symlinkSync(SAMPLE_MP4, join(tmp, "renders", mp4));
  if (existsSync(join(SAMPLE, "boards.md"))) copyFileSync(join(SAMPLE, "boards.md"), join(tmp, "boards.md"));
  for (const g of ["css-collision", "unfilled", "kit", "scene-similarity", "vo-check", "mix"]) writeReceipt(tmp, g, tmp);
  motionReceipts(tmp, join(tmp, "renders", mp4));
  const r = run(tmp);
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.ok(readdirSync(join(tmp, "review")).includes("sheet-1.jpg"));
});

test("missing gate receipts FAIL the pack, listing every one, and leave no pack behind", { skip: !FFMPEG_OK && "ffmpeg absent" }, () => {
  const d = piece({ receipts: false });
  writeFileSync(join(d, "boards.md"), "| 3 | 9s | mechanism | 3D clip under labels |\n");
  writeFileSync(join(d, "treatment.md"), "**Audio mode.** VO over a bed.\n");
  const r = run(d);
  assert.equal(r.status, 1);
  assert.match(r.stdout.split("\n")[0], /^REVIEW-PACK .*: FAIL$/);
  assert.match(r.stdout, /missing gate receipts.*css-collision, unfilled, kit, scene-similarity, vo-check, mix/);
  assert.ok(!existsSync(join(d, "review", "prompt.md")));
  writeReceipt(d, "css-collision", d);
  writeReceipt(d, "kit", d);
  assert.match(run(d).stdout, /missing gate receipts.*unfilled, scene-similarity, vo-check, mix$/m);
});

test("all required receipts present: the pack PASSes, and receipts survive the review/ wipe", { skip: !FFMPEG_OK && "ffmpeg absent" }, () => {
  const d = piece({ receipts: false });
  writeFileSync(join(d, "boards.md"), "| 3 | 9s | mechanism | 3D clip under labels |\n");
  writeFileSync(join(d, "treatment.md"), "**Audio mode.** VO over a bed.\n");
  for (const g of ["css-collision", "unfilled", "kit", "scene-similarity", "vo-check", "mix"]) writeReceipt(d, g, d);
  const r = run(d);
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.equal(run(d).status, 0);
  assert.ok(existsSync(join(d, "receipts", "mix.json")));
});

test("--mp4 picks the render; the default is the newest mp4, not the alphabetical first", { skip: !FFMPEG_OK && "ffmpeg absent" }, () => {
  const d = piece();
  // a.mp4 sorts first but is older and blank; p.mp4 (testsrc) is made newer.
  spawnSync("ffmpeg", ["-y", "-v", "error", "-f", "lavfi", "-i", "color=c=black:s=320x180:d=6:r=10", "-pix_fmt", "yuv420p", join(d, "renders", "a.mp4")]);
  const old = new Date(Date.now() - 60000);
  utimesSync(join(d, "renders", "a.mp4"), old, old);
  assert.equal(run(d).status, 0);
  const big = statSync(join(d, "review", "stills", "first.png")).size;
  // The pixel gate measured p.mp4, not a.mp4: reviewing a.mp4 is refused until it does.
  const other = run(d, "--mp4", join(d, "renders", "a.mp4"));
  assert.equal(other.status, 1);
  assert.match(other.stdout, /motion-pixels receipt is for .*p\.mp4, not the render under review .*a\.mp4/);
  motionReceipts(d, join(d, "renders", "a.mp4"));
  assert.equal(run(d, "--mp4", join(d, "renders", "a.mp4")).status, 0);
  const black = statSync(join(d, "review", "stills", "first.png")).size;
  assert.ok(big > black * 2, `newest (testsrc) still ${big} bytes vs black ${black}`);
  assert.equal(run(d, "--mp4", join(d, "renders", "nope.mp4")).status, 1);
});

const gate = (name, comp) => spawnSync(process.execPath, [join(here, name), comp], { encoding: "utf8" });
const CLEAN = `<style>.a{color:red}</style><p class="a">hi</p>`;

test("pass, then edit the composition: the pack FAILs with the receipts stale", { skip: !FFMPEG_OK && "ffmpeg absent" }, () => {
  const d = piece({ receipts: false });
  const html = readFileSync(join(d, "composition", "index.html"), "utf8");
  writeFileSync(join(d, "composition", "index.html"), html + CLEAN);
  assert.equal(gate("css-collision.mjs", join(d, "composition")).status, 0);
  assert.equal(gate("unfilled.mjs", join(d, "composition")).status, 0);
  motionReceipts(d);
  assert.equal(run(d).status, 0);
  writeFileSync(join(d, "composition", "index.html"), html + CLEAN + "<p>edited</p>");
  const r = run(d);
  assert.equal(r.status, 1);
  assert.match(r.stdout, /missing gate receipts.*stale: css-collision, stale: unfilled, stale: motion-floor$/m);
});

test("pass, then the gate FAILs: its receipt is gone and the pack FAILs it as missing", { skip: !FFMPEG_OK && "ffmpeg absent" }, () => {
  const d = piece({ receipts: false });
  const html = readFileSync(join(d, "composition", "index.html"), "utf8");
  writeFileSync(join(d, "composition", "index.html"), html + CLEAN);
  assert.equal(gate("css-collision.mjs", join(d, "composition")).status, 0);
  assert.equal(gate("unfilled.mjs", join(d, "composition")).status, 0);
  writeFileSync(join(d, "composition", "index.html"), html + CLEAN + "<p>{{todo}}</p>");
  assert.equal(gate("unfilled.mjs", join(d, "composition")).status, 1);
  assert.equal(existsSync(join(d, "receipts", "unfilled.json")), false);
  const r = run(d);
  assert.equal(r.status, 1);
  assert.match(r.stdout, /missing gate receipts.*\bunfilled\b/);
  assert.doesNotMatch(r.stdout, /stale: unfilled/);
});

test("pass mix, then regenerate one VO mp3 without re-mixing: the pack FAILs stale: mix", { skip: !FFMPEG_OK && "ffmpeg absent" }, () => {
  const d = piece({ receipts: false });
  writeFileSync(join(d, "treatment.md"), "**Audio mode.** VO over a bed.\n");
  for (const g of ["css-collision", "unfilled", "vo-check"]) writeReceipt(d, g, join(d, "composition"));
  mkdirSync(join(d, "composition", "audio"), { recursive: true });
  const tone = (f, hz, s) => spawnSync("ffmpeg", ["-loglevel", "error", "-y", "-f", "lavfi", "-i", `sine=f=${hz}:d=${s}`, f]);
  tone(join(d, "vo", "b1.mp3"), 440, 1);
  tone(join(d, "bed.wav"), 220, 4);
  writeFileSync(join(d, "mix.json"), JSON.stringify({ vo: [{ file: "vo/b1.mp3", offsetMs: 0 }], bed: "bed.wav", duration: 3 }));
  const m = spawnSync(process.execPath, [join(here, "mix.mjs"), "--plan", join(d, "mix.json"), "--out", join(d, "composition", "audio", "track.wav")], { encoding: "utf8" });
  assert.equal(m.status, 0, m.stdout + m.stderr);
  // vo-check's receipt is keyed to the composition dir above, so only mix can go stale here.
  assert.equal(run(d).status, 0, "all receipts valid before the VO changes");
  tone(join(d, "vo", "b1.mp3"), 660, 1);
  const r = run(d);
  assert.equal(r.status, 1);
  assert.match(r.stdout, /missing gate receipts.*stale: mix/);
});

test("the motion critic and pixel gate receipts are required on every piece", { skip: !FFMPEG_OK && "ffmpeg absent" }, () => {
  const d = piece();
  rmSync(join(d, "receipts", "motion-floor.json"));
  rmSync(join(d, "receipts", "motion-pixels.json"));
  const r = run(d);
  assert.equal(r.status, 1);
  assert.match(r.stdout, /missing gate receipts.*motion-floor, motion-pixels$/m);
});

// Stopping rule (2026-11-29): round 2 is a fix-check. --prior <dir> holds the last round's replies.
test("--prior writes review/prior-findings.md and puts the fix-check section in prompt.md", { skip: !FFMPEG_OK && "ffmpeg absent" }, () => {
  const d = piece();
  const prior = join(d, "_prior-drop", "review-round-1");
  mkdirSync(prior, { recursive: true });
  writeFileSync(join(prior, "reply-a.md"), "F7: fail — beat7-in\n1. beat7-in 32.8s — F7 — caption on a request block\n");
  writeFileSync(join(prior, "reply-b.md"), "NEW1: blocker — beat3-hold — ghost\n1. beat3-hold 14.9s — NEW — ghost label before the block\n");
  const r = run(d, "--prior", prior);
  assert.equal(r.status, 0, r.stdout + r.stderr);
  const pf = readFileSync(join(d, "review", "prior-findings.md"), "utf8");
  assert.match(pf, /^1\. beat7-in 32\.8s — F7 — caption on a request block$/m);
  assert.match(pf, /^2\. beat3-hold 14\.9s — NEW — ghost label before the block$/m);
  const p = readFileSync(join(d, "review", "prompt.md"), "utf8");
  assert.match(p, /FIX<n>: pass\|fail/);
  assert.match(p, /prior-findings\.md/);
});

test("--prior with no replies in the dir fails (a fix-check needs the findings it checks)", { skip: !FFMPEG_OK && "ffmpeg absent" }, () => {
  const d = piece();
  const empty = join(d, "_prior-drop", "review-round-1");
  mkdirSync(empty, { recursive: true });
  assert.equal(run(d, "--prior", empty).status, 1);
});

test("second-review.md defines blocker vs note for NEW findings", () => {
  const s = readFileSync(join(REF, "second-review.md"), "utf8");
  assert.match(s, /NEW<n>: blocker\|note/);
  assert.match(s, /note.*does not fail|never fails/i);
});
