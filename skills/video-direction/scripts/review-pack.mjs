#!/usr/bin/env node
// skills/video-direction/scripts/review-pack.mjs
// Builds the folder an independent reviewer works from, <piece>/review/: contact sheets of
// every planned still (stills-plan --full -> ffmpeg -> contact-sheet), boards.md, the VO
// script and prompt.md = second-review.md + fix-notes.md. It FAILs when the video cannot be
// seen in full, because a reviewer must never pass what it cannot see.
// Usage: node review-pack.mjs <piece-dir> [--stills <dir>] [--reference <dir>] [--prior <dir>]
//   --prior: a fix-check round (the stopping rule). <dir> holds the last round's reply*.md; their numbered
//            findings go to review/prior-findings.md and references/fix-check.md is added to prompt.md.
//   --reference: real product images for the F1 check (default <piece>/scrape/ if present), every image
//                under it recursively (max 40, evenly sampled) copied to review/reference/ and listed in prompt.md
//   piece-dir: renders/*.mp4, composition/index.html, optional boards.md, vo/lines.json
//   --stills: use an existing stills dir (named per the plan) instead of extracting from the mp4
//   --mp4: the render to review (default: the newest .mp4 in renders/). Review the UNBAKED
//          render: the poster is baked in only after a PASS, and F5 reads the real first frame.
// It also FAILs, listing each one, when a gate receipt the piece needs is missing from
// <piece>/receipts/ (css-collision, unfilled, motion-floor and motion-pixels always; kit and
// scene-similarity when a board row says 3D; vo-check and mix when VO was built), or is stale because the files the
// gate judged changed since its PASS, or when the motion-pixels receipt is for another mp4
// than the one under review. See receipts.mjs.
import { existsSync, readdirSync, readFileSync, writeFileSync, mkdirSync, copyFileSync, rmSync, statSync } from "node:fs";
import { missingReceipts, readReceipt } from "./receipts.mjs";
import { priorFindings } from "./review-verdict-core.mjs";
import { join, dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { spawnSync } from "node:child_process";

const here = dirname(fileURLToPath(import.meta.url));
const REF = join(here, "..", "references");
const args = process.argv.slice(2);
const flag = (n) => (args.includes(n) ? args[args.indexOf(n) + 1] : null);
const piece = args.find((a, i) => !a.startsWith("--") && !["--stills", "--reference", "--mp4", "--prior"].includes(args[i - 1]));
if (!piece) { console.log("REVIEW-PACK usage: FAIL"); console.error("usage: review-pack.mjs <piece-dir> [--stills <dir>] [--reference <dir>] [--mp4 <file>]"); process.exit(2); }

function fail(msg) {
  console.log(`REVIEW-PACK ${piece}: FAIL`);
  console.log(msg);
  process.exit(1);
}

const html = join(piece, "composition", "index.html");
if (!existsSync(html)) fail(`composition not found: ${html}`);
const review = join(piece, "review");
rmSync(review, { recursive: true, force: true });
mkdirSync(review, { recursive: true });
const missing = missingReceipts(piece);
if (missing.length) fail(`missing gate receipts in ${join(piece, "receipts")}: ${missing.join(", ")}\nrun each gate until it PASSes; a PASS writes its receipt, and "stale" means the gated files changed after that PASS`);

const plan = spawnSync(process.execPath, [join(here, "stills-plan.mjs"), html, "--full"], { encoding: "utf8" });
if (plan.status !== 0 || !plan.stdout.trim()) fail(`stills-plan failed: ${plan.stderr || "empty plan"}`);
const planFile = join(review, "plan.tsv");
writeFileSync(planFile, plan.stdout);

let stills = flag("--stills");
if (!stills) {
  const rdir = join(piece, "renders");
  const newest = () => readdirSync(rdir).filter((f) => f.endsWith(".mp4"))
    .map((f) => join(rdir, f)).sort((a, b) => statSync(b).mtimeMs - statSync(a).mtimeMs)[0];
  const mp4 = flag("--mp4") ?? (existsSync(rdir) ? newest() : null);
  if (flag("--mp4") && !existsSync(mp4)) fail(`--mp4 not found: ${mp4}`);
  if (!mp4) fail(`no mp4 in ${rdir} and no --stills given, so the video cannot be seen in full`);
  const px = readReceipt(piece, "motion-pixels");
  if (px && px.target !== resolve(mp4)) fail(`the motion-pixels receipt is for ${px.target}, not the render under review ${resolve(mp4)}\nrun motion-pixels.mjs on this render`);
  stills = join(review, "stills");
  mkdirSync(stills, { recursive: true });
  for (const line of plan.stdout.trim().split("\n")) {
    const [name, t] = line.split("\t");
    const r = spawnSync("ffmpeg", ["-y", "-v", "error", "-ss", t, "-i", mp4, "-frames:v", "1", join(stills, `${name}.png`)], { encoding: "utf8" });
    if (r.error || r.status !== 0 || !existsSync(join(stills, `${name}.png`))) fail(`could not extract still ${name} at ${t}s: ${r.error?.message ?? r.stderr}`);
  }
}

const cs = spawnSync(process.execPath, [join(here, "contact-sheet.mjs"), stills, "--out", review, "--plan", planFile], { encoding: "utf8" });
if (cs.status !== 0) fail(`contact-sheet failed:\n${cs.stdout}${cs.stderr}`);

if (existsSync(join(piece, "boards.md"))) copyFileSync(join(piece, "boards.md"), join(review, "boards.md"));
const vo = join(piece, "vo", "lines.json");
if (existsSync(vo)) copyFileSync(vo, join(review, "vo-lines.json"));

const refDir = flag("--reference") ?? (existsSync(join(piece, "scrape")) ? join(piece, "scrape") : null);
if (flag("--reference") && !existsSync(refDir)) fail(`reference dir not found: ${refDir}`);
// Every image under the reference dir, nested folders included (scrape/viewport/ holds the
// per-viewport captures of scroll-driven sections), flattened to stable names:
// viewport/vp-07020.jpg -> viewport-vp-07020.jpg. Capped at REF_CAP, evenly sampled.
const REF_CAP = 40;
function walkImages(dir, rel = "") {
  const out = [];
  for (const e of readdirSync(join(dir, rel), { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) {
    const r = rel ? `${rel}/${e.name}` : e.name;
    if (e.isDirectory()) out.push(...walkImages(dir, r));
    else if (e.isFile() && /\.(png|jpe?g|webp)$/i.test(e.name)) out.push(r);
  }
  return out;
}
const sample = (list, n) => (list.length <= n ? list
  : Array.from({ length: n }, (_, i) => list[Math.round((i * (list.length - 1)) / (n - 1))]));
let refFiles = [];
let refTotal = 0;
if (refDir) {
  const out = join(review, "reference");
  mkdirSync(out, { recursive: true });
  const all = walkImages(refDir);
  // top-level captures first (hero, slices), then nested folders, each in name order
  all.sort((a, b) => (a.includes("/") - b.includes("/")) || a.localeCompare(b));
  refTotal = all.length;
  for (const r of sample(all, REF_CAP)) {
    const name = r.replace(/\//g, "-");
    copyFileSync(join(refDir, r), join(out, name));
    refFiles.push(name);
  }
}
const refCount = refFiles.length;
const refList = refCount
  ? `## Reference images in this pack (${refCount === refTotal ? refCount : `${refCount} of ${refTotal}, evenly sampled`})\n\nThis is the full set of real product captures you have. A screen that matches any of them is real UI, not invented. Files named \`viewport-*\` are one viewport each, captured while scrolling, and hold the sections that only render on scroll.\n\n${refFiles.map((f) => `- reference/${f}`).join("\n")}\n`
  : "## Reference images in this pack\n\nNone. `reference/` is empty or absent.\n";

let fixCheck = "";
const priorDir = flag("--prior");
if (priorDir) {
  const replies = existsSync(priorDir) ? readdirSync(priorDir).filter((f) => /^reply(-[a-z])?\.md$/.test(f)).sort() : [];
  if (!replies.length) fail(`--prior ${priorDir} holds no reply*.md, so there are no findings for the fix-check to grade`);
  const found = priorFindings(replies.map((f) => readFileSync(join(priorDir, f), "utf8")));
  if (!found.length) fail(`--prior ${priorDir}: the replies hold no numbered findings; a fix-check needs the findings it checks`);
  writeFileSync(join(review, "prior-findings.md"), `# Prior findings\n\n${found.map((f, i) => `${i + 1}. ${f}`).join("\n")}\n`);
  fixCheck = `\n${readFileSync(join(REF, "fix-check.md"), "utf8")}\n`;
}
const prompt = `${readFileSync(join(REF, "second-review.md"), "utf8")}${fixCheck}\n\n${refList}\n---\n\n${readFileSync(join(REF, "fix-notes.md"), "utf8")}`;
writeFileSync(join(review, "prompt.md"), prompt);

const sheets = readdirSync(review).filter((f) => /^sheet-\d+\.jpg$/.test(f)).sort();
console.log(`REVIEW-PACK ${piece}: PASS`);
console.log(`${refCount} reference images, ${sheets.length} sheets, ${plan.stdout.trim().split("\n").length} stills, review folder ${review}`);
