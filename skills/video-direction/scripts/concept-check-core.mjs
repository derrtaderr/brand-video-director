// skills/video-direction/scripts/concept-check-core.mjs
// Pure parts of the concept gate: read concept.md, reduce object words to synonym groups, and
// judge the picked concept against the cross-company ledger and the three concepts against each
// other. Kept apart from concept-check.mjs so it is testable without files.

// Words that name the same kind of object on screen. A "block" on a "belt" is a "cube" on a
// "track", whatever the label says, so they are compared as one group. The group name is the
// first word.
export const SYNONYM_GROUPS = [
  ["cube", "block", "box", "tile", "brick", "voxel", "crate"],
  ["track", "lane", "conveyor", "belt", "log", "rail", "ribbon"],
  ["gate", "arch", "portal", "door", "doorway", "checkpoint", "turnstile"],
  ["platform", "slab", "pad", "tray", "plinth", "pedestal"],
  ["row", "bar", "rectangle", "slat"],
  ["sphere", "ball", "orb", "globe"],
  ["stack", "tower", "pile", "heap"],
  ["pipe", "tube", "conduit", "hose", "duct"],
  ["wall", "barrier", "fence", "shield"],
  ["ring", "hoop", "halo", "torus", "loop"],
  ["grid", "lattice", "matrix", "mesh"],
  ["card", "sheet", "page", "document", "paper"],
  ["node", "dot", "vertex", "pin"],
  ["thread", "wire", "string", "cable", "rope", "cord"],
  ["lock", "padlock"],
  ["particle", "spark", "mote", "speck"],
  ["arrow", "pointer", "chevron"],
  ["funnel", "cone"],
];

const GROUP_OF = new Map(SYNONYM_GROUPS.flatMap((g) => g.map((w) => [w, g[0]])));

// Plural to singular for the plain English cases ("boxes", "arches", "lanes", "bodies").
export function singular(w) {
  if (GROUP_OF.has(w)) return w;
  if (w.length > 4 && w.endsWith("ies")) return w.slice(0, -3) + "y";
  if (/(x|ch|sh|ss|z)es$/.test(w)) return w.slice(0, -2);
  if (w.length > 3 && w.endsWith("s") && !w.endsWith("ss")) return w.slice(0, -1);
  return w;
}

// One listed object ("glowing data blocks", "a vault door") to the groups it belongs to: every
// word that is in a synonym group counts; a phrase with none is compared by its last word, the
// noun ("identity badge" -> badge), so a shared adjective is not a shared object.
export function objectGroups(phrase) {
  const words = phrase.toLowerCase().replace(/[^a-z\s-]/g, " ").split(/[\s-]+/).filter(Boolean).map(singular);
  const grouped = [...new Set(words.filter((w) => GROUP_OF.has(w)).map((w) => GROUP_OF.get(w)))];
  if (grouped.length) return grouped.map((g) => ({ group: g, word: words.find((w) => GROUP_OF.get(w) === g) }));
  const head = words.filter((w) => !["a", "an", "the", "of", "and"].includes(w)).pop();
  return head ? [{ group: head, word: head }] : [];
}

// "a, b and c" -> ["a", "b", "c"]
export function splitList(s) {
  return s
    .replace(/[*_`]/g, "")
    .split(/,|;|\band\b|\//)
    .map((x) => x.trim())
    .filter(Boolean);
}

// The groups of a list of objects, as a Map group -> the word that put it there.
export function groupsOf(objects) {
  const m = new Map();
  for (const o of objects) for (const { group, word } of objectGroups(o)) if (!m.has(group)) m.set(group, word);
  return m;
}

// A "Label: value" line, bold or bulleted or not.
function field(lines, label) {
  const re = new RegExp(`^\\s*(?:[-*]\\s*)?(?:\\*\\*)?${label}(?:\\*\\*)?\\s*:\\s*(?:\\*\\*)?\\s*(.*)$`, "i");
  for (const l of lines) {
    const m = re.exec(l);
    if (m) return m[1].replace(/\*\*/g, "").trim();
  }
  return null;
}

function section(md, name) {
  const lines = md.split("\n");
  const start = lines.findIndex((l) => new RegExp(`^##\\s+${name}\\b`, "i").test(l));
  if (start === -1) return null;
  let end = lines.findIndex((l, i) => i > start && /^##\s/.test(l) && !/^###/.test(l));
  if (end === -1) end = lines.length;
  return lines.slice(start + 1, end);
}

// concept.md -> { concepts: [{title, metaphor, objects, shapes}], picked: {metaphor, objects, shapes} | null }
// Each concept under "## Concepts" is a "### " heading with Metaphor:, Objects: and Shapes: lines.
export function parseConcept(md) {
  const out = { concepts: [], picked: null };
  const cs = section(md, "Concepts");
  if (cs) {
    let cur = null;
    const flush = () => cur && out.concepts.push(cur);
    for (const l of cs) {
      const h = /^###\s+(.*)$/.exec(l);
      if (h) {
        flush();
        cur = { title: h[1].trim(), lines: [] };
      } else if (cur) cur.lines.push(l);
    }
    flush();
    out.concepts = out.concepts.map(({ title, lines }) => ({
      title,
      metaphor: field(lines, "Metaphor"),
      objects: splitList(field(lines, "Objects") || ""),
      shapes: splitList(field(lines, "Shapes") || ""),
    }));
  }
  const pk = section(md, "Picked");
  if (pk) {
    out.picked = {
      metaphor: field(pk, "Metaphor"),
      objects: splitList(field(pk, "Objects") || ""),
      shapes: splitList(field(pk, "Shapes") || ""),
    };
  }
  return out;
}

export function parseLedger(text) {
  const rows = [];
  const errors = [];
  text.split("\n").forEach((l, i) => {
    if (!l.trim()) return;
    try {
      const r = JSON.parse(l);
      if (!r || typeof r.piece !== "string" || !Array.isArray(r.objects)) throw new Error("needs piece and objects[]");
      rows.push(r);
    } catch (e) {
      errors.push(`ledger line ${i + 1}: ${e.message}`);
    }
  });
  return { rows, errors };
}

// Every reason the concept fails; empty means PASS. `self` is the piece id being recorded, whose
// own earlier row (a re-run) is not a conflict.
export function judgeConcept(concept, ledgerRows, { self } = {}) {
  const reasons = [];
  const { concepts, picked } = concept;
  if (concepts.length < 3) reasons.push(`## Concepts has ${concepts.length} concept(s); write three (### headings), each with Metaphor, Objects and Shapes`);
  concepts.forEach((c, i) => {
    if (!c.objects.length) reasons.push(`concept ${i + 1} (${c.title}) names no objects (an "Objects:" line)`);
    if (!c.metaphor) reasons.push(`concept ${i + 1} (${c.title}) has no "Metaphor:" line`);
  });
  for (let i = 0; i < concepts.length; i++) {
    for (let j = i + 1; j < concepts.length; j++) {
      const a = groupsOf(concepts[i].objects);
      const b = groupsOf(concepts[j].objects);
      for (const [g, w] of a) {
        if (b.has(g)) reasons.push(`concepts ${i + 1} (${concepts[i].title}) and ${j + 1} (${concepts[j].title}) share the object group "${g}" ("${w}" / "${b.get(g)}"); the three must differ in objects`);
      }
    }
  }
  if (!picked) {
    reasons.push('no "## Picked" section (lines "Metaphor:", "Objects:", "Shapes:")');
    return reasons;
  }
  if (!picked.metaphor) reasons.push('## Picked has no "Metaphor:" line');
  if (!picked.objects.length) reasons.push('## Picked has no "Objects:" line');
  const mine = groupsOf(picked.objects);
  for (const row of ledgerRows) {
    if (self && row.piece === self) continue;
    const theirs = groupsOf(row.objects);
    for (const [g, w] of mine) {
      if (theirs.has(g)) reasons.push(`picked object "${w}" is in the group "${g}", which ${row.piece}${row.date ? ` (${row.date})` : ""} already used ("${theirs.get(g)}"); design objects from this company's own product`);
    }
  }
  return reasons;
}

export function ledgerRow(piece, picked, date = new Date().toISOString().slice(0, 10)) {
  return { piece, date, metaphor: picked.metaphor, objects: picked.objects, shapes: picked.shapes };
}
