#!/usr/bin/env node
// skills/video-direction/scripts/motion-pixels.mjs
// The pixel motion gate. Runs in QC, on the rendered MP4. The motion critic counts the
// animation the composition declares; this measures whether the rendered picture actually
// changes. A tween that targets nothing, a timeline that never played, a beat that sits on
// one frame: all pass a critic that reads declarations and a reviewer who reads stills.
// Usage: node motion-pixels.mjs <rendered.mp4> --piece video-work/<slug> [--brand motion-brand.md] [--max-freeze 2] [--allow beat-<n>...]
// Exit 0 PASS, 1 FAIL, 2 usage error or not measured (ffprobe or ffmpeg could not read the file).
import { readFileSync, writeFileSync, existsSync } from "node:fs";
import { join, dirname, resolve } from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { parseArchetypeFloors, parseBrandMotion, resolveFloor } from "./floors.mjs";
import { parseComposition } from "./composition.mjs";
import { archetypeOf, parseFreezes, judgePixels } from "./motion-pixels-core.mjs";
import { recordPass, removeReceipt } from "./receipts.mjs";

const here = dirname(fileURLToPath(import.meta.url));
const USAGE = "usage: motion-pixels.mjs <rendered.mp4> --piece video-work/<slug> [--brand motion-brand.md] [--max-freeze 2] [--allow beat-<n>...]";
// A freeze is 0.5s or longer with frame-to-frame noise under -60dB.
const DETECT = "freezedetect=n=-60dB:d=0.5";

function parseArgs(argv) {
  const out = { mp4: null, piece: null, brand: null, maxFreeze: 2, allow: [] };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === "--piece") out.piece = argv[++i];
    else if (a === "--brand") out.brand = argv[++i];
    else if (a === "--max-freeze") out.maxFreeze = Number(argv[++i]);
    else if (a === "--allow") {
      while (i + 1 < argv.length && !argv[i + 1].startsWith("--")) out.allow.push(argv[++i]);
    } else if (!a.startsWith("--") && !out.mp4) out.mp4 = a;
  }
  return out;
}

const { mp4, piece, brand: brandPath, maxFreeze, allow } = parseArgs(process.argv.slice(2));
if (!mp4 || !piece || !existsSync(mp4) || !Number.isFinite(maxFreeze)) {
  console.log("MOTION PIXELS usage: FAIL");
  if (mp4 && !existsSync(mp4)) console.error(`motion-pixels.mjs: no such file: ${mp4}`);
  console.error(USAGE);
  process.exit(2);
}

function finish(archetype, result, extra = {}) {
  const record = { file: mp4, piece, archetype, pass: result.pass, checks: result.checks, maxFreeze, allow, ...extra, at: new Date().toISOString() };
  writeFileSync(join(dirname(mp4), "motion-pixels.json"), JSON.stringify(record, null, 2));
  const notMeasured = !result.pass && result.checks.some((c) => c.name === "measured" && !c.pass);
  console.log(`MOTION PIXELS ${archetype}: ${result.pass ? "PASS" : notMeasured ? "not measured" : "FAIL"}`);
  for (const c of result.checks) console.log(`  [${c.pass ? "ok" : "FAIL"}] ${c.name}: ${c.evidence}`);
  for (const n of extra.notes ?? []) console.log(`  note: ${n}`);
  // The receipt hashes the mp4 it measured; review-pack also checks it is the render under review.
  if (result.pass) recordPass(resolve(piece), "motion-pixels", resolve(mp4));
  else removeReceipt(resolve(piece), "motion-pixels");
  process.exit(result.pass ? 0 : notMeasured ? 2 : 1);
}
const fail = (archetype, name, evidence, extra) => finish(archetype, { pass: false, checks: [{ name, pass: false, evidence }] }, extra);

const stylePath = join(piece, "style.md");
if (!existsSync(stylePath)) fail("(unknown)", "inputs", "missing style.md; a piece needs style.md and composition/index.html");
const archetype = archetypeOf(readFileSync(stylePath, "utf8")) ?? "(unknown)";

if (brandPath && !existsSync(brandPath)) fail(archetype, "inputs", `--brand ${brandPath} does not exist`);
const floors = parseArchetypeFloors(readFileSync(join(here, "..", "references", "style-archetypes.md"), "utf8"));
const base = floors.get(archetype);
if (!base) fail(archetype, "archetype", `"${archetype}" has no motion floor in style-archetypes.md; name the archetype in style.md as "**Style from the roster:** <name>."`);
const { floor, notes } = resolveFloor(base, brandPath ? parseBrandMotion(readFileSync(brandPath, "utf8")) : null);

const indexPath = join(piece, "composition", "index.html");
if (!existsSync(indexPath)) fail(archetype, "inputs", "missing composition/index.html; a piece needs style.md and composition/index.html", { notes });
const { clips } = parseComposition(readFileSync(indexPath, "utf8"));
const unknown = allow.filter((id) => !clips.some((c) => c.id === id));
if (unknown.length) fail(archetype, "inputs", `--allow names no beat in the composition: ${unknown.join(", ")} (beats are ${clips.map((c) => c.id).join(", ") || "none"})`, { notes });

const probe = spawnSync("ffprobe", ["-v", "error", "-show_entries", "format=duration", "-of", "default=nw=1:nk=1", mp4], { encoding: "utf8" });
const duration = Number((probe.stdout ?? "").trim());
if (probe.error || probe.status !== 0 || !(duration > 0)) fail(archetype, "measured", `not measured: ffprobe could not read the duration of ${mp4} (${probe.error?.message ?? (probe.stderr || "").trim().split("\n").pop()})`, { notes });

const detect = spawnSync("ffmpeg", ["-hide_banner", "-nostats", "-i", mp4, "-vf", DETECT, "-map", "0:v:0", "-f", "null", "-"], { encoding: "utf8", maxBuffer: 64 * 1024 * 1024 });
if (detect.error || detect.status !== 0) fail(archetype, "measured", `not measured: ffmpeg freezedetect failed on ${mp4} (${detect.error?.message ?? (detect.stderr || "").trim().split("\n").pop()})`, { notes });

const freezes = parseFreezes(detect.stderr, duration);
const result = judgePixels({ freezes, duration, clips, deadZone: floor.deadZone, maxFreeze, allow });
finish(archetype, result, { duration, freezes, beats: result.beats, frozenSeconds: result.frozenSeconds, share: result.share, floor, notes });
