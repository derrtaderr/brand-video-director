#!/usr/bin/env node
// skills/video-direction/scripts/scrape.mjs
// Capture a site's real product before any design: tokens, copy, logo, icons, fonts,
// a full-page capture and 1000px slices. A video that invents the product is generic.
// Usage: scrape.mjs <url> --out <dir> [--chrome <path>] [--name <brand>] [--ffmpeg <path>] [--confirm-visuals] [--no-network [--html f] [--css f]]
//   --chrome  the headless browser for the capture; default is the macOS Google Chrome install,
//             /Applications/Google Chrome.app/Contents/MacOS/Google Chrome. Pass it on Linux,
//             Windows or for Chromium. The capture drives it over CDP (cdp-capture.mjs) and
//             scrolls the page first; on failure it falls back to the --screenshot flag.
// Exit 0 PASS, 1 FAIL, 2 usage error.
import { mkdirSync, writeFileSync, readFileSync, existsSync, rmSync } from "node:fs";
import { join } from "node:path";
import { spawnSync } from "node:child_process";
import { cdpCapture } from "./cdp-capture.mjs";
import { parseSignalStats } from "./stills-check-core.mjs";
import { extractTokens, extractCopy, findLogoSvg, findAssetUrls, extractFonts, detectProductVisuals, findLogoImg, decideVisuals } from "./scrape-core.mjs";

const USAGE = "usage: scrape.mjs <url> --out <dir> [--chrome <path> (default: macOS Google Chrome)] [--name <brand>] [--ffmpeg <path>] [--confirm-visuals] [--no-network --html <file> [--css <file>]]";
const UA = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0 Safari/537.36";
const MAC_CHROME = "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";

function parseArgs(argv) {
  const o = { url: null, out: null, chrome: MAC_CHROME, name: null, ffmpeg: "ffmpeg", confirm: false, noNetwork: false, html: null, css: null };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === "--out") o.out = argv[++i];
    else if (a === "--chrome") o.chrome = argv[++i];
    else if (a === "--ffmpeg") o.ffmpeg = argv[++i];
    else if (a === "--name") o.name = argv[++i];
    else if (a === "--confirm-visuals") o.confirm = true;
    else if (a === "--no-network") o.noNetwork = true;
    else if (a === "--html") o.html = argv[++i];
    else if (a === "--css") o.css = argv[++i];
    else if (!a.startsWith("--") && !o.url) o.url = a;
  }
  return o;
}

async function get(url, binary = false) {
  const r = await fetch(url, { headers: { "user-agent": UA } });
  if (!r.ok) throw new Error(`${url} -> HTTP ${r.status}`);
  return binary ? Buffer.from(await r.arrayBuffer()) : r.text();
}

async function main() {
  const o = parseArgs(process.argv.slice(2));
  if (!o.url || !o.out) {
    console.log("SCRAPE usage: FAIL");
    console.error(USAGE);
    process.exit(2);
  }
  mkdirSync(o.out, { recursive: true });
  const notes = [];
  let html;
  let css = "";
  if (o.noNetwork && !o.html) {
    console.log("SCRAPE usage: FAIL");
    console.error("scrape.mjs: --no-network needs --html <file>");
    process.exit(2);
  }
  if (o.html) {
    html = readFileSync(o.html, "utf8");
    if (o.css) css = readFileSync(o.css, "utf8");
  } else {
    try {
      html = await get(o.url);
    } catch (e) {
      console.log(`SCRAPE ${o.url}: FAIL (${e.message})`);
      process.exit(1);
    }
    const hrefs = [...html.matchAll(/<link[^>]*rel="stylesheet"[^>]*href="([^"]+)"/gi), ...html.matchAll(/<link[^>]*href="([^"]+\.css[^"]*)"[^>]*rel="stylesheet"/gi)].map((m) => m[1]);
    for (const h of new Set(hrefs)) {
      try {
        css += (await get(new URL(h, o.url).href)) + "\n";
      } catch (e) {
        notes.push(`css skipped: ${e.message}`);
      }
    }
  }

  const tokens = extractTokens(css + "\n" + [...html.matchAll(/<style[^>]*>([\s\S]*?)<\/style>/gi)].map((m) => m[1]).join("\n"));
  const copy = extractCopy(html);
  let brand = o.name;
  if (!brand) {
    try {
      const parts = new URL(o.url).hostname.split(".");
      brand = parts.length > 1 ? parts[parts.length - 2] : parts[0];
    } catch {}
  }
  const logoSvg = findLogoSvg(html, brand);
  const logoImg = logoSvg ? null : findLogoImg(html, brand, o.url);
  const logoSource = logoSvg ? "svg-aria-label" : logoImg ? logoImg.source : null;
  const logoUrl = logoImg ? logoImg.url : null;
  // A header img found only by src*=logo does not confirm the brand name, so the note stays.
  // The hint to pass --name only makes sense when the brand was guessed from the hostname.
  const nameHint = o.name ? "from --name; check the header for the logo" : "pass --name to set it";
  const logoNote = logoSvg || logoSource === "img-alt" || !brand ? null : `none matched brand "${brand}" (${nameHint})${logoUrl ? `; using the header image ${logoUrl}` : ""}`;
  if (logoSvg) writeFileSync(join(o.out, "logo.svg"), logoSvg);
  let logoFile = logoSvg ? "logo.svg" : null;
  if (logoUrl && !o.noNetwork && !o.html) {
    try {
      const ext = (new URL(logoUrl).pathname.match(/\.(svg|png|jpe?g|webp|gif|avif)$/i) || [, "png"])[1].toLowerCase();
      logoFile = `logo.${ext}`;
      writeFileSync(join(o.out, logoFile), await get(logoUrl, true));
    } catch (e) {
      logoFile = null;
      notes.push(`logo image skipped: ${e.message}`);
    }
  }
  const assets = findAssetUrls(html, o.url);
  const fonts = extractFonts(html + "\n" + css);

  const icons = [];
  if (!o.noNetwork && !o.html && assets.icons.length) {
    mkdirSync(join(o.out, "icons"), { recursive: true });
    for (const u of assets.icons) {
      try {
        const name = new URL(u).pathname.split("/").pop();
        writeFileSync(join(o.out, "icons", name), await get(u, true));
        icons.push(`icons/${name}`);
      } catch (e) {
        notes.push(`icon skipped: ${e.message}`);
      }
    }
  } else {
    icons.push(...assets.icons);
  }

  const captures = [];
  let captureMethod = null;
  let surfaces = null;
  let viewports = [];
  const crops = [];
  let captureFail = null;
  let sliceFail = null;
  if (!o.noNetwork) {
    if (!existsSync(o.chrome)) {
      captureFail = `chrome not found at ${o.chrome} (pass --chrome <path>)`;
    } else {
      const png = join(o.out, "capture-1920.png");
      // Preferred: drive the browser over CDP and scroll the page so scroll-revealed content
      // renders. Fallback: the --screenshot flag, which never scrolls (the pixel judge below
      // then catches a blank capture).
      try {
        rmSync(join(o.out, "viewport"), { recursive: true, force: true }); // no stale viewports from an earlier run
        const cap = await cdpCapture({ chrome: o.chrome, url: o.url, png, viewportDir: join(o.out, "viewport") });
        surfaces = cap.surfaces || null;
        viewports = (cap.viewports || []).map((f) => `viewport/${f}`);
        captureMethod = "cdp-scroll";
      } catch (e) {
        notes.push(`cdp capture failed (${e.message}); fell back to --screenshot, which does not scroll`);
        const r = spawnSync(o.chrome, ["--headless=new", "--disable-gpu", "--hide-scrollbars", "--run-all-compositor-stages-before-draw", "--window-size=1920,8000", "--virtual-time-budget=20000", `--screenshot=${png}`, o.url], { encoding: "utf8" });
        if (existsSync(png)) captureMethod = "screenshot-flag";
        else captureFail = `capture failed (chrome exit ${r.status})`;
      }
      if (captureMethod) {
        captures.push("capture-1920.png");
        let height = 8000;
        const pr = spawnSync("ffprobe", ["-v", "error", "-select_streams", "v:0", "-show_entries", "stream=height", "-of", "csv=p=0", png], { encoding: "utf8" });
        if (pr.status === 0 && Number(pr.stdout.trim()) > 0) height = Number(pr.stdout.trim());
        else notes.push("ffprobe unavailable, assuming 8000px height");
        for (let y = 0; y < height; y += 1000) {
          const name = `slice-${y}.jpg`;
          const f = spawnSync(o.ffmpeg, ["-v", "error", "-y", "-i", png, "-vf", `crop=1920:min(1000\\,ih-${y}):0:${y}`, "-frames:v", "1", join(o.out, name)], { encoding: "utf8" });
          if (f.status === 0 && existsSync(join(o.out, name))) crops.push(name);
          else {
            if (y === 0) notes.push(`no slices: ffmpeg unavailable or failed (${f.error?.message || (f.stderr || "").trim()})`);
            break;
          }
        }
      }
    }
  }
  if (!captureFail && !o.noNetwork && crops.length === 0) sliceFail = notes.find((n) => n.startsWith("no slices")) || "no slices produced";
  if (sliceFail) {
    writeFileSync(join(o.out, "manifest.json"), JSON.stringify({ url: o.url, tokens, copy, logoSvg, icons, fonts, captures, crops, hasProductVisuals: false, error: sliceFail }, null, 2));
    console.log(`SCRAPE ${o.url}: FAIL (${sliceFail})`);
    process.exit(1);
  }
  if (captureFail) {
    writeFileSync(join(o.out, "manifest.json"), JSON.stringify({ url: o.url, tokens, copy, logoSvg, icons, fonts, captures, crops, hasProductVisuals: false, error: captureFail }, null, 2));
    console.log(`SCRAPE ${o.url}: FAIL (no capture: ${captureFail})`);
    process.exit(1);
  }

  // Truth from pixels: the HTML can promise a product screen the capture never shows
  // (scroll-revealed content). Each slice is measured with the stills-check luma judge.
  let sliceRanges = null;
  if (!o.noNetwork) {
    sliceRanges = [];
    for (const name of crops) {
      const r = spawnSync(o.ffmpeg, ["-v", "error", "-i", join(o.out, name), "-vf", "signalstats,metadata=print:file=-", "-f", "null", "-"], { encoding: "utf8" });
      const st = r.status === 0 ? parseSignalStats(r.stdout) : null;
      if (!st) {
        notes.push(`slice ${name} not measured`);
        continue;
      }
      sliceRanges.push({ name, range: st.ymax - st.ymin });
    }
  }
  const { hasProductVisuals, visualsReason, blankSlices, mostlyBlank } = decideVisuals({ htmlSays: detectProductVisuals(html), sliceRanges, confirm: o.confirm, captured: !o.noNetwork });
  const manifest = { url: o.url, tokens, copy, logoSvg, logoSource, logoUrl, logoFile, icons, fonts, captures, captureMethod, surfaces, crops, viewports, viewportCount: viewports.length, hasProductVisuals, visualsReason, blankSlices, logoNote, customerLogos: assets.customerLogos, notes };
  writeFileSync(join(o.out, "manifest.json"), JSON.stringify(manifest, null, 2));
  console.log(`SCRAPE ${o.url}: PASS`);
  console.log(`  tokens ${tokens.length}, copy ${copy.length}, logo ${logoSource || "no"}, icons ${icons.length}, fonts ${fonts.length}, captures ${captures.length}, slices ${crops.length}, viewports ${viewports.length}, product visuals ${hasProductVisuals}`);
  console.log(`  visuals: ${visualsReason}`);
  if (mostlyBlank) console.log(`  WARNING: ${blankSlices.length} of ${crops.length} slices are blank; the capture shows no real product UI (scroll-revealed content?). Read the slices; do not build [ui] beats from them.`);
  if (logoNote) console.log(`  logo: ${logoNote}`);
  for (const n of notes) console.log(`  note: ${n}`);
  process.exit(0);
}

main();
