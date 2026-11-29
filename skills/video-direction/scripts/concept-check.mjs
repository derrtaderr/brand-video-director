#!/usr/bin/env node
// skills/video-direction/scripts/concept-check.mjs
// The concept gate (SKILL.md stage 1b). A piece's visual concept must be its own: three
// concepts that differ from each other in objects, and a picked one that shares no object with
// any earlier piece in the cross-company concept ledger. Object words are compared through
// synonym groups (a block on a belt is a cube on a track), so new labels on old objects fail.
// Usage: node concept-check.mjs <concept.md> --ledger <ledger.jsonl> [--record <piece-id>]
//   --record <piece-id>  on PASS, append the picked concept to the ledger (a re-run replaces
//                        that piece's earlier row; its own row is never a conflict)
// Exit 0 PASS, 1 FAIL, 2 usage error.
import { readFileSync, writeFileSync, existsSync, mkdirSync, realpathSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { parseConcept, parseLedger, judgeConcept, ledgerRow } from "./concept-check-core.mjs";

const USAGE = "usage: concept-check.mjs <concept.md> --ledger <ledger.jsonl> [--record <piece-id>]";

export function parseArgs(argv) {
  const pos = [];
  const o = {};
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === "--ledger" || a === "--record") {
      if (!argv[i + 1] || argv[i + 1].startsWith("--")) throw new Error(`${a} needs a value`);
      o[a.slice(2)] = argv[++i];
    } else if (a.startsWith("--")) throw new Error(`unknown option ${a}`);
    else pos.push(a);
  }
  if (pos.length !== 1) throw new Error("one concept.md is required");
  if (!o.ledger) throw new Error("--ledger <ledger.jsonl> is required (it may not exist yet)");
  return { concept: pos[0], ledger: o.ledger, record: o.record };
}

function main() {
  let args;
  try {
    args = parseArgs(process.argv.slice(2));
    if (!existsSync(args.concept)) throw new Error(`no such file ${args.concept}`);
  } catch (e) {
    console.log("CONCEPT usage: FAIL");
    console.log(`  ${e.message}`);
    console.log(`  ${USAGE}`);
    process.exit(2);
  }
  const concept = parseConcept(readFileSync(args.concept, "utf8"));
  const ledgerText = existsSync(args.ledger) ? readFileSync(args.ledger, "utf8") : "";
  const { rows, errors } = parseLedger(ledgerText);
  const reasons = [...errors, ...judgeConcept(concept, rows, { self: args.record })];
  if (reasons.length) {
    console.log("CONCEPT: FAIL");
    reasons.forEach((r) => console.log(`  ${r}`));
    process.exit(1);
  }
  console.log("CONCEPT: PASS");
  console.log(`  ${concept.concepts.length} concepts, no shared object group; picked "${concept.picked.metaphor}" against ${rows.length} ledger row(s)`);
  if (args.record) {
    const kept = rows.filter((r) => r.piece !== args.record);
    const row = ledgerRow(args.record, concept.picked);
    mkdirSync(dirname(resolve(args.ledger)), { recursive: true });
    writeFileSync(args.ledger, [...kept, row].map((r) => JSON.stringify(r)).join("\n") + "\n");
    console.log(`  recorded ${args.record} in ${args.ledger}${kept.length < rows.length ? " (replaced its earlier row)" : ""}`);
  }
}

if (process.argv[1] && fileURLToPath(import.meta.url) === realpathSync(resolve(process.argv[1]))) main();
