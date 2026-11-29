// skills/video-direction/kit/past-scenes/stream-from-log/checks.mjs
// This scene's cross-field rules, the ones its spec.schema.json cannot say. The runner calls
// crossCheck(spec) after the schema and the runner contract (shots, checkpoints) pass.
// A past scene: kept as a code example of the craft, never selected for a new piece.

const ascending = (xs) => xs.every((x, i) => i === 0 || x > xs[i - 1]);

// Copy timing, mirrored from TRAVEL in build.py: a copy is fully grown `appear` frames after its
// commit and lands `land` frames after it; the next copy on the same log needs `clear` frames so
// it does not appear on top of the previous one (grow 6 + the frames to slide its own length off
// the log start, ~4). `deadline` is which of those must fit inside the shot. The mechanism proves
// each commit, so every copy must land. The payoff is an ongoing stream that fades out, so copies
// may still be in flight at the end; each only has to appear.
export const STREAM_TIMING = {
  mechanism: { appear: 4 + 6, land: 4 + 6 + 26 + 8 + 8, clear: 10, deadline: "land" },
  payoff: { appear: 3 + 6, land: 3 + 6 + 24 + 7 + 7, clear: 10, deadline: "appear" },
};

export function crossCheck(spec) {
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
  // The platform holds 2 columns x 6 rows x 2 layers; 3 rows (6 slots) start stored.
  const slots = 2 * 6 * 2 - 6;
  const copies = m.commits.length + (p.commits ? p.commits.length : 0);
  if (copies > slots) errors.push(`shots: ${copies} copies need more than the platform's ${slots} free slots`);
  return errors;
}
