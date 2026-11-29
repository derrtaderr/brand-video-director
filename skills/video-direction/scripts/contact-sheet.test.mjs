import test from "node:test";
import assert from "node:assert/strict";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { spawnSync } from "node:child_process";
import { mkdtempSync, mkdirSync, writeFileSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { missingStills, sheetLayout, orderStills, parsePlanTsv, chunkSheets } from "./contact-sheet-core.mjs";

const here = dirname(fileURLToPath(import.meta.url));
const CLI = join(here, "contact-sheet.mjs");
const FFMPEG_OK = spawnSync("ffmpeg", ["-version"]).status === 0 && spawnSync("ffprobe", ["-version"]).status === 0;

test("sheetLayout: 4x2 grid, ceil(n/8) sheets", () => {
  assert.deepEqual(sheetLayout(0), { sheets: 0, grid: [4, 2] });
  assert.deepEqual(sheetLayout(8), { sheets: 1, grid: [4, 2] });
  assert.deepEqual(sheetLayout(9), { sheets: 2, grid: [4, 2] });
  assert.deepEqual(sheetLayout(20, 4), { sheets: 5, grid: [4, 2] });
});

test("orderStills sorts t<seconds> numerically, not alphabetically", () => {
  assert.deepEqual(orderStills(["t12.5.png", "t3.png", "t100.png"]), ["t3.png", "t12.5.png", "t100.png"]);
});

test("orderStills uses the plan's seconds for named stills, else alphabetical", () => {
  const plan = parsePlanTsv("beat3-hold\t9.8\nfirst\t0\nbeat1-in\t0.6\n");
  assert.deepEqual(orderStills(["beat3-hold.png", "first.png", "beat1-in.png"], plan), ["first.png", "beat1-in.png", "beat3-hold.png"]);
  assert.deepEqual(orderStills(["b.png", "a.png"]), ["a.png", "b.png"]);
});

test("chunkSheets pads a short last sheet with blank (null) tiles", () => {
  const c = chunkSheets(["a", "b", "c", "d", "e", "f", "g", "h", "i", "j"]);
  assert.equal(c.length, 2);
  assert.deepEqual(c[1], ["i", "j", null, null, null, null, null, null]);
});

test("CLI without args is a usage error, exit 2", () => {
  assert.equal(spawnSync(process.execPath, [CLI], { encoding: "utf8" }).status, 2);
});

test("CLI on an empty dir fails with the gate line first", () => {
  const dir = mkdtempSync(join(tmpdir(), "cs-"));
  const r = spawnSync(process.execPath, [CLI, dir, "--out", join(dir, "o")], { encoding: "utf8" });
  assert.equal(r.status, 1);
  assert.match(r.stdout.split("\n")[0], /^CONTACT-SHEET .*: FAIL$/);
});

test("CLI writes 4x2 sheets of 480-wide tiles in time order", (t) => {
  if (!FFMPEG_OK) return t.skip("ffmpeg or ffprobe is not available on this machine");
  const dir = mkdtempSync(join(tmpdir(), "cs-"));
  const stills = join(dir, "stills");
  mkdirSync(stills);
  for (const s of [12.5, 3, 100, 1, 2, 4, 5, 6, 7, 8]) {
    const r = spawnSync("ffmpeg", ["-y", "-v", "error", "-f", "lavfi", "-i", "color=c=red:s=1920x1080", "-frames:v", "1", join(stills, `t${s}.png`)]);
    assert.equal(r.status, 0);
  }
  const out = join(dir, "sheets");
  const r = spawnSync(process.execPath, [CLI, stills, "--out", out], { encoding: "utf8" });
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.match(r.stdout.split("\n")[0], /^CONTACT-SHEET .*: PASS$/);
  assert.ok(existsSync(join(out, "sheet-1.jpg")) && existsSync(join(out, "sheet-2.jpg")));
  assert.match(r.stdout, /sheet-1\.jpg\tt1\.png t2\.png t3\.png t4\.png t5\.png t6\.png t7\.png t8\.png/);
  const p = spawnSync("ffprobe", ["-v", "error", "-show_entries", "stream=width,height", "-of", "csv=p=0", join(out, "sheet-1.jpg")], { encoding: "utf8" });
  assert.equal(p.stdout.trim(), `1920,540`);
});

test("missingStills lists every plan name without a file", () => {
  assert.deepEqual(missingStills(["first.png", "a.png"], parsePlanTsv("first\t0\na\t1\nlast\t9\nvideo-v3-mid\t5\n")), ["last", "video-v3-mid"]);
});

test("CLI --plan fails listing every missing planned still", (t) => {
  if (!FFMPEG_OK) return t.skip("ffmpeg or ffprobe is not available on this machine");
  const dir = mkdtempSync(join(tmpdir(), "cs-"));
  const stills = join(dir, "stills");
  mkdirSync(stills);
  spawnSync("ffmpeg", ["-y", "-v", "error", "-f", "lavfi", "-i", "color=c=red:s=640x360", "-frames:v", "1", join(stills, "first.png")]);
  const plan = join(dir, "plan.tsv");
  writeFileSync(plan, "first\t0\nlast\t9.9\nvideo-v3-mid\t5\n");
  const r = spawnSync(process.execPath, [CLI, stills, "--out", join(dir, "o"), "--plan", plan], { encoding: "utf8" });
  assert.equal(r.status, 1);
  assert.match(r.stdout.split("\n")[0], /: FAIL$/);
  assert.match(r.stdout, /last, video-v3-mid/);
});
