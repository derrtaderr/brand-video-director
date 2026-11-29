// skills/video-direction/scripts/fixtures/samples.mjs
// Real sample pieces (renders, VO, the sound library) are too large and too private to ship,
// so the integration tests that read one find it through env vars and skip, saying why,
// when they are unset or the file is not there.
//   VD_SAMPLE_PIECE  a finished piece folder (composition/, vo/, sfx/, renders/*.mp4)
//   VD_SAMPLES       a folder holding beds/synthwave-bed-raw.mp3, a music bed at least 34s long
//   VD_SAMPLE_TERMS  optional, comma-separated brand and key terms the VO check expects heard
import { existsSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";

const ROOT = process.env.VD_SAMPLES || null;

// The sample piece the integration tests use, or null when VD_SAMPLE_PIECE is unset.
export const SAMPLE_PIECE = process.env.VD_SAMPLE_PIECE || null;
export const SAMPLE_BED = ROOT ? join(ROOT, "beds", "synthwave-bed-raw.mp3") : null;
export const SAMPLE_TERMS = process.env.VD_SAMPLE_TERMS || "Snowflake,BigQuery,Iceberg";

// The newest *.mp4 in <piece>/renders, or null when there is none.
export function sampleRender(piece = SAMPLE_PIECE) {
  if (!piece) return null;
  const dir = join(piece, "renders");
  if (!existsSync(dir)) return null;
  const mp4s = readdirSync(dir).filter((f) => f.endsWith(".mp4")).map((f) => join(dir, f));
  mp4s.sort((a, b) => statSync(b).mtimeMs - statSync(a).mtimeMs);
  return mp4s[0] || null;
}

// A node:test skip value: false when every path exists, else the reason.
export function sampleSkip(...paths) {
  if (!SAMPLE_PIECE) return "VD_SAMPLE_PIECE is not set (point it at a finished piece folder to run this)";
  const miss = paths.find((p) => !p || !existsSync(p));
  if (miss === undefined) return false;
  return miss ? `sample not found: ${miss}` : "VD_SAMPLES is not set or has no bed (needed for this test)";
}
