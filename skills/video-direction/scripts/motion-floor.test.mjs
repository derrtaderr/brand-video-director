import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, existsSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { spawnSync } from "node:child_process";

const here = dirname(fileURLToPath(import.meta.url));
const CLI = join(here, "motion-floor.mjs");
const FAKE = join(here, "fixtures", "fake-animation-map.mjs");

function makePiece() {
  const dir = mkdtempSync(join(tmpdir(), "piece-"));
  mkdirSync(join(dir, "composition"), { recursive: true });
  writeFileSync(join(dir, "style.md"), "# Style\n\n**Style from the roster:** Launch Film.\n**Signature moves (2–3 chosen):**\n1. multi-phase-camera\n");
  writeFileSync(join(dir, "boards.md"), `# Boards
| # | Start | Role | Content | Camera | Entrance | State change | Transition out |
|---|---|---|---|---|---|---|---|
| 1 | 0.0s | setup | open | zoom-out-workspace-reveal | press-release-spring | none | push-slide |
| 2 | 4.0s | turn | [ui] picker | multi-phase-camera | kinetic-beat-slam | cursor-ui-demo | cut |
| 3 | 8.0s | resolve | wordmark | hold | logo-assemble-lockup | none | cut |
`);
  writeFileSync(join(dir, "composition", "index.html"), `<div id="root">
<section id="beat-1" class="clip" data-start="0" data-duration="4.5" data-transition="push-slide"><div id="cam-beat-1" class="camera"><h1 id="h1" data-rule="press-release-spring">x</h1><span id="beat-1-out" data-rule="push-slide"></span></div></section>
<section id="beat-2" class="clip" data-start="4" data-duration="4"><div id="cam-beat-2" class="camera"><div id="picker" data-rule="cursor-ui-demo"></div><div id="slam" data-rule="kinetic-beat-slam"></div></div></section>
<section id="beat-3" class="clip" data-start="8" data-duration="3"><div id="cam-beat-3" class="camera"><div id="mark" data-rule="logo-assemble-lockup"></div></div></section>
</div>`);
  return dir;
}

function run(piece, env = {}) {
  return spawnSync(process.execPath, [CLI, "--piece", piece, "--animation-map", FAKE], { encoding: "utf8", env: { ...process.env, ...env } });
}

function makeAnnouncementCardPiece() {
  const dir = mkdtempSync(join(tmpdir(), "piece-"));
  mkdirSync(join(dir, "composition"), { recursive: true });
  writeFileSync(join(dir, "style.md"), "# Style\n\n**Style from the roster:** Announcement Card.\n");
  writeFileSync(join(dir, "boards.md"), `# Boards
| # | Start | Role | Content | Camera | Entrance | State change | Transition out |
|---|---|---|---|---|---|---|---|
| 1 | 0.0s | card | held card | hold | press-release-spring | none | cut |
`);
  writeFileSync(join(dir, "composition", "index.html"), `<div id="root">
<section id="beat-1" class="clip" data-start="0" data-duration="11"><div id="cam-beat-1" class="camera"><h1 id="h1" data-rule="press-release-spring">x</h1><div id="mark" data-rule="logo-assemble-lockup"></div></div></section>
</div>`);
  return dir;
}

test("passes on a good piece and writes motion-floor.json", () => {
  const piece = makePiece();
  const r = run(piece);
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.match(r.stdout, /MOTION FLOOR Launch Film: PASS/);
  const out = JSON.parse(readFileSync(join(piece, "composition", ".hyperframes", "anim-map", "motion-floor.json"), "utf8"));
  assert.equal(out.pass, true);
  assert.equal(out.archetype, "Launch Film");
});

test("an empty map is not measured, exit 2", () => {
  const r = run(makePiece(), { FAKE_MAP_MODE: "empty" });
  assert.equal(r.status, 2);
  assert.match(r.stdout, /FAIL\] measured: not measured/);
});

test("a crashing map script is not measured with the fix named, exit 2", () => {
  const piece = makePiece();
  const r = run(piece, { FAKE_MAP_MODE: "crash" });
  assert.equal(r.status, 2);
  assert.match(r.stdout, /not measured/);
  assert.match(r.stdout, /npx hyperframes skills update/);
  assert.ok(existsSync(join(piece, "composition", ".hyperframes", "anim-map", "motion-floor.json")));
});

test("an explicit --animation-map that does not exist is not measured naming that path, exit 2", () => {
  const r = spawnSync(process.execPath, [CLI, "--piece", makePiece(), "--animation-map", "/nonexistent/animation-map.mjs"], { encoding: "utf8" });
  assert.equal(r.status, 2);
  assert.match(r.stdout, /not measured/);
  assert.match(r.stdout, /\/nonexistent\/animation-map\.mjs/);
});

test("no --animation-map and no HF_ANIMATION_MAP with nothing installed is not measured, exit 2", () => {
  const emptyHome = mkdtempSync(join(tmpdir(), "home-"));
  const r = spawnSync(process.execPath, [CLI, "--piece", makePiece()], {
    encoding: "utf8",
    env: { ...process.env, HOME: emptyHome, HF_ANIMATION_MAP: "" },
  });
  assert.equal(r.status, 2);
  assert.match(r.stdout, /not measured: no animation-map script found/);
});

test("a --brand path that does not exist is FAIL inputs, exit 1", () => {
  const r = spawnSync(process.execPath, [CLI, "--piece", makePiece(), "--animation-map", FAKE, "--brand", "/nope/motion-brand.md"], { encoding: "utf8" });
  assert.equal(r.status, 1);
  assert.match(r.stdout, /\[FAIL\] inputs/);
  assert.match(r.stdout, /--brand \/nope\/motion-brand\.md does not exist/);
});

test("a --ledger path that does not exist is FAIL inputs, exit 1", () => {
  const r = spawnSync(process.execPath, [CLI, "--piece", makePiece(), "--animation-map", FAKE, "--ledger", "/nope/style-ledger.md"], { encoding: "utf8" });
  assert.equal(r.status, 1);
  assert.match(r.stdout, /\[FAIL\] inputs/);
  assert.match(r.stdout, /--ledger \/nope\/style-ledger\.md does not exist/);
});

test("a map script that needs bootstrap consent names the env var to re-run with", () => {
  const r = run(makePiece(), { FAKE_MAP_MODE: "needs-bootstrap" });
  assert.equal(r.status, 2);
  assert.match(r.stdout, /not measured/);
  assert.match(r.stdout, /re-run with HYPERFRAMES_SKILL_BOOTSTRAP_DEPS=1 to allow that/);
});

test("a missing composition/index.html is FAIL inputs before the map is ever spawned", () => {
  const piece = makePiece();
  rmSync(join(piece, "composition", "index.html"));
  // Point --animation-map at a script that would exit nonzero if it were ever run, so a
  // pass here only happens because the guard fired before the spawn, not by accident.
  const r = spawnSync(process.execPath, [CLI, "--piece", piece, "--animation-map", join(here, "fixtures", "fake-animation-map.mjs")], { encoding: "utf8", env: { ...process.env, FAKE_MAP_MODE: "crash" } });
  assert.equal(r.status, 1);
  assert.match(r.stdout, /\[FAIL\] inputs: missing composition\/index\.html/);
  assert.doesNotMatch(r.stdout, /not measured/);
});

test("choreography lint failures stop before measuring", () => {
  const piece = makePiece();
  writeFileSync(join(piece, "boards.md"), "# Boards\n\n| Start | Role | Content |\n|---|---|---|\n| 0.0s | setup | x |\n");
  const r = run(piece);
  assert.equal(r.status, 1);
  assert.match(r.stdout, /no choreography table/);
});

test("a piece with no style.md is FAIL inputs, exit 1, and still writes motion-floor.json", () => {
  const dir = mkdtempSync(join(tmpdir(), "piece-"));
  mkdirSync(join(dir, "composition"), { recursive: true });
  const r = run(dir);
  assert.equal(r.status, 1);
  assert.match(r.stdout, /\[FAIL\] inputs: missing style\.md/);
  assert.ok(existsSync(join(dir, "composition", ".hyperframes", "anim-map", "motion-floor.json")));
});

test("signature moves are scoped to the Signature moves section, not any numbered list", () => {
  const piece = makePiece();
  writeFileSync(join(piece, "style.md"), "# Style\n\n**Style from the roster:** Launch Film.\n**Signature moves (2–3 chosen):**\n1. multi-phase-camera\n**Variant axes chosen:**\n1. layout-centered\n2. accent-price\n");
  const r = run(piece);
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.match(r.stdout, /MOTION FLOOR Launch Film: PASS/);
  assert.doesNotMatch(r.stdout, /layout-centered/);
});

test("floor-driven lint options let a one-drift, no-transition archetype pass with hold and cut", () => {
  const piece = makeAnnouncementCardPiece();
  const r = run(piece);
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.match(r.stdout, /MOTION FLOOR Announcement Card: PASS/);
  assert.doesNotMatch(r.stdout, /hold in every camera cell/);
});

test("usage error without --piece exits 2", () => {
  const r = spawnSync(process.execPath, [CLI], { encoding: "utf8" });
  assert.equal(r.status, 2);
});

test("a line pulled before it can be read FAILS read time, naming the element", () => {
  const piece = makePiece();
  const html = readFileSync(join(piece, "composition", "index.html"), "utf8").replace('data-rule="press-release-spring">x</h1>', 'data-rule="press-release-spring">one two three four five six seven eight nine ten eleven twelve</h1>');
  writeFileSync(join(piece, "composition", "index.html"), html);
  const r = run(piece);
  assert.equal(r.status, 1, r.stdout + r.stderr);
  assert.match(r.stdout, /\[FAIL\] read time: #h1 "one two three .* twelve" settled 3\.00s, needs 3\.60s \(12 words\)/);
});

test("the same line stamped data-texture is exempt", () => {
  const piece = makePiece();
  const html = readFileSync(join(piece, "composition", "index.html"), "utf8").replace('data-rule="press-release-spring">x</h1>', 'data-rule="press-release-spring" data-texture>one two three four five six seven eight nine ten eleven twelve</h1>');
  writeFileSync(join(piece, "composition", "index.html"), html);
  const r = run(piece);
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.match(r.stdout, /\[ok\] read time: .*1 texture exempt/);
});

test("the piece's own frame size is handed to the animation map", () => {
  const piece = makePiece();
  const index = join(piece, "composition", "index.html");
  writeFileSync(index, readFileSync(index, "utf8").replace('<div id="root">', '<div id="root" data-composition-id="main" data-width="1080" data-height="1350">'));
  run(piece);
  const received = JSON.parse(readFileSync(join(piece, "composition", ".hyperframes", "anim-map", "received-args.json"), "utf8"));
  assert.equal(received[received.indexOf("--width") + 1], "1080");
  assert.equal(received[received.indexOf("--height") + 1], "1350");
});

test("a composition with no declared size passes no size, leaving the map's default", () => {
  const piece = makePiece();
  run(piece);
  const received = JSON.parse(readFileSync(join(piece, "composition", ".hyperframes", "anim-map", "received-args.json"), "utf8"));
  assert.equal(received.includes("--width"), false);
});

test("a PASS writes receipts/motion-floor.json hashing index.html; a later FAIL deletes it", () => {
  const piece = makePiece();
  assert.equal(run(piece).status, 0);
  const f = join(piece, "receipts", "motion-floor.json");
  const rc = JSON.parse(readFileSync(f, "utf8"));
  assert.equal(rc.result, "PASS");
  assert.deepEqual(rc.files, ["index.html"]);
  assert.match(rc.sha256, /^[0-9a-f]{64}$/);
  const r = run(piece, { FAKE_MAP_MODE: "crash" });
  assert.notEqual(r.status, 0);
  assert.equal(existsSync(f), false, "a not-measured run voids the earlier PASS");
});
