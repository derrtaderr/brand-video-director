import test from "node:test";
import assert from "node:assert/strict";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { spawnSync } from "node:child_process";
import { mkdtempSync, writeFileSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { parseVerdict, ledgerStates, disagreements } from "./review-verdict-core.mjs";

// The real F-ids, so the CLI tests (which read fix-notes.md) stay in step as notes are added.
const NOTES = join(dirname(fileURLToPath(import.meta.url)), "..", "references", "fix-notes.md");
const ids = [...readFileSync(NOTES, "utf8").matchAll(/^##\s+(F\d+)\b/gm)].map((m) => m[1]);
const ledger = ids.map((id) => `${id}: pass — beat1-hold`).join("\n");

test("bare PASS fails with every F-id missing", () => {
  const r = parseVerdict("PASS", ids);
  assert.equal(r.pass, false);
  assert.deepEqual(r.missing, ids);
});

test("full ledger then PASS passes", () => {
  assert.deepEqual(parseVerdict(`${ledger}\nPASS\n`, ids), { pass: true, missing: [], failures: [], notes: [] });
});

test("any unverified line fails", () => {
  const r = parseVerdict(`${ledger.replace("F1: pass — beat1-hold", "F1: unverified — no product reference supplied")}\nPASS`, ids);
  assert.equal(r.pass, false);
  assert.equal(r.failures.length, 1);
});

test("a fail line, a NEW line, or a non-PASS final line fails", () => {
  assert.equal(parseVerdict(`${ledger}\nF3: fail — beat2-hold\n1. beat2 — F3 — fix\n`, ids).pass, false);
  assert.equal(parseVerdict(`${ledger}\nNEW1: fail — beat6-hold — clipped\nPASS`, ids).pass, false);
  assert.equal(parseVerdict(`${ledger}\nPASS but check beat 2`, ids).pass, false);
});

test("CLI prints the gate line and exit code", () => {
  const cli = join(dirname(fileURLToPath(import.meta.url)), "review-verdict.mjs");
  const d = mkdtempSync(join(tmpdir(), "rv-"));
  writeFileSync(join(d, "a.txt"), "PASS");
  const bad = spawnSync(process.execPath, [cli, join(d, "a.txt")], { encoding: "utf8" });
  assert.equal(bad.status, 1);
  assert.match(bad.stdout.split("\n")[0], /^REVIEW-VERDICT .*: FAIL$/);
  writeFileSync(join(d, "b.txt"), `${ledger}\nPASS\n`);
  const ok = spawnSync(process.execPath, [cli, join(d, "b.txt")], { encoding: "utf8" });
  assert.equal(ok.status, 0);
  assert.match(ok.stdout.split("\n")[0], /: PASS$/);
});

test("a numbered finding line fails even with a full pass ledger and a final PASS", () => {
  const r = parseVerdict(`${ledger}\n1. beat2 — F3 — fix\nPASS`, ids);
  assert.equal(r.pass, false);
  assert.equal(r.failures.length, 1);
});

test("ledgerStates reads one state per F-id, a later fail overriding a pass", () => {
  const s = ledgerStates(`${ledger}\nF3: fail — beat2-hold\nPASS`, ids);
  assert.equal(s.get("F1"), "pass");
  assert.equal(s.get("F3"), "fail");
});

test("disagreements names the F-ids two replies grade differently, missing included", () => {
  const a = `${ledger}\nPASS`;
  const b = `${ledger.replace("F3: pass — beat1-hold", "F3: fail — beat2-hold").replace("F7: pass — beat1-hold\n", "")}\n1. beat2 — F3 — fix`;
  assert.deepEqual(disagreements([a, b], ids), [
    { id: "F3", states: ["pass", "fail"] },
    { id: "F7", states: ["pass", "missing"] },
  ]);
  assert.deepEqual(disagreements([a, a], ids), []);
});

test("CLI with two replies passes only when both are a clean PASS, and prints disagreeing F-ids", () => {
  const cli = join(dirname(fileURLToPath(import.meta.url)), "review-verdict.mjs");
  const d = mkdtempSync(join(tmpdir(), "rv2-"));
  writeFileSync(join(d, "a.md"), `${ledger}\nPASS\n`);
  writeFileSync(join(d, "b.md"), `${ledger}\nPASS\n`);
  writeFileSync(join(d, "c.md"), `${ledger.replace("F1: pass — beat1-hold", "F1: fail — beat3-hold")}\n1. beat3 — F1 — invented table\n`);
  const ok = spawnSync(process.execPath, [cli, join(d, "a.md"), join(d, "b.md")], { encoding: "utf8" });
  assert.equal(ok.status, 0, ok.stdout);
  assert.match(ok.stdout.split("\n")[0], /^REVIEW-VERDICT .*: PASS$/);
  const bad = spawnSync(process.execPath, [cli, join(d, "a.md"), join(d, "c.md")], { encoding: "utf8" });
  assert.equal(bad.status, 1);
  assert.match(bad.stdout.split("\n")[0], /^REVIEW-VERDICT .*: FAIL$/);
  assert.match(bad.stdout, /reviewers disagree on F1: a\.md pass, c\.md fail/);
});

test("CLI refuses more than two replies", () => {
  const cli = join(dirname(fileURLToPath(import.meta.url)), "review-verdict.mjs");
  const d = mkdtempSync(join(tmpdir(), "rv3-"));
  for (const n of ["a", "b", "c"]) writeFileSync(join(d, `${n}.md`), `${ledger}\nPASS\n`);
  const r = spawnSync(process.execPath, [cli, join(d, "a.md"), join(d, "b.md"), join(d, "c.md")], { encoding: "utf8" });
  assert.equal(r.status, 2);
});

// Stopping rule (2026-11-29): a NEW finding is a blocker or a note. Only blockers fail; notes are
// backlog. A fix-check round grades every prior finding as FIX<n>: pass|fail.
test("a NEW note does not fail; a NEW blocker (or legacy NEW fail) does", () => {
  const note = parseVerdict(`${ledger}\nNEW1: note — beat2-hold — icon a touch soft\nPASS`, ids);
  assert.equal(note.pass, true, JSON.stringify(note));
  assert.deepEqual(note.notes, ["NEW1: note — beat2-hold — icon a touch soft"]);
  assert.equal(parseVerdict(`${ledger}\nNEW1: blocker — beat3-hold — ghost label before the block\nPASS`, ids).pass, false);
  assert.equal(parseVerdict(`${ledger}\nNEW1: fail — beat3-hold — ghost label\nPASS`, ids).pass, false);
});

test("a fix-check round needs a passing FIX line for every prior finding", () => {
  const fixes = "FIX1: pass — beat3-hold\nFIX2: pass — beat7-in";
  assert.equal(parseVerdict(`${ledger}\n${fixes}\nPASS`, ids, { priorCount: 2 }).pass, true);
  const missing = parseVerdict(`${ledger}\nFIX1: pass — beat3-hold\nPASS`, ids, { priorCount: 2 });
  assert.equal(missing.pass, false);
  assert.deepEqual(missing.missing, ["FIX2"]);
  assert.equal(parseVerdict(`${ledger}\nFIX1: pass — x\nFIX2: fail — beat7-in — caption still on a block\nPASS`, ids, { priorCount: 2 }).pass, false);
});

test("CLI --prior counts the numbered findings in the prior-findings file", () => {
  const cli = join(dirname(fileURLToPath(import.meta.url)), "review-verdict.mjs");
  const d = mkdtempSync(join(tmpdir(), "rv4-"));
  writeFileSync(join(d, "prior.md"), "# Prior findings\n\n1. beat3-hold — NEW — ghost label\n2. beat7-in — F7 — caption on a block\n");
  writeFileSync(join(d, "a.md"), `${ledger}\nFIX1: pass — beat3-hold\nNEW1: note — beat5-hold — spacing\nPASS\n`);
  const r = spawnSync(process.execPath, [cli, join(d, "a.md"), "--prior", join(d, "prior.md")], { encoding: "utf8" });
  assert.equal(r.status, 1);
  assert.match(r.stdout, /missing ledger lines: FIX2/);
  writeFileSync(join(d, "b.md"), `${ledger}\nFIX1: pass — beat3-hold\nFIX2: pass — beat7-in\nNEW1: note — beat5-hold — spacing\nPASS\n`);
  const ok = spawnSync(process.execPath, [cli, join(d, "b.md"), "--prior", join(d, "prior.md")], { encoding: "utf8" });
  assert.equal(ok.status, 0, ok.stdout);
  assert.match(ok.stdout, /note: NEW1: note — beat5-hold — spacing/);
});

test("priorFindings gathers the numbered findings of both replies, deduplicated, numbers stripped", async () => {
  const { priorFindings } = await import("./review-verdict-core.mjs");
  const a = "F6: fail — beat1-hold\n1. beat1-hold 2.43s — F6 — labels too small\n2. beat3-hold 14.89s — NEW — ghost label";
  const b = "NEW1: blocker — beat3-hold — ghost\n1. beat3-hold 14.89s — NEW — ghost label\n";
  assert.deepEqual(priorFindings([a, b]), ["beat1-hold 2.43s — F6 — labels too small", "beat3-hold 14.89s — NEW — ghost label"]);
});
