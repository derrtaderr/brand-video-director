// skills/video-direction/scripts/brand-from-scrape-core.mjs
// Pure: scraped tokens (or a sampled palette) -> colour roles -> a motion-brand.md.

const clamp = (x) => Math.min(1, Math.max(0, x));
const enc = (c) => (c <= 0.0031308 ? 12.92 * c : 1.055 * Math.pow(c, 1 / 2.4) - 0.055);
const hex2 = (v) => Math.round(clamp(v) * 255).toString(16).padStart(2, "0");
const rgbHex = (r, g, b) => "#" + hex2(r) + hex2(g) + hex2(b);
const nums = (s) => s.replace(/[(),/]/g, " ").split(/\s+/).slice(1).filter(Boolean);
const num = (v) => (String(v).endsWith("%") ? parseFloat(v) / 100 : parseFloat(v));

// CSS lab() is D50; convert to sRGB through XYZ with the Bradford D50->D65 adaptation.
function labToHex(L, a, b) {
  const fy = (L + 16) / 116, fx = fy + a / 500, fz = fy - b / 200;
  const e = 216 / 24389, k = 24389 / 27;
  const f = (t) => (t ** 3 > e ? t ** 3 : (116 * t - 16) / k);
  const X = 0.3457 / 0.3585 * f(fx), Y = L > 8 ? fy ** 3 : L / k, Z = (1 - 0.3457 - 0.3585) / 0.3585 * f(fz);
  const x = 0.9555766 * X - 0.0230393 * Y + 0.0631636 * Z;
  const y = -0.0282895 * X + 1.0099416 * Y + 0.0210077 * Z;
  const z = 0.0122982 * X - 0.020483 * Y + 1.3299098 * Z;
  return rgbHex(
    enc(3.2404542 * x - 1.5371385 * y - 0.4985314 * z),
    enc(-0.969266 * x + 1.8760108 * y + 0.041556 * z),
    enc(0.0556434 * x - 0.2040259 * y + 1.0572252 * z),
  );
}
function oklabToHex(L, a, b) {
  const l = (L + 0.3963377774 * a + 0.2158037573 * b) ** 3;
  const m = (L - 0.1055613458 * a - 0.0638541728 * b) ** 3;
  const s = (L - 0.0894841775 * a - 1.291485548 * b) ** 3;
  return rgbHex(
    enc(4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s),
    enc(-1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s),
    enc(-0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s),
  );
}
function hslToHex(h, s, l) {
  const f = (n) => { const k = (n + h / 30) % 12; return l - s * Math.min(l, 1 - l) * Math.max(-1, Math.min(k - 3, 9 - k, 1)); };
  return rgbHex(f(0), f(8), f(4));
}

// Returns a 6-digit lowercase hex, or null when the value is not an opaque colour we can read.
export function toHex(value) {
  const v = String(value).trim().toLowerCase();
  let m = v.match(/^#([0-9a-f]{3,8})$/);
  if (m) {
    let h = m[1];
    if (h.length === 3 || h.length === 4) h = [...h].map((c) => c + c).join("");
    if (h.length === 8) { if (h.slice(6) !== "ff") return null; h = h.slice(0, 6); }
    return h.length === 6 ? "#" + h : null;
  }
  m = v.match(/^(rgba?|hsla?|lab|lch|oklab|oklch)\(/);
  if (!m) return null;
  const p = nums(v);
  const alpha = p.length > 3 ? num(p[3]) : 1;
  if (alpha < 1) return null;
  const fn = m[1];
  if (fn.startsWith("rgb")) return rgbHex(...p.slice(0, 3).map((x) => (String(x).endsWith("%") ? parseFloat(x) / 100 : parseFloat(x) / 255)));
  if (fn.startsWith("hsl")) return hslToHex(parseFloat(p[0]), num(p[1]), num(p[2]));
  if (fn === "lab") return labToHex(parseFloat(p[0]), parseFloat(p[1]), parseFloat(p[2]));
  if (fn === "lch") { const h = parseFloat(p[2]) * Math.PI / 180; return labToHex(parseFloat(p[0]), parseFloat(p[1]) * Math.cos(h), parseFloat(p[1]) * Math.sin(h)); }
  if (fn === "oklab") return oklabToHex(num(p[0]), parseFloat(p[1]), parseFloat(p[2]));
  const h = parseFloat(p[2]) * Math.PI / 180; // oklch
  return oklabToHex(num(p[0]), parseFloat(p[1]) * Math.cos(h), parseFloat(p[1]) * Math.sin(h));
}

const rgb = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255);
export function luminance(hex) {
  const [r, g, b] = rgb(hex).map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}
export function contrast(a, b) {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}
function saturation(hex) {
  const [r, g, b] = rgb(hex), mx = Math.max(r, g, b), mn = Math.min(r, g, b);
  if (mx === mn) return 0;
  return (mx - mn) / (1 - Math.abs(mx + mn - 1));
}
const chroma = (hex) => { const c = rgb(hex); return Math.max(...c) - Math.min(...c); };
const uniq = (a) => [...new Set(a)];
const mix = (a, b, t) => rgbHex(...rgb(a).map((x, i) => x + (rgb(b)[i] - x) * t));
const maxBy = (arr, f) => arr.reduce((best, x) => (best === undefined || f(x) > f(best) ? x : best), undefined);

export const KEY = {
  canvas: /canvas|background|(^|-)bg(-|$)|surface-app|surface-default|page/,
  card: /card|surface-card|raised|panel|elevated/,
  text: /ink|text|foreground|(^|-)fg(-|$)|on-surface/,
  cta: /button|cta|primary/,
};

// Count how often each token is referenced (var(--name), exactly) and each hex appears literally.
export function countUsage(text, tokens = []) {
  const usage = {};
  for (const t of tokens) {
    // Exact name only: var(--x) and var(--x, fallback) count for --x, var(--x-dark) does not.
    const esc = t.name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    const n = (text.match(new RegExp(`var\\(\\s*${esc}\\s*[,)]`, "g")) || []).length;
    if (n) usage[t.name] = n;
  }
  for (const m of text.matchAll(/#[0-9a-fA-F]{3,8}\b/g)) {
    const h = toHex(m[0]);
    if (h) usage[h] = (usage[h] || 0) + 1;
  }
  return usage;
}

// Live-page surfaces, measured in the browser by cdp-capture.mjs. The page tells us what the
// token names cannot: which background covers the page and which colour the buttons wear.
// nodes: every element with an opaque background, { i, parent, bg, area }, parent = the index
// of its nearest ancestor with an opaque background (-1 for none). Each background paints its
// own area minus the area its opaque-background children cover.
export function paintedBackgrounds(nodes = []) {
  const covered = new Map();
  for (const n of nodes) if (n.parent >= 0) covered.set(n.parent, (covered.get(n.parent) || 0) + n.area);
  const by = new Map();
  for (const n of nodes) {
    const hex = toHex(n.bg);
    if (!hex) continue;
    const own = Math.max(0, n.area - (covered.get(n.i) || 0));
    if (own > 0) by.set(hex, (by.get(hex) || 0) + own);
  }
  return [...by].map(([hex, area]) => ({ hex, area })).sort((a, b) => b.area - a.area);
}

// A brand colour is saturated and not a pale tint: chroma (max - min channel) of at least 0.3.
const SATURATED = 0.3;
// actions: buttons, links, role=button, { bg, color }. Each counts once, by its fill when the
// fill is saturated, else by its text colour when that is.
export function actionColours(actions = []) {
  const by = new Map();
  for (const a of actions) {
    const hex = [toHex(a.bg), toHex(a.color)].find((h) => h && chroma(h) >= SATURATED);
    if (hex) by.set(hex, (by.get(hex) || 0) + 1);
  }
  return [...by].map(([hex, count]) => ({ hex, count })).sort((a, b) => b.count - a.count);
}

export const summariseSurfaces = (nodes, actions) => ({ backgrounds: paintedBackgrounds(nodes).slice(0, 12), actions: actionColours(actions).slice(0, 12) });

export function assignRoles(tokens = [], sampled = [], usage = null, surfaces = null) {
  const hasUsage = !!usage && Object.keys(usage).length > 0;
  const used = (hex) => {
    if (!hasUsage) return 0;
    let n = usage[hex] || 0;
    for (const t of tokens) if (usage[t.name] && toHex(t.value) === hex) n += usage[t.name];
    return n;
  };
  const pool = (re) => uniq(tokens.filter((t) => re.test(t.name.toLowerCase())).map((t) => toHex(t.value)).filter(Boolean));
  const all = uniq(tokens.map((t) => toHex(t.value)).filter(Boolean));
  const smp = uniq(sampled.map(toHex).filter(Boolean));

  // canvas: a video world is fixed, so take the darkest canvas-named token (sites that ship a dark theme
  // list both); no canvas token falls back to the darkest sampled colour, then to the darkest colour at all.
  const darkest = (a) => a.length ? a.reduce((x, y) => (luminance(y) < luminance(x) ? y : x)) : undefined;
  // With live surfaces, the canvas is the background that covers the most of the page.
  const canvas = surfaces?.backgrounds?.[0]?.hex || darkest(pool(KEY.canvas)) || darkest(smp) || darkest(all) || "#111111";
  // ...and the accent is the saturated colour the buttons and links wear most often.
  const liveAccent = (surfaces?.actions || []).map((a) => a.hex).find((h) => h !== canvas && chroma(h) >= SATURATED && contrast(h, canvas) >= 1.5);

  const weak = pool(/disabled|muted|subtle|placeholder|border/);
  const textPool = uniq([...pool(KEY.text).filter((h) => !weak.includes(h)), ...smp.filter((h) => chroma(h) < 0.12), "#ffffff", "#111111"]);
  const text = maxBy(textPool.filter((h) => contrast(h, canvas) >= 4.5), (h) => contrast(h, canvas))
    || maxBy(textPool, (h) => contrast(h, canvas));

  const cardPool = uniq([...pool(KEY.card), ...smp]).filter((h) => h !== canvas && h !== text && contrast(h, canvas) < 3);
  const card = maxBy(cardPool, (h) => -Math.abs(contrast(h, canvas) - 1.3)) || mix(canvas, text, 0.08);

  // Brand colours only: status, border, focus and overlay tokens are UI states, not the brand.
  const brandy = uniq(tokens.filter((t) => /brand|palette|accent/.test(t.name.toLowerCase())).map((t) => toHex(t.value)).filter(Boolean));
  const notUi = uniq(tokens.filter((t) => !/status|info|error|warning|success|danger|focus|border|overlay|scrim|action|disabled/.test(t.name.toLowerCase())).map((t) => toHex(t.value)).filter(Boolean));
  const colourful = uniq([...(brandy.length ? brandy : notUi), ...smp]).filter((h) => h !== canvas && h !== text && h !== card && chroma(h) > 0.12);
  const accentPool = colourful.filter((h) => contrast(h, canvas) >= 4.5);
  // Ranked by how much the site uses the colour; chroma only breaks ties (and is the whole ranking with no usage data).
  const usedPool = accentPool.filter((h) => used(h) > 0);
  const rank = (h) => used(h) * 1000 + chroma(h) * Math.min(contrast(h, canvas), 9);
  const tokenAccent = maxBy(hasUsage && usedPool.length ? usedPool : accentPool, hasUsage && usedPool.length ? rank : (h) => chroma(h) * Math.min(contrast(h, canvas), 9)) || maxBy(colourful, (h) => contrast(h, canvas)) || text;

  const accent = liveAccent || tokenAccent;

  const named = pool(KEY.cta).filter((h) => chroma(h) > 0.05);
  const fill = colourful.filter((h) => h !== accent && contrast("#ffffff", h) >= 4.5 && contrast(h, canvas) >= 1.5);
  const cta = liveAccent || maxBy(named.length ? named : fill, (h) => used(h) * 1000 + saturation(h)) || accent;

  return { canvas, card, text, accent, cta, palette: uniq([canvas, card, text, accent, cta, ...colourful]).slice(0, 12) };
}

const SERIF = /serif|arizona|newsreader|georgia|garamond|playfair|lora|tiempos|canela|fraunces|editorial/i;
const MONO = /mono|code|courier|plex-?mono/i;
const standIn = (name) => (SERIF.test(name) ? "Newsreader" : MONO.test(name) ? "JetBrains Mono" : "Inter");
const prettyFont = (f) => f.replace(/[-_](regular|medium|bold|semibold|light|italic|roman|book|variable).*$/i, "").replace(/[-_]/g, " ");

function typeLine(fonts) {
  const names = uniq((fonts || []).map(prettyFont).filter(Boolean));
  if (!names.length) return "Headings in a clean serif or grotesk the brand already uses on its homepage, body in a clean sans (Inter). No fonts were found in the scrape, so confirm against the site.";
  const head = names.find((n) => SERIF.test(n)) || names[0];
  const body = names.find((n) => n !== head) || head;
  return `Headings in ${head} (stand-in ${standIn(head)}), body and UI in ${body} (stand-in ${standIn(body)}). Mono only for names and identifiers. Headlines short, sentence case, no orphan words.`;
}

export function renderBrand(roles, manifest, brandName, today = new Date().toISOString().slice(0, 10)) {
  const { canvas, card, text, accent, cta } = roles;
  const dark = luminance(canvas) < 0.2;
  const url = manifest.url || "the brand site";
  const host = url.replace(/^https?:\/\//, "");
  const logo = manifest.logoSvg ? `The scraped wordmark (\`assets/logo.svg\`), set in ${text}.` : `The brand wordmark set in ${text} (no logo was matched in the scrape; supply one).`;
  return `---
status: complete
source: built from ${url} on ${today} (live CSS tokens, homepage copy${manifest.logoSvg ? ", scraped logo" : ""}). Not supplied by ${brandName}.
read_by: video-direction skill (stage 1-6) for any ${brandName} video
---

# ${brandName} — Motion Brand System

> ${brandName}'s motion brand, read off ${url} by the scrape. Every colour below is a
> value the site ships; nothing invented. Confirm the accent and type before a paid film.

## Constants (every video keeps these)

- **World.** Background \`${canvas}\` (${dark ? "deep, dark" : "light"}). Cards \`${card}\`. No second world.
- **Accent.** \`${accent}\` is THE accent, ${contrast(accent, canvas).toFixed(1)}:1 on the background. It carries meaning (the key word, the metric, the change), never decoration. One accent element per frame. The CTA fill \`${cta}\` is the button only.
- **Type.** ${typeLine(manifest.fonts)}
- **Texture.** None. Flat, soft gradients only inside brand shapes.
- **Logo / wordmark.** ${logo} Ends every video with ${host}.
- **Register.** Calm, exact, plain. Claims come only from the site. No hype words ("revolutionary", "seamless", "game-changing").

## Styles / roster (pick by message type)

1. **Launch Film** — a new product or milestone. 20-35s, cold open on a live metric or state, the thing revealed, one proof, wordmark resolve. [narrative]
2. **Mechanism Explainer** — how it works, step by step. 30-45s, one panel per step, the accent traces the active path, a held frame at each dwell. [narrative]
3. **Kinetic Essay** — a take or argument. 15-25s, large type, one accent word per beat. [narrative]
4. **Announcement Card** — a date, price, event or one CTA. 12s or less, one held frame, one element animates. [static]
5. **Content Hero** — a quote or number for the feed. 8-15s, hero figure in the accent, readable with sound off. [static]
6. **Roundup** — a list, one item per beat. 20-35s, one repeated item module, a recap frame with every item. [static]

**Mascot / performing element.** None. The wordmark is the ident.

## Selection rules (when the message type is ambiguous)

- How it works → Mechanism Explainer. New product → Launch Film. A take → Kinetic Essay. A date or price → Announcement Card. A quote or number → Content Hero. A list → Roundup.
- Default when still unclear: Mechanism Explainer.

## Audio

- Default bed: quiet, steady instrumental under any VO.
- VO: when narration carries the mechanism; otherwise type-led.
- **Silent permitted?** No. Captions carry every line so it also reads muted.

## Delivery

- 16:9 1920×1080 master, ≤ 25 MB. Captions burned in. Must read with sound off.

## Motion

- rules: 4
`;
}
