#!/usr/bin/env node
// skills/video-direction/scripts/mix.mjs
// Master mix: VO lines at offsets + bed + optional SFX bus, loudness-targeted, then two-pass loudnorm to -14 LUFS / -1.5 dBTP / LRA 11.
// Usage: node mix.mjs --plan mix.json --out track.wav [--piece <dir>]
// A PASS writes <piece>/receipts/mix.json (piece inferred from --out when --piece is absent),
// hashing the track and every input (plan, VO files, bed, sfx), so a regenerated VO line voids it.
// plan: { vo:[{file,offsetMs}], bed, sfx?, duration, swellFrom? }  (paths relative to the plan file)
// Levels are set by measurement (mix-core.mjs LEVELS): each stem is measured first, VO gained to
// -16 LUFS, the bed to -22 LUFS on its own, under one VO-keyed ducker and a 2.5 kHz dip, the sfx
// bus to peak 8 dB under the VO peaks. There is no fixed bed gain.
// The bed must already be at least `duration` long (crossfade-extend it first); a shorter bed fails.
// Exit 0 PASS, 1 FAIL, 2 usage error or not measured (loudness or true peak unreadable).
import { readFileSync, existsSync, realpathSync, mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, resolve, isAbsolute, join } from "node:path";
import { fileURLToPath } from "node:url";
import { spawnSync } from "node:child_process";
import { mixFilter, voFilter, stemGains, validatePlan, parseLoudnorm, parseSilences, mixVerdict, speechSpans, gapsOf, parseMomentary, bedAudibility } from "./mix-core.mjs";
import { pieceFromArgs, recordPass, removeReceipt } from "./receipts.mjs";

const TARGET = "I=-14:TP=-1.5:LRA=11";

function durationOf(file) {
  const r = spawnSync("ffprobe", ["-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", file], { encoding: "utf8" });
  return Number(r.stdout.trim());
}

export function runMix(plan, planDir, out) {
  const abs = (p) => (isAbsolute(p) ? p : resolve(planDir, p));
  const errors = validatePlan(plan);
  if (errors.length) return { ok: false, errors };
  const files = [...plan.vo.map((v) => abs(v.file)), abs(plan.bed), ...(plan.sfx ? [abs(plan.sfx)] : [])];
  for (const f of files) if (!existsSync(f)) errors.push(`missing input: ${f}`);
  if (errors.length) return { ok: false, errors };
  const bedLen = durationOf(abs(plan.bed));
  if (!(bedLen >= plan.duration)) return { ok: false, errors: [`bed is ${bedLen}s, shorter than duration ${plan.duration}s: extend it (crossfade an early section) first`] };

  // First pass: measure each stem on its own, then gain it to its loudness target.
  const n = plan.vo.length;
  const voM = measure(files, [...voFilter(plan.vo), "[vosum]anull[m]"].join(";"));
  const bedM = measure(files, `[${n}:a]atrim=0:${plan.duration},asetpts=PTS-STARTPTS[m]`);
  const sfxM = plan.sfx ? measure(files, `[${n + 1}:a]anull[m]`) : null;
  let gains;
  try {
    gains = stemGains({ voLufs: voM?.i, voPeakDb: voM?.tp, bedLufs: bedM?.i, sfxPeakDb: sfxM?.tp });
  } catch (e) {
    return { ok: false, errors: [e.message] };
  }
  const fg = mixFilter({ ...plan, sfx: plan.sfx ? abs(plan.sfx) : undefined, gains });
  const raw = `${out}.raw.wav`;
  // Stems go to a temp folder, never beside the track: composition/audio/ ships with the render.
  const stemDir = mkdtempSync(join(tmpdir(), "mix-stems-"));
  const stems = { vo: join(stemDir, "vo-stem.wav"), bed: join(stemDir, "bed-stem.wav") };
  const a = spawnSync("ffmpeg", ["-loglevel", "error", "-y", ...files.flatMap((f) => ["-i", f]), "-filter_complex", fg,
    "-map", "[mix]", "-ar", "48000", "-ac", "2", raw, "-map", "[vostem]", "-ar", "48000", stems.vo, "-map", "[bedstem]", "-ar", "48000", stems.bed], { encoding: "utf8" });
  if (a.status !== 0) return { ok: false, errors: [`mix failed: ${a.stderr.split("\n").slice(-4).join(" ")}`] };
  // pass 1: measure
  const m1 = spawnSync("ffmpeg", ["-hide_banner", "-i", raw, "-af", `loudnorm=${TARGET}:print_format=json`, "-f", "null", "-"], { encoding: "utf8" });
  const s = parseLoudnorm(m1.stderr);
  if (!s) return { ok: false, errors: ["loudnorm measurement failed"] };
  // pass 2: linear normalise using measured values
  const af = `loudnorm=${TARGET}:measured_I=${s.input_i}:measured_TP=${s.input_tp}:measured_LRA=${s.input_lra}:measured_thresh=${s.input_thresh}:offset=${s.target_offset}:linear=true`;
  const b = spawnSync("ffmpeg", ["-loglevel", "error", "-y", "-i", raw, "-af", af, "-ar", "48000", out], { encoding: "utf8" });
  if (b.status !== 0) return { ok: false, errors: [`loudnorm pass 2 failed: ${b.stderr}`] };
  const m2 = spawnSync("ffmpeg", ["-hide_banner", "-i", out, "-af", `loudnorm=${TARGET}:print_format=json`, "-f", "null", "-"], { encoding: "utf8" });
  const f = parseLoudnorm(m2.stderr);
  const sil = spawnSync("ffmpeg", ["-hide_banner", "-i", out, "-af", "silencedetect=noise=-45dB:d=0.25", "-f", "null", "-"], { encoding: "utf8" });
  return {
    ok: true, integrated: f ? Number(f.input_i) : null, truePeak: f ? Number(f.input_tp) : null, silences: parseSilences(sil.stderr), duration: durationOf(out),
    gains, measured: { voLufs: voM.i, voPeakDb: voM.tp, bedLufs: bedM.i, sfxPeakDb: sfxM?.tp ?? null },
    // dB the master moved everything by, so stem levels can be read in the master's terms
    masterOffsetDb: f ? +(Number(f.input_i) - Number(s.input_i)).toFixed(2) : null,
    stems,
    bed: f ? bedGate(plan, files.slice(0, plan.vo.length), stems, Number(f.input_i) - Number(s.input_i)) : null,
  };
}

// The bed gate on the stems as they sit in the mix, in the master's terms (offsetDb).
function bedGate(plan, voFiles, stems, offsetDb) {
  const spans = speechSpans(plan.vo, voFiles.map(durationOf));
  return bedAudibility({ vo: momentary(stems.vo), bed: momentary(stems.bed), spans, gaps: gapsOf(spans, plan.duration), offsetDb });
}

function momentary(file) {
  const r = spawnSync("ffmpeg", ["-hide_banner", "-loglevel", "error", "-i", file, "-af", "asetnsamples=n=4800,ebur128=metadata=1,ametadata=mode=print:key=lavfi.r128.M:file=-", "-f", "null", "-"], { encoding: "utf8", maxBuffer: 64 * 1024 * 1024 });
  return parseMomentary(r.stdout);
}

// loudnorm's first-pass measurement of one filtered stem: { i: integrated LUFS, tp: true peak dBTP }.
function measure(files, filter) {
  const r = spawnSync("ffmpeg", ["-hide_banner", ...files.flatMap((f) => ["-i", f]), "-filter_complex", `${filter};[m]loudnorm=${TARGET}:print_format=json[o]`, "-map", "[o]", "-f", "null", "-"], { encoding: "utf8" });
  const j = parseLoudnorm(r.stderr || "");
  return j ? { i: Number(j.input_i), tp: Number(j.input_tp) } : null;
}

function main() {
  const argv = process.argv.slice(2);
  const o = {};
  for (let i = 0; i < argv.length; i++) if (argv[i].startsWith("--")) o[argv[i].slice(2)] = argv[++i];
  if (!o.plan || !o.out) { console.log("MIX usage: FAIL"); console.error("usage: mix.mjs --plan mix.json --out track.wav [--piece <dir>]"); process.exit(2); }
  if (!existsSync(o.plan)) { console.log("MIX usage: FAIL"); console.error(`mix.mjs: no such plan: ${o.plan}`); process.exit(2); }
  const piece = pieceFromArgs(argv, o.out);
  const plan = JSON.parse(readFileSync(o.plan, "utf8"));
  const r = runMix(plan, dirname(resolve(o.plan)), o.out);
  if (!r.ok) { removeReceipt(piece, "mix"); console.log(`MIX ${o.out}: FAIL`); r.errors.forEach((e) => console.log(e)); process.exit(1); }
  const v = mixVerdict(r);
  if (v.verdict === "not measured") {
    removeReceipt(piece, "mix");
    console.log(`MIX ${o.out}: not measured (${v.reason})`);
    process.exit(2);
  }
  const dead = v.verdict === "FAIL";
  console.log(`MIX ${o.out}: ${v.verdict}`);
  console.log(`integrated ${r.integrated} LUFS, true peak ${r.truePeak} dBTP, duration ${r.duration}s`);
  console.log(`measured VO ${r.measured.voLufs} LUFS, bed ${r.measured.bedLufs} LUFS; gains VO ${r.gains.vo} dB, bed ${r.gains.bed} dB${r.gains.sfx == null ? "" : `, sfx ${r.gains.sfx} dB`}`);
  if (r.bed) {
    console.log(`bed in gaps: lowest ${r.bed.minGapLufs ?? "n/a"} LUFS momentary over ${r.bed.gaps.length} gaps; under speech: at least ${r.bed.minSpeechMarginDb ?? "n/a"} dB below the VO`);
    for (const g of r.bed.gaps) console.log(`  gap ${g.start}s-${g.end}s bed ${g.bedLufs} LUFS`);
    r.bed.reasons.forEach((x) => console.log(x));
  }
  if (dead) removeReceipt(piece, "mix");
  r.silences.forEach((s) => console.log(`dead air ${s.start}s to ${s.end ?? "end"}s (below -45 dB for 0.25 s)`));
  if (!dead) { console.log("no dead air"); const pd = dirname(resolve(o.plan));
    const abs = (f) => (isAbsolute(f) ? f : resolve(pd, f));
    const bed = r.bed && { minGapLufs: r.bed.minGapLufs, minSpeechMarginDb: r.bed.minSpeechMarginDb, gaps: r.bed.gaps, speech: r.bed.speech };
    recordPass(piece, "mix", o.out, [resolve(o.plan), ...plan.vo.map((v) => abs(v.file)), abs(plan.bed), ...(plan.sfx ? [abs(plan.sfx)] : [])], console.log, { gains: r.gains, measured: r.measured, bed }); }
  process.exit(dead ? 1 : 0);
}

if (process.argv[1] && fileURLToPath(import.meta.url) === realpathSync(resolve(process.argv[1]))) main();
