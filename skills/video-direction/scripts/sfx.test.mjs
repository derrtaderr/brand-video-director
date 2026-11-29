import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, cpSync, existsSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { spawnSync } from "node:child_process";
import { isUsable, validateCues, buildFilter, PALETTE, palettePrompts, cueCount } from "./sfx-core.mjs";
import { generate, derive, scanLibrary, mix, measureLoudest } from "./sfx.mjs";
import { SAMPLE_PIECE, sampleSkip } from "./fixtures/samples.mjs";

const here = dirname(fileURLToPath(import.meta.url));
const FFMPEG_OK = spawnSync("ffmpeg", ["-version"]).status === 0;
const SAMPLE_LIB = SAMPLE_PIECE && join(SAMPLE_PIECE, "sfx");
const lib = { click: { peakDb: -0.9 }, toggle: { peakDb: -1.2 } };

test("isUsable rejects near-silent output", () => {
  assert.equal(isUsable(-32.2), false);
  assert.equal(isUsable(-0.9), true);
});

test("validateCues flags out-of-range t, unknown sound, hot gain", () => {
  const e = validateCues([{ sound: "click", t: 50, gainDb: -14 }], lib, 44.5);
  assert.ok(e.some((m) => /outside 0\.\.44\.5/.test(m)));
  assert.ok(validateCues([{ sound: "zap", t: 1, gainDb: -14 }], lib, 44.5).some((m) => /unknown sound/.test(m)));
  assert.ok(validateCues([{ sound: "click", t: 1, gainDb: -5 }], lib, 44.5).some((m) => /gain/.test(m)));
  assert.deepEqual(validateCues([{ sound: "click", t: 1, gainDb: -14 }], lib, 44.5), []);
});

test("buildFilter delays in ms, normalises, sums without normalize, pads to duration", () => {
  const f = buildFilter([{ sound: "click", t: 20.52, gainDb: -14 }, { sound: "toggle", t: 23.42, gainDb: -15 }], lib, 44.5);
  assert.match(f, /adelay=20520\|20520/);
  assert.match(f, /adelay=23420\|23420/);
  assert.match(f, /volume=-13.1dB/);
  assert.match(f, /amix=inputs=2:normalize=0/);
  assert.match(f, /apad=whole_dur=44.5,atrim=0:44.5/);
});

test("generate regenerates once when unusable, records peaks (injected fetch)", async () => {
  const out = mkdtempSync(join(tmpdir(), "sfxgen-"));
  let calls = 0;
  const fetchImpl = async (url, opts) => {
    calls++;
    assert.match(url, /sound-generation/);
    assert.equal(opts.headers["xi-api-key"], "k");
    return { ok: true, arrayBuffer: async () => new Uint8Array([1, 2, 3]).buffer };
  };
  const peaks = [-32, -3, -30, -31];
  const lib2 = await generate({ names: ["click", "tick"], key: "C major", apiKey: "k", out, fetchImpl, peak: () => peaks.shift(), loudest: () => null });
  assert.equal(calls, 4);
  assert.equal(lib2.click.usable, true);
  assert.equal(lib2.tick.usable, false);
  assert.equal(JSON.parse(readFileSync(join(out, "library.json"), "utf8")).click.peakDb, -3);
});

test("sample cue list mixes to a ~-13 dBFS bus", { skip: !FFMPEG_OK ? "ffmpeg absent" : sampleSkip(SAMPLE_LIB) }, () => {
  const dir = mkdtempSync(join(tmpdir(), "sfxmix-"));
  cpSync(SAMPLE_LIB, dir, { recursive: true });
  scanLibrary(dir, ["chime", "click", "count", "power", "scan", "success", "toggle", "typing", "whoosh"]);
  derive({ lib: dir, from: "toggle", name: "tick" });
  const cues = JSON.parse(readFileSync(join(here, "fixtures/sfx/reference-cues.json"), "utf8"));
  assert.equal(cues.length, 37);
  const r = mix({ cues, lib: dir, duration: 44.5, out: join(dir, "bus.wav") });
  assert.deepEqual(r.errors, []);
  assert.ok(r.peakDb > -17 && r.peakDb < -10, `peak ${r.peakDb}`);
});

test("validateCues rejects unusable library entries and points at derive", () => {
  const l = { tick: { peakDb: -32.2 }, click: { peakDb: -1, usable: false }, ok: { peakDb: -1 } };
  const e = validateCues([{ sound: "tick", t: 1, gainDb: -15 }, { sound: "click", t: 1, gainDb: -15 }, { sound: "ok", t: 1, gainDb: -15 }], l, 10);
  assert.equal(e.length, 2);
  assert.ok(e.every((m) => /sfx\.mjs derive/.test(m)));
});

test("generate keeps earlier peaks when a later name errors", async () => {
  const out = mkdtempSync(join(tmpdir(), "sfxgen2-"));
  let n = 0;
  const fetchImpl = async () => (++n > 1 ? { ok: false, status: 500 } : { ok: true, arrayBuffer: async () => new Uint8Array([1]).buffer });
  await assert.rejects(generate({ names: ["click", "toggle"], apiKey: "k", out, fetchImpl, peak: () => -3, loudest: () => null }));
  assert.equal(JSON.parse(readFileSync(join(out, "library.json"), "utf8")).click.peakDb, -3);
});

test("derive from a silent source records usable:false without volume=Infinity", { skip: !FFMPEG_OK ? "ffmpeg absent" : false }, () => {
  const dir = mkdtempSync(join(tmpdir(), "sfxsil-"));
  spawnSync("ffmpeg", ["-y", "-f", "lavfi", "-i", "anullsrc=r=44100:cl=mono", "-t", "0.5", join(dir, "quiet.mp3")]);
  const r = derive({ lib: dir, from: "quiet", name: "tick" });
  assert.equal(r.usable, false);
});

test("the palette: ticks, whoosh, pad swell, low bloom, two-note chime; prompts carry the key and refuse sine beeps", () => {
  assert.deepEqual(Object.keys(PALETTE), ["tick", "whoosh", "swell", "bloom", "chime"]);
  const p = palettePrompts("D major");
  for (const n of ["tick", "swell", "bloom", "chime"]) assert.match(p[n], /D major/, n);
  for (const [n, text] of Object.entries(p)) assert.match(text, /not a (plain )?sine beep/, n);
  assert.match(p.chime, /two-note rising/);
  assert.match(p.whoosh, /scene change/);
  assert.throws(() => palettePrompts(""), /music key/);
});

test("isUsable also rejects a sound whose loudest 400 ms is near-silent, even with a passing peak", () => {
  assert.equal(isUsable(-3, -55), false);
  assert.equal(isUsable(-3, -30), true);
  assert.equal(isUsable(-3, null), true, "loudness not measured falls back to the peak");
  assert.equal(isUsable(-30, -20), false);
});

test("cueCount warns outside 6-9 cues per 45 s", () => {
  assert.equal(cueCount(Array(7).fill({}), 44.5).warning, null);
  assert.match(cueCount(Array(37).fill({}), 44.5).warning, /37 cues in 44.5 s \(37.4 per 45 s\); the palette is 6-9/);
  assert.match(cueCount(Array(3).fill({}), 44.5).warning, /3 cues/);
  assert.equal(cueCount(Array(4).fill({}), 22).warning, null, "scaled: 4 in 22 s is 8.2 per 45 s");
});

test("generate sends the keyed palette prompt and regenerates a near-silent result", async () => {
  const out = mkdtempSync(join(tmpdir(), "sfxkey-"));
  const bodies = [];
  const fetchImpl = async (url, opts) => { bodies.push(JSON.parse(opts.body)); return { ok: true, arrayBuffer: async () => new Uint8Array([1]).buffer }; };
  const loud = [-58, -24];
  const lib2 = await generate({ names: ["chime"], key: "A minor", apiKey: "k", out, fetchImpl, peak: () => -2, loudest: () => loud.shift() });
  assert.equal(bodies.length, 2, "regenerated once after a silent result");
  assert.match(bodies[0].text, /A minor/);
  assert.match(bodies[0].text, /two-note rising/);
  assert.equal(lib2.chime.usable, true);
  assert.equal(lib2.chime.loudestLufs, -24);
});

test("measureLoudest tells a real soft click from a near-silent blip", { skip: !FFMPEG_OK ? "ffmpeg absent" : false }, () => {
  const dir = mkdtempSync(join(tmpdir(), "sfxloud-"));
  const make = (name, d, db) => spawnSync("ffmpeg", ["-loglevel", "error", "-y", "-f", "lavfi", "-i", `sine=f=900:d=${d}`, "-af", `volume=${db}dB,apad=whole_dur=1.5`, join(dir, name)]);
  make("click.wav", 0.03, 12);
  make("blip.wav", 0.001, 3);
  assert.ok(measureLoudest(join(dir, "click.wav")) > -40, `click ${measureLoudest(join(dir, "click.wav"))}`);
  assert.ok(measureLoudest(join(dir, "blip.wav")) < -40, `blip ${measureLoudest(join(dir, "blip.wav"))}`);
});

test("mix returns the count warning", { skip: !FFMPEG_OK ? "ffmpeg absent" : false }, () => {
  const dir = mkdtempSync(join(tmpdir(), "sfxcount-"));
  spawnSync("ffmpeg", ["-loglevel", "error", "-y", "-f", "lavfi", "-i", "sine=f=900:d=0.2", join(dir, "tick.mp3")]);
  scanLibrary(dir, ["tick"]);
  const r = mix({ cues: [{ sound: "tick", t: 1, gainDb: -15 }, { sound: "tick", t: 2, gainDb: -15 }], lib: dir, duration: 44.5, out: join(dir, "bus.wav") });
  assert.equal(r.ok, true, r.errors.join(" "));
  assert.match(r.warning, /2 cues/);
});

test("generate refuses a palette sound without the music key", async () => {
  const out = mkdtempSync(join(tmpdir(), "sfxnokey-"));
  await assert.rejects(generate({ names: ["chime"], apiKey: "k", out, fetchImpl: async () => ({ ok: true, arrayBuffer: async () => new Uint8Array([1]).buffer }), peak: () => -3, loudest: () => -20 }), /music key/);
});
