// skills/video-direction/scripts/contact-sheet-core.mjs
// Pure layout and ordering for the review contact sheets. The review step reads 4x2 grids
// of 480-wide tiles, so a reviewer sees eight stills per image instead of opening every PNG.
export const COLS = 4;
export const ROWS = 2;
export const TILE_W = 480;

// n stills at perSheet per image. A short last sheet is padded by the CLI (repeat the last tile).
export function sheetLayout(n, perSheet = COLS * ROWS) {
  return { sheets: Math.max(0, Math.ceil(n / perSheet)), grid: [COLS, ROWS] };
}

// "name<TAB>seconds" lines, as stills-plan.mjs prints them. Keys are the still's base name.
export function parsePlanTsv(text) {
  const map = new Map();
  for (const line of String(text).split(/\r?\n/)) {
    const [name, t] = line.split("\t");
    if (name && t !== undefined && Number.isFinite(Number(t))) map.set(name.replace(/\.(png|jpe?g)$/i, ""), Number(t));
  }
  return map;
}

function seconds(file, plan) {
  const base = file.replace(/\.(png|jpe?g)$/i, "");
  if (plan?.has(base)) return plan.get(base);
  const m = base.match(/^t(\d+(?:\.\d+)?)$/);
  return m ? Number(m[1]) : null;
}

// Time order: plan seconds, else the number in t<seconds>.png, else alphabetical. Stills with
// a known time sort before those without; ties and unknowns fall back to the name.
export function orderStills(files, plan = null) {
  return [...files].sort((a, b) => {
    const ta = seconds(a, plan);
    const tb = seconds(b, plan);
    if (ta !== null && tb !== null && ta !== tb) return ta - tb;
    if ((ta === null) !== (tb === null)) return ta === null ? 1 : -1;
    return a < b ? -1 : a > b ? 1 : 0;
  });
}

// Chunks of perSheet; the last chunk is padded to full with null (the CLI renders null as a blank tile).
export function chunkSheets(ordered, perSheet = COLS * ROWS) {
  const out = [];
  for (let i = 0; i < ordered.length; i += perSheet) {
    const chunk = ordered.slice(i, i + perSheet);
    while (chunk.length < perSheet) chunk.push(null);
    out.push(chunk);
  }
  return out;
}

// xstack layout string for a COLSxROWS grid of equal tiles.
export function xstackLayout() {
  const pos = [];
  for (let r = 0; r < ROWS; r++) for (let c = 0; c < COLS; c++) pos.push(`${c ? Array.from({ length: c }, (_, k) => `w${k}`).join("+") : "0"}_${r ? Array.from({ length: r }, () => "h0").join("+") : "0"}`);
  return pos.join("|");
}

// Plan names with no still file. A missing still is a coverage hole, never a quiet omission.
export function missingStills(files, plan) {
  const have = new Set(files.map((f) => f.replace(/\.(png|jpe?g)$/i, "")));
  return [...plan.keys()].filter((n) => !have.has(n));
}
