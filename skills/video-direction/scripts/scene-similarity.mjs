#!/usr/bin/env node
// skills/video-direction/scripts/scene-similarity.mjs
// The scene-similarity gate (SKILL.md stage 5). Every 3D still of this piece is compared with
// every 3D still of every earlier piece, independent of colour: the same objects in a light
// palette and a dark palette, from another camera, still match. A FAIL blocks the render,
// because the scene is an earlier piece's image again.
// Usage: node scene-similarity.mjs <stills-dir> [<stills-dir> ...] --against <dir> [--against <dir> ...]
//          [--threshold 0.21] [--piece <dir>]
//        node scene-similarity.mjs <stills-dir> --first-piece [--piece <dir>]   (no earlier 3D yet)
// Exit 0 PASS, 1 FAIL, 2 usage error or not measured.
//
// How it compares: each still is made grayscale (and, for the earlier stills, also inverted),
// then Apple Vision's image feature print (featureprint.swift, compiled once with swiftc and
// cached) embeds it; the score is 1 minus the distance between two prints, taking the nearer of
// the earlier still and its inverse. Edge and gradient maps were tried first (grid correlation,
// oriented-gradient histograms, patch matching, spectra): they could tell the same framing
// apart, but not the same objects from another camera from a different scene made with the same
// lights, floor and camera height, so a learned embedding is used. Without macOS and swiftc the
// gate is not measured.
import { readdirSync, statSync, existsSync, mkdirSync, mkdtempSync, rmSync, readFileSync, realpathSync } from "node:fs";
import { join, resolve, relative } from "node:path";
import { tmpdir, homedir, platform } from "node:os";
import { createHash } from "node:crypto";
import { fileURLToPath } from "node:url";
import { spawnSync } from "node:child_process";
import { parseArgs, similarity, judge, IMAGE_RE } from "./scene-similarity-core.mjs";
import { pieceFromArgs, recordPass, removeReceipt } from "./receipts.mjs";

const here = fileURLToPath(new URL(".", import.meta.url));
const SWIFT_SRC = join(here, "featureprint.swift");
const USAGE = "usage: scene-similarity.mjs <stills-dir> --against <dir> [--against <dir> ...] [--threshold 0.21] [--piece <dir>] | <stills-dir> --first-piece";

const images = (dir) => readdirSync(dir).filter((f) => IMAGE_RE.test(f)).sort().map((f) => join(dir, f));

// The compiled helper, keyed by the source's hash so an edited helper is rebuilt.
export function featureprintBinary() {
  if (platform() !== "darwin") return { error: "Apple Vision is macOS only" };
  const src = readFileSync(SWIFT_SRC);
  const key = createHash("sha256").update(src).digest("hex").slice(0, 12);
  const cacheRoot = process.env.XDG_CACHE_HOME || join(homedir(), "Library", "Caches");
  const bin = join(cacheRoot, "video-direction", `featureprint-${key}`);
  if (existsSync(bin)) return { bin };
  mkdirSync(join(cacheRoot, "video-direction"), { recursive: true });
  const r = spawnSync("swiftc", ["-O", SWIFT_SRC, "-o", bin], { encoding: "utf8" });
  if (r.error) return { error: `swiftc is not available (${r.error.message}); install the Xcode command line tools` };
  if (r.status !== 0) return { error: `swiftc could not build the Vision helper:\n${r.stderr}` };
  return { bin };
}

function prep(src, out, invert) {
  const vf = `scale=640:-2,format=gray${invert ? ",negate" : ""}`;
  const r = spawnSync("ffmpeg", ["-v", "error", "-y", "-i", src, "-vf", vf, "-frames:v", "1", out], { encoding: "utf8" });
  if (r.error) throw Object.assign(new Error(`ffmpeg is not available (${r.error.message})`), { notMeasured: true });
  if (r.status !== 0) throw Object.assign(new Error(`ffmpeg could not read ${src}: ${r.stderr.trim()}`), { notMeasured: true });
  return out;
}

export function compare({ stills, against, threshold }) {
  const mine = stills.flatMap(images);
  const theirs = [...new Set(against.flatMap(images))].filter((p) => !mine.includes(p));
  if (mine.length === 0) return { notMeasured: true, errors: [`no PNG or JPG in ${stills.join(", ")}`] };
  if (theirs.length === 0) return { notMeasured: true, errors: [`no PNG or JPG in ${against.join(", ")} (pass --first-piece if no earlier piece has 3D stills)`] };
  const fp = featureprintBinary();
  if (fp.error) return { notMeasured: true, errors: [fp.error] };
  const tmp = mkdtempSync(join(tmpdir(), "scene-sim-"));
  try {
    const g = new Map();
    const inv = new Map();
    mine.forEach((p, i) => g.set(p, prep(p, join(tmp, `m${i}.png`), false)));
    theirs.forEach((p, i) => {
      g.set(p, prep(p, join(tmp, `t${i}.png`), false));
      inv.set(p, prep(p, join(tmp, `t${i}-inv.png`), true));
    });
    const r = spawnSync(fp.bin, [...g.values(), ...inv.values()], { encoding: "utf8", maxBuffer: 256 * 1024 * 1024 });
    if (r.status !== 0) return { notMeasured: true, errors: [`the Vision helper failed: ${(r.stderr || r.error?.message || "").trim()}`] };
    const { revision, prints } = JSON.parse(r.stdout);
    const pairs = [];
    for (const a of mine) for (const b of theirs) pairs.push({ a, b, score: similarity(prints[g.get(a)], prints[g.get(b)], prints[inv.get(b)]) });
    return { ...judge(pairs, threshold), mine, theirs, revision };
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
}

const show = (p) => {
  const r = relative(process.cwd(), p);
  return r.startsWith("..") ? p : r;
};

function main() {
  const argv = process.argv.slice(2);
  let args;
  try {
    args = parseArgs(argv);
    for (const d of [...args.stills, ...args.against]) if (!existsSync(d) || !statSync(d).isDirectory()) throw new Error(`not a folder: ${d}`);
  } catch (e) {
    console.log("SCENE-SIMILARITY usage: FAIL");
    console.log(`  ${e.message}`);
    console.log(`  ${USAGE}`);
    process.exit(2);
  }
  const piece = pieceFromArgs(argv, args.stills[0]);
  if (args.firstPiece) {
    const n = args.stills.flatMap(images).length;
    if (n === 0) {
      removeReceipt(piece, "scene-similarity");
      console.log("SCENE-SIMILARITY: not measured");
      console.log(`  no PNG or JPG in ${args.stills.join(", ")}`);
      process.exit(2);
    }
    console.log("SCENE-SIMILARITY: PASS");
    console.log(`  first piece: ${n} still(s), no earlier 3D stills to compare against`);
    recordPass(piece, "scene-similarity", args.stills[0], [], console.log, { firstPiece: true });
    return;
  }
  let r;
  try {
    r = compare(args);
  } catch (e) {
    r = { notMeasured: true, errors: [e.message] };
  }
  if (r.notMeasured) {
    removeReceipt(piece, "scene-similarity");
    console.log("SCENE-SIMILARITY: not measured");
    r.errors.forEach((e) => console.log(`  ${e}`));
    process.exit(2);
  }
  const fmt = (x) => x.toFixed(3);
  const pair = (p) => `${show(p.a)} ~ ${show(p.b)}`;
  console.log(`SCENE-SIMILARITY: ${r.pass ? "PASS" : "FAIL"}`);
  console.log(`  max ${fmt(r.max.score)}: ${pair(r.max)} (threshold ${args.threshold})`);
  console.log(`  ${r.count} pairs (${r.mine.length} x ${r.theirs.length}), p50 ${fmt(r.p50)}, p90 ${fmt(r.p90)}; Vision feature print revision ${r.revision}`);
  if (!r.pass) {
    for (const p of r.over) console.log(`  ${fmt(p.score)} ${pair(p)}`);
    console.log("  this scene shows an earlier piece's objects; design this piece's own scene from its concept.md (stage 1b) and rebuild it");
    removeReceipt(piece, "scene-similarity");
    process.exit(1);
  }
  recordPass(piece, "scene-similarity", args.stills[0], [...args.stills.slice(1).flatMap(images), ...r.theirs], console.log, { max: Number(fmt(r.max.score)), threshold: args.threshold });
}

if (process.argv[1] && fileURLToPath(import.meta.url) === realpathSync(resolve(process.argv[1]))) main();
