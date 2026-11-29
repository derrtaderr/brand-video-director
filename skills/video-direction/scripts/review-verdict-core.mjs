// skills/video-direction/scripts/review-verdict-core.mjs
// Parses a second reviewer's reply. Pass only when every F-id has a `pass` ledger line, no
// line says fail or unverified, there is no NEW line, and the final line is exactly PASS.
// Ledger line shapes: `F<n>: pass|fail|unverified — ...`, `NEW<n>: blocker|note — ...`
// (a legacy `NEW<n>: fail` is a blocker), `FIX<n>: pass|fail — ...` in a fix-check round.
// Stopping rule (2026-11-29): only a blocker NEW fails; a note is backlog, returned in `notes`.
// In a fix-check round (opts.priorCount = k) FIX1..FIXk must each be present and pass.
// Two independent reviewers: each reply is parsed alone, both must PASS, and the F-ids the
// two grade differently are named so the disagreement is looked at, never averaged away.
const LEDGER = /^(F\d+|NEW\d*|FIX\d+):\s*(pass|fail|unverified|blocker|note)\b/i;
const lines = (text) => String(text).split("\n").map((l) => l.trim()).filter(Boolean);

// One state per F-id: pass, fail or unverified; a later fail/unverified overrides a pass.
export function ledgerStates(text) {
  const state = new Map();
  for (const l of lines(text)) {
    const m = l.match(LEDGER);
    if (!m) continue;
    const id = m[1].toUpperCase();
    if (id.startsWith("NEW") || id.startsWith("FIX")) continue;
    const s = m[2].toLowerCase();
    if (state.get(id) !== "fail" && state.get(id) !== "unverified") state.set(id, s);
  }
  return state;
}

export function parseVerdict(text, fIds, opts = {}) {
  const ls = lines(text);
  const failures = [];
  const notes = [];
  const fix = new Map();
  for (const l of ls) {
    if (/^\d+\./.test(l)) { failures.push(l); continue; }
    const m = l.match(LEDGER);
    if (!m) continue;
    const id = m[1].toUpperCase();
    const s = m[2].toLowerCase();
    if (id.startsWith("NEW")) { if (s === "note") notes.push(l); else failures.push(l); continue; }
    if (id.startsWith("FIX")) { if (fix.get(id) !== "fail") fix.set(id, s); if (s !== "pass") failures.push(l); continue; }
    if (s !== "pass") failures.push(l);
  }
  const state = ledgerStates(text);
  const fixIds = Array.from({ length: opts.priorCount ?? 0 }, (_, i) => `FIX${i + 1}`);
  const missing = [...fIds.filter((id) => !state.has(id)), ...fixIds.filter((id) => !fix.has(id))];
  const finalPass = ls.at(-1) === "PASS";
  if (!finalPass) failures.push("final line is not exactly PASS");
  return { pass: finalPass && !missing.length && !failures.length, missing, failures, notes };
}

// The numbered findings of a round's replies, numbers stripped, deduplicated in first-seen order:
// what the next round, a fix-check, must grade one by one as FIX<n>.
export function priorFindings(texts) {
  const out = [];
  for (const t of texts) for (const l of lines(t)) {
    const m = l.match(/^\d+\.\s*(.+)$/);
    if (m && !out.includes(m[1])) out.push(m[1]);
  }
  return out;
}

// Numbered findings (`<n>. ...`) in a prior-findings file: the count a fix-check round must grade.
export function priorCount(text) {
  return lines(text).filter((l) => /^\d+\./.test(l)).length;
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
