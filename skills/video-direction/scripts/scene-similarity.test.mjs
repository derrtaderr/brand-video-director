import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, writeFileSync, existsSync, readFileSync } from "node:fs";
import { tmpdir, platform } from "node:os";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { spawnSync } from "node:child_process";
import { parseArgs, similarity, distance, judge, DEFAULT_THRESHOLD } from "./scene-similarity-core.mjs";

const here = dirname(fileURLToPath(import.meta.url));
const CLI = join(here, "scene-similarity.mjs");
const run = (args) => spawnSync(process.execPath, [CLI, ...args], { encoding: "utf8" });
const FFMPEG_OK = spawnSync("ffmpeg", ["-version"]).status === 0;
const VISION_OK = platform() === "darwin" && spawnSync("swiftc", ["--version"]).status === 0 && FFMPEG_OK;

test("parseArgs: stills folders, repeated --against, threshold, first piece", () => {
  assert.deepEqual(parseArgs(["s", "--against", "a", "--against", "b"]), { stills: ["s"], against: ["a", "b"], threshold: DEFAULT_THRESHOLD, piece: undefined, firstPiece: false });
  assert.equal(parseArgs(["s", "t", "--against", "a", "--threshold", "0.3"]).threshold, 0.3);
  assert.deepEqual(parseArgs(["s", "t", "--against", "a"]).stills, ["s", "t"]);
  assert.equal(parseArgs(["s", "--first-piece"]).firstPiece, true);
  assert.throws(() => parseArgs([]), /stills folder/);
  assert.throws(() => parseArgs(["s"]), /--against/);
  assert.throws(() => parseArgs(["s", "--against"]), /needs a value/);
  assert.throws(() => parseArgs(["s", "--against", "a", "--threshold", "2"]), /between 0 and 1/);
  assert.throws(() => parseArgs(["s", "--against", "a", "--first-piece"]), /--first-piece/);
});

test("similarity is 1 minus the nearer distance, to the still or its inverse", () => {
  assert.equal(distance([0, 3], [4, 0]), 5);
  assert.equal(similarity([1, 0], [1, 0]), 1);
  assert.ok(Math.abs(similarity([0, 0], [0.9, 0], [0.2, 0]) - 0.8) < 1e-9, "the inverse was nearer");
});

test("judge fails on any pair at or over the threshold, and reports the max pair and spread", () => {
  const pairs = [{ a: "x", b: "p", score: 0.05 }, { a: "y", b: "q", score: 0.3 }, { a: "x", b: "q", score: 0.1 }];
  const j = judge(pairs, 0.21);
  assert.equal(j.pass, false);
  assert.deepEqual(j.max, { a: "y", b: "q", score: 0.3 });
  assert.equal(j.over.length, 1);
  assert.equal(j.count, 3);
  assert.equal(judge(pairs, 0.31).pass, true);
});

// Synthetic stills: one layout of boxes and bars, and one of rings and dots, each drawn in a
// light and a dark palette.
const C = "lt(hypot(X-320,Y-180),110)*gt(hypot(X-320,Y-180),95)+lt(hypot(X-200,Y-120),30)+lt(hypot(X-460,Y-250),24)+lt(hypot(X-430,Y-90),18)";
function boxes(bg, fg, out) {
  const b = [[80, 200, 70, 70], [160, 200, 70, 70], [240, 200, 70, 70], [120, 120, 70, 70], [200, 120, 70, 70], [330, 250, 260, 14], [420, 150, 160, 90]];
  const vf = b.map(([x, y, w, h]) => `drawbox=x=${x}:y=${y}:w=${w}:h=${h}:c=${fg}:t=fill`).join(",");
  spawnSync("ffmpeg", ["-v", "error", "-y", "-f", "lavfi", "-i", `color=c=${bg}:s=640x360`, "-vf", vf, "-frames:v", "1", out]);
}
function rings(bg, [r, g, b], out) {
  spawnSync("ffmpeg", ["-v", "error", "-y", "-f", "lavfi", "-i", `color=c=${bg}:s=640x360`, "-vf", `format=rgb24,geq=r='if(${C},${r},r(X,Y))':g='if(${C},${g},g(X,Y))':b='if(${C},${b},b(X,Y))'`, "-frames:v", "1", out]);
}
function stillsDirs() {
  const d = mkdtempSync(join(tmpdir(), "scene-sim-"));
  for (const n of ["boxes-light", "boxes-dark", "rings-dark"]) mkdirSync(join(d, n));
  boxes("white", "0xcc3322", join(d, "boxes-light", "a.png"));
  boxes("0x15151a", "0x7a5cc4", join(d, "boxes-dark", "a.png"));
  rings("0x15151a", [220, 120, 90], join(d, "rings-dark", "a.png"));
  return d;
}

test("the same shapes in a light and a dark palette FAIL", { timeout: 300000, skip: !VISION_OK && "needs macOS, swiftc and ffmpeg (Apple Vision)" }, () => {
  const d = stillsDirs();
  const r = run([join(d, "boxes-light"), "--against", join(d, "boxes-dark"), "--piece", join(d, "piece")]);
  assert.equal(r.status, 1, r.stdout + r.stderr);
  assert.equal(r.stdout.split("\n")[0], "SCENE-SIMILARITY: FAIL");
  assert.match(r.stdout, /max 0\.\d{3}: .*boxes-light.*a\.png ~ .*boxes-dark.*a\.png/);
  assert.ok(!existsSync(join(d, "piece", "receipts", "scene-similarity.json")));
});

test("different shapes PASS, with the max pair printed and a receipt written", { timeout: 300000, skip: !VISION_OK && "needs macOS, swiftc and ffmpeg (Apple Vision)" }, () => {
  const d = stillsDirs();
  const r = run([join(d, "boxes-light"), "--against", join(d, "rings-dark"), "--piece", join(d, "piece")]);
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.equal(r.stdout.split("\n")[0], "SCENE-SIMILARITY: PASS");
  assert.match(r.stdout, /max -?0\.\d{3}: /);
  const receipt = JSON.parse(readFileSync(join(d, "piece", "receipts", "scene-similarity.json"), "utf8"));
  assert.equal(receipt.result, "PASS");
  assert.deepEqual(receipt.files.slice(0, 1), ["a.png"]);
});

test("CLI: usage errors exit 2; an empty stills folder is not measured", { skip: !FFMPEG_OK && "ffmpeg absent" }, () => {
  const u = run([]);
  assert.equal(u.status, 2);
  assert.equal(u.stdout.split("\n")[0], "SCENE-SIMILARITY usage: FAIL");
  const d = mkdtempSync(join(tmpdir(), "scene-sim-"));
  mkdirSync(join(d, "empty"));
  mkdirSync(join(d, "other"));
  writeFileSync(join(d, "other", "x.txt"), "");
  assert.equal(run([join(d, "missing"), "--against", join(d, "other")]).status, 2);
  const n = run([join(d, "empty"), "--against", join(d, "other"), "--piece", join(d, "p")]);
  assert.equal(n.status, 2, n.stdout);
  assert.equal(n.stdout.split("\n")[0], "SCENE-SIMILARITY: not measured");
});

test("CLI --first-piece passes with a receipt when there is nothing earlier to compare", { skip: !FFMPEG_OK && "ffmpeg absent" }, () => {
  const d = stillsDirs();
  const r = run([join(d, "boxes-light"), "--first-piece", "--piece", join(d, "piece")]);
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.match(r.stdout, /^SCENE-SIMILARITY: PASS\n {2}first piece/);
  assert.equal(JSON.parse(readFileSync(join(d, "piece", "receipts", "scene-similarity.json"), "utf8")).firstPiece, true);
});
