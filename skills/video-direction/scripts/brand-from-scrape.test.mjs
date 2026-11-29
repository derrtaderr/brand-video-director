import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, writeFileSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { spawnSync } from "node:child_process";
import { extractTokens } from "./scrape-core.mjs";
import { assignRoles, renderBrand, toHex, contrast, countUsage, KEY, paintedBackgrounds, actionColours, summariseSurfaces } from "./brand-from-scrape-core.mjs";

const here = dirname(fileURLToPath(import.meta.url));
const ossaby = () => extractTokens(readFileSync(join(here, "fixtures", "scrape", "ossaby.css"), "utf8"));

test("toHex converts lab, oklch, rgb and short hex", () => {
  assert.equal(toHex("lab(100% 0 0)"), "#ffffff");
  assert.equal(toHex("#fff"), "#ffffff");
  assert.equal(toHex("rgb(5, 116, 84)"), "#057454");
  assert.equal(toHex("oklch(1 0 0)"), "#ffffff");
  const close = (a, b) => [1, 3, 5].every((i) => Math.abs(parseInt(a.slice(i, i + 2), 16) - parseInt(b.slice(i, i + 2), 16)) <= 1);
  assert.ok(close(toHex("lab(42.8867% -35.1999 9.51918)"), "#057454"), toHex("lab(42.8867% -35.1999 9.51918)"));
});

test("brand tokens: the dark-theme canvas, a CTA from the fill pool, readable light accent", () => {
  const r = assignRoles(ossaby());
  assert.equal(r.canvas, "#14161a", "the darkest canvas-named token wins over the light-theme ones");
  assert.equal(r.card, "#1f2228", "the panel token sits just off the canvas");
  assert.equal(r.text, "#ffffff");
  assert.equal(r.cta, "#0b6e4f");
  assert.ok(contrast(r.accent, r.canvas) >= 4.5, `accent ${r.accent}`);
  assert.ok(contrast(r.text, r.canvas) >= 4.5);
  assert.notEqual(r.card, r.canvas);
  assert.ok(r.palette.length >= 3);
});

test("empty tokens fall back to the sampled palette", () => {
  const r = assignRoles([], ["#0b0b0f", "#1c1c24", "#7c5cff", "#ffffff"]);
  assert.equal(r.canvas, "#0b0b0f");
  assert.equal(r.accent, "#7c5cff");
  assert.equal(r.card, "#1c1c24");
});

test("renderBrand writes a complete brand file", () => {
  const manifest = { url: "https://ossaby.example", fonts: ["LedgerSerif-Regular", "QuillonVF"], logoSvg: "<svg/>", copy: [] };
  const md = renderBrand(assignRoles(ossaby()), manifest, "Ossaby");
  assert.match(md, /^---\nstatus: complete\nsource: .*https:\/\/ossaby\.example.*\d{4}-\d{2}-\d{2}/);
  assert.match(md, /## Constants/);
  assert.match(md, /Mechanism Explainer/);
  assert.match(md, /stand-in/);
  for (const s of ["Launch Film", "Kinetic Essay", "Announcement Card", "Content Hero", "Roundup"]) assert.ok(md.includes(s), s);
  assert.match(md, /#14161a/);
});

test("CLI writes the file and prints PASS first line", () => {
  const dir = mkdtempSync(join(tmpdir(), "bfs-"));
  writeFileSync(join(dir, "manifest.json"), JSON.stringify({ url: "https://ossaby.example", tokens: ossaby(), fonts: [], copy: [] }));
  const out = join(dir, "motion-brand.md");
  const r = spawnSync("node", [join(here, "brand-from-scrape.mjs"), dir, "--name", "Ossaby", "--out", out], { encoding: "utf8" });
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout.split("\n")[0], /^BRAND-FROM-SCRAPE .*: PASS/);
  assert.ok(existsSync(out));
});

test("CLI FAILs on a missing manifest", () => {
  const dir = mkdtempSync(join(tmpdir(), "bfs-"));
  const r = spawnSync("node", [join(here, "brand-from-scrape.mjs"), dir, "--name", "X", "--out", join(dir, "o.md")], { encoding: "utf8" });
  assert.equal(r.status, 1);
  assert.match(r.stdout.split("\n")[0], /^BRAND-FROM-SCRAPE .*: FAIL/);
});

test("accent follows usage, not saturation", () => {
  const tokens = ossaby();
  const base = assignRoles(tokens);
  assert.equal(base.accent, "#d4e157"); // no usage: the most saturated readable colour (citron)
  const usage = {
    "--ossaby-brand-palette-heather": 263, "--ossaby-brand-palette-mist": 241, "--ossaby-brand-palette-sage": 220,
    "--ossaby-brand-palette-pine": 161, "--ossaby-brand-palette-sand": 102,
  };
  const r = assignRoles(tokens, [], usage);
  assert.equal(r.accent, "#b9a3e8", "the most-used readable colour wins over the more saturated citron");
  const hexOf = (n) => toHex(tokens.find((t) => t.name === n).value);
  const readable = Object.keys(usage).map(hexOf).filter((h) => contrast(h, r.canvas) >= 4.5);
  const top3 = readable.sort((a, b) => usage[Object.keys(usage).find((k) => hexOf(k) === b)] - usage[Object.keys(usage).find((k) => hexOf(k) === a)]).slice(0, 3);
  assert.ok(top3.includes(r.accent), r.accent);
  assert.equal(r.cta, "#0b6e4f");
});

test("countUsage counts var() references and literal hex", () => {
  const u = countUsage("a{color:var(--x)}b{color:var(--x);background:#FFF}c{x:#ffffff}", [{ name: "--x", value: "#123456" }]);
  assert.equal(u["--x"], 2);
  assert.equal(u["#ffffff"], 2);
});

test("CLI shares the core KEY (no duplicated regexes)", () => {
  assert.ok(KEY.canvas instanceof RegExp);
  assert.ok(!/canvas\|background/.test(readFileSync(join(here, "brand-from-scrape.mjs"), "utf8")));
});

test("countUsage counts a token exactly: var(--x) is not var(--x-dark), and a fallback still counts", () => {
  const u = countUsage("a{color:var(--x)}b{color:var(--x-dark)}c{color:var( --x , #000)}d{color:var(--x-dark)}", [{ name: "--x", value: "#123456" }, { name: "--x-dark", value: "#000000" }]);
  assert.equal(u["--x"], 2);
  assert.equal(u["--x-dark"], 2);
});

const light = () => JSON.parse(readFileSync(join(here, "fixtures", "scrape", "light-site-surfaces.json"), "utf8"));

test("paintedBackgrounds counts only the area each background actually paints", () => {
  const bg = paintedBackgrounds(light().nodes);
  assert.equal(bg[0].hex, "#fbfbfc", "the page background covers the most area once nested sections are taken out");
  const card = bg.find((b) => b.hex === "#f1f2f4");
  assert.equal(card.area, 1843200 - 600000, "a child's own background is not counted to its parent");
  assert.equal(bg.find((b) => b.hex === "#2d5bff").area, 24000, "one colour sums across elements");
});

test("actionColours counts each button/link's saturated colour, fill first", () => {
  const a = actionColours(light().actions);
  assert.equal(a[0].hex, "#2d5bff");
  assert.equal(a[0].count, 4);
  assert.ok(!a.some((x) => x.hex === "#14171c"), "plain ink links are not a brand colour");
});

test("light site: canvas is the dominant near-white background, accent the saturated CTA colour", () => {
  const f = light();
  const before = assignRoles(f.tokens);
  assert.equal(before.canvas, "#8b9099", "fixture reproduces the token-only miss");
  const r = assignRoles(f.tokens, [], null, summariseSurfaces(f.nodes, f.actions));
  assert.equal(r.canvas, "#fbfbfc");
  assert.equal(r.accent, "#2d5bff");
  assert.equal(r.cta, "#2d5bff");
  assert.ok(contrast(r.text, r.canvas) >= 4.5);
});

test("surfaces with no saturated action colour keep the token accent", () => {
  const f = light();
  const s = summariseSurfaces(f.nodes, f.actions.filter((a) => !/45, 91, 255/.test(a.bg + a.color)));
  const r = assignRoles(f.tokens, [], null, s);
  assert.equal(r.canvas, "#fbfbfc");
  assert.notEqual(r.accent, "#dce6ff", "a pale tint is never the accent");
});

test("CLI reads manifest.surfaces", () => {
  const f = light();
  const dir = mkdtempSync(join(tmpdir(), "bfs-light-"));
  writeFileSync(join(dir, "manifest.json"), JSON.stringify({ url: "https://light.example", tokens: f.tokens, fonts: [], copy: [], surfaces: summariseSurfaces(f.nodes, f.actions) }));
  const out = join(dir, "motion-brand.md");
  const r = spawnSync("node", [join(here, "brand-from-scrape.mjs"), dir, "--name", "Light", "--out", out, "--no-network"], { encoding: "utf8" });
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.match(r.stdout, /canvas #fbfbfc/);
  assert.match(r.stdout, /accent #2d5bff/);
});
