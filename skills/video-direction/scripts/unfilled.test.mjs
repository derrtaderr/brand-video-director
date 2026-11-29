import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, mkdtempSync, writeFileSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { findUnfilled } from "./unfilled-core.mjs";

const here = dirname(fileURLToPath(import.meta.url));
const TEMPLATE = join(here, "..", "..", "..", "templates", "explainer-16x9", "index.html");
const run = (html) => {
  const d = mkdtempSync(join(tmpdir(), "unfilled-"));
  writeFileSync(join(d, "index.html"), html);
  return spawnSync(process.execPath, [join(here, "unfilled.mjs"), d], { encoding: "utf8" });
};
// What a person does to the template: write their copy over every placeholder.
const fill = (html) => html.replace(/\{\{([^}]*)\}\}/g, "$1").replace(/example\.com/gi, "acme.test").replace(/PLACEHOLDER-/g, "clip-");

test("each marker is found with its line number", () => {
  const f = findUnfilled("<p>ok</p>\n<h1>{{Title}}</h1>\n<a>example.com</a> <video src=\"assets/PLACEHOLDER-3d-a.mp4\">");
  assert.deepEqual(f.map((x) => [x.line, x.marker]), [[2, "{{"], [3, "example.com"], [3, "PLACEHOLDER-"]]);
});

test("two placeholders on one line are two findings", () => {
  assert.equal(findUnfilled("<p>{{a}} and {{b}}</p>").length, 2);
});

test("a filled page has nothing to report", () => {
  assert.deepEqual(findUnfilled("<h1>Ship it</h1><a>acme.test</a><video src=\"assets/clip-3d-a.mp4\">"), []);
});

test("the raw explainer template FAILS the gate, listing line numbers", () => {
  const r = run(readFileSync(TEMPLATE, "utf8"));
  assert.equal(r.status, 1);
  assert.match(r.stdout, /^UNFILLED .*: FAIL {2}\d+ placeholders left/);
  assert.match(r.stdout, /line \d+ {2}PLACEHOLDER-/);
  assert.match(r.stdout, /line \d+ {2}\{\{/);
});

test("a filled copy of the explainer template PASSES", () => {
  const r = run(fill(readFileSync(TEMPLATE, "utf8")));
  assert.equal(r.status, 0, r.stdout);
  assert.match(r.stdout, /^UNFILLED .*: PASS {2}0 placeholders left/);
});

test("a missing index.html is not measured (exit 2)", () => {
  const r = spawnSync(process.execPath, [join(here, "unfilled.mjs"), mkdtempSync(join(tmpdir(), "unfilled-"))], { encoding: "utf8" });
  assert.equal(r.status, 2);
  assert.match(r.stdout, /not measured/);
});

test("a PASS writes the unfilled receipt to --piece; a FAIL writes none", () => {
  const p = mkdtempSync(join(tmpdir(), "unfilled-piece-"));
  const d = mkdtempSync(join(tmpdir(), "unfilled-comp-"));
  writeFileSync(join(d, "index.html"), "<p>{{x}}</p>");
  spawnSync(process.execPath, [join(here, "unfilled.mjs"), d, "--piece", p], { encoding: "utf8" });
  assert.equal(existsSync(join(p, "receipts", "unfilled.json")), false);
  writeFileSync(join(d, "index.html"), "<p>done</p>");
  const ok = spawnSync(process.execPath, [join(here, "unfilled.mjs"), d, "--piece", p], { encoding: "utf8" });
  assert.equal(ok.status, 0);
  assert.equal(JSON.parse(readFileSync(join(p, "receipts", "unfilled.json"), "utf8")).result, "PASS");
});

test("a PASS with no piece found says so: no receipt, pass --piece", () => {
  const r = run("<p>done</p>");
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.match(r.stdout, /^no receipt: piece not found, pass --piece$/m);
});
