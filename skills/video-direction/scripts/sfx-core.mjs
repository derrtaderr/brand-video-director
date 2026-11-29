// skills/video-direction/scripts/sfx-core.mjs
// Pure logic for the sound-design bus: cue validation, usability of a generated sound,
// and the ffmpeg filter_complex that turns a cue list into one mastered-ready bus.
export const MAX_GAIN_DB = -10;
export const USABLE_PEAK_DB = -20;
// A peak can pass on one stray sample: the loudest 400 ms (EBU momentary) must also be heard.
export const USABLE_LOUDEST_LUFS = -40;

// usable when the peak is real and, if measured, the loudest 400 ms is audible.
export function isUsable(peakDb, loudestLufs = null) {
  const peakOk = typeof peakDb === "number" && Number.isFinite(peakDb) && peakDb >= USABLE_PEAK_DB;
  if (!peakOk) return false;
  if (loudestLufs == null) return true;
  return Number.isFinite(loudestLufs) && loudestLufs >= USABLE_LOUDEST_LUFS;
}

// The palette for a ~45 s explainer: 6-9 sounds in all, every tonal one in the music's key,
// sound on motion (a click landing, a scene changing, the payoff), never on every graphic,
// and never plain sine beeps. `count` is how many cues of it one piece uses.
export const PALETTE = {
  tick: { count: "3-4", duration: 0.5, on: "UI actions: a click or a state change landing" },
  whoosh: { count: "1-2", duration: 1, on: "scene changes only" },
  swell: { count: "1", duration: 2.5, on: "into the 3D beat" },
  bloom: { count: "1", duration: 2, on: "the payoff" },
  chime: { count: "1", duration: 2, on: "the logo" },
};
export const CUES_PER_45S = [6, 9];

// Generation prompts, each carrying the music key so every tonal sound sits in it.
export function palettePrompts(key) {
  if (!key || !String(key).trim()) throw new Error("palettePrompts needs the music key (e.g. \"D major\"), so the sounds sit in the bed's key");
  const no = "organic and soft, not a plain sine beep, not a synthetic beep";
  return {
    tick: `soft-attack UI tick, one short muted mallet note tuned to ${key}, rounded and warm, very short, ${no}`,
    whoosh: `airy soft whoosh, breathy air movement for a scene change, gentle, short, no tone, ${no}`,
    swell: `tuned ambient pad swell rising into the root of ${key}, slow gentle fade-in, soft, ${no}`,
    bloom: `soft low warm bloom, a deep tuned ${key} root note swelling and decaying, no hit, no impact, ${no}`,
    chime: `two-note rising chime in ${key}, root then fifth, warm mallet or soft bell, soft attack, rings out, ${no}`,
  };
}

// The count check: warn (never fail) outside 6-9 cues per 45 s, scaled to the piece.
export function cueCount(cues, duration) {
  const count = cues.length;
  const per45 = +(count * (45 / duration)).toFixed(1);
  const [lo, hi] = CUES_PER_45S;
  const warning = per45 < lo || per45 > hi
    ? `${count} cues in ${duration} s (${per45} per 45 s); the palette is ${lo}-${hi} per 45 s: sound on motion and key moments, not on every graphic`
    : null;
  return { count, per45, warning };
}

export function validateCues(cues, library, duration) {
  const errors = [];
  cues.forEach((c, i) => {
    const tag = `cue ${i} (${c.sound} @ ${c.t})`;
    if (!library || !Object.prototype.hasOwnProperty.call(library, c.sound)) {
      errors.push(`${tag}: unknown sound "${c.sound}"`);
    }
    const entry = library && library[c.sound];
    if (entry && (entry.usable === false || !isUsable(entry.peakDb, entry.loudestLufs ?? null))) {
      errors.push(`${tag}: "${c.sound}" is unusable (peak ${entry.peakDb} dB, loudest ${entry.loudestLufs ?? "?"} LUFS, near-silent); regenerate it or derive it from a good cue with sfx.mjs derive`);
    }
    if (typeof c.t !== "number" || !(c.t >= 0 && c.t <= duration)) {
      errors.push(`${tag}: t ${c.t} outside 0..${duration}`);
    }
    if (typeof c.gainDb !== "number" || !(c.gainDb <= MAX_GAIN_DB)) {
      errors.push(`${tag}: gain ${c.gainDb} dB above ${MAX_GAIN_DB} dB limit`);
    }
  });
  return errors;
}

// One input per cue, in cue order (input i is cue i's file). Each cue is peak-normalised
// to 0 dBFS (using the library's measured peak), set to its gain, delayed to t, then all
// are summed without normalisation and padded/trimmed to the exact duration.
export function buildFilter(cues, library, duration = null) {
  if (!cues.length) throw new Error("buildFilter: no cues");
  const parts = cues.map((c, i) => {
    const lib = library[c.sound];
    if (!lib) throw new Error(`buildFilter: unknown sound "${c.sound}"`);
    const ms = Math.round(c.t * 1000);
    const gain = +(c.gainDb - lib.peakDb).toFixed(3);
    return `[${i}:a]aformat=sample_rates=48000:channel_layouts=stereo,volume=${gain}dB,adelay=${ms}|${ms}[c${i}]`;
  });
  const ins = cues.map((_, i) => `[c${i}]`).join("");
  const tail = duration == null ? "" : `,apad=whole_dur=${duration},atrim=0:${duration}`;
  parts.push(`${ins}amix=inputs=${cues.length}:normalize=0:dropout_transition=0${tail}[bus]`);
  return parts.join(";");
}
