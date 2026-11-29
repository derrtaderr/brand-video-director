#!/usr/bin/env node
// skills/video-direction/scripts/review-verdict.mjs
// Usage: node review-verdict.mjs <reply-a> [<reply-b>] [--notes <fix-notes.md>] [--prior <prior-findings.md>]
// --prior: a fix-check round. Every numbered finding in that file must get a passing FIX<n> line.
// A `NEW<n>: note` line never fails; it is printed as `note:` for the backlog.
// Exit 0 only when every reply given is a complete, clean PASS against every F-id in
// fix-notes.md. With two replies (two independent reviewers) both must PASS, and every F-id
// the two grade differently is printed as a disagreement.
import { readFileSync, existsSync } from "node:fs";
import { join, dirname, basename } from "node:path";
import { fileURLToPath } from "node:url";
import { parseVerdict, disagreements, priorCount } from "./review-verdict-core.mjs";

const USAGE = "usage: review-verdict.mjs <reply-a> [<reply-b>] [--notes <fix-notes.md>] [--prior <prior-findings.md>]";
const args = process.argv.slice(2);
const files = args.filter((a, i) => !a.startsWith("--") && args[i - 1] !== "--notes" && args[i - 1] !== "--prior");
const priorFile = args.includes("--prior") ? args[args.indexOf("--prior") + 1] : null;
if (!files.length || files.length > 2) { console.log("REVIEW-VERDICT usage: FAIL"); console.error(USAGE); process.exit(2); }
const label = files.join(" + ");
const notes = args.includes("--notes") ? args[args.indexOf("--notes") + 1] : join(dirname(fileURLToPath(import.meta.url)), "..", "references", "fix-notes.md");
if (!files.every((f) => existsSync(f)) || !existsSync(notes) || (priorFile && !existsSync(priorFile))) { console.log(`REVIEW-VERDICT ${label}: FAIL`); console.log("reply or fix-notes file not found"); process.exit(1); }
const ids = [...readFileSync(notes, "utf8").matchAll(/^##\s+(F\d+)\b/gm)].map((m) => m[1]);
const texts = files.map((f) => readFileSync(f, "utf8"));
const prior = priorFile ? priorCount(readFileSync(priorFile, "utf8")) : 0;
const results = texts.map((t) => parseVerdict(t, ids, { priorCount: prior }));
const pass = results.every((r) => r.pass);
console.log(`REVIEW-VERDICT ${label}: ${pass ? "PASS" : "FAIL"}`);
results.forEach((r, i) => {
  const pre = files.length > 1 ? `${basename(files[i])}: ` : "";
  if (files.length > 1) console.log(`${pre}${r.pass ? "PASS" : "FAIL"}`);
  if (r.missing.length) console.log(`${pre}missing ledger lines: ${r.missing.join(", ")}`);
  for (const f of r.failures) console.log(`${pre}${f}`);
  for (const n of r.notes) console.log(`${pre}note: ${n}`);
});
if (files.length === 2) {
  for (const d of disagreements(texts, ids)) {
    console.log(`reviewers disagree on ${d.id}: ${d.states.map((s, i) => `${basename(files[i])} ${s}`).join(", ")}`);
  }
}
process.exit(pass ? 0 : 1);
