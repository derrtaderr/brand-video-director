// Pure logic for vo-check: does the transcribed VO still say the brand and key terms?
export function normalise(s) {
  let t = String(s ?? "").toLowerCase().replace(/[^a-z0-9\s]/g, " ").replace(/\s+/g, " ").trim();
  // join runs of single-letter tokens ("o s s a b y" -> "ossaby")
  t = t.replace(/\b(?:[a-z0-9] ){1,}[a-z0-9]\b/g, (m) => m.replace(/ /g, ""));
  return t;
}

// Simple plural/possessive endings a term may carry: "agent" matches "agents", "agent's"
// (normalised to "agent s"), "boxes". Applied the same way to script and transcript.
const SUFFIXES = ["", "s", "es"];
const endsAs = (word, base) => SUFFIXES.some((x) => word === base + x);

// True when the term's tokens appear as whole contiguous tokens, the last one allowed a suffix.
function hasPhrase(toks, tt) {
  for (let i = 0; i + tt.length <= toks.length; i++) {
    let ok = true;
    for (let k = 0; k < tt.length - 1 && ok; k++) ok = toks[i + k] === tt[k];
    if (ok && endsAs(toks[i + tt.length - 1], tt[tt.length - 1])) return true;
  }
  return false;
}

// True when tc equals the concatenation of whole contiguous tokens (suffix allowed),
// so a coined word split by Whisper ("art ie") still counts.
function spansTokens(toks, tc) {
  for (let i = 0; i < toks.length; i++) {
    let acc = "";
    for (let j = i; j < toks.length && acc.length < tc.length + 2; j++) {
      acc += toks[j];
      if (endsAs(acc, tc)) return true;
    }
  }
  return false;
}

// One matcher for both sides: whole word, simple plural/possessive allowed.
export function saysTerm(text, term) {
  const t = normalise(term);
  if (!t) return false;
  const toks = normalise(text).split(" ").filter(Boolean);
  return hasPhrase(toks, t.split(" ")) || spansTokens(toks, t.replace(/ /g, ""));
}

// Terms present in the script that the transcript does not contain.
export function termMisses(script, heard, terms) {
  const misses = [];
  for (const term of terms) {
    if (!normalise(term)) continue;
    if (!saysTerm(script, term)) continue;
    if (saysTerm(heard, term)) continue;
    misses.push(term);
  }
  return misses;
}
