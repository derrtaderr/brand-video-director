// skills/video-direction/kit/runner-core.mjs
// Pure parts of the 3D kit runner: scene-folder checks (a past scene is refused), spec
// validation (a JSON-schema subset, the runner contract every scene keeps, and the scene's own
// optional cross-field rules), the per-shot command chain, and still-frame selection. Kept apart
// from run.mjs so all of it is unit-testable without Blender or ffmpeg.
import { readFileSync, existsSync, readdirSync, statSync, realpathSync } from "node:fs";
import { join, dirname, resolve, relative, isAbsolute, sep } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

// The craft library: common.py, emission_policy.py and this runner. build.py imports common.py
// from here, because the runner puts this folder on Blender's Python path.
export const KIT_DIR = dirname(fileURLToPath(import.meta.url));

// Finished scenes from earlier pieces. History and code examples of the craft; never run for a
// new piece, because the objects on screen are that earlier piece's idea.
export const PAST_SCENES_DIR = join(KIT_DIR, "past-scenes");

// A scene folder holds build.py and spec.schema.json, and optionally checks.mjs.
const isScene = (p) => existsSync(join(p, "build.py")) && existsSync(join(p, "spec.schema.json"));

export const PAST_SCENES = existsSync(PAST_SCENES_DIR)
  ? readdirSync(PAST_SCENES_DIR).map((d) => join(PAST_SCENES_DIR, d)).filter((p) => statSync(p).isDirectory() && isScene(p))
  : [];

const real = (p) => {
  try {
    return realpathSync(p);
  } catch {
    return resolve(p);
  }
};
const inside = (child, parent) => {
  const r = relative(parent, child);
  return r === "" || (!r.startsWith("..") && !isAbsolute(r));
};

export const PAST_SCENE_REFUSAL =
  "is an earlier piece's scene, kept in kit/past-scenes as history and as a code example of the craft. " +
  "Its objects and what they stand for were that piece's idea. Design this piece's scene from its own " +
  "concept.md and write it fresh as <piece>/3d/scene/build.py, using the kit's craft helpers.";

// Why a folder cannot be run as a scene, or null when it can. `allowPast` is for the kit's own
// tests, which keep the past scenes working as examples; it is not on the command line.
export function sceneProblem(dir, { allowPast = false } = {}) {
  const abs = real(dir);
  if (!existsSync(abs) || !statSync(abs).isDirectory()) return `scene folder ${dir} does not exist`;
  if (!isScene(abs)) return `scene folder ${dir} needs build.py and spec.schema.json`;
  if (allowPast) return null;
  if (inside(abs, real(PAST_SCENES_DIR))) return `${dir} ${PAST_SCENE_REFUSAL}`;
  // A copy is the same idea in a new folder, so it is refused the same way.
  const build = readFileSync(join(abs, "build.py"), "utf8");
  const copied = PAST_SCENES.find((p) => readFileSync(join(p, "build.py"), "utf8") === build);
  if (copied) return `${dir} is a copy of past-scenes/${copied.split(sep).pop()}, so it ${PAST_SCENE_REFUSAL}`;
  return null;
}

// Load a scene folder: its schema and its optional checks.mjs (export crossCheck(spec) => errors).
export async function loadScene(dir) {
  const abs = real(dir);
  const schema = JSON.parse(readFileSync(join(abs, "spec.schema.json"), "utf8"));
  const checks = join(abs, "checks.mjs");
  const mod = existsSync(checks) ? await import(pathToFileURL(checks).href) : {};
  if (mod.crossCheck !== undefined && typeof mod.crossCheck !== "function") throw new Error(`${checks}: crossCheck must be a function`);
  return { dir: abs, name: abs.split(sep).pop(), schema, crossCheck: mod.crossCheck };
}

const typeOf = (v) => (Array.isArray(v) ? "array" : v === null ? "null" : typeof v);

function checkType(want, v) {
  if (want === "integer") return Number.isInteger(v);
  if (want === "number") return typeof v === "number" && Number.isFinite(v);
  return typeOf(v) === want;
}

// The subset: type, required, properties, additionalType (every extra key's type), items,
// minimum, maximum, minItems, maxItems, pattern (+ patternName for the message),
// additionalProperties: false (an unknown key is an error, so a typo is never silently
// dropped), $ref "#name" into the schema's definitions.
function walk(node, v, path, defs, errors) {
  if (node.$ref) node = { ...defs[node.$ref.slice(1)], ...node, $ref: undefined };
  if (node.type && !checkType(node.type, v)) {
    const want = node.type === "integer" ? "number (an integer)" : node.type === "number" ? "number" : node.type;
    errors.push(`${path}: must be a ${want}, got ${JSON.stringify(v)}`);
    return;
  }
  if (typeof v === "number") {
    if (node.minimum !== undefined && v < node.minimum) errors.push(`${path}: ${v} is below the minimum ${node.minimum}`);
    if (node.maximum !== undefined && v > node.maximum) errors.push(`${path}: ${v} is above the maximum ${node.maximum}`);
  }
  if (typeof v === "string" && node.pattern && !new RegExp(node.pattern).test(v)) {
    errors.push(`${path}: ${JSON.stringify(v)} is not ${node.patternName || `a match for ${node.pattern}`}`);
  }
  if (Array.isArray(v)) {
    if (node.minItems !== undefined && v.length < node.minItems) errors.push(`${path}: needs at least ${node.minItems} item(s)`);
    if (node.maxItems !== undefined && v.length > node.maxItems) errors.push(`${path}: allows at most ${node.maxItems} item(s), got ${v.length}`);
    if (node.items) v.forEach((x, i) => walk(node.items, x, `${path}[${i}]`, defs, errors));
  }
  if (typeOf(v) === "object") {
    for (const k of node.required || []) if (!(k in v)) errors.push(`${path}.${k}: required`);
    const props = node.properties || {};
    for (const [k, x] of Object.entries(v)) {
      if (props[k]) walk(props[k], x, `${path}.${k}`, defs, errors);
      else if (node.additionalProperties === false) errors.push(`${path}.${k}: unknown key (allowed: ${Object.keys(props).join(", ")})`);
      else if (node.additionalType) walk({ type: node.additionalType }, x, `${path}.${k}`, defs, errors);
    }
  }
}

// The runner contract every scene keeps, whatever its schema says: shots is an object of
// {frames: integer >= 1}, and checkpoints (optional) name real shots and stay inside them.
function contractErrors(spec) {
  if (typeOf(spec.shots) !== "object" || Object.keys(spec.shots).length === 0) return ["shots: required, an object of {<name>: {frames: N}} (the runner renders one shot per key)"];
  const errors = [];
  for (const [name, shot] of Object.entries(spec.shots)) {
    if (typeOf(shot) !== "object" || !Number.isInteger(shot.frames) || shot.frames < 1) errors.push(`shots.${name}.frames: required, an integer of at least 1`);
  }
  if (errors.length || spec.checkpoints === undefined) return errors;
  if (typeOf(spec.checkpoints) !== "object") return ["checkpoints: must be an object of {<shot>: [frame, ...]}"];
  for (const [name, frames] of Object.entries(spec.checkpoints)) {
    const shot = spec.shots[name];
    if (!shot) {
      errors.push(`checkpoints.${name}: no such shot (shots are ${Object.keys(spec.shots).join(", ")})`);
      continue;
    }
    if (!Array.isArray(frames)) {
      errors.push(`checkpoints.${name}: must be an array of frames`);
      continue;
    }
    for (const f of frames) if (f > shot.frames) errors.push(`checkpoints.${name}: frame ${f} is past the shot's ${shot.frames} frames`);
  }
  return errors;
}

export function validateSpec(scene, spec) {
  if (!scene || !scene.schema) return ["validateSpec needs a loaded scene (loadScene(dir))"];
  const schema = scene.schema;
  const errors = [];
  walk(schema, spec, "spec", schema.definitions || {}, errors);
  // Strip the leading "spec." so messages read as the key path a person edits.
  const clean = errors.map((e) => e.replace(/^spec\./, ""));
  if (clean.length) return clean;
  const contract = contractErrors(spec);
  if (contract.some((e) => e.startsWith("shots"))) return contract;
  return [...contract, ...(scene.crossCheck ? scene.crossCheck(spec) : [])];
}

// Checkpoints inside the rendered range; if none survive (a truncated test render), the last frame.
export function stillFrames(checkpoints, rendered) {
  const kept = (checkpoints || []).filter((f) => f >= 1 && f <= rendered);
  if (kept.length < (checkpoints || []).length || kept.length === 0) {
    if (!kept.includes(rendered)) kept.push(rendered);
  }
  return kept;
}

export const pad4 = (n) => String(n).padStart(4, "0");

// The three external steps for one shot. Blender runs with --factory-startup so a user's
// add-ons and startup file never leak into a build, and --python-exit-code 1 because
// Blender otherwise exits 0 when build.py raises. The --python-expr before -P puts the kit
// folder on Python's path, so a scene written anywhere (normally <piece>/3d/scene/) can
// `import common` and `import emission_policy`.
// topFade (spec.top_fade): the top fraction of the frame fades into `canvas` at encode, one
// generated gradient overlaid on every frame (overlay repeats its single frame).
export function topFadeFilter(topFade, canvas, height = 1080) {
  const rows = Math.round(topFade * height);
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(canvas.slice(i, i + 2), 16));
  return `color=c=black:s=1920x${height}:d=1:r=1,format=rgba,geq=r=${r}:g=${g}:b=${b}:a='if(lt(Y\\,${rows})\\,255*(1-Y/${rows})\\,0)'[fade];[0:v][fade]overlay=format=auto,format=yuv420p[v]`;
}

export const pathExpr = (kitDir) => `import sys; sys.path.insert(0, ${JSON.stringify(kitDir)})`;

export function shotCommands({ sceneDir, specPath, shot, out, blender, kitDir = KIT_DIR, frames, samples, topFade, canvas }) {
  const blend = join(out, `${shot}.blend`);
  const framesDir = join(out, `${shot}-frames`);
  const overrides = [];
  if (frames !== undefined) overrides.push("--frames", String(frames));
  if (samples !== undefined) overrides.push("--samples", String(samples));
  const fade = topFade > 0 && canvas ? ["-filter_complex", topFadeFilter(topFade, canvas), "-map", "[v]"] : [];
  return {
    blend,
    framesDir,
    mp4: join(out, `${shot}.mp4`),
    stillsDir: join(out, `${shot}-stills`),
    build: {
      cmd: blender,
      args: ["-b", "--factory-startup", "--python-exit-code", "1", "--python-expr", pathExpr(kitDir), "-P", join(sceneDir, "build.py"), "--", specPath, blend, "--shot", shot, "--frames-dir", framesDir, ...overrides],
    },
    render: { cmd: blender, args: ["-b", "--factory-startup", blend, "-a"] },
    encode: {
      cmd: "ffmpeg",
      args: ["-v", "error", "-y", "-framerate", "30", "-start_number", "1", "-i", join(framesDir, "f_%04d.png"), ...fade, "-c:v", "libx264", "-crf", "16", "-pix_fmt", "yuv420p", "-r", "30", join(out, `${shot}.mp4`)],
    },
  };
}

export function parseArgs(argv) {
  const pos = [];
  const o = {};
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a.startsWith("--")) o[a.slice(2)] = argv[++i];
    else pos.push(a);
  }
  if (pos.length < 2) throw new Error("usage: run.mjs <scene-dir> <spec.json> --out <dir> [--frames N] [--samples N] [--shot name] [--blender path] [--piece dir]");
  if (!o.out) throw new Error("--out <dir> is required");
  const r = { scene: pos[0], spec: pos[1], out: o.out };
  for (const k of ["frames", "samples"]) {
    if (o[k] === undefined) continue;
    const n = Number(o[k]);
    if (!Number.isInteger(n) || n < 1) throw new Error(`--${k} must be a positive integer, got ${o[k]}`);
    r[k] = n;
  }
  if (o.blender) r.blender = o.blender;
  if (o.shot) r.shot = o.shot;
  if (o.piece) r.piece = o.piece;
  return r;
}
