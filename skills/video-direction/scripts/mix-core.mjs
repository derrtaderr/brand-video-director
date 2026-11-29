// skills/video-direction/scripts/mix-core.mjs
// Pure helpers for the master mix. Input order for ffmpeg is: every VO file, then bed, then sfx (if any).

export function validatePlan(plan) {
  const errors = [];
  if (!plan || !Array.isArray(plan.vo) || plan.vo.length === 0) errors.push("plan needs at least one vo line");
  else plan.vo.forEach((v, i) => {
    if (!v.file) errors.push(`vo[${i}] has no file`);
    if (!Number.isFinite(v.offsetMs) || v.offsetMs < 0) errors.push(`vo[${i}] needs a non-negative offsetMs`);
  });
  if (!plan?.bed) errors.push("plan needs a bed file");
  if (!(plan?.duration > 0)) errors.push("plan needs a positive duration");
  return errors;
}

// Loudness targets, set by measurement, never a fixed gain: generated beds differ by 10 dB or
// more, and a fixed bed volume tuned on one bed left another inaudible under the voice.
// VO to -16 LUFS. The bed to about -22 LUFS integrated on its own, so that one VO-keyed ducker
// (6-10 dB, 15-20 ms attack, 400-600 ms release) sits it near -30 short-term under speech and
// -22 to -24 in the gaps and at the logo. A 2-3 dB dip at 2.5 kHz on the bed clears the voice.
// SFX bus peaks 6-10 dB under the VO peaks. Master -14 LUFS (mix.mjs).
export const LEVELS = {
  voLufs: -16,
  bedLufs: -22,
  sfxUnderVoDb: 8,
  eq: { f: 2500, w: 1, g: -2.5 },
  // threshold/ratio give ~8 dB of gain reduction with the key (the VO) at -16 LUFS.
  duck: { threshold: 0.03, ratio: 4, attack: 18, release: 500, knee: 2 },
  maxGainDb: 30,
};

const clampGain = (g) => +Math.max(-LEVELS.maxGainDb, Math.min(LEVELS.maxGainDb, g)).toFixed(2);

// Gains in dB for each stem from its first-pass measurement.
export function stemGains({ voLufs, voPeakDb, bedLufs, sfxPeakDb }) {
  if (!Number.isFinite(voLufs)) throw new Error(`VO loudness could not be measured (${voLufs})`);
  if (!Number.isFinite(bedLufs)) throw new Error(`bed loudness could not be measured (${bedLufs}); is the bed silent?`);
  const vo = clampGain(LEVELS.voLufs - voLufs);
  const bed = clampGain(LEVELS.bedLufs - bedLufs);
  let sfx = null;
  if (Number.isFinite(sfxPeakDb) && Number.isFinite(voPeakDb)) sfx = clampGain(voPeakDb + vo - LEVELS.sfxUnderVoDb - sfxPeakDb);
  return { vo, bed, sfx };
}

const FMT = "aformat=sample_rates=48000:channel_layouts=stereo";

// The VO lines placed at their offsets and summed: [vosum]. Shared by the measurement pass.
export function voFilter(vo) {
  const n = vo.length;
  const parts = vo.map((v, i) => `[${i}:a]${FMT},adelay=${v.offsetMs}|${v.offsetMs}[v${i}]`);
  const labels = vo.map((_, i) => `[v${i}]`).join("");
  parts.push(n > 1 ? `${labels}amix=inputs=${n}:normalize=0[vosum]` : `[v0]anull[vosum]`);
  return parts;
}

// Returns the filter_complex string. Outputs: [mix] (to master), [vostem] and [bedstem] (the VO
// and the ducked bed as they sit in the mix, for the bed gate).
export function mixFilter({ vo, bed, sfx, duration, gains = {}, swellFrom }) {
  const errors = validatePlan({ vo, bed, duration });
  if (errors.length) throw new Error(errors.join("; "));
  const g = { vo: 0, bed: 0, sfx: 0, ...gains };
  const n = vo.length;
  const { eq, duck } = LEVELS;
  const parts = voFilter(vo);
  parts.push(`[vosum]volume=${g.vo}dB,apad=whole_dur=${duration},atrim=0:${duration},asplit=3[vo][vokey][vostem]`);
  parts.push(`[${n}:a]${FMT},atrim=0:${duration},asetpts=PTS-STARTPTS,volume=${g.bed}dB,equalizer=f=${eq.f}:t=q:w=${eq.w}:g=${eq.g}[bedeq]`);
  parts.push(`[bedeq][vokey]sidechaincompress=threshold=${duck.threshold}:ratio=${duck.ratio}:attack=${duck.attack}:release=${duck.release}:knee=${duck.knee}[ducked]`);
  // swellFrom: a gentle lift (to about +3 dB) into the end, after the ducker.
  const swell = swellFrom == null ? "" : `volume='if(lt(t\\,${swellFrom})\\,1\\,min(1.41\\,1+(t-${swellFrom})*0.12))':eval=frame,`;
  const fadeOutDur = 0.9;
  const fadeOutStart = Math.max(0, +(duration - fadeOutDur).toFixed(3));
  parts.push(`[ducked]${swell}afade=t=in:st=0:d=0.25,afade=t=out:st=${fadeOutStart}:d=${fadeOutDur},asplit=2[bed][bedstem]`);
  if (sfx) parts.push(`[${n + 1}:a]${FMT},volume=${g.sfx ?? 0}dB[sfx]`);
  parts.push(`[vo][bed]${sfx ? "[sfx]" : ""}amix=inputs=${sfx ? 3 : 2}:normalize=0,atrim=0:${duration}[mix]`);
  return parts.join(";");
}

// Parses ffmpeg loudnorm print_format=json output (the last {...} block in stderr).
export function parseLoudnorm(stderr) {
  const m = stderr.match(/\{[^{}]*"input_i"[^{}]*\}/s);
  if (!m) return null;
  return JSON.parse(m[0]);
}

export function parseSilences(stderr) {
  const starts = [...stderr.matchAll(/silence_start: ([\d.]+)/g)].map((x) => Number(x[1]));
  const ends = [...stderr.matchAll(/silence_end: ([\d.]+)/g)].map((x) => Number(x[1]));
  return starts.map((s, i) => ({ start: s, end: ends[i] ?? null }));
}

// The gate's verdict on a finished mix. A loudness or true peak that could not be read is
// "not measured", which fails the gate (exit 2): a master whose level is unknown never passes.
export function mixVerdict({ integrated, truePeak, silences = [], bed = null }) {
  if (!Number.isFinite(integrated)) return { verdict: "not measured", reason: "integrated loudness could not be read from the mastered track" };
  if (!Number.isFinite(truePeak)) return { verdict: "not measured", reason: "true peak could not be read from the mastered track" };
  if (silences.length) return { verdict: "FAIL", reason: "dead air" };
  if (bed && !bed.pass) return { verdict: "FAIL", reason: "bed" };
  return { verdict: "PASS", reason: null };
}

// ---------- the bed gate: is the music heard between the lines, and clear of the voice? ----------
// Measured on the stems as they sit in the mix (the ducked bed, the gained VO), shifted by the
// master's gain. Loudness is EBU momentary (400 ms window): a 3 s short-term window cannot
// resolve a 0.4 s gap, so momentary is the short-window reading here.
export const BED_GATE = { minGapS: 0.4, gapFloorLufs: -32, speechMarginDb: 10, windowS: 0.4 };

// Speech spans from each line's offset and length, overlaps merged.
export function speechSpans(vo, durations) {
  const spans = vo.map((v, i) => [v.offsetMs / 1000, v.offsetMs / 1000 + durations[i]]).sort((a, b) => a[0] - b[0]);
  const out = [];
  for (const [s, e] of spans) {
    if (out.length && s <= out.at(-1)[1]) out.at(-1)[1] = Math.max(out.at(-1)[1], e);
    else out.push([s, e]);
  }
  return out.map(([start, end]) => ({ start: +start.toFixed(3), end: +end.toFixed(3) }));
}

// The silences between (and around) the spans that last at least minGapS.
export function gapsOf(spans, duration, minGapS = BED_GATE.minGapS) {
  const gaps = [];
  let at = 0;
  for (const s of spans) {
    if (s.start - at >= minGapS) gaps.push({ start: +at.toFixed(3), end: s.start });
    at = Math.max(at, s.end);
  }
  if (duration - at >= minGapS) gaps.push({ start: +at.toFixed(3), end: duration });
  return gaps;
}

// ffmpeg `ebur128=metadata=1,ametadata=mode=print:key=lavfi.r128.M:file=-` output, frames of
// `frameS` seconds: [{ t: window end in seconds, lufs }].
export function parseMomentary(text, frameS = 0.1) {
  const out = [];
  let t = null;
  for (const line of String(text).split("\n")) {
    const p = line.match(/pts_time:\s*([\d.]+)/);
    if (p) { t = Number(p[1]) + frameS; continue; }
    const m = line.match(/lavfi\.r128\.M=(-?[\d.]+|-inf|nan)/i);
    if (m && t != null) out.push({ t: +t.toFixed(3), lufs: /inf|nan/i.test(m[1]) ? -Infinity : Number(m[1]) });
  }
  return out;
}

// Power mean of the momentary readings whose 400 ms window lies inside [start, end].
function levelIn(series, start, end, windowS = BED_GATE.windowS) {
  let pick = series.filter((x) => x.t >= start + windowS - 1e-6 && x.t <= end + 1e-6);
  if (!pick.length) pick = series.filter((x) => x.t >= start && x.t <= end);
  if (!pick.length) return null;
  const p = pick.reduce((a, x) => a + (Number.isFinite(x.lufs) ? 10 ** (x.lufs / 10) : 0), 0) / pick.length;
  return p > 0 ? +(10 * Math.log10(p)).toFixed(1) : -Infinity;
}

export function bedAudibility({ vo, bed, spans, gaps, offsetDb = 0 }) {
  const lift = (x) => (x == null || !Number.isFinite(x) ? x : +(x + offsetDb).toFixed(1));
  const gapRows = gaps.map((g) => ({ ...g, bedLufs: lift(levelIn(bed, g.start, g.end)) }));
  const speechRows = spans.map((s) => {
    const v = levelIn(vo, s.start, s.end), b = levelIn(bed, s.start, s.end);
    return { ...s, voLufs: lift(v), bedLufs: lift(b), marginDb: v == null || b == null ? null : +(v - b).toFixed(1) };
  });
  const quiet = gapRows.filter((g) => g.bedLufs != null && !(g.bedLufs >= BED_GATE.gapFloorLufs));
  const masking = speechRows.filter((s) => s.marginDb != null && s.marginDb < BED_GATE.speechMarginDb);
  const reasons = [
    ...quiet.map((g) => `bed inaudible in the gap ${g.start}s-${g.end}s: ${g.bedLufs} LUFS momentary, below ${BED_GATE.gapFloorLufs}`),
    ...masking.map((s) => `bed masks speech ${s.start}s-${s.end}s: only ${s.marginDb} dB under the VO (needs ${BED_GATE.speechMarginDb})`),
  ];
  const finite = (xs) => xs.filter((x) => x != null && Number.isFinite(x));
  return {
    pass: reasons.length === 0,
    reasons,
    gaps: gapRows,
    speech: speechRows,
    minGapLufs: finite(gapRows.map((g) => g.bedLufs)).length ? Math.min(...finite(gapRows.map((g) => g.bedLufs))) : null,
    minSpeechMarginDb: finite(speechRows.map((s) => s.marginDb)).length ? Math.min(...finite(speechRows.map((s) => s.marginDb))) : null,
  };
}
