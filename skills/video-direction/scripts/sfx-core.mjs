// skills/video-direction/scripts/sfx-core.mjs
// Pure logic for the sound-design bus: cue validation, usability of a generated sound,
// and the ffmpeg filter_complex that turns a cue list into one mastered-ready bus.
export const MAX_GAIN_DB = -10;
export const USABLE_PEAK_DB = -20;

export function isUsable(peakDb) {
  return typeof peakDb === "number" && Number.isFinite(peakDb) && peakDb >= USABLE_PEAK_DB;
}

export function validateCues(cues, library, duration) {
  const errors = [];
  cues.forEach((c, i) => {
    const tag = `cue ${i} (${c.sound} @ ${c.t})`;
    if (!library || !Object.prototype.hasOwnProperty.call(library, c.sound)) {
      errors.push(`${tag}: unknown sound "${c.sound}"`);
    }
    const entry = library && library[c.sound];
    if (entry && (entry.usable === false || !isUsable(entry.peakDb))) {
      errors.push(`${tag}: "${c.sound}" is unusable (peak ${entry.peakDb} dB, near-silent); derive it from a good cue with sfx.mjs derive`);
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
