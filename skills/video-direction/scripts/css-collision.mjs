#!/usr/bin/env node
// skills/video-direction/scripts/css-collision.mjs
// The style-collision gate: fail a composition where one class or id is styled twice with
// different declarations, because a later scene's rule silently restyles the earlier scene.
// Usage: node css-collision.mjs <composition dir>     Exit 0 PASS, 1 FAIL, 2 not measured.
//   [--piece <dir>]: where the PASS receipt goes (default: the folder above holding composition/)
import { existsSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { pieceFromArgs, recordPass, removeReceipt } from "./receipts.mjs";
import { findCollisions } from "./css-collision-core.mjs";

const arg = process.argv[2];
if (!arg) { console.log("CSS COLLISION usage: FAIL"); console.error("usage: css-collision.mjs <composition dir> [--piece <dir>]"); process.exit(2); }
const dir = resolve(arg);
const file = join(dir, "index.html");
const piece = pieceFromArgs(process.argv.slice(3), dir);
if (!existsSync(file)) { removeReceipt(piece, "css-collision"); console.log(`CSS COLLISION ${dir}: not measured  no index.html`); process.exit(2); }
const found = findCollisions(readFileSync(file, "utf8"));
console.log(`CSS COLLISION ${dir}: ${found.length ? "FAIL" : "PASS"}  ${found.length} selector${found.length === 1 ? "" : "s"} styled twice`);
for (const c of found) console.log(`  ${c.selector}\n    first:  ${c.first}\n    second: ${c.second}`);
if (found.length) removeReceipt(piece, "css-collision"); else recordPass(piece, "css-collision", dir);
process.exit(found.length ? 1 : 0);
