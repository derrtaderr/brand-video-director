import test from "node:test";
import assert from "node:assert/strict";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { spawnSync } from "node:child_process";
import { mkdtempSync, writeFileSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { planStills, splitComposition } from "./stills-plan.mjs";
import { SAMPLE_PIECE, sampleSkip } from "./fixtures/samples.mjs";

const here = dirname(fileURLToPath(import.meta.url));
const CLI = join(here, "stills-plan.mjs");

const clips = [
  { id: "beat-1", n: 1, start: 0, end: 4.5 },
  { id: "beat-2", n: 2, start: 4, end: 8 },
  { id: "beat-3", n: 3, start: 8, end: 11 },
];

test("three stills per beat inside the beat's solo window, plus one at the middle of each overlap", () => {
  assert.deepEqual(planStills(clips), [
    { name: "beat1-in", t: 0.6, beat: 1, kind: "in" },
    { name: "beat1-hold", t: 2.4, beat: 1, kind: "hold" },
    { name: "beat1-out", t: 3.6, beat: 1, kind: "out" },
    { name: "beat1-to-2-mid", t: 4.25, beat: 1, kind: "mid" },
    { name: "beat2-in", t: 5.025, beat: 2, kind: "in" },
    { name: "beat2-hold", t: 6.6, beat: 2, kind: "hold" },
    { name: "beat2-out", t: 7.65, beat: 2, kind: "out" },
    { name: "beat3-in", t: 8.45, beat: 3, kind: "in" },
    { name: "beat3-hold", t: 9.8, beat: 3, kind: "hold" },
    { name: "beat3-out", t: 10.7, beat: 3, kind: "out" },
  ]);
});

test("a hard cut gets no mid-transition still", () => {
  const cut = clips.map((c) => (c.n === 1 ? { ...c, end: 4 } : c));
  assert.equal(planStills(cut).filter((s) => s.kind === "mid").length, 0);
});

test("clips arrive in any order and are planned by start time", () => {
  assert.deepEqual(planStills([...clips].reverse()).map((s) => s.name), planStills(clips).map((s) => s.name));
});

test("CLI prints the plan from a composition, one still per line", () => {
  const dir = mkdtempSync(join(tmpdir(), "plan-"));
  const file = join(dir, "index.html");
  writeFileSync(file, `<section id="beat-1" class="clip" data-start="0" data-duration="4.5" data-transition="push-slide"></section><section id="beat-2" class="clip" data-start="4" data-duration="4"></section>`);
  const r = spawnSync(process.execPath, [CLI, file], { encoding: "utf8" });
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /^beat1-in\t0\.6$/m);
  assert.match(r.stdout, /^beat1-to-2-mid\t4\.25$/m);
});

test("CLI without a composition is a usage error, exit 2", () => {
  assert.equal(spawnSync(process.execPath, [CLI], { encoding: "utf8" }).status, 2);
});

const FIXTURE = `<div id="root" data-composition-id="main" data-start="0" data-duration="20" data-width="1920" data-height="1080">
<div class="wrap"><video id="v3" class="clip" src="a.mp4" data-start="4" data-duration="4"></video></div>
<div class="wrap"><video id="v7" class="clip" src="b.mp4" data-start="14" data-duration="4"></video></div>
${[1, 2, 3, 4, 5, 6, 7, 8].map((n) => `<section id="beat-${n}" class="clip" data-start="${(n - 1) * 2.5}" data-duration="2.5"></section>`).join("\n")}
</div>`;

test("host-root video clips are not beats; --full adds first, last and video stills", () => {
  const { beats, videos, duration } = splitComposition(FIXTURE);
  assert.equal(beats.length, 8);
  assert.deepEqual(videos.map((v) => v.id), ["v3", "v7"]);
  const names = planStills(beats, { full: true, duration, videos }).map((s) => s.name);
  assert.ok(!names.some((n) => /^v\d/.test(n) || n.includes("-to-v")), names.join());
  for (const n of ["first", "last", "video-v3-in", "video-v3-mid", "video-v3-out", "video-v7-mid", "beat7-hold"]) assert.ok(names.includes(n), n);
  const p = Object.fromEntries(planStills(beats, { full: true, duration, videos }).map((s) => [s.name, s.t]));
  assert.equal(p.first, 0);
  assert.equal(p.last, 19.9);
  assert.equal(p["video-v3-mid"], 6);
});

test("without --full the plan has video stills but no first/last", () => {
  const { beats, videos } = splitComposition(FIXTURE);
  const names = planStills(beats, { videos }).map((s) => s.name);
  assert.ok(!names.includes("first") && !names.includes("last"));
  assert.ok(names.includes("video-v3-mid") && names.includes("video-v7-out"));
});

test("CLI --full on the fixture", () => {
  const dir = mkdtempSync(join(tmpdir(), "plan-"));
  const file = join(dir, "index.html");
  writeFileSync(file, FIXTURE);
  const r = spawnSync(process.execPath, [CLI, file, "--full"], { encoding: "utf8" });
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /^video-v3-mid\t6$/m);
  assert.match(r.stdout, /^last\t19\.9$/m);
});

const SAMPLE = SAMPLE_PIECE && join(SAMPLE_PIECE, "composition", "index.html");
test("real sample composition: no video-as-beat entries, no stacked beat7 stills", { skip: sampleSkip(SAMPLE) }, () => {
  const r = spawnSync(process.execPath, [CLI, SAMPLE, "--full"], { encoding: "utf8" });
  assert.equal(r.status, 0, r.stderr);
  assert.doesNotMatch(r.stdout, /^v[37]-/m);
  assert.match(r.stdout, /^video-v3-mid\t/m);
  assert.match(r.stdout, /^last\t44\.4$/m);
  const t = Object.fromEntries(r.stdout.trim().split("\n").map((l) => l.split("\t")));
  assert.notEqual(t["beat7-in"], t["beat7-out"]);
});
