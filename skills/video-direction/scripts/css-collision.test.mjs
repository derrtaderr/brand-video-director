import test from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync, mkdtempSync, writeFileSync, mkdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { findCollisions } from "./css-collision-core.mjs";
import { SAMPLE_PIECE, sampleSkip } from "./fixtures/samples.mjs";

const here = dirname(fileURLToPath(import.meta.url));
const page = (...styles) => `<html><head>${styles.map((s) => `<style>${s}</style>`).join("")}</head><body></body></html>`;

test("one class styled twice with a differing property across style blocks is a collision", () => {
  const c = findCollisions(page(".url { font-family:mono; font-size:26px; }", ".url { margin:0 auto; width:520px; font-size:30px; }"));
  assert.equal(c.length, 1);
  assert.equal(c[0].selector, ".url");
  assert.match(c[0].first + c[0].second, /font-size/);
});

test("the brief's real bug: disjoint properties on one class still collide (the second rule hijacks the first scene)", () => {
  assert.deepEqual(findCollisions(page(".url { font-family:mono; }", ".url { margin:0 auto; width:520px; }")).map((x) => x.selector), [".url"]);
});

test("the same property with the same value repeated is not a collision", () => {
  assert.deepEqual(findCollisions(page(".a { color:red; }", ".a { color: red ; }")), []);
});

test("comma lists, comments, at-rule blocks and compound selectors are handled", () => {
  const css = `/* .x { color:red } */ .a, .b { color:red; } .c { color:red; } .c { color:blue; }
    @keyframes k { from { opacity:0 } to { opacity:1 } } @keyframes k2 { from { opacity:1 } to { opacity:0 } }
    @property --p { syntax:'<number>'; inherits:false; initial-value:0 } @font-face { font-family:F; src:url(a) } @font-face { font-family:G; src:url(b) }
    .r5 { color:red } .r5 > span { color:blue }`;
  const c = findCollisions(page(css));
  assert.deepEqual(c.map((x) => x.selector), [".c"]);
});

test("fix round 1: :root/html/body/* are exempt; a selector in a list never collides; standalone disjoint .url still fails", () => {
  assert.deepEqual(findCollisions(page(":root{--a:1}", ":root{--b:2}", "body{margin:0}", "body{color:red}", "*{x:1}", "*{x:2}")), []);
  assert.deepEqual(findCollisions(page(".a,.b{color:red}", ".a{margin:0}")), []);
  assert.deepEqual(findCollisions(page(".url{font-family:mono}", ".url{margin:0 auto;width:520px}")).map((x) => x.selector), [".url"]);
});

test("fix round 1: braces inside strings do not break parsing", () => {
  assert.deepEqual(findCollisions(page('.a::before{content:"{"} .b{color:red} .b{color:blue}')).map((x) => x.selector), [".b"]);
});

test("fix round 2: an unbalanced ( or unclosed quote does not swallow the rest of the sheet", () => {
  assert.deepEqual(findCollisions(page(".z{x:rgb(1,2,3} .b{color:red} .b{color:blue}")).map((x) => x.selector), [".b"]);
  assert.deepEqual(findCollisions(page('.a::before{content:"abc}\n.b{color:red}\n.b{color:blue}')).map((x) => x.selector), [".b"]);
});

test("fix round 1: data URIs with semicolons are not truncated", () => {
  const css = (u) => `.a{background:url(data:image/png;base64,${u})}`;
  assert.equal(findCollisions(page(css("AAAA"), css("BBBB"))).length, 1);
  assert.deepEqual(findCollisions(page(css("AAAA"), css("AAAA"))), []);
});

test("rules in different media queries are different contexts", () => {
  assert.deepEqual(findCollisions(page(".a { width:1px } @media (max-width:100px) { .a { width:2px } }")), []);
});

test("ids collide too", () => {
  assert.equal(findCollisions(page("#t { top:1px } #t { top:2px }")).length, 1);
});

const sample = SAMPLE_PIECE && join(SAMPLE_PIECE, "composition", "index.html");
test("real file: the fixed sample composition passes; re-inserting the pre-fix .url rule fails", { skip: sampleSkip(sample) }, () => {
  const html = readFileSync(sample, "utf8");
  assert.deepEqual(findCollisions(html), []);
  const broken = html.replace("</style>", ".url { margin:0 auto; width:520px; }\n</style>");
  assert.deepEqual(findCollisions(broken).map((x) => x.selector), [".url"]);
});

test("CLI prints the verdict line first and exits 1 on a collision, 0 on clean", () => {
  const run = (html) => {
    const d = mkdtempSync(join(tmpdir(), "cc-")); writeFileSync(join(d, "index.html"), html);
    return spawnSync("node", [join(here, "css-collision.mjs"), d], { encoding: "utf8" });
  };
  const bad = run(page(".a{color:red}", ".a{color:blue}"));
  assert.equal(bad.status, 1); assert.match(bad.stdout.split("\n")[0], /^CSS COLLISION .*: FAIL/);
  const ok = run(page(".a{color:red}"));
  assert.equal(ok.status, 0); assert.match(ok.stdout.split("\n")[0], /^CSS COLLISION .*: PASS/);
});

test("a PASS writes the piece's css-collision receipt; a FAIL writes none", () => {
  const p = mkdtempSync(join(tmpdir(), "cc-piece-"));
  const comp = join(p, "composition");
  mkdirSync(comp);
  writeFileSync(join(comp, "index.html"), page(".a{color:red}", ".a{color:blue}"));
  spawnSync("node", [join(here, "css-collision.mjs"), comp], { encoding: "utf8" });
  assert.equal(existsSync(join(p, "receipts", "css-collision.json")), false);
  writeFileSync(join(comp, "index.html"), page(".a{color:red}"));
  const ok = spawnSync("node", [join(here, "css-collision.mjs"), comp], { encoding: "utf8" });
  assert.equal(ok.status, 0);
  const r = JSON.parse(readFileSync(join(p, "receipts", "css-collision.json"), "utf8"));
  assert.equal(r.gate, "css-collision"); assert.equal(r.result, "PASS");
});

test("a PASS with no piece found says so: no receipt, pass --piece", () => {
  const d = mkdtempSync(join(tmpdir(), "cc-nopiece-"));
  writeFileSync(join(d, "index.html"), page(".a{color:red}"));
  const r = spawnSync("node", [join(here, "css-collision.mjs"), d], { encoding: "utf8" });
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.match(r.stdout, /^no receipt: piece not found, pass --piece$/m);
});
