import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, writeFileSync, readFileSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { spawnSync } from "node:child_process";
import { parseConcept, objectGroups, groupsOf, judgeConcept, parseLedger, singular, splitList } from "./concept-check-core.mjs";

const here = dirname(fileURLToPath(import.meta.url));
const CLI = join(here, "concept-check.mjs");
const run = (args) => spawnSync(process.execPath, [CLI, ...args], { encoding: "utf8" });

const concept = ({ c3 = "Objects: a paper ledger, ink stamp\nShapes: rectangle, circle", picked = "Metaphor: a key ring stands for the access a person holds\nObjects: key, ring of hooks\nShapes: circle, line" } = {}) => `# Concept

## Concepts

### 1. Key ring
Metaphor: a key ring stands for the access a person holds
Objects: key, ring of hooks
Shapes: circle, line
Composition/camera: close on the ring, slow push in
Medium: 3D
Why this company: its product is literally the list of who holds which key

### 2. Tide line
**Metaphor:** a tide line stands for permissions drifting over time
**Objects:** sand, water, footprints
**Shapes:** curve, wave
Medium: 2D

### 3. Ledger
- Metaphor: a ledger stands for the audit trail
- ${c3.split("\n")[0]}
- ${c3.split("\n")[1]}
Medium: mixed

## Picked
${picked}
Why: it is the one only this company can own.
`;

const piece = (md, ledger = "") => {
  const d = mkdtempSync(join(tmpdir(), "concept-"));
  writeFileSync(join(d, "concept.md"), md);
  if (ledger) writeFileSync(join(d, "ledger.jsonl"), ledger);
  return d;
};
const row = (r) => JSON.stringify({ date: "2026-11-01", metaphor: "m", shapes: [], ...r });

test("synonyms and plurals fold into one group", () => {
  assert.equal(singular("boxes"), "box");
  assert.equal(singular("arches"), "arch");
  assert.equal(singular("lanes"), "lane");
  assert.deepEqual(objectGroups("glowing data blocks").map((g) => g.group), ["cube"]);
  assert.deepEqual(objectGroups("a conveyor belt").map((g) => g.group), ["track"]);
  assert.deepEqual(objectGroups("checkpoint arch").map((g) => g.group), ["gate"]);
  assert.deepEqual(objectGroups("stone plinth").map((g) => g.group), ["platform"]);
  assert.deepEqual(objectGroups("slats").map((g) => g.group), ["row"]);
  assert.deepEqual(objectGroups("orbs").map((g) => g.group), ["sphere"]);
  assert.deepEqual(objectGroups("identity badge").map((g) => g.group), ["badge"], "an ungrouped phrase compares by its noun");
  assert.deepEqual(splitList("**a, b and c; d**"), ["a", "b", "c", "d"]);
});

test("parseConcept reads three concepts and the pick, plain, bold or bulleted", () => {
  const c = parseConcept(concept());
  assert.equal(c.concepts.length, 3);
  assert.deepEqual(c.concepts[1].objects, ["sand", "water", "footprints"]);
  assert.equal(c.concepts[2].metaphor, "a ledger stands for the audit trail");
  assert.deepEqual(c.picked.objects, ["key", "ring of hooks"]);
  assert.deepEqual(c.picked.shapes, ["circle", "line"]);
});

test("a fresh concept against an empty ledger passes", () => {
  assert.deepEqual(judgeConcept(parseConcept(concept()), []), []);
});

test("a picked object in the same group as a ledger row fails, naming the row and the word", () => {
  const md = concept({ picked: "Metaphor: requests stopping at a door\nObjects: request tokens, doorway, landing pad\nShapes: square" });
  const rows = [{ piece: "earlier-piece", date: "2026-11-01", objects: ["blocks", "track", "gate", "platform"] }];
  const r = judgeConcept(parseConcept(md), rows);
  assert.ok(r.some((x) => /"doorway" is in the group "gate", which earlier-piece \(2026-11-01\) already used \("gate"\)/.test(x)), r.join("\n"));
  assert.ok(r.some((x) => /"pad" is in the group "platform"/.test(x)), r.join("\n"));
});

test("fewer than three concepts fails", () => {
  const md = concept().replace(/### 3\. Ledger[\s\S]*?(?=## Picked)/, "");
  const r = judgeConcept(parseConcept(md), []);
  assert.ok(r.some((x) => /has 2 concept\(s\)/.test(x)), r.join("\n"));
});

test("two concepts that share an object group fail", () => {
  const md = concept({ c3: "Objects: brass keys, a cabinet\nShapes: rectangle" });
  const r = judgeConcept(parseConcept(md), []);
  assert.ok(r.some((x) => /concepts 1 \(1\. Key ring\) and 3 \(3\. Ledger\) share the object group "key"/.test(x)), r.join("\n"));
});

test("a missing pick fails", () => {
  const md = concept().replace(/## Picked[\s\S]*$/, "");
  assert.ok(judgeConcept(parseConcept(md), []).some((x) => /no "## Picked" section/.test(x)));
});

test("groupsOf keeps the first word that put each group there", () => {
  assert.deepEqual([...groupsOf(["blocks", "a box", "rail"])], [["cube", "block"], ["track", "rail"]]);
});

test("parseLedger reads JSONL and names a bad line", () => {
  const { rows, errors } = parseLedger(`${row({ piece: "a", objects: ["x"] })}\n\nnot json\n{"piece":"b"}\n`);
  assert.equal(rows.length, 1);
  assert.equal(errors.length, 2);
  assert.match(errors[0], /ledger line 3/);
});

test("CLI: PASS exits 0, FAIL exits 1 with reasons, usage exits 2", () => {
  const ok = piece(concept());
  const p = run([join(ok, "concept.md"), "--ledger", join(ok, "ledger.jsonl")]);
  assert.equal(p.status, 0, p.stdout + p.stderr);
  assert.equal(p.stdout.split("\n")[0], "CONCEPT: PASS");
  const bad = piece(concept({ picked: "Metaphor: m\nObjects: cubes on a belt\nShapes: square" }), row({ piece: "earlier-piece", objects: ["block", "lane"] }) + "\n");
  const f = run([join(bad, "concept.md"), "--ledger", join(bad, "ledger.jsonl")]);
  assert.equal(f.status, 1, f.stdout + f.stderr);
  assert.equal(f.stdout.split("\n")[0], "CONCEPT: FAIL");
  assert.match(f.stdout, /"cube".*earlier-piece/);
  assert.match(f.stdout, /"track".*earlier-piece/);
  const u = run([join(ok, "concept.md")]);
  assert.equal(u.status, 2);
  assert.equal(u.stdout.split("\n")[0], "CONCEPT usage: FAIL");
  assert.equal(run([]).status, 2);
});

test("CLI --record appends on PASS only, and a re-run replaces the piece's own row", () => {
  const d = piece(concept(), row({ piece: "earlier-piece", objects: ["sand dune"] }) + "\n");
  const ledger = join(d, "ledger.jsonl");
  const r1 = run([join(d, "concept.md"), "--ledger", ledger, "--record", "this-piece"]);
  assert.equal(r1.status, 0, r1.stdout);
  let rows = readFileSync(ledger, "utf8").trim().split("\n").map((l) => JSON.parse(l));
  assert.deepEqual(rows.map((r) => r.piece), ["earlier-piece", "this-piece"]);
  assert.deepEqual(rows[1].objects, ["key", "ring of hooks"]);
  assert.match(rows[1].date, /^\d{4}-\d{2}-\d{2}$/);
  const r2 = run([join(d, "concept.md"), "--ledger", ledger, "--record", "this-piece"]);
  assert.equal(r2.status, 0, "its own earlier row is not a conflict");
  rows = readFileSync(ledger, "utf8").trim().split("\n").map((l) => JSON.parse(l));
  assert.equal(rows.length, 2);
  const bad = piece(concept({ picked: "Metaphor: m\nObjects: sand\nShapes: x" }), row({ piece: "earlier-piece", objects: ["sand"] }) + "\n");
  const before = readFileSync(join(bad, "ledger.jsonl"), "utf8");
  const r3 = run([join(bad, "concept.md"), "--ledger", join(bad, "ledger.jsonl"), "--record", "next"]);
  assert.equal(r3.status, 1);
  assert.equal(readFileSync(join(bad, "ledger.jsonl"), "utf8"), before, "a FAIL records nothing");
});

test("CLI --record creates the ledger when it does not exist yet", () => {
  const d = piece(concept());
  const ledger = join(d, "studio", "concept-ledger.jsonl");
  const r = run([join(d, "concept.md"), "--ledger", ledger, "--record", "first"]);
  assert.equal(r.status, 0, r.stdout);
  assert.ok(existsSync(ledger));
});
