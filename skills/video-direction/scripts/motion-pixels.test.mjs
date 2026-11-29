import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, writeFileSync, existsSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { spawnSync } from "node:child_process";
import { parseFreezes, beatWindows, judgePixels } from "./motion-pixels-core.mjs";

const here = dirname(fileURLToPath(import.meta.url));
const CLI = join(here, "motion-pixels.mjs");
const FFMPEG_OK = spawnSync("ffmpeg", ["-version"]).status === 0 && spawnSync("ffprobe", ["-version"]).status === 0;

const FREEZE_TEXT = `[freezedetect @ 0x1] lavfi.freezedetect.freeze_start: 15.366667
[freezedetect @ 0x1] lavfi.freezedetect.freeze_duration: 0.566667
[freezedetect @ 0x1] lavfi.freezedetect.freeze_end: 15.933333
[freezedetect @ 0x1] lavfi.freezedetect.freeze_start: 16.233333
[freezedetect @ 0x1] lavfi.freezedetect.freeze_duration: 3.2
[freezedetect @ 0x1] lavfi.freezedetect.freeze_end: 19.433333
`;

test("parseFreezes reads start and end pairs", () => {
  assert.deepEqual(parseFreezes(FREEZE_TEXT, 30), [
    { start: 15.367, end: 15.933 },
    { start: 16.233, end: 19.433 },
  ]);
});

test("parseFreezes closes a freeze that runs to the end of the file", () => {
  const text = "lavfi.freezedetect.freeze_start: 8.1\n";
  assert.deepEqual(parseFreezes(text, 11), [{ start: 8.1, end: 11 }]);
});

test("parseFreezes returns an empty list when nothing froze", () => {
  assert.deepEqual(parseFreezes("frame= 300 fps=0.0\n", 10), []);
  assert.deepEqual(parseFreezes("", 10), []);
});

const CLIPS = [
  { id: "beat-1", n: 1, start: 0, end: 6.6 },
  { id: "beat-2", n: 2, start: 6, end: 12 },
  { id: "beat-3", n: 3, start: 12, end: 20 },
];

test("beatWindows ends each beat where the next one starts", () => {
  assert.deepEqual(beatWindows(CLIPS, 20), [
    { id: "beat-1", from: 0, to: 6 },
    { id: "beat-2", from: 6, to: 12 },
    { id: "beat-3", from: 12, to: 20 },
  ]);
});

test("beatWindows gives one whole-file window when there are no clips", () => {
  assert.deepEqual(beatWindows([], 10), [{ id: "film", from: 0, to: 10 }]);
});

const check = (result, name) => result.checks.find((c) => c.name === name);

test("judgePixels passes a film that keeps moving", () => {
  const r = judgePixels({ freezes: [{ start: 3, end: 3.6 }], duration: 20, clips: CLIPS, deadZone: 0.08 });
  assert.equal(r.pass, true);
  assert.equal(check(r, "frozen share").pass, true);
});

test("judgePixels fails when the frozen share is over the cap, and names the worst beat", () => {
  const r = judgePixels({ freezes: [{ start: 15.4, end: 17.2 }, { start: 17.5, end: 19.4 }], duration: 20, clips: CLIPS, deadZone: 0.08 });
  assert.equal(r.pass, false);
  const c = check(r, "frozen share");
  assert.equal(c.pass, false);
  assert.match(c.evidence, /18\.5% frozen against a 8% cap/);
  assert.match(c.evidence, /beat-3/);
});

test("judgePixels fails one freeze longer than the limit and says where", () => {
  const r = judgePixels({ freezes: [{ start: 2, end: 5 }], duration: 60, clips: CLIPS, deadZone: 0.08, maxFreeze: 2 });
  const c = check(r, "longest freeze");
  assert.equal(c.pass, false);
  assert.match(c.evidence, /3\.00s from 2\.00s in beat-1/);
});

test("judgePixels fails a beat that never moves", () => {
  const r = judgePixels({ freezes: [{ start: 6, end: 12 }], duration: 120, clips: CLIPS, deadZone: 0.08, maxFreeze: 10 });
  const c = check(r, "every beat moves");
  assert.equal(c.pass, false);
  assert.match(c.evidence, /beat-2/);
});

test("judgePixels leaves an allowed beat out of every check", () => {
  const r = judgePixels({ freezes: [{ start: 6, end: 12 }], duration: 20, clips: CLIPS, deadZone: 0.08, allow: ["beat-2"] });
  assert.equal(r.pass, true, JSON.stringify(r.checks));
  assert.match(check(r, "frozen share").evidence, /allowed: beat-2/);
});

test("judgePixels skips the cap and the freeze limit when the floor has no cap", () => {
  const r = judgePixels({ freezes: [{ start: 1, end: 7 }], duration: 10, clips: [], deadZone: null });
  assert.equal(r.pass, true);
  assert.match(check(r, "frozen share").evidence, /no cap for this floor/);
});

test("judgePixels fails a render that is frozen end to end, whatever the floor", () => {
  const r = judgePixels({ freezes: [{ start: 0, end: 10 }], duration: 10, clips: [], deadZone: null });
  assert.equal(r.pass, false);
  assert.equal(check(r, "the film moves").pass, false);
});

function makePiece(archetype, clipsHtml) {
  const root = mkdtempSync(join(tmpdir(), "motion-pixels-"));
  const piece = join(root, "video-work", "sample");
  mkdirSync(join(piece, "composition"), { recursive: true });
  mkdirSync(join(piece, "renders"), { recursive: true });
  writeFileSync(join(piece, "style.md"), `# Style\n\n**Style from the roster:** ${archetype}. Kind: narrative.\n`);
  writeFileSync(join(piece, "composition", "index.html"), `<html><body>${clipsHtml}</body></html>`);
  return piece;
}

function render(file, lavfi) {
  const r = spawnSync("ffmpeg", ["-v", "error", "-f", "lavfi", "-i", lavfi, "-pix_fmt", "yuv420p", "-y", file]);
  assert.equal(r.status, 0, r.stderr?.toString());
}

const TWO_BEATS = `<section id="beat-1" class="clip" data-start="0" data-duration="3"></section><section id="beat-2" class="clip" data-start="3" data-duration="3"></section>`;

test("CLI: a moving film passes and writes motion-pixels.json beside the MP4", (t) => {
  if (!FFMPEG_OK) return t.skip("ffmpeg or ffprobe is not available on this machine");
  const piece = makePiece("Launch Film", TWO_BEATS);
  const mp4 = join(piece, "renders", "film.mp4");
  render(mp4, "testsrc=s=160x160:r=30:d=6");
  const r = spawnSync(process.execPath, [CLI, mp4, "--piece", piece], { encoding: "utf8" });
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.match(r.stdout, /MOTION PIXELS Launch Film: PASS/);
  const record = JSON.parse(readFileSync(join(piece, "renders", "motion-pixels.json"), "utf8"));
  assert.equal(record.pass, true);
  assert.equal(record.archetype, "Launch Film");
});

test("CLI: a film that never changes fails", (t) => {
  if (!FFMPEG_OK) return t.skip("ffmpeg or ffprobe is not available on this machine");
  const piece = makePiece("Launch Film", TWO_BEATS);
  const mp4 = join(piece, "renders", "film.mp4");
  render(mp4, "color=c=gray:s=160x160:r=30:d=6");
  const r = spawnSync(process.execPath, [CLI, mp4, "--piece", piece], { encoding: "utf8" });
  assert.equal(r.status, 1, r.stdout + r.stderr);
  assert.match(r.stdout, /MOTION PIXELS Launch Film: FAIL/);
  assert.match(r.stdout, /\[FAIL\] the film moves/);
  assert.ok(existsSync(join(piece, "renders", "motion-pixels.json")));
});

test("CLI: a missing MP4 is a usage error, exit 2", () => {
  const piece = makePiece("Launch Film", TWO_BEATS);
  const r = spawnSync(process.execPath, [CLI, join(piece, "renders", "nope.mp4"), "--piece", piece], { encoding: "utf8" });
  assert.equal(r.status, 2, r.stdout + r.stderr);
  assert.match(r.stderr, /usage: motion-pixels\.mjs/);
});

test("CLI: an archetype with no floor is a fail that names the fix", (t) => {
  if (!FFMPEG_OK) return t.skip("ffmpeg or ffprobe is not available on this machine");
  const piece = makePiece("Mystery Style", TWO_BEATS);
  const mp4 = join(piece, "renders", "film.mp4");
  render(mp4, "testsrc=s=160x160:r=30:d=2");
  const r = spawnSync(process.execPath, [CLI, mp4, "--piece", piece], { encoding: "utf8" });
  assert.equal(r.status, 1, r.stdout + r.stderr);
  assert.match(r.stdout, /has no motion floor/);
});

test("CLI: a PASS writes receipts/motion-pixels.json hashing the mp4; a FAIL deletes it", (t) => {
  if (!FFMPEG_OK) return t.skip("ffmpeg or ffprobe is not available on this machine");
  const piece = makePiece("Launch Film", TWO_BEATS);
  const mp4 = join(piece, "renders", "film.mp4");
  render(mp4, "testsrc=s=160x160:r=30:d=6");
  assert.equal(spawnSync(process.execPath, [CLI, mp4, "--piece", piece], { encoding: "utf8" }).status, 0);
  const f = join(piece, "receipts", "motion-pixels.json");
  const rc = JSON.parse(readFileSync(f, "utf8"));
  assert.equal(rc.result, "PASS");
  assert.deepEqual(rc.files, ["film.mp4"]);
  render(mp4, "color=c=gray:s=160x160:r=30:d=6");
  assert.equal(spawnSync(process.execPath, [CLI, mp4, "--piece", piece], { encoding: "utf8" }).status, 1);
  assert.equal(existsSync(f), false);
});
