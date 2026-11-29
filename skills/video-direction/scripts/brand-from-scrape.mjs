#!/usr/bin/env node
// skills/video-direction/scripts/brand-from-scrape.mjs
// Build <project>/motion-brand.md from a scrape dir (manifest.json + capture-1920.png).
// When the tokens yield fewer than 3 roles, the capture is sampled with ffmpeg palettegen.
// When the manifest carries live surfaces (scrape over CDP), canvas = the background covering
// the most page area and accent = the saturated colour buttons and links wear most.
// Usage: brand-from-scrape.mjs <scrape-dir> --name <Brand> --out <motion-brand.md> [--ffmpeg <path>] [--css f] [--html f] [--no-network]
// Exit 0 PASS, 1 FAIL, 2 usage error or not measured (no tokens and no capture to sample).
import { readFileSync, writeFileSync, existsSync, mkdirSync, mkdtempSync } from "node:fs";
import { join, resolve, dirname } from "node:path";
import { tmpdir } from "node:os";
import { spawnSync } from "node:child_process";
import { assignRoles, renderBrand, toHex, countUsage, KEY } from "./brand-from-scrape-core.mjs";

const argv = process.argv.slice(2);
const opt = (n, d) => { const i = argv.indexOf(n); return i >= 0 ? argv[i + 1] : d; };
const dir = argv.find((a, i) => !a.startsWith("--") && !(i > 0 && argv[i - 1].startsWith("--")));
const name = opt("--name"), out = opt("--out"), ffmpeg = opt("--ffmpeg", "ffmpeg");
const fail = (m) => { console.log(`BRAND-FROM-SCRAPE ${dir}: FAIL (${m})`); process.exit(1); };
const notMeasured = (m) => { console.log(`BRAND-FROM-SCRAPE ${dir}: not measured (${m})`); process.exit(2); };
if (!dir || !name || !out) {
  console.log("BRAND-FROM-SCRAPE usage: FAIL");
  console.error("usage: brand-from-scrape.mjs <scrape-dir> --name <Brand> --out <motion-brand.md> [--ffmpeg <path>] [--css f] [--html f] [--no-network]");
  process.exit(2);
}

const mp = join(resolve(dir), "manifest.json");
if (!existsSync(mp)) fail("no manifest.json (run scrape.mjs first)");
let manifest;
try { manifest = JSON.parse(readFileSync(mp, "utf8")); } catch (e) { fail(`manifest unreadable: ${e.message}`); }

const tokens = manifest.tokens || [];
const keyed = (re) => tokens.some((t) => re.test(t.name.toLowerCase()) && toHex(t.value));
const have = [KEY.canvas, KEY.card, KEY.text, KEY.cta].filter(keyed).length;

let sampled = [];
let how = "tokens";
if (have < 3) {
  const png = join(resolve(dir), "capture-1920.png");
  if (existsSync(png)) {
    const tmp = join(mkdtempSync(join(tmpdir(), "bfs-")), "pal.png");
    const r = spawnSync(ffmpeg, ["-v", "error", "-y", "-i", png, "-vf", "palettegen=max_colors=8:stats_mode=full", "-frames:v", "1", tmp], { encoding: "utf8" });
    if (r.status === 0 && existsSync(tmp)) {
      // 8x... palette png: decode to raw rgb and read each pixel.
      const raw = spawnSync(ffmpeg, ["-v", "error", "-i", tmp, "-f", "rawvideo", "-pix_fmt", "rgb24", "-"], { encoding: "buffer", maxBuffer: 1 << 20 });
      if (raw.status === 0) {
        for (let i = 0; i + 2 < Math.min(raw.stdout.length, 8 * 3); i += 3) sampled.push("#" + [...raw.stdout.slice(i, i + 3)].map((v) => v.toString(16).padStart(2, "0")).join(""));
        how = "tokens + sampled capture";
      }
    }
  }
  if (!sampled.length && !tokens.length) notMeasured("no tokens and the capture could not be sampled");
}

// Usage: the manifest's own count if it has one, else count references in the site's CSS and HTML
// (fetched from the manifest URL, or --css/--html files for an offline run).
let usage = manifest.usage || null;
if (!usage) {
  let text = "";
  try {
    if (opt("--css") || opt("--html")) {
      for (const f of [opt("--css"), opt("--html")]) if (f) text += readFileSync(f, "utf8") + "\n";
    } else if (/^https?:/.test(manifest.url || "") && !argv.includes("--no-network")) {
      const get = async (u) => (await fetch(u, { signal: AbortSignal.timeout(15000) })).text();
      const html = await get(manifest.url);
      text = html;
      const hrefs = [...html.matchAll(/<link[^>]*rel="stylesheet"[^>]*href="([^"]+)"/gi), ...html.matchAll(/<link[^>]*href="([^"]+\.css[^"]*)"[^>]*rel="stylesheet"/gi)].map((m) => m[1]);
      for (const h of hrefs) { try { text += "\n" + await get(new URL(h, manifest.url).href); } catch {} }
    }
  } catch {}
  if (text) usage = countUsage(text, tokens);
}
const roles = assignRoles(tokens, sampled, usage, manifest.surfaces || null);
if (manifest.surfaces?.backgrounds?.length) how += " + live surfaces";
mkdirSync(dirname(resolve(out)), { recursive: true });
writeFileSync(out, renderBrand(roles, manifest, name));
console.log(`BRAND-FROM-SCRAPE ${manifest.url || dir}: PASS`);
console.log(`  ${how}: canvas ${roles.canvas}, card ${roles.card}, text ${roles.text}, accent ${roles.accent}, cta ${roles.cta} -> ${out}`);
