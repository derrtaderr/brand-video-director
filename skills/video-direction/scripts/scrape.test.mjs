import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, existsSync, writeFileSync, chmodSync, readdirSync } from "node:fs";
import { parseSignalStats } from "./stills-check-core.mjs";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { spawnSync } from "node:child_process";
import { extractTokens, extractCopy, findLogoSvg, findAssetUrls, findLogoImg, decideVisuals } from "./scrape-core.mjs";

const here = dirname(fileURLToPath(import.meta.url));
const fx = (n) => readFileSync(join(here, "fixtures", "scrape", n), "utf8");
const CLI = join(here, "scrape.mjs");

test("extractTokens finds colour custom properties (hex and lab()), deduplicated", () => {
  const t = extractTokens(fx("ossaby.css"));
  assert.ok(t.some((x) => x.name === "--ossaby-surface-canvas" && x.value === "#14161a"));
  assert.ok(t.some((x) => x.name === "--ossaby-brand-palette-pine" && x.value === "#0b6e4f"));
  assert.ok(t.some((x) => x.name === "--ossaby-brand-palette-sage" && x.value === "lab(77.5% -22.4 9.1)"));
  const keys = t.map((x) => x.name + "=" + x.value);
  assert.equal(new Set(keys).size, keys.length);
  assert.ok(!t.some((x) => x.value === "12px" || x.value === "600"));
});

test("extractTokens ignores non-colour values", () => {
  const t = extractTokens(":root{--a:12px;--b:#fff;--c:oklch(0.5 0.1 200);--d:bold}");
  assert.deepEqual(t.map((x) => x.name), ["--b", "--c"]);
});

test("findLogoSvg returns a standalone paths-only svg", () => {
  const s = findLogoSvg(fx("ossaby-home.html"));
  assert.ok(s.startsWith("<svg"));
  assert.equal((s.match(/<path/g) || []).length, 5);
  assert.ok(!/<line|<rect|<g[ >]/.test(s));
  assert.match(s, /viewBox="0 -40 980 360"/);
  assert.match(s, /xmlns=/);
});

test("findLogoSvg returns null when absent", () => {
  assert.equal(findLogoSvg("<html><body>hi</body></html>"), null);
});

test("findAssetUrls separates icons from customer logos", () => {
  const a = findAssetUrls(fx("ossaby-home.html"), "https://www.ossaby.example/");
  assert.ok(a.icons.includes("https://www.ossaby.example/home-v2/icons/tile-warehouse.svg"));
  assert.ok(a.icons.includes("https://www.ossaby.example/home-v2/icons/tile-erp.svg"), "data-src counts");
  assert.ok(a.customerLogos.includes("https://www.ossaby.example/customer-logos/plover-labs.svg"));
  assert.ok(a.customerLogos.includes("https://www.ossaby.example/media/kestrelworks.svg"), "inside the customers section, nested divs");
  assert.deepEqual(a.logos, ["https://www.ossaby.example/brand/ossaby-logo.svg"]);
  assert.ok(!a.icons.some((u) => u.includes("customer-logos")));
  assert.ok(!a.logos.some((u) => u.includes("customer-logos")));
});

test("extractCopy returns clean visible lines", () => {
  const c = extractCopy(fx("ossaby-home.html"));
  assert.ok(c.some((l) => l.includes("Your ledgers,")));
  assert.ok(c.includes("Ossaby matches every bank line to its entry & flags the ones that drift."), "entities decoded");
  assert.ok(c.every((l) => !l.includes("<") && !l.includes(">")));
  assert.ok(!c.some((l) => l.includes("color:red") || l.includes("__x")));
  assert.equal(new Set(c).size, c.length);
});

test("CLI --no-network: image-mock fixture sets hasProductVisuals", () => {
  const out = mkdtempSync(join(tmpdir(), "scrape-"));
  const r = spawnSync("node", [CLI, "https://example.com/", "--out", out, "--no-network", "--html", join(here, "fixtures", "scrape", "image-mock.html")], { encoding: "utf8" });
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.match(r.stdout.split("\n")[0], /^SCRAPE .*: PASS/);
  const m = JSON.parse(readFileSync(join(out, "manifest.json"), "utf8"));
  assert.equal(m.hasProductVisuals, true);
});

test("CLI --no-network: the synthetic brand fixture writes manifest and logo", () => {
  const out = mkdtempSync(join(tmpdir(), "scrape-"));
  const r = spawnSync("node", [CLI, "https://www.ossaby.example/", "--out", out, "--no-network", "--html", join(here, "fixtures", "scrape", "ossaby-home.html"), "--css", join(here, "fixtures", "scrape", "ossaby.css")], { encoding: "utf8" });
  assert.equal(r.status, 0, r.stdout + r.stderr);
  const m = JSON.parse(readFileSync(join(out, "manifest.json"), "utf8"));
  assert.ok(m.tokens.length > 5);
  assert.ok(m.logoSvg.startsWith("<svg"));
  assert.ok(existsSync(join(out, "logo.svg")));
  assert.ok(m.fonts.some((f) => /Quillon/i.test(f)));
  assert.ok(m.fonts.some((f) => /LedgerSerif/i.test(f)));
  assert.ok(Array.isArray(m.captures) && Array.isArray(m.crops));
});

test("CLI with no url exits 2", () => {
  const r = spawnSync("node", [CLI], { encoding: "utf8" });
  assert.equal(r.status, 2);
});

test("customers span survives nested divs; later logos stay customerLogos", () => {
  const h = '<main><section class="customers"><div><div><img src="/a/customer-logos/one.svg"/></div></div><div><div><img src="/x/two.svg"/></div></div><div><img src="/x/last.svg"/></div></section><img src="/icons/tile-pg.svg"/><a href="/customers/story"></a></main>';
  const a = findAssetUrls(h, "https://x.com/");
  assert.ok(a.customerLogos.includes("https://x.com/x/last.svg"));
  assert.deepEqual(a.icons, ["https://x.com/icons/tile-pg.svg"]);
});

test("findLogoSvg picks the brand svg over a larger customer svg", () => {
  const cust = '<section class="customers"><svg aria-label="Acme" role="img" viewBox="0 0 9 9"><path d="M0"/><path d="M1"/><path d="M2"/></svg></section>';
  const brand = '<footer><svg aria-label="Ossaby" role="img" viewBox="0 0 5 5"><path d="M0"/></svg></footer>';
  const s = findLogoSvg(cust + brand, "ossaby");
  assert.match(s, /viewBox="0 0 5 5"/);
  assert.equal(findLogoSvg(cust, null), null);
});

test("CLI: missing chrome is a FAIL on line 1, exit 1", () => {
  const out = mkdtempSync(join(tmpdir(), "scrape-"));
  const r = spawnSync("node", [CLI, "https://example.com/", "--out", out, "--html", join(here, "fixtures", "scrape", "image-mock.html"), "--chrome", "/nonexistent/chrome"], { encoding: "utf8" });
  assert.equal(r.status, 1, r.stdout + r.stderr);
  assert.match(r.stdout.split("\n")[0], /^SCRAPE .*: FAIL \(no capture:/);
});

test("CLI: no slices (ffmpeg missing) is FAIL, exit 1", async () => {
  const { writeFileSync, chmodSync } = await import("node:fs");
  const out = mkdtempSync(join(tmpdir(), "scrape-"));
  const fake = join(out, "fake-chrome.sh");
  writeFileSync(fake, '#!/bin/sh\nfor a in "$@"; do case "$a" in --screenshot=*) printf x > "${a#--screenshot=}";; esac; done\n');
  chmodSync(fake, 0o755);
  const r = spawnSync("node", [CLI, "https://example.com/", "--out", out, "--html", join(here, "fixtures", "scrape", "image-mock.html"), "--chrome", fake, "--ffmpeg", "/nonexistent/ffmpeg"], { encoding: "utf8" });
  assert.equal(r.status, 1, r.stdout + r.stderr);
  assert.match(r.stdout.split("\n")[0], /^SCRAPE .*: FAIL \(no slices/);
});

test("CLI prints a visible logo note when no svg matches the brand", () => {
  const out = mkdtempSync(join(tmpdir(), "scrape-"));
  const r = spawnSync("node", [CLI, "https://example.com/", "--out", out, "--no-network", "--html", join(here, "fixtures", "scrape", "ossaby-home.html")], { encoding: "utf8" });
  assert.match(r.stdout, /logo: none matched brand "example" \(pass --name to set it\)/);
  const m = JSON.parse(readFileSync(join(out, "manifest.json"), "utf8"));
  assert.equal(m.logoSvg, null);
  assert.match(m.logoNote, /none matched/);
});

test("CLI with --name given never tells you to pass --name", () => {
  const out = mkdtempSync(join(tmpdir(), "scrape-"));
  const r = spawnSync("node", [CLI, "https://example.com/", "--out", out, "--no-network", "--html", join(here, "fixtures", "scrape", "ossaby-home.html"), "--name", "Nomatch"], { encoding: "utf8" });
  assert.match(r.stdout, /logo: none matched brand "Nomatch"/);
  assert.doesNotMatch(r.stdout, /pass --name/);
  assert.match(r.stdout, /from --name/);
});

test("the usage line documents --chrome and its macOS default", () => {
  const r = spawnSync("node", [CLI], { encoding: "utf8" });
  assert.match(r.stderr, /--chrome <path> \(default: macOS Google Chrome\)/);
});

test("decideVisuals: HTML says yes but most slices blank is false, with a reason", () => {
  const d = decideVisuals({ htmlSays: true, sliceRanges: [{ name: "slice-0.jpg", range: 120 }, { name: "slice-1000.jpg", range: 0 }, { name: "slice-2000.jpg", range: 1 }] });
  assert.equal(d.hasProductVisuals, false);
  assert.deepEqual(d.blankSlices, ["slice-1000.jpg", "slice-2000.jpg"]);
  assert.match(d.visualsReason, /1 of 3 slices non-blank/);
  assert.equal(d.mostlyBlank, true);
});

test("decideVisuals: HTML yes and two non-blank slices is true; HTML no stays false", () => {
  const ranges = [{ name: "a", range: 90 }, { name: "b", range: 200 }];
  assert.equal(decideVisuals({ htmlSays: true, sliceRanges: ranges }).hasProductVisuals, true);
  const no = decideVisuals({ htmlSays: false, sliceRanges: ranges });
  assert.equal(no.hasProductVisuals, false);
  assert.match(no.visualsReason, /HTML/);
});

test("decideVisuals: --confirm-visuals overrides blank slices", () => {
  const d = decideVisuals({ htmlSays: false, sliceRanges: [{ name: "a", range: 0 }], confirm: true });
  assert.equal(d.hasProductVisuals, true);
  assert.match(d.visualsReason, /confirm-visuals/);
  assert.deepEqual(d.blankSlices, ["a"]);
});

test("decideVisuals: slices not measured cannot vouch for visuals", () => {
  const d = decideVisuals({ htmlSays: true, sliceRanges: null });
  assert.equal(d.hasProductVisuals, false);
  assert.match(d.visualsReason, /not measured/);
});

test("findLogoImg: header img by alt, then by src*=logo; customer logos ignored", () => {
  const h = '<header><a href="/"><img alt="Ossaby" src="/brand/mark.svg"></a></header><section class="customers"><img alt="Ossaby partner" src="/c/logo-acme.svg"></section>';
  assert.deepEqual(findLogoImg(h, "ossaby", "https://x.example/"), { url: "https://x.example/brand/mark.svg", source: "img-alt" });
  const h2 = '<header><img src="/assets/site-logo.png" alt=""></header>';
  assert.deepEqual(findLogoImg(h2, "ossaby", "https://x.example/"), { url: "https://x.example/assets/site-logo.png", source: "img-src" });
  assert.equal(findLogoImg('<header><img src="/hero.png"></header><img alt="Ossaby" src="/x.png">', "ossaby", "https://x.example/"), null);
});

test("CLI --no-network: an img logo in the header is recorded with logoSource", () => {
  const out = mkdtempSync(join(tmpdir(), "scrape-"));
  const r = spawnSync("node", [CLI, "https://www.ossaby.example/", "--out", out, "--no-network", "--html", join(here, "fixtures", "scrape", "img-logo.html")], { encoding: "utf8" });
  assert.equal(r.status, 0, r.stdout + r.stderr);
  const m = JSON.parse(readFileSync(join(out, "manifest.json"), "utf8"));
  assert.equal(m.logoSvg, null);
  assert.equal(m.logoSource, "img-alt");
  assert.equal(m.logoUrl, "https://www.ossaby.example/brand/ossaby-mark.png");
  assert.equal(m.logoNote, null);
});

// A fake browser that "captures" a synthetic PNG, so the pixel judge runs on known slices.
function fakeCapture(out, lavfi) {
  const png = join(out, "synthetic.png");
  const g = spawnSync("ffmpeg", ["-v", "error", "-y", "-f", "lavfi", "-i", lavfi, "-frames:v", "1", png], { encoding: "utf8" });
  if (g.status !== 0) return null;
  const fake = join(out, "fake-chrome.sh");
  writeFileSync(fake, `#!/bin/sh\nfor a in "$@"; do case "$a" in --screenshot=*) cp "${png}" "\${a#--screenshot=}";; esac; done\n`);
  chmodSync(fake, 0o755);
  return fake;
}
const hasFfmpeg = spawnSync("ffmpeg", ["-version"]).status === 0;

test("CLI: blank slices make hasProductVisuals false even when the HTML says yes", { skip: !hasFfmpeg && "ffmpeg not installed" }, () => {
  const out = mkdtempSync(join(tmpdir(), "scrape-"));
  const fake = fakeCapture(out, "color=c=white:s=1920x3000");
  const r = spawnSync("node", [CLI, "https://example.com/", "--out", out, "--html", join(here, "fixtures", "scrape", "image-mock.html"), "--chrome", fake], { encoding: "utf8" });
  assert.equal(r.status, 0, r.stdout + r.stderr);
  const m = JSON.parse(readFileSync(join(out, "manifest.json"), "utf8"));
  assert.equal(m.crops.length, 3);
  assert.equal(m.hasProductVisuals, false);
  assert.equal(m.blankSlices.length, 3);
  assert.match(m.visualsReason, /0 of 3 slices non-blank/);
  assert.match(r.stdout, /WARNING: 3 of 3 slices are blank/);
});

test("CLI: non-blank slices plus HTML yes make hasProductVisuals true", { skip: !hasFfmpeg && "ffmpeg not installed" }, () => {
  const out = mkdtempSync(join(tmpdir(), "scrape-"));
  const fake = fakeCapture(out, "testsrc2=s=1920x3000");
  const r = spawnSync("node", [CLI, "https://example.com/", "--out", out, "--html", join(here, "fixtures", "scrape", "image-mock.html"), "--chrome", fake], { encoding: "utf8" });
  assert.equal(r.status, 0, r.stdout + r.stderr);
  const m = JSON.parse(readFileSync(join(out, "manifest.json"), "utf8"));
  assert.equal(m.hasProductVisuals, true);
  assert.deepEqual(m.blankSlices, []);
  assert.doesNotMatch(r.stdout, /WARNING/);
});

// A real headless browser, if one is installed: CHROME env, the macOS Chrome, or HyperFrames' shell.
async function findChrome() {
  const { readdirSync } = await import("node:fs");
  const { homedir } = await import("node:os");
  const c = [process.env.CHROME, "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome"];
  try {
    const root = join(homedir(), ".cache", "hyperframes", "chrome", "chrome-headless-shell");
    for (const v of readdirSync(root)) for (const d of readdirSync(join(root, v))) c.push(join(root, v, d, "chrome-headless-shell"));
  } catch {}
  return c.find((p) => p && existsSync(p)) || null;
}
const chrome = await findChrome();

test("CLI: the CDP capture scrolls the page, so scroll-revealed content is in the slices", { skip: (!chrome || !hasFfmpeg) && "no headless browser or ffmpeg", timeout: 90000 }, () => {
  const out = mkdtempSync(join(tmpdir(), "scrape-"));
  const html = join(here, "fixtures", "scrape", "scroll-reveal.html");
  const r = spawnSync("node", [CLI, `file://${html}`, "--out", out, "--html", html, "--chrome", chrome], { encoding: "utf8" });
  assert.equal(r.status, 0, r.stdout + r.stderr);
  const m = JSON.parse(readFileSync(join(out, "manifest.json"), "utf8"));
  assert.equal(m.captureMethod, "cdp-scroll", m.notes.join("; "));
  assert.equal(m.hasProductVisuals, true, m.visualsReason);
  assert.ok(m.blankSlices.length <= 1, `blank: ${m.blankSlices}`);
});

test("CLI: the CDP capture records live surfaces, and a light site gets a near-white canvas and the CTA blue", { skip: (!chrome || !hasFfmpeg) && "no headless browser or ffmpeg", timeout: 90000 }, () => {
  const out = mkdtempSync(join(tmpdir(), "scrape-"));
  const html = join(here, "fixtures", "scrape", "light-site.html");
  const r = spawnSync("node", [CLI, `file://${html}`, "--out", out, "--html", html, "--chrome", chrome], { encoding: "utf8" });
  assert.equal(r.status, 0, r.stdout + r.stderr);
  const m = JSON.parse(readFileSync(join(out, "manifest.json"), "utf8"));
  assert.equal(m.captureMethod, "cdp-scroll", m.notes.join("; "));
  assert.equal(m.surfaces.backgrounds[0].hex, "#fbfbfc");
  assert.equal(m.surfaces.actions[0].hex, "#2d5bff");
  const b = spawnSync("node", [join(here, "brand-from-scrape.mjs"), out, "--name", "Light", "--out", join(out, "motion-brand.md"), "--no-network"], { encoding: "utf8" });
  assert.equal(b.status, 0, b.stdout + b.stderr);
  assert.match(b.stdout, /canvas #fbfbfc/);
  assert.match(b.stdout, /accent #2d5bff/);
});

test("CLI: the CDP capture also saves one capture per viewport, so a scroll-driven section's real UI is kept", { skip: (!chrome || !hasFfmpeg) && "no headless browser or ffmpeg", timeout: 90000 }, () => {
  const out = mkdtempSync(join(tmpdir(), "scrape-"));
  const html = join(here, "fixtures", "scrape", "scroll-pinned.html");
  const r = spawnSync("node", [CLI, `file://${html}`, "--out", out, "--html", html, "--chrome", chrome], { encoding: "utf8" });
  assert.equal(r.status, 0, r.stdout + r.stderr);
  const m = JSON.parse(readFileSync(join(out, "manifest.json"), "utf8"));
  assert.equal(m.captureMethod, "cdp-scroll", m.notes.join("; "));
  const files = readdirSync(join(out, "viewport")).sort();
  assert.ok(files.length >= 3, files.join(", "));
  assert.equal(m.viewportCount, files.length);
  assert.deepEqual(m.viewports, files.map((f) => `viewport/${f}`));
  assert.ok(files.every((f) => /^vp-\d{5}\.jpg$/.test(f)), files.join(", "));
  assert.equal(files[0], "vp-00000.jpg");
  // The panel is blank at the top (where the full-page capture is taken, so every slice is blank)
  // and live one viewport down. Names carry the real scrollY, which scroll anchoring may shift.
  const range = (f) => {
    const s = spawnSync("ffmpeg", ["-v", "error", "-i", f, "-vf", "signalstats,metadata=print:file=-", "-f", "null", "-"], { encoding: "utf8" });
    const st = parseSignalStats(s.stdout);
    return st.ymax - st.ymin;
  };
  assert.equal(m.blankSlices.length, m.crops.length, "the fixture reproduces near-blank slices");
  assert.ok(range(join(out, "viewport", files[1])) > 40, "the scroll-driven panel is captured live");
  assert.match(r.stdout, /viewports \d+/);
});

test("CLI: a browser that cannot speak CDP falls back to the screenshot flag", { skip: !hasFfmpeg && "ffmpeg not installed" }, () => {
  const out = mkdtempSync(join(tmpdir(), "scrape-"));
  const fake = fakeCapture(out, "testsrc2=s=1920x2000");
  const r = spawnSync("node", [CLI, "https://example.com/", "--out", out, "--html", join(here, "fixtures", "scrape", "image-mock.html"), "--chrome", fake], { encoding: "utf8" });
  assert.equal(r.status, 0, r.stdout + r.stderr);
  const m = JSON.parse(readFileSync(join(out, "manifest.json"), "utf8"));
  assert.equal(m.captureMethod, "screenshot-flag");
  assert.ok(m.notes.some((n) => /cdp capture failed/.test(n)), m.notes.join("; "));
});

test("findAssetUrls collects brand and integration icons, not only /icons/ paths", () => {
  const html = '<img src="/wp-content/plugins/x/img/brands/github.svg"><img src="/assets/integrations/snowflake.svg">' +
    '<img src="/img/connectors/aws.png"><img src="/img/hero.jpg">';
  const a = findAssetUrls(html, "https://www.example.com/");
  assert.deepEqual(a.icons, [
    "https://www.example.com/wp-content/plugins/x/img/brands/github.svg",
    "https://www.example.com/assets/integrations/snowflake.svg",
    "https://www.example.com/img/connectors/aws.png",
  ]);
});
