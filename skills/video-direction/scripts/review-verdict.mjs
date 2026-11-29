#!/usr/bin/env node
// skills/video-direction/scripts/review-verdict.mjs
// Usage: node review-verdict.mjs <reply-a> [<reply-b>] [--notes <fix-notes.md>]
// Exit 0 only when every reply given is a complete, clean PASS against every F-id in
// fix-notes.md. With two replies (two independent reviewers) both must PASS, and every F-id
// the two grade differently is printed as a disagreement.
import { readFileSync, existsSync } from "node:fs";
import { join, dirname, basename } from "node:path";
import { fileURLToPath } from "node:url";
import { parseVerdict, disagreements } from "./review-verdict-core.mjs";

const USAGE = "usage: review-verdict.mjs <reply-a> [<reply-b>] [--notes <fix-notes.md>]";
const args = process.argv.slice(2);
const files = args.filter((a, i) => !a.startsWith("--") && args[i - 1] !== "--notes");
if (!files.length || files.length > 2) { console.log("REVIEW-VERDICT usage: FAIL"); console.error(USAGE); process.exit(2); }
const label = files.join(" + ");
const notes = args.includes("--notes") ? args[args.indexOf("--notes") + 1] : join(dirname(fileURLToPath(import.meta.url)), "..", "references", "fix-notes.md");
if (!files.every((f) => existsSync(f)) || !existsSync(notes)) { console.log(`REVIEW-VERDICT ${label}: FAIL`); console.log("reply or fix-notes file not found"); process.exit(1); }
const ids = [...readFileSync(notes, "utf8").matchAll(/^##\s+(F\d+)\b/gm)].map((m) => m[1]);
const texts = files.map((f) => readFileSync(f, "utf8"));
const results = texts.map((t) => parseVerdict(t, ids));
const pass = results.every((r) => r.pass);
console.log(`REVIEW-VERDICT ${label}: ${pass ? "PASS" : "FAIL"}`);
results.forEach((r, i) => {
  const pre = files.length > 1 ? `${basename(files[i])}: ` : "";
  if (files.length > 1) console.log(`${pre}${r.pass ? "PASS" : "FAIL"}`);
  if (r.missing.length) console.log(`${pre}missing ledger lines: ${r.missing.join(", ")}`);
  for (const f of r.failures) console.log(`${pre}${f}`);
});
if (files.length === 2) {
  for (const d of disagreements(texts, ids)) {
    console.log(`reviewers disagree on ${d.id}: ${d.states.map((s, i) => `${basename(files[i])} ${s}`).join(", ")}`);
  }
}
process.exit(pass ? 0 : 1);
