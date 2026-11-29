import test from "node:test";
import assert from "node:assert/strict";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { spawnSync } from "node:child_process";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { parseVerdict } from "./review-verdict-core.mjs";

const ids = Array.from({ length: 10 }, (_, i) => `F${i + 1}`);
const ledger = ids.map((id) => `${id}: pass — beat1-hold`).join("\n");

test("bare PASS fails with every F-id missing", () => {
  const r = parseVerdict("PASS", ids);
  assert.equal(r.pass, false);
  assert.deepEqual(r.missing, ids);
});

test("full ledger then PASS passes", () => {
  assert.deepEqual(parseVerdict(`${ledger}\nPASS\n`, ids), { pass: true, missing: [], failures: [] });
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
