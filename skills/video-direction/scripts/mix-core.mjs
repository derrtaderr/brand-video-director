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

// Returns the filter_complex string; output label is [mix].
export function mixFilter({ vo, bed, sfx, duration, bedLevel = 0.085, swellFrom }) {
  const errors = validatePlan({ vo, bed, duration });
  if (errors.length) throw new Error(errors.join("; "));
  const n = vo.length;
  const parts = vo.map((v, i) => `[${i}:a]adelay=${v.offsetMs}|${v.offsetMs}[v${i}]`);
  const labels = vo.map((_, i) => `[v${i}]`).join("");
  parts.push(n > 1 ? `${labels}amix=inputs=${n}:normalize=0[vo]` : `[v0]anull[vo]`);
  const vol = swellFrom == null
    ? `volume=${bedLevel}`
    : `volume='if(lt(t\\,${swellFrom})\\,${bedLevel}\\,min(0.16\\,${bedLevel}+(t-${swellFrom})*0.05))':eval=frame`;
  const fadeOutDur = 0.9;
  const fadeOutStart = Math.max(0, +(duration - fadeOutDur).toFixed(3));
  parts.push(`[${n}:a]atrim=0:${duration},asetpts=PTS-STARTPTS,${vol},afade=t=in:st=0:d=0.25,afade=t=out:st=${fadeOutStart}:d=${fadeOutDur}[bed]`);
  const inputs = sfx ? 3 : 2;
  const sfxIn = sfx ? `[${n + 1}:a]` : "";
  parts.push(`[vo][bed]${sfxIn}amix=inputs=${inputs}:normalize=0,atrim=0:${duration}[mix]`);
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
export function mixVerdict({ integrated, truePeak, silences = [] }) {
  if (!Number.isFinite(integrated)) return { verdict: "not measured", reason: "integrated loudness could not be read from the mastered track" };
  if (!Number.isFinite(truePeak)) return { verdict: "not measured", reason: "true peak could not be read from the mastered track" };
  if (silences.length) return { verdict: "FAIL", reason: "dead air" };
  return { verdict: "PASS", reason: null };
}
