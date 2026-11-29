#!/usr/bin/env node
// skills/video-direction/kit/run.mjs
// The headless 3D kit runner. For each shot in the spec: build the scene with the scene
// folder's build.py, render its frames, encode <shot>.mp4, and pull the checkpoint stills.
// Usage: node run.mjs <scene-dir> <spec.json> --out <dir> [--frames N] [--samples N] [--shot name] [--blender path] [--piece <dir>]
// <scene-dir> holds build.py + spec.schema.json (+ optional checks.mjs), written fresh for this
// piece, normally <piece>/3d/scene/. A folder under kit/past-scenes/ (or a copy of one) is refused.
// A full render (no --frames/--samples/--shot) writes <piece>/receipts/kit.json (piece inferred from --out).
// Exit 0 PASS, 1 FAIL, 2 usage error or not measured (no Blender).
//   --frames N   render only frames 1..N (timing is unchanged; for fast tests)
//   --samples N  EEVEE render samples (default 64)
import { readFileSync, mkdirSync, rmSync, existsSync, readdirSync, realpathSync } from "node:fs";
import { resolve, join } from "node:path";
import { fileURLToPath } from "node:url";
import { spawnSync } from "node:child_process";
import { validateSpec, shotCommands, stillFrames, parseArgs, pad4, sceneProblem, loadScene } from "./runner-core.mjs";
import { inferPiece, recordPass, removeReceipt } from "../scripts/receipts.mjs";

// The name in the verdict line: the scene folder as given, so "KIT video-work/x/3d/scene: PASS".
const label = (dir) => dir.replace(/\/+$/, "");

const DEFAULT_BLENDER = process.env.BLENDER || "/Applications/Blender.app/Contents/MacOS/Blender";

function step(label, { cmd, args }) {
  const r = spawnSync(cmd, args, { encoding: "utf8", maxBuffer: 64 * 1024 * 1024 });
  if (r.error) throw new Error(`${label}: could not run ${cmd} (${r.error.message})`);
  const log = `${r.stdout || ""}${r.stderr || ""}`;
  // Blender exits 0 even when a -P script raises, so its traceback is the failure signal.
  if (r.status !== 0 || /Traceback \(most recent call last\)|^Error: /m.test(log)) {
    throw new Error(`${label} failed (exit ${r.status}):\n${log.split("\n").slice(-25).join("\n")}`);
  }
  return log;
}

// allowPast is for the kit's own tests (the past scenes stay working code examples); the
// command line has no way to set it.
export async function runKit({ scene: sceneDir, spec: specPath, out, frames, samples, shot: only, blender = DEFAULT_BLENDER, allowPast = false }) {
  const problem = sceneProblem(sceneDir, { allowPast });
  if (problem) return { ok: false, errors: [problem] };
  const scene = await loadScene(sceneDir);
  const absSpec = resolve(specPath);
  const spec = JSON.parse(readFileSync(absSpec, "utf8"));
  const errors = validateSpec(scene, spec);
  if (errors.length) return { ok: false, errors };
  if (!existsSync(blender)) return { ok: false, notMeasured: true, errors: [`Blender not found at ${blender} (pass --blender)`] };
  const absOut = resolve(out);
  mkdirSync(absOut, { recursive: true });
  const shots = Object.keys(spec.shots).filter((s) => !only || s === only);
  if (shots.length === 0) return { ok: false, errors: [`no shot named "${only}"`] };
  const results = [];
  for (const shot of shots) {
    const c = shotCommands({ sceneDir: scene.dir, specPath: absSpec, shot, out: absOut, blender, frames, samples, topFade: spec.top_fade, canvas: spec.palette?.canvas });
    rmSync(c.framesDir, { recursive: true, force: true });
    rmSync(c.stillsDir, { recursive: true, force: true });
    step(`${shot}: build`, c.build);
    step(`${shot}: render`, c.render);
    const rendered = readdirSync(c.framesDir).filter((f) => /^f_\d{4}\.png$/.test(f)).length;
    const expected = Math.min(frames ?? spec.shots[shot].frames, spec.shots[shot].frames);
    if (rendered !== expected) throw new Error(`${shot}: rendered ${rendered} frames, expected ${expected}`);
    step(`${shot}: encode`, c.encode);
    mkdirSync(c.stillsDir, { recursive: true });
    const picks = stillFrames(spec.checkpoints[shot], rendered);
    for (const f of picks) {
      step(`${shot}: still ${f}`, {
        cmd: "ffmpeg",
        args: ["-v", "error", "-y", "-i", c.mp4, "-vf", `select=eq(n\\,${f - 1})`, "-frames:v", "1", "-update", "1", join(c.stillsDir, `${shot}-f${pad4(f)}.png`)],
      });
    }
    results.push({ shot, mp4: c.mp4, frames: rendered, stills: picks.map((f) => join(c.stillsDir, `${shot}-f${pad4(f)}.png`)) });
  }
  return { ok: true, results };
}

async function main() {
  let args;
  try {
    args = parseArgs(process.argv.slice(2));
  } catch (e) {
    console.log("KIT usage: FAIL");
    console.error(e.message);
    process.exit(2);
  }
  const piece = args.piece ? resolve(args.piece) : inferPiece(args.out);
  let r;
  try {
    r = await runKit(args);
  } catch (e) {
    removeReceipt(piece, "kit");
    console.log(`KIT ${label(args.scene)}: FAIL`);
    console.error(e.message);
    process.exit(1);
  }
  if (!r.ok) {
    removeReceipt(piece, "kit");
    console.log(`KIT ${label(args.scene)}: ${r.notMeasured ? "not measured" : "FAIL"}`);
    r.errors.forEach((e) => console.log(`  ${e}`));
    process.exit(r.notMeasured ? 2 : 1);
  }
  for (const s of r.results) {
    console.log(`  ${s.shot}: ${s.mp4} (${s.frames} frames)`);
    s.stills.forEach((p) => console.log(`    still ${p}`));
  }
  console.log(`KIT ${label(args.scene)}: PASS`);
  // A partial render (--frames, --samples, --shot) is a test, never the shipped shots: it earns
  // no receipt, and since it overwrote shots in --out it voids any earlier one.
  if (args.frames === undefined && args.samples === undefined && args.shot === undefined) {
    recordPass(piece, "kit", args.out);
  } else removeReceipt(piece, "kit");
}

// fileURLToPath decodes %20 and friends, so a path with a space still runs main().
if (process.argv[1] && fileURLToPath(import.meta.url) === realpathSync(resolve(process.argv[1]))) await main();
