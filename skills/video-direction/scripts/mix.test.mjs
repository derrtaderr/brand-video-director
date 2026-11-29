import test from "node:test";
import assert from "node:assert/strict";
import { existsSync, mkdtempSync, writeFileSync, mkdirSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { spawnSync } from "node:child_process";
import { mixFilter, mixVerdict } from "./mix-core.mjs";
import { runMix } from "./mix.mjs";
import { SAMPLE_PIECE, SAMPLE_BED, sampleSkip } from "./fixtures/samples.mjs";

const FFMPEG_OK = spawnSync("ffmpeg", ["-version"]).status === 0 && spawnSync("ffprobe", ["-version"]).status === 0;
const SAMPLE = SAMPLE_PIECE;
const BED_SRC = SAMPLE_BED;
const vo2 = [{ file: "a.mp3", offsetMs: 300 }, { file: "b.mp3", offsetMs: 4400 }];

test("mixFilter delays each VO line by its offset and mixes three inputs with sfx", () => {
  const f = mixFilter({ vo: vo2, bed: "bed.wav", sfx: "bus.wav", duration: 44.5, swellFrom: 40 });
  assert.match(f, /adelay=300\|300/);
  assert.match(f, /adelay=4400\|4400/);
  assert.match(f, /amix=inputs=3/);
  assert.match(f, /\[3:a\]/);
  assert.match(f, /volume='if\(lt\(t\\,40\)\\,0\.085/);
  assert.match(f, /atrim=0:44\.5/);
});

test("mixFilter without sfx mixes two inputs and uses a flat bed level", () => {
  const f = mixFilter({ vo: vo2, bed: "bed.wav", duration: 10, bedLevel: 0.1 });
  assert.match(f, /amix=inputs=2/);
  assert.match(f, /volume=0\.1/);
});

test("mixFilter rejects an empty VO list and a bad offset", () => {
  assert.throws(() => mixFilter({ vo: [], bed: "b", duration: 5 }), /at least one vo/);
  assert.throws(() => mixFilter({ vo: [{ file: "a", offsetMs: -1 }], bed: "b", duration: 5 }), /offsetMs/);
});

test("runMix fails clearly when the bed is shorter than duration", (t) => {
  if (!FFMPEG_OK) return t.skip("ffmpeg or ffprobe is not available on this machine");
  const d = mkdtempSync(join(tmpdir(), "mix-"));
  for (const n of ["vo.wav", "bed.wav"]) spawnSync("ffmpeg", ["-loglevel", "error", "-y", "-f", "lavfi", "-i", "sine=f=300:d=2", join(d, n)]);
  const r = runMix({ vo: [{ file: "vo.wav", offsetMs: 0 }], bed: "bed.wav", duration: 10 }, d, join(d, "t.wav"));
  assert.equal(r.ok, false);
  assert.match(r.errors[0], /shorter than duration/);
});

test("sample fixture mixes to -14 LUFS, true peak under -1.5, no dead air", (t) => {
  if (!FFMPEG_OK) return t.skip("ffmpeg or ffprobe is not available on this machine");
  const skip = sampleSkip(SAMPLE && `${SAMPLE}/vo`, SAMPLE && `${SAMPLE}/sfx/sfx-bus.wav`, BED_SRC);
  if (skip) return t.skip(skip);
  const d = mkdtempSync(join(tmpdir(), "mix-sample-"));
  const bed = join(d, "bed.wav");
  spawnSync("ffmpeg", ["-loglevel", "error", "-y", "-i", BED_SRC, "-filter_complex", "[0:a]atrim=0:34,asetpts=PTS-STARTPTS[a];[0:a]atrim=8:22,asetpts=PTS-STARTPTS[b];[a][b]acrossfade=d=2.5:c1=tri:c2=tri[x]", "-map", "[x]", "-ar", "48000", bed]);
  const offs = { "b1-setup": 300, "b2-turn": 4400, "b3-mechanism": 9500, "b4-step": 18800, "b5-step": 26100, "b6-evidence": 32600, "b7-payoff": 35700, "b8-resolve": 40200 };
  const plan = { vo: Object.entries(offs).map(([k, offsetMs]) => ({ file: `${SAMPLE}/vo/${k}.mp3`, offsetMs })), bed, sfx: `${SAMPLE}/sfx/sfx-bus.wav`, duration: 44.5, swellFrom: 40.0 };
  const r = runMix(plan, d, join(d, "track.wav"));
  assert.equal(r.ok, true, r.errors?.join(" "));
  assert.ok(Math.abs(r.integrated - -14) < 1, `integrated ${r.integrated}`);
  assert.ok(r.truePeak <= -1.4, `true peak ${r.truePeak}`);
  assert.deepEqual(r.silences, []);
});

test("the CLI writes the piece's mix receipt on PASS, inferred from --out", (t) => {
  if (!FFMPEG_OK) return t.skip("ffmpeg or ffprobe is not available on this machine");
  const p = mkdtempSync(join(tmpdir(), "mix-piece-"));
  const audio = join(p, "composition", "audio");
  mkdirSync(audio, { recursive: true });
  spawnSync("ffmpeg", ["-loglevel", "error", "-y", "-f", "lavfi", "-i", "sine=f=440:d=1", join(p, "vo.wav")]);
  spawnSync("ffmpeg", ["-loglevel", "error", "-y", "-f", "lavfi", "-i", "sine=f=220:d=4", join(p, "bed.wav")]);
  writeFileSync(join(p, "mix.json"), JSON.stringify({ vo: [{ file: "vo.wav", offsetMs: 0 }], bed: "bed.wav", duration: 3 }));
  const r = spawnSync(process.execPath, [join(import.meta.dirname, "mix.mjs"), "--plan", join(p, "mix.json"), "--out", join(audio, "track.wav")], { encoding: "utf8" });
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.equal(JSON.parse(readFileSync(join(p, "receipts", "mix.json"), "utf8")).gate, "mix");
});

test("a mix PASS with no piece found says so: no receipt, pass --piece", (t) => {
  if (!FFMPEG_OK) return t.skip("ffmpeg or ffprobe is not available on this machine");
  const d = mkdtempSync(join(tmpdir(), "mix-nopiece-"));
  spawnSync("ffmpeg", ["-loglevel", "error", "-y", "-f", "lavfi", "-i", "sine=f=440:d=1", join(d, "vo.wav")]);
  spawnSync("ffmpeg", ["-loglevel", "error", "-y", "-f", "lavfi", "-i", "sine=f=220:d=4", join(d, "bed.wav")]);
  writeFileSync(join(d, "mix.json"), JSON.stringify({ vo: [{ file: "vo.wav", offsetMs: 0 }], bed: "bed.wav", duration: 3 }));
  const r = spawnSync(process.execPath, [join(import.meta.dirname, "mix.mjs"), "--plan", join(d, "mix.json"), "--out", join(d, "track.wav")], { encoding: "utf8" });
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.match(r.stdout, /^no receipt: piece not found, pass --piece$/m);
});

test("mixVerdict: a null loudness or true peak is not measured, never a PASS", () => {
  assert.equal(mixVerdict({ integrated: -14, truePeak: -1.6, silences: [] }).verdict, "PASS");
  assert.equal(mixVerdict({ integrated: -14, truePeak: -1.6, silences: [{ start: 1, end: 2 }] }).verdict, "FAIL");
  for (const r of [{ integrated: null, truePeak: -1.6 }, { integrated: -14, truePeak: null }, { integrated: NaN, truePeak: -1.6 }]) {
    const v = mixVerdict({ ...r, silences: [] });
    assert.equal(v.verdict, "not measured", JSON.stringify(r));
    assert.match(v.reason, /loudness|true peak/);
  }
});

test("CLI: the final loudness cannot be read -> not measured, exit 2, and the receipt is deleted", (t) => {
  if (!FFMPEG_OK) return t.skip("ffmpeg or ffprobe is not available on this machine");
  const real = spawnSync("sh", ["-c", "command -v ffmpeg"], { encoding: "utf8" }).stdout.trim();
  const p = mkdtempSync(join(tmpdir(), "mix-nm-"));
  const bin = join(p, "bin");
  mkdirSync(bin);
  // Pass every call through, except the post-master loudnorm measurement of the final track.
  writeFileSync(join(bin, "ffmpeg"), `#!/bin/sh\ncase "$*" in *raw.wav*) ;; *print_format=json*) exit 0 ;; esac\nexec "${real}" "$@"\n`, { mode: 0o755 });
  const audio = join(p, "composition", "audio");
  mkdirSync(audio, { recursive: true });
  spawnSync("ffmpeg", ["-loglevel", "error", "-y", "-f", "lavfi", "-i", "sine=f=440:d=1", join(p, "vo.wav")]);
  spawnSync("ffmpeg", ["-loglevel", "error", "-y", "-f", "lavfi", "-i", "sine=f=220:d=4", join(p, "bed.wav")]);
  writeFileSync(join(p, "mix.json"), JSON.stringify({ vo: [{ file: "vo.wav", offsetMs: 0 }], bed: "bed.wav", duration: 3 }));
  mkdirSync(join(p, "receipts"));
  writeFileSync(join(p, "receipts", "mix.json"), JSON.stringify({ gate: "mix", result: "PASS" }));
  const r = spawnSync(process.execPath, [join(import.meta.dirname, "mix.mjs"), "--plan", join(p, "mix.json"), "--out", join(audio, "track.wav")], { encoding: "utf8", env: { ...process.env, PATH: `${bin}:${process.env.PATH}` } });
  assert.equal(r.status, 2, r.stdout + r.stderr);
  assert.match(r.stdout.split("\n")[0], /^MIX .*track\.wav: not measured/);
  assert.equal(existsSync(join(p, "receipts", "mix.json")), false);
});
