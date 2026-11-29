// Pure logic for vo-check: does the transcribed VO still say the brand and key terms?
export function normalise(s) {
  let t = String(s ?? "").toLowerCase().replace(/[^a-z0-9\s]/g, " ").replace(/\s+/g, " ").trim();
  // join runs of single-letter tokens ("o s s a b y" -> "ossaby")
  t = t.replace(/\b(?:[a-z0-9] ){1,}[a-z0-9]\b/g, (m) => m.replace(/ /g, ""));
  return t;
}

// True when tc equals the concatenation of whole contiguous heard tokens.
function spansTokens(h, tc) {
  const toks = h.split(" ").filter(Boolean);
  for (let i = 0; i < toks.length; i++) {
    let acc = "";
    for (let j = i; j < toks.length && acc.length < tc.length; j++) {
      acc += toks[j];
      if (acc === tc) return true;
    }
  }
  return false;
}

const compact = (s) => normalise(s).replace(/ /g, "");

// Terms present in the script that the transcript does not contain.
// Whisper often splits a coined word ("art ie"), so fall back to a space-free match.
export function termMisses(script, heard, terms) {
  const s = normalise(script);
  const h = normalise(heard);
  const sc = compact(script);
  const misses = [];
  for (const term of terms) {
    const t = normalise(term);
    if (!t) continue;
    const tc = t.replace(/ /g, "");
    const inScript = ` ${s} `.includes(` ${t} `) || sc.includes(tc);
    if (!inScript) continue;
    if (` ${h} `.includes(` ${t} `) || spansTokens(h, tc)) continue;
    misses.push(term);
  }
  return misses;
}
