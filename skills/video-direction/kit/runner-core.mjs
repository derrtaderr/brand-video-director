// skills/video-direction/kit/runner-core.mjs
// Pure parts of the 3D kit runner: spec validation (a JSON-schema subset plus each type's
// cross-field rules), the per-shot command chain, and still-frame selection. Kept apart from
// run.mjs so all of it is unit-testable without Blender or ffmpeg.
import { readFileSync, existsSync, readdirSync, statSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

export const KIT_DIR = dirname(fileURLToPath(import.meta.url));

// A kit type is a folder holding build.py and spec.schema.json.
export const KIT_TYPES = readdirSync(KIT_DIR).filter((d) => {
  const p = join(KIT_DIR, d);
  return statSync(p).isDirectory() && existsSync(join(p, "build.py")) && existsSync(join(p, "spec.schema.json"));
});

function loadSchema(type) {
  return JSON.parse(readFileSync(join(KIT_DIR, type, "spec.schema.json"), "utf8"));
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

const ascending = (xs) => xs.every((x, i) => i === 0 || x > xs[i - 1]);

// stream-from-log copy timing, mirrored from TRAVEL in stream-from-log/build.py: a copy is
// fully grown `appear` frames after its commit and lands `land` frames after it; the next copy
// on the same log needs `clear` frames so it does not appear on top of the previous one (grow 6
// + the frames to slide its own length off the log start, ~4).
// `deadline` is which of those must fit inside the shot. The mechanism proves each commit, so
// every copy must land. The payoff is an ongoing stream that fades into the logo, so copies may
// still be in flight at the end; each only has to appear.
export const STREAM_TIMING = {
  mechanism: { appear: 4 + 6, land: 4 + 6 + 26 + 8 + 8, clear: 10, deadline: "land" },
  payoff: { appear: 3 + 6, land: 3 + 6 + 24 + 7 + 7, clear: 10, deadline: "appear" },
};

// boundary-check request timing, derived from boundary-check/timing.json, the same file build.py
// moves the requests by. A request is fully grown `appear` frames after it leaves the source; its
// outcome is complete `outcome` frames after (a pass has landed on the destination; a stop has
// turned the blocked colour, held in the gate and sunk away). The next request on a lane needs
// `clear.pass` frames after a pass (scan + depart) and `clear.block` after a stop (scan + hold +
// sink), because a stop sits in the gate until it has sunk. `stopHeld` is the window, relative to
// t, in which a stop is visibly held in the gate in the blocked colour; `passShown` is the frame
// from which a pass shows in the accent colour (and stays shown: it travels, then is a row).
// The mechanism proves each verdict, so every outcome must complete inside it; the payoff is an
// ongoing stream, so a request only has to appear.
export function gateTiming(raw) {
  const out = {};
  for (const [shot, t] of Object.entries(raw)) {
    if (shot.startsWith("$")) continue;
    const verdict = t.grow + t.approach + t.scan;
    const pass = verdict + t.slide + 2 * t.hop;
    const stop = verdict + t.hold + t.sink;
    if (pass !== stop) throw new Error(`boundary-check/timing.json ${shot}: a pass (${pass}) and a stop (${stop}) must take the same frames`);
    out[shot] = {
      appear: t.grow,
      outcome: pass,
      clear: { pass: t.scan + t.depart, block: t.scan + t.hold + t.sink },
      stopHeld: [verdict + 2, verdict + t.hold],
      passShown: verdict + 2,
    };
  }
  out.mechanism.deadline = "outcome";
  out.payoff.deadline = "appear";
  return out;
}
const RAW_GATE = JSON.parse(readFileSync(join(KIT_DIR, "boundary-check", "timing.json"), "utf8"));
export const GATE_TIMING = gateTiming(RAW_GATE);

// A shot's optional hold_frames sets how long a stop sits in the gate. A pass and a stop take
// the same frames, so the pass's slide absorbs the change: slide = hold + sink - 2*hop. The same
// rule as with_hold() in boundary-check/timing.py, which build.py moves the requests by.
export const MIN_SLIDE = 8;
export function applyHold(raw, spec) {
  const out = {};
  for (const [shot, t] of Object.entries(raw)) {
    if (shot.startsWith("$")) continue;
    const hold = spec?.shots?.[shot]?.hold_frames;
    out[shot] = hold === undefined ? { ...t } : { ...t, hold, slide: hold + t.sink - 2 * t.hop };
  }
  return out;
}

function holdErrors(spec) {
  const errors = [];
  for (const [shot, t] of Object.entries(RAW_GATE)) {
    const hold = spec.shots[shot]?.hold_frames;
    if (shot.startsWith("$") || hold === undefined) continue;
    const slide = hold + t.sink - 2 * t.hop;
    if (slide < MIN_SLIDE) errors.push(`shots.${shot}.hold_frames: ${hold} is too short; a pass would slide to the platform in ${slide} frames (at least ${MIN_SLIDE}), so hold at least ${MIN_SLIDE + 2 * t.hop - t.sink}`);
  }
  return errors;
}

function checkpointErrors(spec) {
  const errors = [];
  for (const [name, frames] of Object.entries(spec.checkpoints)) {
    const shot = spec.shots[name];
    if (!shot) {
      errors.push(`checkpoints.${name}: no such shot (shots are ${Object.keys(spec.shots).join(", ")})`);
      continue;
    }
    for (const f of frames) if (f > shot.frames) errors.push(`checkpoints.${name}: frame ${f} is past the shot's ${shot.frames} frames`);
  }
  return errors;
}

// The boundary-check destination holds 2 columns x 6 rows x 3 layers; 3 rows (6 slots) start stored.
export const GATE_SLOTS = 2 * 6 * 3 - 6;

// Cross-field rules a schema cannot say. Each runs only on a spec that passed the schema.
const crossChecks = {
  "stream-from-log"(spec) {
    const errors = [];
    const { mechanism: m, payoff: p } = spec.shots;
    for (const [name, shot] of Object.entries(spec.shots)) {
      for (const c of shot.commits || []) {
        if (c > shot.frames) errors.push(`shots.${name}.commits: commit ${c} is past the shot's ${shot.frames} frames`);
      }
      if (shot.commits && !ascending(shot.commits)) errors.push(`shots.${name}.commits: must be ascending`);
    }
    if (m.scanUntil > m.frames) errors.push(`shots.mechanism.scanUntil: ${m.scanUntil} is past the shot's ${m.frames} frames`);
    if (m.scanUntil > m.logStart) errors.push(`shots.mechanism.scanUntil: scanUntil ${m.scanUntil} is after logStart ${m.logStart} (the scan ends before the log lights)`);
    const lanes = { mechanism: 1, payoff: p.lanes };
    for (const [name, shot] of Object.entries(spec.shots)) {
      const t = STREAM_TIMING[name];
      const cs = shot.commits || [];
      for (const c of cs) {
        const at = c + t[t.deadline];
        if (c <= shot.frames && at > shot.frames) {
          const verb = t.deadline === "land" ? "lands" : "appears";
          errors.push(`shots.${name}.commits: commit ${c} ${verb} at frame ${at}, after the shot's ${shot.frames} frames (a copy ${verb} ${t[t.deadline]} frames after its commit)`);
        }
      }
      const n = lanes[name];
      for (let i = n; i < cs.length; i++) {
        const prev = cs[i - n];
        if (cs[i] - prev < t.clear) {
          const where = name === "payoff" ? ` on lane ${i % n}` : "";
          errors.push(`shots.${name}.commits: commits ${prev} and ${cs[i]}${where} are ${cs[i] - prev} frames apart; copies on one log need at least ${t.clear} frames`);
        }
      }
    }
    if (m.logStart > m.frames) errors.push(`shots.mechanism.logStart: ${m.logStart} is past the shot's ${m.frames} frames`);
    for (const c of m.commits) {
      if (c < m.logStart) errors.push(`shots.mechanism.commits: commit ${c} is before logStart ${m.logStart} (nothing streams before the log lights)`);
    }
    errors.push(...checkpointErrors(spec));
    // The platform holds 2 columns x 6 rows x 2 layers; 3 rows (6 slots) start stored.
    const slots = 2 * 6 * 2 - 6;
    const copies = m.commits.length + (p.commits ? p.commits.length : 0);
    if (copies > slots) errors.push(`shots: ${copies} copies need more than the platform's ${slots} free slots`);
    return errors;
  },

  "boundary-check"(spec) {
    const errors = holdErrors(spec);
    if (errors.length) return errors;
    const timing = gateTiming(applyHold(RAW_GATE, spec));
    const lanes = { mechanism: 1, payoff: spec.shots.payoff.lanes };
    for (const [name, shot] of Object.entries(spec.shots)) {
      const rs = shot.requests || [];
      const t = timing[name];
      const ts = rs.map((r) => r.t);
      if (!ascending(ts)) errors.push(`shots.${name}.requests: must be ascending`);
      for (const r of rs) {
        if (r.t > shot.frames) {
          errors.push(`shots.${name}.requests: request at ${r.t} is past the shot's ${shot.frames} frames`);
          continue;
        }
        const at = r.t + t[t.deadline];
        if (at <= shot.frames) continue;
        if (t.deadline === "appear") errors.push(`shots.${name}.requests: request at ${r.t} appears at frame ${at}, after the shot's ${shot.frames} frames (a request appears ${t.appear} frames after it leaves the source)`);
        else if (r.ok) errors.push(`shots.${name}.requests: request at ${r.t} reaches the destination at frame ${at}, after the shot's ${shot.frames} frames (a pass lands ${t.outcome} frames after it leaves the source)`);
        else errors.push(`shots.${name}.requests: request at ${r.t} is stopped and cleared at frame ${at}, after the shot's ${shot.frames} frames (a stop clears ${t.outcome} frames after it leaves the source)`);
      }
      const n = lanes[name];
      for (let i = n; i < rs.length; i++) {
        const prev = rs[i - n];
        const need = prev.ok ? t.clear.pass : t.clear.block;
        const gap = rs[i].t - prev.t;
        if (gap < need) {
          const where = name === "payoff" ? ` on lane ${i % n}` : "";
          const why = prev.ok ? "after a pass" : "after a stop (it sits in the gate until it sinks)";
          errors.push(`shots.${name}.requests: requests at ${prev.t} and ${rs[i].t}${where} are ${gap} frames apart; ${why} the lane needs at least ${need}`);
        }
      }
    }
    const mech = spec.shots.mechanism.requests;
    if (!mech.some((r) => !r.ok)) errors.push("shots.mechanism.requests: needs at least one stopped request (ok: false); the claim is that bad requests stop");
    if (!mech.some((r) => r.ok)) errors.push("shots.mechanism.requests: needs at least one passing request (ok: true); the claim is that good requests pass");
    errors.push(...checkpointErrors(spec));
    // The F2 rule, machine-checked: every mechanism still must show both halves of the claim, a
    // stop held in the gate in the blocked colour and a pass in the accent colour (travelling or
    // already a row on the platform).
    const mt = timing.mechanism;
    for (const f of spec.checkpoints.mechanism || []) {
      if (f > spec.shots.mechanism.frames) continue;
      const held = mech.some((r) => !r.ok && f >= r.t + mt.stopHeld[0] && f <= r.t + mt.stopHeld[1]);
      const shown = mech.some((r) => r.ok && f >= r.t + mt.passShown);
      if (!held || !shown) {
        const missing = [!held && "no stop is held in the gate", !shown && "no pass is shown yet"].filter(Boolean).join(" and ");
        const windows = mech.filter((r) => !r.ok).map((r) => `${r.t + mt.stopHeld[0]}-${r.t + mt.stopHeld[1]}`).join(", ");
        errors.push(`checkpoints.mechanism: frame ${f} hides the claim (${missing}); stops are held at frames ${windows}, after a pass from frame ${Math.min(...mech.filter((r) => r.ok).map((r) => r.t + mt.passShown))}`);
      }
    }
    const passes = mech.filter((r) => r.ok).length + (spec.shots.payoff.requests || []).filter((r) => r.ok).length;
    if (passes > GATE_SLOTS) errors.push(`shots: ${passes} passing requests need more than the destination's ${GATE_SLOTS} free slots`);
    return errors;
  },
};

export function validateSpec(type, spec) {
  if (!KIT_TYPES.includes(type)) return [`unknown kit type "${type}" (known: ${KIT_TYPES.join(", ") || "none"})`];
  const schema = loadSchema(type);
  const errors = [];
  walk(schema, spec, "spec", schema.definitions || {}, errors);
  // Strip the leading "spec." so messages read as the key path a person edits.
  const clean = errors.map((e) => e.replace(/^spec\./, ""));
  if (clean.length || !crossChecks[type]) return clean;
  return crossChecks[type](spec);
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
// Blender otherwise exits 0 when build.py raises.
// topFade (spec.top_fade): the top fraction of the frame fades into `canvas` at encode, one
// generated gradient overlaid on every frame (overlay repeats its single frame).
export function topFadeFilter(topFade, canvas, height = 1080) {
  const rows = Math.round(topFade * height);
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(canvas.slice(i, i + 2), 16));
  return `color=c=black:s=1920x${height}:d=1:r=1,format=rgba,geq=r=${r}:g=${g}:b=${b}:a='if(lt(Y\\,${rows})\\,255*(1-Y/${rows})\\,0)'[fade];[0:v][fade]overlay=format=auto,format=yuv420p[v]`;
}

export function shotCommands({ type, specPath, shot, out, blender, kitDir = KIT_DIR, frames, samples, topFade, canvas }) {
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
      args: ["-b", "--factory-startup", "--python-exit-code", "1", "--python-expr", "", "-P", join(kitDir, type, "build.py"), "--", specPath, blend, "--shot", shot, "--frames-dir", framesDir, ...overrides],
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
  if (pos.length < 2) throw new Error("usage: run.mjs <type> <spec.json> --out <dir> [--frames N] [--samples N] [--shot name] [--blender path]");
  if (!o.out) throw new Error("--out <dir> is required");
  const r = { type: pos[0], spec: pos[1], out: o.out };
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
