#!/usr/bin/env node
// skills/video-direction/scripts/stills-plan.mjs
// Where QC pulls its stills. Three per beat (in, hold, out) inside the beat's solo window,
// so the review sees the motion and not the pose, plus one at the middle of every overlap
// window between two clips: a transition is where two busy layouts become a muddy double
// exposure, and a still at its midpoint is the only frame that shows it.
// Host-root <video class="clip"> elements (the 3D clips) are media, not beats: they never get
// in/hold/out or overlap stills. They always get video-<id>-{in,mid,out}; --full
// adds `first` (0.0) and `last` (duration - 0.1) so the whole piece is covered.
// Usage: node stills-plan.mjs <composition/index.html> [--full]
import { readFileSync, existsSync, realpathSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { resolve } from "node:path";
import { parseComposition } from "./composition.mjs";

const AT = { in: 0.15, hold: 0.6, out: 0.9 };
const round = (t) => +t.toFixed(3);

// clips: parseComposition's clips ({ id, n, start, end }). The solo window is the part of a
// clip no neighbour overlaps, so in/hold/out never land mid-transition; the hold still is
// the settled frame a poster is pulled from.
export function planStills(clips, { full = false, duration = null, videos = [] } = {}) {
  const sorted = [...clips].sort((a, b) => a.start - b.start);
  const label = (c) => (c.n != null ? `beat${c.n}` : c.id);
  const stills = [];
  sorted.forEach((c, i) => {
    const prev = sorted[i - 1];
    const next = sorted[i + 1];
    const from = prev && prev.end > c.start ? prev.end : c.start;
    const to = next && next.start < c.end ? next.start : c.end;
    for (const kind of ["in", "hold", "out"]) stills.push({ name: `${label(c)}-${kind}`, t: round(from + AT[kind] * (to - from)), beat: c.n, kind });
    if (next && next.start < c.end) stills.push({ name: `${label(c)}-to-${next.n ?? next.id}-mid`, t: round((next.start + c.end) / 2), beat: c.n, kind: "mid" });
  });
  for (const v of videos) {
    for (const [kind, at] of [["in", AT.in], ["mid", 0.5], ["out", AT.out]]) stills.push({ name: `video-${v.id}-${kind}`, t: round(v.start + at * (v.end - v.start)), beat: null, kind: `video-${kind}` });
  }
  if (full) {
    const end = duration ?? Math.max(0, ...clips.map((c) => c.end), ...videos.map((v) => v.end));
    stills.push({ name: "first", t: 0, beat: null, kind: "first" }, { name: "last", t: round(Math.max(0, end - 0.1)), beat: null, kind: "last" });
  }
  return stills.sort((a, b) => a.t - b.t);
}

// Splits parseComposition's clips into beats and host-root video clips, and reads the root
// duration. A <video class="clip"> is found by tag, which parseComposition does not keep.
export function splitComposition(html) {
  const { clips } = parseComposition(html);
  const videoIds = new Set();
  for (const m of html.matchAll(/<video\b([^>]*)>/gi)) {
    const id = m[1].match(/\bid\s*=\s*["']([^"']*)["']/)?.[1];
    if (id && /\bclass\s*=\s*["'][^"']*\bclip\b/.test(m[1])) videoIds.add(id);
  }
  const root = html.match(/<[a-zA-Z][\w-]*\b[^>]*\bdata-composition-id\s*=\s*"[^"]*"[^>]*>/)?.[0];
  const dur = root?.match(/\bdata-duration\s*=\s*"([^"]*)"/)?.[1];
  return {
    beats: clips.filter((c) => !videoIds.has(c.id)),
    videos: clips.filter((c) => videoIds.has(c.id)),
    duration: dur !== undefined && Number(dur) > 0 ? Number(dur) : null,
  };
}

function main() {
  const file = process.argv.slice(2).find((a) => !a.startsWith("--"));
  const full = process.argv.includes("--full");
  if (!file || !existsSync(file)) {
    console.error("usage: stills-plan.mjs <composition/index.html> [--full]");
    process.exit(2);
  }
  const { beats, videos, duration } = splitComposition(readFileSync(file, "utf8"));
  for (const s of planStills(beats, { full, duration, videos })) console.log(`${s.name}\t${s.t}`);
}

if (process.argv[1] && fileURLToPath(import.meta.url) === realpathSync(resolve(process.argv[1]))) main();
