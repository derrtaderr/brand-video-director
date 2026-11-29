#!/usr/bin/env node
// skills/video-direction/scripts/sfx.mjs
// Sound-design bus. Usage:
//   sfx.mjs generate --names tick,whoosh,swell,bloom,chime --key "D major" --key-file <f> --out <lib>
//   sfx.mjs derive --from toggle --name tick --lib <lib>
//   sfx.mjs mix --cues sfx.json --lib <lib> --duration 44.5 --out sfx-bus.wav
// Exit 0 PASS, 1 FAIL, 2 usage error.
import { readFileSync, writeFileSync, mkdirSync, existsSync, renameSync, realpathSync } from "node:fs";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { spawnSync } from "node:child_process";
import { isUsable, validateCues, buildFilter, PALETTE, palettePrompts, cueCount } from "./sfx-core.mjs";

// Legacy names, kept for libraries built before the palette. New pieces generate the palette
// (palettePrompts in sfx-core.mjs), keyed to the music.
export const DEFAULT_PROMPTS = {
  click: "soft-attack UI click, rounded, short, not a plain sine beep",
  toggle: "soft UI toggle switch flip, clean, short, not a plain sine beep",
  scan: "soft airy digital scanning sweep, 1 second, not a plain sine beep",
};

// The loudest 400 ms (EBU momentary max), or null when it cannot be read.
export function measureLoudest(file) {
  const r = spawnSync("ffmpeg", ["-hide_banner", "-nostats", "-i", file, "-af", "apad=pad_dur=0.5,ebur128=metadata=1,ametadata=mode=print:key=lavfi.r128.M:file=-", "-f", "null", "-"], { encoding: "utf8", maxBuffer: 16 * 1024 * 1024 });
  const vals = [...(r.stdout || "").matchAll(/lavfi\.r128\.M=(-?[\d.]+)/g)].map((m) => Number(m[1]));
  return vals.length ? Math.max(...vals) : null;
}

export function measurePeak(file) {
  const r = spawnSync("ffmpeg", ["-hide_banner", "-i", file, "-af", "volumedetect", "-f", "null", "-"], { encoding: "utf8" });
  const m = /max_volume:\s*(-?[\d.]+|-inf) dB/.exec(r.stderr || "");
  if (!m) throw new Error(`could not measure peak of ${file}`);
  return m[1] === "-inf" ? -Infinity : Number(m[1]);
}

export function readLib(lib) {
  const p = join(lib, "library.json");
  return existsSync(p) ? JSON.parse(readFileSync(p, "utf8")) : {};
}
const writeLib = (lib, data) => writeFileSync(join(lib, "library.json"), JSON.stringify(data, null, 2));

// Scans a folder of <name>.mp3 into library entries with measured peaks.
export function scanLibrary(lib, names) {
  const out = readLib(lib);
  for (const n of names) {
    const file = `${n}.mp3`;
    if (existsSync(join(lib, file))) out[n] = { file, peakDb: measurePeak(join(lib, file)), loudestLufs: measureLoudest(join(lib, file)) };
  }
  writeLib(lib, out);
  return out;
}

export async function generateOne({ name, prompt, apiKey, fetchImpl = fetch, duration = 1.5 }) {
  const res = await fetchImpl("https://api.elevenlabs.io/v1/sound-generation", {
    method: "POST",
    headers: { "xi-api-key": apiKey, "content-type": "application/json" },
    body: JSON.stringify({ text: prompt, duration_seconds: duration, prompt_influence: 0.5 }),
  });
  if (!res.ok) throw new Error(`ElevenLabs ${name}: HTTP ${res.status}`);
  return Buffer.from(await res.arrayBuffer());
}

// key: the music key ("D major"); palette sounds are generated in it. A result that is
// near-silent (peak or loudest 400 ms) is regenerated once, then recorded unusable.
export async function generate({ names, key, apiKey, out, fetchImpl = fetch, prompts, peak = measurePeak, loudest = measureLoudest }) {
  mkdirSync(out, { recursive: true });
  const lib = readLib(out);
  const all = { ...DEFAULT_PROMPTS, ...(key ? palettePrompts(key) : {}), ...(prompts || {}) };
  for (const name of names) {
    if (PALETTE[name] && !key && !prompts?.[name]) throw new Error(`"${name}" is a palette sound: pass the music key (--key "D major") so it is generated in key`);
    const prompt = all[name] || name;
    const duration = PALETTE[name]?.duration ?? 1.5;
    let peakDb, loudestLufs, tries = 0;
    do {
      const buf = await generateOne({ name, prompt, apiKey, fetchImpl, duration });
      writeFileSync(join(out, `${name}.mp3`), buf);
      peakDb = peak(join(out, `${name}.mp3`));
      loudestLufs = loudest(join(out, `${name}.mp3`));
      tries++;
    } while (!isUsable(peakDb, loudestLufs) && tries < 2);
    lib[name] = { file: `${name}.mp3`, peakDb, loudestLufs, usable: isUsable(peakDb, loudestLufs), ...(key && PALETTE[name] ? { key } : {}) };
    writeLib(out, lib);
  }
  writeLib(out, lib);
  return lib;
}

export function derive({ lib, from, name }) {
  const src = join(lib, `${from}.mp3`), dst = join(lib, `${name}.mp3`);
  const probe = spawnSync("ffprobe", ["-v", "error", "-select_streams", "a:0", "-show_entries", "stream=sample_rate", "-of", "csv=p=0", src], { encoding: "utf8" });
  const sr = Number(probe.stdout?.trim()) || 44100;
  const r = spawnSync("ffmpeg", ["-y", "-hide_banner", "-i", src, "-af", `atrim=0:0.22,asetrate=${sr}*1.25,aresample=48000`, dst], { encoding: "utf8" });
  if (r.status !== 0) throw new Error(`derive failed: ${r.stderr}`);
  const data = readLib(lib);
  // The trimmed slice can be quiet in absolute terms; store it peak-normalised so the
  // library records a real, usable level (the mix normalises per cue anyway).
  const raw = measurePeak(dst);
  if (!Number.isFinite(raw)) {
    data[name] = { file: `${name}.mp3`, peakDb: raw, usable: false, derivedFrom: from };
    writeLib(lib, data);
    return data[name];
  }
  const tmp = `${dst}.norm.mp3`;
  const n = spawnSync("ffmpeg", ["-y", "-hide_banner", "-i", dst, "-af", `volume=${-raw}dB`, tmp], { encoding: "utf8" });
  if (n.status !== 0) throw new Error(`derive normalise failed: ${n.stderr}`);
  renameSync(tmp, dst);
  const peakDb = measurePeak(dst);
  const loudestLufs = measureLoudest(dst);
  data[name] = { file: `${name}.mp3`, peakDb, loudestLufs, usable: isUsable(peakDb, loudestLufs), derivedFrom: from };
  writeLib(lib, data);
  return data[name];
}

export function mix({ cues, lib, duration, out }) {
  const library = readLib(lib);
  const errors = validateCues(cues, library, duration);
  if (errors.length) return { ok: false, errors };
  const args = ["-y", "-hide_banner"];
  for (const c of cues) args.push("-i", join(lib, library[c.sound].file));
  args.push("-filter_complex", buildFilter(cues, library, duration), "-map", "[bus]", "-ar", "48000", out);
  const r = spawnSync("ffmpeg", args, { encoding: "utf8" });
  if (r.status !== 0) return { ok: false, errors: [r.stderr.split("\n").slice(-5).join(" ")] };
  return { ok: true, peakDb: measurePeak(out), errors: [], warning: cueCount(cues, duration).warning };
}

function flags(argv) {
  const o = {};
  for (let i = 0; i < argv.length; i++) if (argv[i].startsWith("--")) o[argv[i].slice(2)] = argv[++i];
  return o;
}

const USAGE = "usage: sfx.mjs generate --names tick,whoosh,swell,bloom,chime --key \"<music key>\" --out <lib> [--key-file f] | derive --from <sound> --name <new> --lib <lib> | mix --cues sfx.json --lib <lib> --duration <s> --out bus.wav";
const usage = (msg) => { console.log("SFX usage: FAIL"); if (msg) console.error(msg); console.error(USAGE); process.exit(2); };

async function main() {
  const [cmd, ...rest] = process.argv.slice(2);
  const f = flags(rest);
  if (cmd === "generate") {
    const apiKey = process.env.ELEVENLABS_API_KEY || (f["key-file"] && JSON.parse(readFileSync(f["key-file"], "utf8")).api_key);
    if (!apiKey || !f.names || !f.out) usage("need --names, --out and ELEVENLABS_API_KEY or --key-file");
    let lib;
    try { lib = await generate({ names: f.names.split(","), key: f.key, apiKey, out: f.out }); } catch (e) { console.log(`SFX ${f.out}: FAIL (${e.message})`); process.exit(1); }
    const bad = Object.entries(lib).filter(([, v]) => v.usable === false).map(([k]) => k);
    console.log(`SFX ${f.out}: ${bad.length ? "FAIL" : "PASS"}`);
    for (const [k, v] of Object.entries(lib)) console.log(`${k} peak ${v.peakDb} dB, loudest ${v.loudestLufs ?? "?"} LUFS${v.usable === false ? " UNUSABLE (near-silent: regenerate, or derive from a good cue)" : ""}`);
    process.exit(bad.length ? 1 : 0);
  } else if (cmd === "derive") {
    if (!f.lib || !f.from || !f.name) usage("derive needs --from, --name and --lib");
    if (!existsSync(join(f.lib, `${f.from}.mp3`))) { console.log(`SFX ${f.name}: FAIL (no ${f.from}.mp3 in ${f.lib})`); process.exit(1); }
    let r;
    try { r = derive({ lib: f.lib, from: f.from, name: f.name }); } catch (e) { console.log(`SFX ${f.name}: FAIL (${e.message.split("\n")[0]})`); process.exit(1); }
    console.log(`SFX ${f.name}: ${r.usable ? "PASS" : "FAIL"}`); console.log(JSON.stringify(r));
    process.exit(r.usable ? 0 : 1);
  } else if (cmd === "mix") {
    if (!f.cues || !f.lib || !f.duration || !f.out) usage("mix needs --cues, --lib, --duration and --out");
    if (!existsSync(f.cues)) usage(`sfx.mjs: no such cues file: ${f.cues}`);
    const cues = JSON.parse(readFileSync(f.cues, "utf8"));
    const r = mix({ cues: Array.isArray(cues) ? cues : cues.cues, lib: f.lib, duration: Number(f.duration), out: f.out });
    console.log(`SFX ${f.out}: ${r.ok ? "PASS" : "FAIL"}`);
    if (r.ok) { console.log(`bus peak ${r.peakDb} dBFS`); if (r.warning) console.log(`WARN ${r.warning}`); } else r.errors.forEach((e) => console.log(e));
    process.exit(r.ok ? 0 : 1);
  } else {
    usage();
  }
}

if (process.argv[1] && fileURLToPath(import.meta.url) === realpathSync(resolve(process.argv[1]))) main();
