#!/usr/bin/env node
// skills/video-direction/scripts/mix.mjs
// Master mix: VO lines at offsets + bed + optional SFX bus, two-pass loudnorm to -14 LUFS / -1.5 dBTP / LRA 11.
// Usage: node mix.mjs --plan mix.json --out track.wav [--piece <dir>]
// A PASS writes <piece>/receipts/mix.json (piece inferred from --out when --piece is absent),
// hashing the track and every input (plan, VO files, bed, sfx), so a regenerated VO line voids it.
// plan: { vo:[{file,offsetMs}], bed, sfx?, duration, bedLevel?, swellFrom? }  (paths relative to the plan file)
// The bed must already be at least `duration` long (crossfade-extend it first); a shorter bed fails.
// Exit 0 PASS, 1 FAIL, 2 usage error or not measured (loudness or true peak unreadable).
import { readFileSync, existsSync, realpathSync } from "node:fs";
import { dirname, resolve, isAbsolute } from "node:path";
import { fileURLToPath } from "node:url";
import { spawnSync } from "node:child_process";
import { mixFilter, validatePlan, parseLoudnorm, parseSilences, mixVerdict } from "./mix-core.mjs";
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

  const fg = mixFilter({ ...plan, vo: plan.vo, sfx: plan.sfx ? abs(plan.sfx) : undefined });
  const raw = `${out}.raw.wav`;
  const a = spawnSync("ffmpeg", ["-loglevel", "error", "-y", ...files.flatMap((f) => ["-i", f]), "-filter_complex", fg, "-map", "[mix]", "-ar", "48000", "-ac", "2", raw], { encoding: "utf8" });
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
  return { ok: true, integrated: f ? Number(f.input_i) : null, truePeak: f ? Number(f.input_tp) : null, silences: parseSilences(sil.stderr), duration: durationOf(out) };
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
  if (dead) removeReceipt(piece, "mix");
  if (dead) r.silences.forEach((s) => console.log(`dead air ${s.start}s to ${s.end ?? "end"}s (below -45 dB for 0.25 s)`));
  else { console.log("no dead air"); const pd = dirname(resolve(o.plan));
    const abs = (f) => (isAbsolute(f) ? f : resolve(pd, f));
    recordPass(piece, "mix", o.out, [resolve(o.plan), ...plan.vo.map((v) => abs(v.file)), abs(plan.bed), ...(plan.sfx ? [abs(plan.sfx)] : [])]); }
  process.exit(dead ? 1 : 0);
}

if (process.argv[1] && fileURLToPath(import.meta.url) === realpathSync(resolve(process.argv[1]))) main();
