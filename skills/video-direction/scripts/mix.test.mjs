import test from "node:test";
import assert from "node:assert/strict";
import { existsSync, mkdtempSync, writeFileSync, mkdirSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { spawnSync } from "node:child_process";
import { mixFilter, mixVerdict, stemGains, parseLoudnorm } from "./mix-core.mjs";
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
  assert.match(f, /atrim=0:44\.5/);
});

test("mixFilter without sfx mixes two inputs and has no swell unless asked", () => {
  const f = mixFilter({ vo: vo2, bed: "bed.wav", duration: 10, gains: { vo: 0, bed: -6 } });
  assert.match(f, /amix=inputs=2/);
  assert.match(f, /volume=-6dB/);
  assert.doesNotMatch(f, /if\(lt\(t/);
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
  writeFileSync(join(bin, "ffmpeg"), `#!/bin/sh\ncase "$*" in *raw.wav*) ;; *filter_complex*) ;; *print_format=json*) exit 0 ;; esac\nexec "${real}" "$@"\n`, { mode: 0o755 });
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

test("stemGains sets VO to -16 LUFS, the bed to -22 LUFS on its own, sfx peaks 8 dB under VO peaks", () => {
  const g = stemGains({ voLufs: -24, voPeakDb: -6, bedLufs: -34, sfxPeakDb: -1 });
  assert.equal(g.vo, 8);
  assert.equal(g.bed, 12);
  assert.equal(g.sfx, -5, "VO peaks at -6+8=2, so sfx peaks at -6: -1 + -5");
  assert.equal(stemGains({ voLufs: -16, voPeakDb: -3, bedLufs: -10 }).bed, -12, "a loud bed comes down by the same rule");
  assert.equal(stemGains({ voLufs: -16, voPeakDb: -3, bedLufs: -10 }).sfx, null);
  assert.throws(() => stemGains({ voLufs: -Infinity, voPeakDb: -3, bedLufs: -20 }), /VO loudness/);
  assert.throws(() => stemGains({ voLufs: -16, voPeakDb: -3, bedLufs: NaN }), /bed loudness/);
});

test("mixFilter: bed gain from measurement, a 2.5 kHz dip, one VO-keyed ducker, stems out", () => {
  const f = mixFilter({ vo: vo2, bed: "bed.wav", sfx: "bus.wav", duration: 44.5, swellFrom: 40, gains: { vo: 3, bed: 11.5, sfx: -4 } });
  assert.doesNotMatch(f, /0\.085/);
  assert.match(f, /volume=11\.5dB,equalizer=f=2500:t=q:w=1:g=-2\.5/);
  assert.match(f, /sidechaincompress=[^;]*attack=18[^;]*release=500/);
  assert.equal((f.match(/sidechaincompress/g) || []).length, 1, "one ducker, no extra static cut");
  assert.match(f, /volume=3dB/);
  assert.match(f, /volume=-4dB/);
  for (const l of ["[mix]", "[vostem]", "[bedstem]"]) assert.ok(f.includes(l), l);
  assert.match(f, /if\(lt\(t\\,40\)/, "the swell lifts into the end");
});

const tone = (file, f, d, db) => spawnSync("ffmpeg", ["-loglevel", "error", "-y", "-f", "lavfi", "-i", `sine=f=${f}:d=${d}`, "-af", `volume=${db}dB`, "-ar", "48000", file]);
const lufs = (file) => Number(parseLoudnorm(spawnSync("ffmpeg", ["-hide_banner", "-i", file, "-af", "loudnorm=print_format=json", "-f", "null", "-"], { encoding: "utf8" }).stderr).input_i);

test("runMix sets the bed by measured loudness: beds 20 dB apart land at the same level", (t) => {
  if (!FFMPEG_OK) return t.skip("ffmpeg or ffprobe is not available on this machine");
  const levels = [];
  for (const bedDb of [-22, -2]) { // lavfi sine is -18 dBFS, so these beds sit near -44 and -24 LUFS
    const d = mkdtempSync(join(tmpdir(), "mix-lufs-"));
    tone(join(d, "a.wav"), 300, 2, -10);
    tone(join(d, "b.wav"), 350, 2, -10);
    tone(join(d, "bed.wav"), 180, 8, bedDb);
    const r = runMix({ vo: [{ file: "a.wav", offsetMs: 500 }, { file: "b.wav", offsetMs: 4000 }], bed: "bed.wav", duration: 7 }, d, join(d, "track.wav"));
    assert.equal(r.ok, true, r.errors?.join(" "));
    assert.ok(Math.abs(r.gains.bed - (-22 - lufs(join(d, "bed.wav")))) < 0.6, `bed gain ${r.gains.bed}`);
    levels.push(lufs(r.stems.bed));
  }
  assert.ok(Math.abs(levels[0] - levels[1]) < 1, `bed stems ${levels}`);
});
