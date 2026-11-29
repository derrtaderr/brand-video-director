// skills/video-direction/scripts/receipts.mjs
// Gate receipts. A gate that passes writes <piece>/receipts/<gate>.json, and review-pack
// refuses to build a pack while a required one is missing, so a step cannot be skipped by
// simply not running it. Receipts live outside review/ because review-pack clears that
// folder on every run. Each receipt carries the sha256 of the files the gate judged, and
// review-pack recomputes it: a file edited after its PASS makes the receipt stale. A gate
// that FAILs or cannot measure deletes its receipt, so an old PASS never outlives a new fail.
import { existsSync, mkdirSync, readFileSync, writeFileSync, statSync, readdirSync, rmSync } from "node:fs";
import { createHash } from "node:crypto";
import { basename, dirname, join, resolve } from "node:path";

// The piece is the nearest folder at or above `target` that holds a composition/ folder.
export function inferPiece(target) {
  let d = resolve(target);
  try { if (existsSync(d) && !statSync(d).isDirectory()) d = dirname(d); } catch { /* fall through */ }
  for (;;) {
    if (existsSync(join(d, "composition")) && statSync(join(d, "composition")).isDirectory()) return d;
    const up = dirname(d);
    if (up === d) return null;
    d = up;
  }
}

export function pieceFromArgs(argv, target) {
  const i = argv.indexOf("--piece");
  if (i !== -1 && argv[i + 1]) return resolve(argv[i + 1]);
  return target ? inferPiece(target) : null;
}

const isDir = (p) => existsSync(p) && statSync(p).isDirectory();
const listExt = (dir, re) => (isDir(dir) ? readdirSync(dir).filter((f) => re.test(f)).sort().map((f) => join(dir, f)) : []);

// The files a gate judged, from its target: the composition's index.html for the source
// gates, the mastered track for mix, every vo/*.mp3 for vo-check, the shot mp4s for kit, the
// stills for scene-similarity,
// composition/index.html for the motion critic, the rendered mp4 for motion-pixels.
export function gatedFiles(gate, target) {
  const t = resolve(target);
  if (gate === "css-collision" || gate === "unfilled") return [isDir(t) ? join(t, "index.html") : t];
  if (gate === "vo-check") return listExt(t, /\.mp3$/i);
  if (gate === "kit") return listExt(t, /\.mp4$/i);
  if (gate === "scene-similarity") return listExt(t, /\.(png|jpe?g)$/i);
  return [t];
}

// sha256 over each file's name and bytes, in order; a missing file hashes as MISSING.
export function hashFiles(files) {
  const h = createHash("sha256");
  for (const f of files) {
    h.update(`${basename(f)}\0`);
    h.update(existsSync(f) && !isDir(f) ? readFileSync(f) : Buffer.from("MISSING"));
    h.update("\0");
  }
  return h.digest("hex");
}

// `inputs`: extra files the verdict depends on (mix passes its plan, every VO file, the bed
// and the sfx bus). They are stored as absolute paths and re-hashed with the target's files,
// so regenerating one input without re-running the gate makes the receipt stale.
// `data`: the gate's own numbers, stored in the receipt beside the hashes (mix: levels, bed gate).
export function writeReceipt(piece, gate, target, inputs = [], data = null) {
  if (!piece) return null;
  const dir = join(piece, "receipts");
  mkdirSync(dir, { recursive: true });
  const file = join(dir, `${gate}.json`);
  const extra = inputs.map((f) => resolve(f));
  const files = [...gatedFiles(gate, target), ...extra];
  const receipt = { gate, result: "PASS", at: new Date().toISOString(), target: resolve(target), files: files.map((f) => basename(f)), inputs: extra, sha256: hashFiles(files), ...(data || {}) };
  writeFileSync(file, JSON.stringify(receipt, null, 2) + "\n");
  return file;
}

// A gate that PASSes calls this: it writes the receipt and says where, or, when no piece
// was found (nothing above the target holds composition/ yet, and no --piece was given),
// says so out loud. A silent PASS with no receipt is how review-pack later blocks a piece
// whose gates all passed.
export function recordPass(piece, gate, target, inputs = [], log = console.log, data = null) {
  if (!piece) { log("no receipt: piece not found, pass --piece"); return null; }
  const file = writeReceipt(piece, gate, target, inputs, data);
  log(`receipt ${file}`);
  return file;
}

// A gate that FAILs or cannot measure calls this, so no earlier PASS survives it.
export function removeReceipt(piece, gate) {
  if (!piece) return false;
  const file = join(piece, "receipts", `${gate}.json`);
  if (!existsSync(file)) return false;
  rmSync(file);
  return true;
}

const read = (f) => (existsSync(f) ? readFileSync(f, "utf8") : "");

// A beat-table row (| <n> | ...) whose text says 3D.
export function boardsDeclare3D(boards) {
  return boards.split("\n").some((l) => /^\|\s*\d+\s*\|/.test(l) && /\b3D\b/.test(l));
}

// The treatment's audio mode names a voice-over (and does not negate it). Read loosely, any
// "Audio mode" label (bold, heading, plain "Audio mode:") up to the next blank line, because
// this is only the secondary signal: the VO files on disk are the primary one.
export function treatmentIsVO(treatment) {
  const m = /audio mode\W*([\s\S]*?)(?:\n\s*\n|$)/i.exec(treatment);
  if (!m) return false;
  const text = m[1].replace(/\bno\s+(VO|voice-?over|narration)\b/gi, "");
  return /\b(VO|voice-?over|narration|narrated)\b/i.test(text);
}

export function requiredReceipts(piece) {
  const req = ["css-collision", "unfilled"];
  // A 3D beat is rendered by the kit and then compared with every earlier piece's 3D stills.
  if (boardsDeclare3D(read(join(piece, "boards.md")))) req.push("kit", "scene-similarity");
  // VO built here is checked and mastered here. Primary signal: any vo/*.mp3 on disk,
  // whatever the treatment calls it. Secondary: a treatment whose audio mode says VO, with
  // the stage-3 script (vo/lines.json) written. A drop-in finished track in
  // composition/audio/ with no vo/ files skips both, by design.
  const voFiles = listExt(join(piece, "vo"), /\.mp3$/i).length > 0;
  if (voFiles || (treatmentIsVO(read(join(piece, "treatment.md"))) && existsSync(join(piece, "vo", "lines.json")))) req.push("vo-check", "mix");
  // The motion critic (on composition/index.html) and the pixel motion gate (on the render)
  // run on every piece.
  req.push("motion-floor", "motion-pixels");
  return req;
}

// Each required gate with no usable receipt: its name when missing or not a PASS,
// "stale: <gate>" when the gated files changed since the PASS.
// The receipt a gate wrote, or null.
export function readReceipt(piece, gate) {
  const f = join(piece, "receipts", `${gate}.json`);
  try { return existsSync(f) ? JSON.parse(readFileSync(f, "utf8")) : null; } catch { return null; }
}

export function missingReceipts(piece) {
  const out = [];
  for (const g of requiredReceipts(piece)) {
    const f = join(piece, "receipts", `${g}.json`);
    let r = null;
    try { r = existsSync(f) ? JSON.parse(readFileSync(f, "utf8")) : null; } catch { r = null; }
    if (!r || r.result !== "PASS") { out.push(g); continue; }
    if (!r.target || r.sha256 !== hashFiles([...gatedFiles(g, r.target), ...(r.inputs ?? [])])) out.push(`stale: ${g}`);
  }
  return out;
}
