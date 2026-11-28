// skills/video-direction/scripts/motion-pixels-core.mjs
// Pure parsing and judging for the pixel motion gate. Kept apart from motion-pixels.mjs so
// both are unit-testable without spawning ffmpeg.

const round = (t) => +t.toFixed(3);
const sum = (xs) => xs.reduce((a, x) => a + x, 0);

// The same line motion-floor.mjs reads: style.md names the archetype once.
export function archetypeOf(styleMd) {
  return (styleMd.match(/\*\*Style from the roster:\*\*\s*([^.\n(]+)/) ?? [])[1]?.trim() ?? null;
}

// ffmpeg's freezedetect prints `lavfi.freezedetect.freeze_start: <s>` when the picture stops
// changing and `freeze_end: <s>` when it moves again. A freeze still open at the end of the
// file never prints its end, so it is closed at the file's duration.
export function parseFreezes(text, duration) {
  const freezes = [];
  for (const m of (text ?? "").matchAll(/lavfi\.freezedetect\.freeze_(start|end):\s*([\d.]+)/g)) {
    if (m[1] === "start") freezes.push({ start: round(Number(m[2])), end: null });
    else if (freezes.length && freezes[freezes.length - 1].end === null) freezes[freezes.length - 1].end = round(Number(m[2]));
  }
  for (const f of freezes) if (f.end === null) f.end = round(duration);
  return freezes;
}

// clips: parseComposition's clips ({ id, start, end }). A beat owns the time from its start
// to the next beat's start, so a transition's overlap belongs to the beat that is leaving.
export function beatWindows(clips, duration) {
  if (!clips?.length) return [{ id: "film", from: 0, to: round(duration) }];
  const sorted = [...clips].sort((a, b) => a.start - b.start);
  return sorted.map((c, i) => ({ id: c.id, from: c.start, to: round(sorted[i + 1] ? sorted[i + 1].start : Math.min(c.end, duration) || duration) }));
}

const overlap = (a, b) => Math.max(0, Math.min(a.end, b.to) - Math.max(a.start, b.from));

// Remove the allowed windows from each freeze, leaving only the frozen time the piece has
// to answer for.
function outsideAllowed(freezes, allowed) {
  let pieces = freezes.map((f) => ({ ...f }));
  for (const w of allowed) {
    pieces = pieces.flatMap((f) => {
      if (f.end <= w.from || f.start >= w.to) return [f];
      const out = [];
      if (f.start < w.from) out.push({ start: f.start, end: w.from });
      if (f.end > w.to) out.push({ start: w.to, end: f.end });
      return out;
    });
  }
  return pieces;
}

// Two freezes with no real gap between them are one hold.
function merge(freezes, gap = 0.1) {
  const out = [];
  for (const f of [...freezes].sort((a, b) => a.start - b.start)) {
    const last = out[out.length - 1];
    if (last && f.start - last.end <= gap) last.end = Math.max(last.end, f.end);
    else out.push({ ...f });
  }
  return out;
}

// freezes: [{ start, end }] in seconds, measured on the rendered file.
// deadZone: the archetype's dead-zone cap as a fraction of runtime, or null when the floor
// has none (a held card). maxFreeze: the longest single hold allowed, in seconds.
// allow: beat ids whose stillness is deliberate.
export function judgePixels({ freezes, duration, clips = [], deadZone = null, maxFreeze = 2, allow = [] }) {
  const windows = beatWindows(clips, duration);
  const allowed = windows.filter((w) => allow.includes(w.id));
  const answerable = merge(outsideAllowed(freezes, allowed));
  const allowedNote = allowed.length ? `; allowed: ${allowed.map((w) => w.id).join(", ")}` : "";
  const beatOf = (t) => (windows.find((w) => t >= w.from && t < w.to) ?? windows[windows.length - 1]).id;
  const perBeat = windows
    .filter((w) => !allow.includes(w.id))
    .map((w) => ({ id: w.id, length: w.to - w.from, frozen: round(sum(answerable.map((f) => overlap(f, w)))) }));

  const checks = [];
  const add = (name, pass, evidence) => checks.push({ name, pass, evidence });

  const rawFrozen = sum(freezes.map((f) => f.end - f.start));
  const rawShare = duration ? rawFrozen / duration : 1;
  add("the film moves", rawShare < 0.9, `${(rawShare * 100).toFixed(1)}% of the rendered file is frozen`);

  const frozen = sum(answerable.map((f) => f.end - f.start));
  const runtime = duration - sum(allowed.map((w) => w.to - w.from));
  const share = runtime > 0 ? frozen / runtime : 0;
  if (deadZone == null) {
    add("frozen share", true, `no cap for this floor (${(share * 100).toFixed(1)}% frozen)${allowedNote}`);
    add("longest freeze", true, "no cap for this floor");
    add("every beat moves", true, "no cap for this floor");
  } else {
    const worst = [...perBeat].sort((a, b) => b.frozen - a.frozen)[0];
    const where = worst && worst.frozen > 0 ? `; most in ${worst.id} (${worst.frozen.toFixed(2)}s)` : "";
    add("frozen share", share <= deadZone, `${(share * 100).toFixed(1)}% frozen against a ${(deadZone * 100).toFixed(0)}% cap${where}${allowedNote}`);

    const longest = [...answerable].sort((a, b) => b.end - b.start - (a.end - a.start))[0];
    if (!longest) add("longest freeze", true, "no freeze of 0.5s or longer");
    else {
      const len = longest.end - longest.start;
      add("longest freeze", len <= maxFreeze, `${len.toFixed(2)}s from ${longest.start.toFixed(2)}s in ${beatOf(longest.start)} against a ${maxFreeze}s limit`);
    }

    const still = perBeat.filter((b) => b.length > 0 && b.frozen / b.length >= 0.9);
    add("every beat moves", still.length === 0, still.length ? `never moves: ${still.map((b) => b.id).join(", ")}` : `${perBeat.length} beat${perBeat.length === 1 ? "" : "s"} checked`);
  }

  return { pass: checks.every((c) => c.pass), checks, frozenSeconds: round(frozen), share: round(share), beats: perBeat };
}
