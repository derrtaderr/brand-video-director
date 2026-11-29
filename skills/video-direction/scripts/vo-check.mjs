#!/usr/bin/env node
// skills/video-direction/scripts/vo-check.mjs
// Transcribes each VO mp3 with whisper-cli and fails a line whose brand or key term is misheard.
// Usage: node vo-check.mjs <vo-dir> --lines lines.json --terms "Brand,Key term" [--piece <dir>]
// Exit 0 PASS, 1 FAIL, 2 usage error or not measured (no whisper model, ffmpeg or whisper-cli failed).
// A PASS writes <piece>/receipts/vo-check.json (piece inferred from <vo-dir> when --piece is absent).
import { readFileSync, existsSync, mkdtempSync, readdirSync } from "node:fs";
import { tmpdir, homedir } from "node:os";
import { join } from "node:path";
import { spawnSync } from "node:child_process";
import { termMisses } from "./vo-check-core.mjs";
import { pieceFromArgs, recordPass, removeReceipt } from "./receipts.mjs";

const USAGE = 'usage: vo-check.mjs <vo-dir> --lines lines.json --terms "Brand,Key term" [--piece video-work/<slug>]';
const argv = process.argv.slice(2);
let dir, linesPath, terms = [];
for (let i = 0; i < argv.length; i++) {
  if (argv[i] === "--lines") linesPath = argv[++i];
  else if (argv[i] === "--terms") terms = (argv[++i] ?? "").split(",").map((t) => t.trim()).filter(Boolean);
  else if (argv[i] === "--piece") i++;
  else if (!argv[i].startsWith("--")) dir ??= argv[i];
}
const usage = (msg) => { console.log("VO usage: FAIL"); if (msg) console.error(msg); console.error(USAGE); process.exit(2); };
if (!dir || !linesPath || !terms.length) usage();
const piece = pieceFromArgs(argv, dir);
const bail = (msg) => { removeReceipt(piece, "vo-check"); console.log(`VO ${dir}: not measured: ${msg}`); process.exit(2); };
if (!existsSync(linesPath)) { removeReceipt(piece, "vo-check"); usage(`vo-check.mjs: no such file: ${linesPath}`); }

const lines = JSON.parse(readFileSync(linesPath, "utf8")).lines ?? [];
if (!lines.length) { removeReceipt(piece, "vo-check"); console.log(`VO ${dir}: FAIL (lines.json has no lines)`); process.exit(1); }
const model = join(homedir(), ".cache/whisper-models/ggml-small.en.bin");
if (!existsSync(model)) bail(`whisper model missing at ${model}`);

const tmp = mkdtempSync(join(tmpdir(), "vo-check-"));
const misses = [];
for (const { id, text } of lines) {
  const mp3 = join(dir, `${id}.mp3`);
  if (!existsSync(mp3)) { misses.push(`${id}: missing ${id}.mp3`); continue; }
  const wav = join(tmp, `${id}.wav`);
  const c = spawnSync("ffmpeg", ["-v", "error", "-y", "-i", mp3, "-ar", "16000", "-ac", "1", wav], { encoding: "utf8" });
  if (c.error || c.status !== 0) bail(`ffmpeg failed on ${id} ${c.error?.message ?? c.stderr}`);
  const w = spawnSync("whisper-cli", ["-m", model, "-f", wav, "-nt"], { encoding: "utf8" });
  if (w.error || w.status !== 0) bail(`whisper-cli failed on ${id} ${w.error?.message ?? w.stderr}`);
  const heard = w.stdout.trim();
  const m = termMisses(text, heard, terms);
  if (m.length) misses.push(`${id}: missed ${m.join(", ")} (heard: "${heard}")`);
}
console.log(misses.length ? `VO ${dir}: FAIL (${misses.length} line(s))` : `VO ${dir}: PASS`);
for (const m of misses) console.log(`  ${m}`);
if (misses.length) removeReceipt(piece, "vo-check"); else recordPass(piece, "vo-check", dir);
process.exit(misses.length ? 1 : 0);
