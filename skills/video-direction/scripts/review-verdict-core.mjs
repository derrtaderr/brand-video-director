// skills/video-direction/scripts/review-verdict-core.mjs
// Parses a second reviewer's reply. Pass only when every F-id has a `pass` ledger line, no
// line says fail or unverified, there is no NEW line, and the final line is exactly PASS.
// Ledger line shapes: `F<n>: pass|fail|unverified — ...`, `NEW<n>: fail — ...`.
export function parseVerdict(text, fIds) {
  const lines = String(text).split("\n").map((l) => l.trim()).filter(Boolean);
  const state = new Map();
  const failures = [];
  for (const l of lines) {
    if (/^\d+\./.test(l)) { failures.push(l); continue; }
    const m = l.match(/^(F\d+|NEW\d*):\s*(pass|fail|unverified)\b/i);
    if (!m) continue;
    const id = m[1].toUpperCase();
    const s = m[2].toLowerCase();
    if (id.startsWith("NEW")) { failures.push(l); continue; }
    if (s !== "pass") failures.push(l);
    // a later fail/unverified for the same id overrides an earlier pass
    if (state.get(id) !== "fail" && state.get(id) !== "unverified") state.set(id, s);
  }
  const missing = fIds.filter((id) => !state.has(id));
  const finalPass = lines.at(-1) === "PASS";
  if (!finalPass) failures.push("final line is not exactly PASS");
  return { pass: finalPass && !missing.length && !failures.length, missing, failures };
}
