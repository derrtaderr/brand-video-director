// skills/video-direction/scripts/scene-similarity-core.mjs
// Pure parts of the scene-similarity gate: arguments, the score, and the verdict. Kept apart
// from scene-similarity.mjs so it is testable without Vision or ffmpeg.

// Calibrated on real renders (see the README section "Scene similarity"): every pair of stills
// that showed the same objects (an earlier piece's scene reused with new labels, a new palette
// and another camera) scored 0.25 to 0.54; every pair that did not (2D UI frames, unrelated
// films, a scene built with the same kit craft around different objects) scored at most 0.16.
// The same scene rendered in a light and a dark palette scored 0.51 to 0.66. 0.21 sits between.
export const DEFAULT_THRESHOLD = 0.21;

export const IMAGE_RE = /\.(png|jpe?g)$/i;

export function parseArgs(argv) {
  const stills = [];
  const against = [];
  const o = {};
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === "--against" || a === "--threshold" || a === "--piece") {
      if (argv[i + 1] === undefined || argv[i + 1].startsWith("--")) throw new Error(`${a} needs a value`);
      if (a === "--against") against.push(argv[++i]);
      else o[a.slice(2)] = argv[++i];
    } else if (a === "--first-piece") o.firstPiece = true;
    else if (a.startsWith("--")) throw new Error(`unknown option ${a}`);
    else stills.push(a);
  }
  if (stills.length === 0) throw new Error("a stills folder is required");
  if (against.length === 0 && !o.firstPiece) throw new Error("--against <dir> is required (every earlier piece's 3D stills), or --first-piece when there is none");
  if (against.length && o.firstPiece) throw new Error("--first-piece means there is nothing to compare against; drop it or the --against folders");
  let threshold = DEFAULT_THRESHOLD;
  if (o.threshold !== undefined) {
    threshold = Number(o.threshold);
    if (!Number.isFinite(threshold) || threshold <= 0 || threshold >= 1) throw new Error(`--threshold must be a number between 0 and 1, got ${o.threshold}`);
  }
  return { stills, against, threshold, piece: o.piece, firstPiece: Boolean(o.firstPiece) };
}

export function distance(a, b) {
  if (a.length !== b.length) throw new Error(`feature prints differ in length (${a.length} vs ${b.length})`);
  let s = 0;
  for (let i = 0; i < a.length; i++) s += (a[i] - b[i]) ** 2;
  return Math.sqrt(s);
}

// 1 minus the feature-print distance, taking the nearer of the other still and its inverse, so
// a light palette and a dark palette of one scene score the same. 1 is identical; unrelated
// images sit near 0 and may go below it.
export function similarity(a, b, bInverted) {
  return 1 - Math.min(distance(a, b), bInverted ? distance(a, bInverted) : Infinity);
}

// pairs: [{a, b, score}] -> verdict. FAIL when any pair reaches the threshold.
export function judge(pairs, threshold) {
  const sorted = [...pairs].sort((x, y) => y.score - x.score);
  const over = sorted.filter((p) => p.score >= threshold);
  const q = (f) => (sorted.length ? sorted[Math.min(sorted.length - 1, Math.floor((1 - f) * sorted.length))].score : null);
  return { pass: over.length === 0, max: sorted[0] || null, over, count: sorted.length, p50: q(0.5), p90: q(0.9) };
}
