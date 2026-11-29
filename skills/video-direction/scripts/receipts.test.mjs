import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, existsSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { inferPiece, writeReceipt, recordPass, requiredReceipts, missingReceipts, pieceFromArgs, removeReceipt, gatedFiles, hashFiles } from "./receipts.mjs";

function piece({ boards = "", treatment = "", vo = true } = {}) {
  const d = mkdtempSync(join(tmpdir(), "rc-"));
  mkdirSync(join(d, "composition", "audio"), { recursive: true });
  mkdirSync(join(d, "vo"));
  if (boards) writeFileSync(join(d, "boards.md"), boards);
  if (treatment) writeFileSync(join(d, "treatment.md"), treatment);
  if (vo) writeFileSync(join(d, "vo", "lines.json"), '{"lines":[]}');
  return d;
}

test("inferPiece walks up to the folder that holds composition/", () => {
  const d = piece();
  assert.equal(inferPiece(join(d, "composition")), d);
  assert.equal(inferPiece(join(d, "vo")), d);
  assert.equal(inferPiece(join(d, "composition", "audio", "track.wav")), d);
  assert.equal(inferPiece(join(d, "3d")), d);
  assert.equal(inferPiece(mkdtempSync(join(tmpdir(), "none-"))), null);
});

test("pieceFromArgs prefers --piece over the inferred folder", () => {
  const d = piece();
  assert.equal(pieceFromArgs(["x", "--piece", "/elsewhere"], join(d, "composition")), "/elsewhere");
  assert.equal(pieceFromArgs(["x"], join(d, "composition")), d);
});

test("writeReceipt writes <piece>/receipts/<gate>.json, outside review/", () => {
  const d = piece();
  const p = writeReceipt(d, "css-collision", join(d, "composition"));
  assert.equal(p, join(d, "receipts", "css-collision.json"));
  const r = JSON.parse(readFileSync(p, "utf8"));
  assert.equal(r.gate, "css-collision");
  assert.equal(r.result, "PASS");
  assert.equal(r.target, join(d, "composition"));
  assert.ok(!Number.isNaN(Date.parse(r.at)));
});

test("writeReceipt with no piece writes nothing", () => {
  assert.equal(writeReceipt(null, "unfilled", "/x"), null);
});

test("required: source gates always; kit and scene-similarity when a board row says 3D; vo-check and mix when audio mode is VO", () => {
  assert.deepEqual(requiredReceipts(piece()), ["css-collision", "unfilled", "motion-floor", "motion-pixels"]);
  const boards = "| # | t | role | content |\n|---|---|---|---|\n| 3 | 9.2s | mechanism | 3D clip under four labels |\n";
  const treatment = "# T\n\n**Audio mode.** VO over a bed.\n\n**Arc.** ...\n";
  assert.deepEqual(requiredReceipts(piece({ boards, treatment })), ["css-collision", "unfilled", "kit", "scene-similarity", "vo-check", "mix", "motion-floor", "motion-pixels"]);
});

test("a bed with captions, or 'no VO', needs no VO receipts; 3D in prose outside the table needs no kit", () => {
  const t1 = "**Audio mode.** Bed with captions, no voice.\n";
  const t2 = "**Audio mode.** Silent, no VO.\n";
  const b = "No 3D in this one.\n| 1 | 0s | setup | a card |\n";
  assert.deepEqual(requiredReceipts(piece({ treatment: t1, boards: b })), ["css-collision", "unfilled", "motion-floor", "motion-pixels"]);
  assert.deepEqual(requiredReceipts(piece({ treatment: t2 })), ["css-collision", "unfilled", "motion-floor", "motion-pixels"]);
});

test("missingReceipts lists every missing one, and none once all are present", () => {
  const d = piece({ boards: "| 3 | 9s | mechanism | 3D clip |\n", treatment: "**Audio mode.** VO.\n" });
  assert.deepEqual(missingReceipts(d), ["css-collision", "unfilled", "kit", "scene-similarity", "vo-check", "mix", "motion-floor", "motion-pixels"]);
  for (const g of ["css-collision", "unfilled", "kit", "scene-similarity", "vo-check", "mix", "motion-floor", "motion-pixels"]) writeReceipt(d, g, d);
  assert.deepEqual(missingReceipts(d), []);
});

test("a receipt that is not a PASS does not count", () => {
  const d = piece();
  mkdirSync(join(d, "receipts"));
  writeFileSync(join(d, "receipts", "unfilled.json"), JSON.stringify({ gate: "unfilled", result: "FAIL" }));
  for (const g of ["css-collision", "motion-floor", "motion-pixels"]) writeReceipt(d, g, d);
  assert.deepEqual(missingReceipts(d), ["unfilled"]);
  assert.ok(existsSync(join(d, "receipts", "css-collision.json")));
});

test("a VO treatment with a drop-in track (no vo/lines.json) needs no vo-check or mix receipt", () => {
  assert.deepEqual(requiredReceipts(piece({ treatment: "**Audio mode.** VO over a bed.\n", vo: false })), ["css-collision", "unfilled", "motion-floor", "motion-pixels"]);
});

test("a receipt carries the sha256 of the gated file; an edit after the PASS makes it stale", () => {
  const d = piece();
  writeFileSync(join(d, "composition", "index.html"), "<p>one</p>");
  writeReceipt(d, "css-collision", join(d, "composition"));
  writeReceipt(d, "unfilled", join(d, "composition"));
  writeReceipt(d, "motion-floor", join(d, "composition", "index.html"));
  writeReceipt(d, "motion-pixels", d);
  const r = JSON.parse(readFileSync(join(d, "receipts", "css-collision.json"), "utf8"));
  assert.match(r.sha256, /^[0-9a-f]{64}$/);
  assert.deepEqual(r.files, ["index.html"]);
  assert.deepEqual(missingReceipts(d), []);
  writeFileSync(join(d, "composition", "index.html"), "<p>two</p>");
  assert.deepEqual(missingReceipts(d), ["stale: css-collision", "stale: unfilled", "stale: motion-floor"]);
});

test("gatedFiles: vo-check hashes every mp3, kit every shot mp4, mix the track", () => {
  const d = piece();
  writeFileSync(join(d, "vo", "b.mp3"), "b"); writeFileSync(join(d, "vo", "a.mp3"), "a"); writeFileSync(join(d, "vo", "lines.json"), "{}");
  assert.deepEqual(gatedFiles("vo-check", join(d, "vo")).map((f) => f.slice(-5)), ["a.mp3", "b.mp3"]);
  mkdirSync(join(d, "3d")); writeFileSync(join(d, "3d", "mechanism.mp4"), "m"); writeFileSync(join(d, "3d", "x.blend"), "x");
  assert.deepEqual(gatedFiles("kit", join(d, "3d")).map((f) => f.slice(-13)), ["mechanism.mp4"]);
  const t = join(d, "composition", "audio", "track.wav");
  assert.deepEqual(gatedFiles("mix", t), [t]);
  const before = hashFiles(gatedFiles("vo-check", join(d, "vo")));
  writeFileSync(join(d, "vo", "c.mp3"), "c");
  assert.notEqual(hashFiles(gatedFiles("vo-check", join(d, "vo"))), before, "a new line voids the hash");
});

test("removeReceipt deletes an earlier PASS", () => {
  const d = piece();
  writeReceipt(d, "unfilled", join(d, "composition"));
  assert.equal(removeReceipt(d, "unfilled"), true);
  assert.equal(existsSync(join(d, "receipts", "unfilled.json")), false);
  assert.equal(removeReceipt(d, "unfilled"), false);
  assert.equal(removeReceipt(null, "unfilled"), false);
});

test("recordPass with no piece says so instead of passing silently; with a piece it names the receipt", () => {
  const lines = [];
  assert.equal(recordPass(null, "vo-check", "/x", [], (l) => lines.push(l)), null);
  assert.deepEqual(lines, ["no receipt: piece not found, pass --piece"]);
  const d = piece();
  const f = recordPass(d, "unfilled", join(d, "composition"), [], (l) => lines.push(l));
  assert.equal(f, join(d, "receipts", "unfilled.json"));
  assert.equal(lines[1], `receipt ${f}`);
});

test("VO receipts follow the VO files: any vo/*.mp3 requires vo-check and mix, whatever the treatment says", () => {
  const d = piece({ treatment: "**Audio.** Music bed.\n" });
  writeFileSync(join(d, "vo", "b1.mp3"), "x");
  assert.deepEqual(requiredReceipts(d), ["css-collision", "unfilled", "vo-check", "mix", "motion-floor", "motion-pixels"]);
  const bare = piece({ vo: false });
  writeFileSync(join(bare, "vo", "b1.mp3"), "x");
  assert.ok(requiredReceipts(bare).includes("vo-check"), "no treatment, no lines.json, still VO");
});

test("the treatment's audio mode is read loosely: 'Audio mode: VO' in plain text counts", () => {
  for (const t of ["Audio mode: VO over a bed.\n", "## Audio mode\n\nVoice-over, calm.\n", "**Audio mode:** narrated\n"]) {
    assert.ok(requiredReceipts(piece({ treatment: t })).includes("mix"), t);
  }
  assert.ok(!requiredReceipts(piece({ treatment: "Audio mode: music, no VO.\n" })).includes("mix"));
});
