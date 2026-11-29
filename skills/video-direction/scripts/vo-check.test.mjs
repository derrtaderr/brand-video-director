import test from "node:test";
import assert from "node:assert/strict";
import { existsSync, mkdtempSync, readFileSync, mkdirSync, writeFileSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { spawnSync } from "node:child_process";
import { normalise, termMisses } from "./vo-check-core.mjs";
import { SAMPLE_PIECE, SAMPLE_TERMS, sampleSkip } from "./fixtures/samples.mjs";

const here = dirname(fileURLToPath(import.meta.url));
const CLI = join(here, "vo-check.mjs");
const MODEL = join(homedir(), ".cache/whisper-models/ggml-small.en.bin");
const SAMPLE_VO = SAMPLE_PIECE && join(SAMPLE_PIECE, "vo");
const WHISPER_SKIP = spawnSync("whisper-cli", ["--help"]).error !== undefined ? "whisper-cli absent" : !existsSync(MODEL) ? `no whisper model at ${MODEL}` : sampleSkip(SAMPLE_VO && join(SAMPLE_VO, "lines.json"));

test("normalise lowercases, strips punctuation, joins single-letter splits", () => {
  assert.equal(normalise("Instead,  Ossaby   reads!"), "instead ossaby reads");
  assert.equal(normalise("instead o s s a b y reads"), "instead ossaby reads");
});

test("termMisses passes a term heard as split letters", () => {
  assert.deepEqual(termMisses("Instead, Ossaby reads", "instead oss aby reads", ["Ossaby"]), []);
});

test("termMisses flags a misheard brand", () => {
  assert.deepEqual(termMisses("So Ossaby reads", "so already reads", ["Ossaby"]), ["Ossaby"]);
});

test("termMisses flags a near-homophone key term", () => {
  assert.deepEqual(termMisses("Not hours.", "not ours.", ["hours"]), ["hours"]);
});

test("termMisses does not match across partial tokens", () => {
  for (const heard of ["boss abyss", "toss aby", "moss ab"]) {
    assert.deepEqual(termMisses("Ossaby reads", heard, ["Ossaby"]), ["Ossaby"], heard);
  }
  assert.deepEqual(termMisses("Iceberg tables", "nice berg tables", ["Iceberg"]), ["Iceberg"]);
});

test("termMisses still accepts whole-token splits and word-boundary hits", () => {
  assert.deepEqual(termMisses("Snowflake", "snow flake", ["Snowflake"]), []);
  assert.deepEqual(termMisses("Ossaby", "so oss aby reads", ["Ossaby"]), []);
  assert.deepEqual(termMisses("the hours", "the hours", ["hours"]), []);
  assert.deepEqual(termMisses("the hours", "the ours", ["hours"]), ["hours"]);
});

test("termMisses matches script and transcript the same way, allowing plural and possessive", () => {
  assert.deepEqual(termMisses("Our agents read every alert", "our agents read every alert", ["agent"]), []);
  assert.deepEqual(termMisses("The agent's queue", "the agents queue", ["agent"]), []);
  assert.deepEqual(termMisses("Two boxes", "two boxes", ["box"]), []);
  assert.deepEqual(termMisses("The agent reads", "the agents reads", ["agent"]), []);
});

test("termMisses does not count a substring of a longer script word as the term", () => {
  // "agent" is inside "reagents" but the script never says the term
  assert.deepEqual(termMisses("Lab reagents", "lab ritual", ["agent"]), []);
  assert.deepEqual(termMisses("Our agency", "our legacy", ["agent"]), []);
});

test("termMisses still flags a plural term that was misheard", () => {
  assert.deepEqual(termMisses("Our agents act", "our ages act", ["agent"]), ["agent"]);
});

test("termMisses ignores terms absent from the script", () => {
  assert.deepEqual(termMisses("Hello there", "hello there", ["Snowflake"]), []);
});

test("CLI fails with usage on missing args", () => {
  const r = spawnSync("node", [CLI], { encoding: "utf8" });
  assert.equal(r.status, 2);
});

test("sample VO passes on all 8 lines", { skip: WHISPER_SKIP }, () => {
  const piece = mkdtempSync(join(tmpdir(), "vo-piece-"));
  const r = spawnSync("node", [CLI, SAMPLE_VO, "--lines", join(SAMPLE_VO, "lines.json"), "--terms", SAMPLE_TERMS, "--piece", piece], { encoding: "utf8", timeout: 280000 });
  assert.match(r.stdout.split("\n")[0], /^VO .*: PASS/, r.stdout + r.stderr);
  assert.equal(r.status, 0);
  assert.equal(JSON.parse(readFileSync(join(piece, "receipts", "vo-check.json"), "utf8")).result, "PASS");
});

test("zero lines in lines.json is a FAIL and deletes an earlier receipt", () => {
  const piece = mkdtempSync(join(tmpdir(), "vo-zero-"));
  const vo = join(piece, "vo");
  mkdirSync(vo);
  writeFileSync(join(vo, "lines.json"), JSON.stringify({ lines: [] }));
  mkdirSync(join(piece, "receipts"));
  writeFileSync(join(piece, "receipts", "vo-check.json"), JSON.stringify({ gate: "vo-check", result: "PASS" }));
  const r = spawnSync("node", [CLI, vo, "--lines", join(vo, "lines.json"), "--terms", "Ossaby", "--piece", piece], { encoding: "utf8" });
  assert.equal(r.status, 1);
  assert.match(r.stdout, /^VO .*: FAIL/);
  assert.equal(existsSync(join(piece, "receipts", "vo-check.json")), false);
});

// A hermetic whisper: fake whisper-cli and ffmpeg on PATH, and a HOME holding a model file,
// so the PASS path (and its receipt line) runs on any machine.
function fakeWhisper(heard) {
  const root = mkdtempSync(join(tmpdir(), "vo-fake-"));
  const bin = join(root, "bin");
  mkdirSync(bin);
  writeFileSync(join(bin, "whisper-cli"), `#!/bin/sh\necho "${heard}"\n`, { mode: 0o755 });
  writeFileSync(join(bin, "ffmpeg"), '#!/bin/sh\nfor a in "$@"; do last="$a"; done\nprintf x > "$last"\n', { mode: 0o755 });
  mkdirSync(join(root, "home", ".cache", "whisper-models"), { recursive: true });
  writeFileSync(join(root, "home", ".cache", "whisper-models", "ggml-small.en.bin"), "model");
  return { ...process.env, PATH: `${bin}:${process.env.PATH}`, HOME: join(root, "home") };
}
function voDir() {
  const vo = join(mkdtempSync(join(tmpdir(), "vo-np-")), "vo");
  mkdirSync(vo);
  writeFileSync(join(vo, "lines.json"), JSON.stringify({ lines: [{ id: "l1", text: "Hello Ossaby" }] }));
  writeFileSync(join(vo, "l1.mp3"), "mp3");
  return vo;
}

test("a VO PASS with no piece found (no composition/ yet) says so: no receipt, pass --piece", () => {
  const vo = voDir();
  const r = spawnSync("node", [CLI, vo, "--lines", join(vo, "lines.json"), "--terms", "Ossaby"], { encoding: "utf8", env: fakeWhisper("hello ossaby") });
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.match(r.stdout.split("\n")[0], /^VO .*: PASS/);
  assert.match(r.stdout, /^no receipt: piece not found, pass --piece$/m);
});

test("a VO PASS with --piece writes the receipt before composition/ exists", () => {
  const vo = voDir();
  const piece = dirname(vo);
  const r = spawnSync("node", [CLI, vo, "--lines", join(vo, "lines.json"), "--terms", "Ossaby", "--piece", piece], { encoding: "utf8", env: fakeWhisper("hello ossaby") });
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.equal(JSON.parse(readFileSync(join(piece, "receipts", "vo-check.json"), "utf8")).result, "PASS");
  assert.match(r.stdout, /^receipt .*vo-check\.json$/m);
});
