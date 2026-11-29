// skills/video-direction/scripts/review-verdict-core.mjs
// Parses a second reviewer's reply. Pass only when every F-id has a `pass` ledger line, no
// line says fail or unverified, there is no NEW line, and the final line is exactly PASS.
// Ledger line shapes: `F<n>: pass|fail|unverified — ...`, `NEW<n>: fail — ...`.
// Two independent reviewers: each reply is parsed alone, both must PASS, and the F-ids the
// two grade differently are named so the disagreement is looked at, never averaged away.
const LEDGER = /^(F\d+|NEW\d*):\s*(pass|fail|unverified)\b/i;
const lines = (text) => String(text).split("\n").map((l) => l.trim()).filter(Boolean);

// One state per F-id: pass, fail or unverified; a later fail/unverified overrides a pass.
export function ledgerStates(text) {
  const state = new Map();
  for (const l of lines(text)) {
    const m = l.match(LEDGER);
    if (!m) continue;
    const id = m[1].toUpperCase();
    if (id.startsWith("NEW")) continue;
    const s = m[2].toLowerCase();
    if (state.get(id) !== "fail" && state.get(id) !== "unverified") state.set(id, s);
  }
  return state;
}

export function parseVerdict(text, fIds) {
  const ls = lines(text);
  const failures = [];
  for (const l of ls) {
    if (/^\d+\./.test(l)) { failures.push(l); continue; }
    const m = l.match(LEDGER);
    if (!m) continue;
    if (m[1].toUpperCase().startsWith("NEW") || m[2].toLowerCase() !== "pass") failures.push(l);
  }
  const state = ledgerStates(text);
  const missing = fIds.filter((id) => !state.has(id));
  const finalPass = ls.at(-1) === "PASS";
  if (!finalPass) failures.push("final line is not exactly PASS");
  return { pass: finalPass && !missing.length && !failures.length, missing, failures };
}

// F-ids the replies grade differently (a missing line counts as its own state).
export function disagreements(texts, fIds) {
  const states = texts.map((t) => ledgerStates(t));
  const out = [];
  for (const id of fIds) {
    const per = states.map((s) => s.get(id) ?? "missing");
    if (new Set(per).size > 1) out.push({ id, states: per });
  }
  return out;
}
