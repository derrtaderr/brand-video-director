#!/usr/bin/env node
// skills/video-direction/scripts/contact-sheet.mjs
// Packs QC stills into review contact sheets, sheet-<k>.jpg, 4x2 tiles of 480px each, in
// time order. A short last sheet is padded by repeating its final tile (never blank tiles, so
// the reviewer is not left wondering whether a tile failed to render).
// Usage: node contact-sheet.mjs <stills-dir> --out <dir> [--plan <name-seconds.tsv>]
import { readdirSync, readFileSync, mkdirSync, existsSync } from "node:fs";
import { join } from "node:path";
import { spawnSync } from "node:child_process";
import { orderStills, parsePlanTsv, chunkSheets, missingStills, sheetLayout, xstackLayout, TILE_W, COLS, ROWS } from "./contact-sheet-core.mjs";

const USAGE = "usage: contact-sheet.mjs <stills-dir> --out <dir> [--plan <tsv>]";
const args = process.argv.slice(2);
const flag = (n) => (args.includes(n) ? args[args.indexOf(n) + 1] : null);
const dir = args.find((a, i) => !a.startsWith("--") && !["--out", "--plan"].includes(args[i - 1]));
const out = flag("--out");
const planFile = flag("--plan");

function fail(msg) {
  console.log(`CONTACT-SHEET ${dir ?? "(none)"}: FAIL`);
  console.log(msg);
  process.exit(1);
}

if (!dir || !out) { console.log("CONTACT-SHEET usage: FAIL"); console.error(USAGE); process.exit(2); }
if (!existsSync(dir)) fail(`stills dir not found: ${dir}`);
if (planFile && !existsSync(planFile)) fail(`plan file not found: ${planFile}`);

const files = readdirSync(dir).filter((f) => /\.(png|jpe?g)$/i.test(f));
if (!files.length) fail(`no stills (png/jpg) in ${dir}`);
const plan = planFile ? parsePlanTsv(readFileSync(planFile, "utf8")) : null;
if (plan) {
  const missing = missingStills(files, plan);
  if (missing.length) fail(`${missing.length} planned stills have no file in ${dir}: ${missing.join(", ")}`);
}
const ordered = orderStills(files, plan);
const sheets = chunkSheets(ordered);
mkdirSync(out, { recursive: true });

const written = [];
sheets.forEach((tiles, k) => {
  const target = join(out, `sheet-${k + 1}.jpg`);
  const real = tiles.filter(Boolean);
  const inputs = real.flatMap((f) => ["-i", join(dir, f)]);
  const scale = tiles.map((f, i) => (f ? `[${real.indexOf(f)}:v]scale=${TILE_W}:-2[s${i}]` : `[0:v]scale=${TILE_W}:-2,drawbox=x=0:y=0:w=iw:h=ih:color=black:t=fill[s${i}]`)).join(";");
  const stack = `${tiles.map((_, i) => `[s${i}]`).join("")}xstack=inputs=${tiles.length}:layout=${xstackLayout()}[v]`;
  const r = spawnSync("ffmpeg", ["-y", "-v", "error", ...inputs, "-filter_complex", `${scale};${stack}`, "-map", "[v]", "-frames:v", "1", "-q:v", "3", target], { encoding: "utf8" });
  if (r.error || r.status !== 0) fail(`ffmpeg failed on sheet ${k + 1}: ${r.error?.message ?? r.stderr}`);
  written.push(target);
});

const { sheets: n, grid } = sheetLayout(ordered.length);
console.log(`CONTACT-SHEET ${dir}: PASS`);
console.log(`${ordered.length} stills, ${n} sheets, ${grid[0]}x${grid[1]} grid, ${TILE_W}px tiles`);
sheets.forEach((tiles, k) => console.log(`${written[k]}\t${[...new Set(tiles.filter(Boolean))].join(" ")}`));
