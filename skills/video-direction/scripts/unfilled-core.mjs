// skills/video-direction/scripts/unfilled-core.mjs
// Pure finder for the unfilled-template gate. A piece started from a template ships its
// placeholders unless something fails on them: `{{...}}` copy, the example.com stand-in URL,
// and the PLACEHOLDER-* media files. Every other gate passes on placeholder content, which is
// exactly why this one exists.

export const MARKERS = [
  { name: "{{", re: /\{\{/g },
  { name: "example.com", re: /example\.com/gi },
  { name: "PLACEHOLDER-", re: /PLACEHOLDER-/g },
];

// Every marker occurrence as { line, marker, text }, in document order (1-based lines).
export function findUnfilled(html) {
  const found = [];
  html.split("\n").forEach((raw, i) => {
    for (const { name, re } of MARKERS) {
      for (const m of raw.matchAll(re)) {
        const from = Math.max(0, m.index - 30);
        const text = raw.slice(from, m.index + name.length + 40).trim();
        found.push({ line: i + 1, col: m.index + 1, marker: name, text });
      }
    }
  });
  return found.sort((a, b) => a.line - b.line || a.col - b.col).map(({ line, marker, text }) => ({ line, marker, text }));
}
