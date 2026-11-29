// skills/video-direction/scripts/css-collision-core.mjs
// Pure parsing and judging for the style-collision gate. A composition is one document, so a
// class styled for scene A and styled again for scene B is one rule fighting itself: the later
// rule hijacks the earlier scene. Found when a browser-bar `.url { margin:0 auto; width:520px }`
// landed on a page whose closing frame already used `.url` for its text.

const stripComments = (s) => s.replace(/\/\*[\s\S]*?\*\//g, "");

// Index of the next `target` char at or after `from`, skipping quoted strings and ( ... ) groups
// (url(data:...;base64,...), content:"{"). Returns -1 when absent.
function scan(str, from, targets) {
  let quote = null, qStart = 0, paren = 0, inUrl = false;
  for (let i = from; i < str.length; i++) {
    const c = str[i];
    if (quote) {
      if (c === "\\") i++;
      else if (c === quote) quote = null;
      else if (c === "\n") { quote = null; i = qStart; } // unclosed string: treat the quote as literal and rescan after it
      continue;
    }
    if (c === '"' || c === "'") { quote = c; qStart = i; continue; }
    if (c === "(") { if (!paren) inUrl = /url$/i.test(str.slice(Math.max(0, i - 3), i)); paren++; continue; }
    if (c === ")") { if (paren) paren--; continue; }
    // browsers recover from an unbalanced "(": a "}" (or a ";" outside url()) closes it
    if (paren && (c === "}" || (c === ";" && !inUrl))) paren = 0;
    if (!paren && targets.includes(c)) return i;
  }
  return -1;
}

function splitOutside(str, ch) {
  const parts = []; let start = 0;
  for (let i = scan(str, 0, ch); i >= 0; i = scan(str, start, ch)) { parts.push(str.slice(start, i)); start = i + 1; }
  parts.push(str.slice(start));
  return parts;
}

// Parse a stylesheet into [{ context, selector, sole, decls }]. `context` is the enclosing
// @media/@supports prelude ("" at top level), so a responsive override is not a clash. `sole` is
// true when the rule has exactly one selector (a list is shared styling, never a collision).
function parseRules(css, context, out) {
  let i = 0;
  while (i < css.length) {
    const open = scan(css, i, "{");
    if (open < 0) break;
    const prelude = css.slice(i, open).trim();
    let depth = 1, j = open + 1;
    while (j < css.length && depth > 0) {
      const k = scan(css, j, "{}");
      if (k < 0) { j = css.length; break; }
      depth += css[k] === "{" ? 1 : -1;
      j = k + 1;
    }
    const body = css.slice(open + 1, Math.max(open + 1, j - 1));
    i = j;
    if (prelude.startsWith("@")) {
      if (/^@(media|supports|container|layer)\b/i.test(prelude)) parseRules(body, `${context}${prelude.replace(/\s+/g, " ")}|`, out);
      continue; // @keyframes, @property, @font-face and the rest are not selectors
    }
    const decls = {};
    for (const d of splitOutside(body, ";")) {
      const k = scan(d, 0, ":");
      if (k < 0) continue;
      decls[d.slice(0, k).trim().toLowerCase()] = d.slice(k + 1).trim().replace(/\s+/g, " ");
    }
    const sels = splitOutside(prelude, ",").map((x) => x.trim().replace(/\s+/g, " ")).filter(Boolean);
    for (const selector of sels) out.push({ context, selector, sole: sels.length === 1, decls });
  }
  return out;
}

const EXEMPT = new Set([":root", "html", "body", "*"]);

const fmt = (d) => Object.entries(d).map(([k, v]) => `${k}:${v}`).join("; ");
const same = (a, b) => { const ka = Object.keys(a), kb = Object.keys(b); return ka.length === kb.length && ka.every((k) => a[k] === b[k]); };

// Every selector declared in two rules whose declarations differ. A compound selector such as
// `.r5 > span` is its own selector, never `.r5`. Identical repeats are not a collision.
export function findCollisions(html) {
  const css = [...html.matchAll(/<style\b[^>]*>([\s\S]*?)<\/style>/gi)].map((m) => stripComments(m[1])).join("\n");
  const rules = parseRules(css, "", []);
  const firstSeen = new Map();
  const found = [];
  for (const r of rules) {
    if (!r.sole || EXEMPT.has(r.selector.toLowerCase())) continue;
    const key = `${r.context}${r.selector}`;
    const first = firstSeen.get(key);
    if (!first) { firstSeen.set(key, r); continue; }
    if (!same(first.decls, r.decls) && !found.some((f) => f.key === key)) found.push({ key, selector: r.selector, first: fmt(first.decls), second: fmt(r.decls) });
  }
  return found.map(({ selector, first, second }) => ({ selector, first, second }));
}
