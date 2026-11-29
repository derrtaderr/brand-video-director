#!/usr/bin/env node
// skills/video-direction/scripts/review-verdict.mjs
// Usage: node review-verdict.mjs <reviewer-reply-file> [--notes <fix-notes.md>]
// Exit 0 only when the reply is a complete, clean PASS against every F-id in fix-notes.md.
import { readFileSync, existsSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { parseVerdict } from "./review-verdict-core.mjs";

const args = process.argv.slice(2);
const file = args.find((a, i) => !a.startsWith("--") && args[i - 1] !== "--notes");
if (!file) { console.log("REVIEW-VERDICT usage: FAIL"); console.error("usage: review-verdict.mjs <reply-file> [--notes <fix-notes.md>]"); process.exit(2); }
const notes = args.includes("--notes") ? args[args.indexOf("--notes") + 1] : join(dirname(fileURLToPath(import.meta.url)), "..", "references", "fix-notes.md");
if (!existsSync(file) || !existsSync(notes)) { console.log(`REVIEW-VERDICT ${file}: FAIL`); console.log("reply or fix-notes file not found"); process.exit(1); }
const ids = [...readFileSync(notes, "utf8").matchAll(/^##\s+(F\d+)\b/gm)].map((m) => m[1]);
const r = parseVerdict(readFileSync(file, "utf8"), ids);
console.log(`REVIEW-VERDICT ${file}: ${r.pass ? "PASS" : "FAIL"}`);
if (r.missing.length) console.log(`missing ledger lines: ${r.missing.join(", ")}`);
for (const f of r.failures) console.log(f);
process.exit(r.pass ? 0 : 1);
