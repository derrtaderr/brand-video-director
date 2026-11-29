// skills/video-direction/kit/past-scenes/boundary-check/checks.mjs
// This scene's cross-field rules, the ones its spec.schema.json cannot say. The runner calls
// crossCheck(spec) after the schema and the runner contract (shots, checkpoints) pass.
// A past scene: kept as a code example of the craft, never selected for a new piece.
import { readFileSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const HERE = dirname(fileURLToPath(import.meta.url));
const ascending = (xs) => xs.every((x, i) => i === 0 || x > xs[i - 1]);

// Request timing, derived from timing.json, the same file build.py moves the requests by. A
// request is fully grown `appear` frames after it leaves the source; its outcome is complete
// `outcome` frames after (a pass has landed on the destination; a stop has turned the blocked
// colour, held in the gate and sunk away). The next request on a lane needs `clear.pass` frames
// after a pass (scan + depart) and `clear.block` after a stop (scan + hold + sink), because a stop
// sits in the gate until it has sunk. `stopHeld` is the window, relative to t, in which a stop is
// visibly held in the gate in the blocked colour; `passShown` is the frame from which a pass shows
// in the accent colour (and stays shown: it travels, then is a row). The mechanism proves each
// verdict, so every outcome must complete inside it; the payoff is an ongoing stream, so a
// request only has to appear.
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
export const RAW_GATE = JSON.parse(readFileSync(join(HERE, "timing.json"), "utf8"));
export const GATE_TIMING = gateTiming(RAW_GATE);

// A shot's optional hold_frames sets how long a stop sits in the gate. A pass and a stop take
// the same frames, so the pass's slide absorbs the change: slide = hold + sink - 2*hop. The same
// rule as with_hold() in timing.py, which build.py moves the requests by.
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

// The destination holds 2 columns x 6 rows x 3 layers; 3 rows (6 slots) start stored.
export const GATE_SLOTS = 2 * 6 * 3 - 6;

export function crossCheck(spec) {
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
}
