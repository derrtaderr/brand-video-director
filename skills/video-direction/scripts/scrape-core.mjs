// skills/video-direction/scripts/scrape-core.mjs
// Pure parsers for the real-product scrape: regex based, no DOM, no network.
import { judge } from "./stills-check-core.mjs";

const COLOUR = /^(#[0-9a-f]{3,8}|(rgba?|hsla?|lab|lch|oklab|oklch)\([^)]*\))$/i;

export function extractTokens(css) {
  const out = [];
  const seen = new Set();
  const re = /(--[a-zA-Z0-9_-]+)\s*:\s*([^;{}]+?)\s*(?=[;}]|$)/g;
  let m;
  while ((m = re.exec(css))) {
    const name = m[1];
    const value = m[2].replace(/\s*!important$/i, "").trim();
    if (!COLOUR.test(value)) continue;
    const key = name + "\u0000" + value;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push({ name, value });
  }
  return out;
}

const ENTITIES = { "&amp;": "&", "&lt;": "<", "&gt;": ">", "&quot;": '"', "&#39;": "'", "&apos;": "'", "&nbsp;": " " };
function decode(s) {
  return s
    .replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCodePoint(parseInt(h, 16)))
    .replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(Number(d)))
    .replace(/&(amp|lt|gt|quot|apos|nbsp|#39);/g, (e) => ENTITIES[e]);
}

export function extractCopy(html) {
  let s = html
    .replace(/<!--[\s\S]*?-->/g, "")
    .replace(/<(script|style|noscript|svg|head|template)\b[\s\S]*?<\/\1>/gi, " ")
    .replace(/<(br|\/p|\/div|\/h[1-6]|\/li|\/section|\/a|\/button|\/span|\/header|\/footer|\/nav|\/ul)\b[^>]*>/gi, "\n")
    .replace(/<[^>]*>/g, " ");
  s = decode(s);
  const lines = [];
  const seen = new Set();
  for (const raw of s.split("\n")) {
    const l = raw.replace(/\s+/g, " ").trim();
    if (!l || /[<>]/.test(l) || seen.has(l)) continue;
    seen.add(l);
    lines.push(l);
  }
  return lines;
}


// Spans of "customers" sections, matched by id/class/aria-label/heading only (never href
// values), closed by balanced tag counting so nested divs do not end the span early.
export function customerSpans(html) {
  const spans = [];
  const openRe = /<(section|div|ul|aside)\b([^>]*)>/gi;
  let m;
  while ((m = openRe.exec(html))) {
    const attrs = m[2];
    const key = /\b(?:id|class|aria-label)="[^"]*(customers?|logo-?wall|trusted)[^"]*"/i.test(attrs);
    let hit = key;
    if (!hit) {
      const after = html.slice(m.index + m[0].length, m.index + m[0].length + 300);
      hit = /^\s*<h[1-6][^>]*>\s*(trusted by|our customers|customers|loved by)\b/i.test(after);
    }
    if (!hit) continue;
    const tag = m[1].toLowerCase();
    const re = new RegExp(`<(/?)${tag}\\b[^>]*>`, "gi");
    re.lastIndex = m.index;
    let depth = 0;
    let end = html.length;
    let t;
    while ((t = re.exec(html))) {
      depth += t[1] ? -1 : 1;
      if (depth === 0) {
        end = t.index + t[0].length;
        break;
      }
    }
    spans.push([m.index, end]);
  }
  return spans;
}

export function findLogoSvg(html, brand = null) {
  const spans = customerSpans(html);
  // Several labelled svgs can exist (charts, icons); a brand mark is role="img" plus aria-label.
  const re = /<svg\b[^>]*>[\s\S]*?<\/svg>/gi;
  let m;
  let best = null;
  let bestScore = 0;
  while ((m = re.exec(html))) {
    const tag = m[0];
    const open = tag.match(/^<svg\b[^>]*>/i)[0];
    if (/aria-hidden="true"/i.test(open)) continue;
    if (spans.some(([a, b]) => m.index >= a && m.index <= b)) continue;
    if (brand) {
      const lab = open.match(/aria-label="([^"]+)"/i);
      if (!lab || !lab[1].toLowerCase().includes(brand.toLowerCase())) continue;
    }
    const hasLabel = /aria-label="[^"]+"/i.test(open);
    const isImg = /role="img"/i.test(open);
    if (!hasLabel && !isImg) continue;
    const paths = tag.match(/<path\b[^>]*?(?:\/>|>\s*<\/path>)/gi) || [];
    if (!paths.length) continue;
    const score = (hasLabel && isImg ? 100 : hasLabel ? 10 : 1) + Math.min(paths.length, 9) / 10;
    if (score <= bestScore) continue;
    const vb = open.match(/viewBox="([^"]+)"/i);
    best = `<svg xmlns="http://www.w3.org/2000/svg"${vb ? ` viewBox="${vb[1]}"` : ""}>${paths.join("")}</svg>`;
    bestScore = score;
  }
  return best;
}

const IMG_EXT = /\.(svg|png|jpe?g|webp|gif|avif)(\?|#|$)/i;

export function findAssetUrls(html, base) {
  const icons = [];
  const logos = [];
  const customerLogos = [];
  const seen = new Set();
  const customersSpans = customerSpans(html);
  const re = /(?:src|href|data-src)="([^"]+)"/gi;
  let m;
  while ((m = re.exec(html))) {
    const raw = m[1];
    if (!IMG_EXT.test(raw)) continue;
    let url;
    try {
      url = new URL(raw, base).href;
    } catch {
      continue;
    }
    if (seen.has(url)) continue;
    seen.add(url);
    const path = new URL(url).pathname;
    const inCustomers = customersSpans.some(([a, b]) => m.index >= a && m.index <= b);
    if (/customer-?logo/i.test(path) || /\/logos?\//i.test(path) && /customer/i.test(path) || inCustomers) customerLogos.push(url);
    // Connector and brand icons: sites file them under icons/, brands/, integrations/, connectors/ or
    // logos of other products (a singular /brand/ folder is the site's own logo, not an icon). Vector sources are what a 3D decal or a zoomed frame needs; a
    // screenshot crop of an 84px icon blurs the moment it is scaled.
    else if (/\/(icons?|brands|integrations?|connectors?|partners)\//i.test(path) || /\/tile-/i.test(path)) icons.push(url);
    else if (/logo|wordmark/i.test(path)) logos.push(url);
  }
  return { icons, logos, customerLogos };
}

export function extractFonts(htmlAndCss) {
  const names = new Set();
  const re = /([A-Za-z0-9_-]+?)(?:-s\.p\.[a-z0-9-]+|\.[a-z0-9]{8,})?\.woff2?/gi;
  let m;
  while ((m = re.exec(htmlAndCss))) {
    const base = m[1].replace(/^.*\//, "");
    if (base) names.add(base);
  }
  return [...names];
}

export function detectProductVisuals(html) {
  if (/<canvas\b/i.test(html)) return true;
  if (/\b(dashboard)\b/i.test(extractCopy(html).join(" "))) return true;
  if (/app\.[a-z0-9-]+\.[a-z]{2,}/i.test(extractCopy(html).join(" "))) return true;
  const imgRe = /<img\b[^>]*>/gi;
  let m;
  while ((m = imgRe.exec(html))) {
    const w = m[0].match(/\bwidth="?(\d+)/i);
    if (w && Number(w[1]) > 800) return true;
  }
  return false;
}

// When no labelled svg matches the brand, a header <img> is the next-best brand mark: first
// one whose alt names the brand, then one whose src says "logo". Customer sections never count.
export function findLogoImg(html, brand, base) {
  const header = html.match(/<header\b[\s\S]*?<\/header>/i);
  if (!header) return null;
  const spans = customerSpans(header[0]);
  const imgs = [];
  const re = /<img\b[^>]*>/gi;
  let m;
  while ((m = re.exec(header[0]))) {
    if (spans.some(([a, b]) => m.index >= a && m.index <= b)) continue;
    const src = m[0].match(/\bsrc="([^"]+)"/i);
    if (!src) continue;
    const alt = (m[0].match(/\balt="([^"]*)"/i) || [])[1] || "";
    imgs.push({ src: src[1], alt });
  }
  const resolve = (s) => {
    try {
      return new URL(s, base).href;
    } catch {
      return null;
    }
  };
  const byAlt = brand && imgs.find((i) => i.alt.toLowerCase().includes(brand.toLowerCase()));
  if (byAlt && resolve(byAlt.src)) return { url: resolve(byAlt.src), source: "img-alt" };
  const bySrc = imgs.find((i) => /logo/i.test(i.src));
  if (bySrc && resolve(bySrc.src)) return { url: resolve(bySrc.src), source: "img-src" };
  return null;
}

// The HTML heuristic says what the page claims to contain; the slices say what the capture
// actually shows. Visuals are true only if both agree (at least 2 non-blank slices), or a
// human looked (--confirm-visuals). sliceRanges: [{ name, range }] or null if not measured.
// captured: false is the offline --no-network mode, where no capture exists to measure.
export function decideVisuals({ htmlSays, sliceRanges, confirm = false, captured = true, minRange = 8, minNonBlank = 2 }) {
  const measured = Array.isArray(sliceRanges) && sliceRanges.length > 0;
  const blankSlices = measured ? judge(sliceRanges, { minRange }).results.filter((r) => r.status === "BLANK").map((r) => r.name) : [];
  const total = measured ? sliceRanges.length : 0;
  const nonBlank = total - blankSlices.length;
  const mostlyBlank = measured && blankSlices.length > total / 2;
  const pixels = measured ? `${nonBlank} of ${total} slices non-blank` : "slices not measured";
  let hasProductVisuals;
  let visualsReason;
  if (confirm) {
    hasProductVisuals = true;
    visualsReason = `--confirm-visuals (a human read the slices); ${pixels}`;
  } else if (!captured) {
    hasProductVisuals = Boolean(htmlSays);
    visualsReason = `no capture taken (--no-network); HTML heuristic only`;
  } else if (!htmlSays) {
    hasProductVisuals = false;
    visualsReason = `HTML shows no product visual; ${pixels}`;
  } else if (!measured) {
    hasProductVisuals = false;
    visualsReason = `HTML suggests a product visual but ${pixels}`;
  } else if (nonBlank < minNonBlank) {
    hasProductVisuals = false;
    visualsReason = `HTML suggests a product visual but only ${pixels} (need ${minNonBlank})`;
  } else {
    hasProductVisuals = true;
    visualsReason = `HTML suggests a product visual and ${pixels}`;
  }
  return { hasProductVisuals, visualsReason, blankSlices, mostlyBlank };
}
