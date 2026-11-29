#!/usr/bin/env node
// skills/video-direction/scripts/unfilled.mjs
// The unfilled-template gate: fail a composition that still carries template placeholders
// ({{...}}, example.com, PLACEHOLDER-* media). Run it before render.
// Usage: node unfilled.mjs <composition dir>     Exit 0 PASS, 1 FAIL, 2 not measured.
//   [--piece <dir>]: where the PASS receipt goes (default: the folder above holding composition/)
import { existsSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { pieceFromArgs, recordPass, removeReceipt } from "./receipts.mjs";
import { findUnfilled } from "./unfilled-core.mjs";

const arg = process.argv[2];
if (!arg) { console.log("UNFILLED usage: FAIL"); console.error("usage: unfilled.mjs <composition dir> [--piece <dir>]"); process.exit(2); }
const dir = resolve(arg);
const file = join(dir, "index.html");
const piece = pieceFromArgs(process.argv.slice(3), dir);
if (!existsSync(file)) { removeReceipt(piece, "unfilled"); console.log(`UNFILLED ${dir}: not measured  no index.html`); process.exit(2); }
const found = findUnfilled(readFileSync(file, "utf8"));
console.log(`UNFILLED ${dir}: ${found.length ? "FAIL" : "PASS"}  ${found.length} placeholder${found.length === 1 ? "" : "s"} left`);
for (const f of found) console.log(`  line ${f.line}  ${f.marker}  ${f.text}`);
if (found.length) removeReceipt(piece, "unfilled"); else recordPass(piece, "unfilled", dir);
process.exit(found.length ? 1 : 0);
