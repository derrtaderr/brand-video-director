import test from "node:test";
import assert from "node:assert/strict";
import { existsSync, mkdtempSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { spawnSync } from "node:child_process";
import { validateSpec, shotCommands, stillFrames, parseArgs, PAST_SCENES, loadScene, sceneProblem, pathExpr } from "./runner-core.mjs";
import { runKit } from "./run.mjs";

const KIT = dirname(fileURLToPath(import.meta.url));
// A past scene: refused for a new piece, kept working here as a code example of the craft.
const SCENE_DIR = join(KIT, "past-scenes", "stream-from-log");
const scene = await loadScene(SCENE_DIR);
const EXAMPLE = join(SCENE_DIR, "example.json");
// The test fixture: the smallest scene, the shape of a per-piece <piece>/3d/scene/.
const FIXTURE = join(KIT, "fixtures", "test-scene");
const example = () => JSON.parse(readFileSync(EXAMPLE, "utf8"));
const BLENDER = process.env.BLENDER || "/Applications/Blender.app/Contents/MacOS/Blender";
const BLENDER_OK = existsSync(BLENDER) && spawnSync("ffmpeg", ["-version"]).status === 0;

test("the example spec validates clean", () => {
  assert.deepEqual(validateSpec(scene, example()), []);
});

test("stream-from-log is a past scene", () => {
  assert.ok(PAST_SCENES.includes(SCENE_DIR));
});

test("validateSpec without a loaded scene is an error", () => {
  const errs = validateSpec(undefined, example());
  assert.equal(errs.length, 1);
  assert.match(errs[0], /loaded scene/);
});

test("a past scene is refused for a new piece; a fresh scene folder is accepted", () => {
  for (const dir of PAST_SCENES) assert.match(sceneProblem(dir), /earlier piece's scene/, dir);
  assert.match(sceneProblem(SCENE_DIR), /<piece>\/3d\/scene\/build\.py/);
  assert.equal(sceneProblem(SCENE_DIR, { allowPast: true }), null);
  assert.equal(sceneProblem(FIXTURE), null);
  assert.match(sceneProblem(join(KIT, "no-such-scene")), /does not exist/);
  assert.match(sceneProblem(KIT), /needs build\.py and spec\.schema\.json/);
});

test("a copy of a past scene in a new folder is refused the same way", async () => {
  const { cpSync } = await import("node:fs");
  const dir = join(mkdtempSync(join(tmpdir(), "kit-copy-")), "3d", "scene");
  cpSync(SCENE_DIR, dir, { recursive: true });
  assert.match(sceneProblem(dir), /copy of past-scenes\/stream-from-log.*earlier piece's scene/);
});

test("run.mjs refuses a past scene with exit 1 and says to design this piece's scene", () => {
  const r = spawnSync(process.execPath, [join(KIT, "run.mjs"), SCENE_DIR, EXAMPLE, "--out", join(mkdtempSync(join(tmpdir(), "kit-past-")), "o"), "--blender", "/no/blender"], { encoding: "utf8" });
  assert.equal(r.status, 1, r.stdout + r.stderr);
  assert.match(r.stdout, /: FAIL/);
  assert.match(r.stdout, /earlier piece's scene/);
  assert.match(r.stdout, /<piece>\/3d\/scene\/build\.py/);
});

test("the runner contract: shots need integer frames, checkpoints name real shots", async () => {
  const fx = await loadScene(FIXTURE);
  const ok = JSON.parse(readFileSync(join(FIXTURE, "example.json"), "utf8"));
  assert.deepEqual(validateSpec(fx, ok), []);
  assert.ok(validateSpec(fx, { ...ok, checkpoints: { hold: [99] } }).some((e) => /checkpoints\.hold: frame 99 is past the shot's 24 frames/.test(e)));
  assert.ok(validateSpec(fx, { ...ok, checkpoints: { teaser: [1] } }).some((e) => /checkpoints\.teaser: no such shot/.test(e)));
  assert.ok(validateSpec(fx, { ...ok, shots: { hold: {} } }).some((e) => /shots\.hold\.frames: required/.test(e)));
  assert.ok(validateSpec(fx, { ...ok, shots: {} }).some((e) => /^shots: required/.test(e)));
});

test("a scene's optional checks.mjs supplies its cross-field rules", async () => {
  const dir = mkdtempSync(join(tmpdir(), "kit-checks-"));
  for (const f of ["build.py", "spec.schema.json"]) writeFileSync(join(dir, f), readFileSync(join(FIXTURE, f)));
  writeFileSync(join(dir, "checks.mjs"), "export function crossCheck(spec) { return spec.shots.hold.frames > 12 ? ['shots.hold.frames: too long for this scene'] : []; }\n");
  const sc = await loadScene(dir);
  const ok = JSON.parse(readFileSync(join(FIXTURE, "example.json"), "utf8"));
  assert.deepEqual(validateSpec(sc, ok), ["shots.hold.frames: too long for this scene"]);
  assert.deepEqual(validateSpec(await loadScene(FIXTURE), ok), [], "no checks.mjs, no extra rules");
});

test("a commit past the shot's frames is an error", () => {
  const s = example();
  s.shots.mechanism.commits = [100, 300];
  assert.ok(validateSpec(scene, s).some((e) => /mechanism\.commits.*300.*past.*282/.test(e)));
});

test("a payoff commit past its frames is an error", () => {
  const s = example();
  s.shots.payoff.commits = [1, 140];
  assert.ok(validateSpec(scene, s).some((e) => /payoff\.commits.*140/.test(e)));
});

test("a missing required key is named", () => {
  const s = example();
  delete s.palette.coral;
  assert.ok(validateSpec(scene, s).some((e) => /palette\.coral.*required/.test(e)));
  const t = example();
  delete t.shots.mechanism;
  assert.ok(validateSpec(scene, t).some((e) => /shots\.mechanism.*required/.test(e)));
});

test("a bad hex colour is an error", () => {
  const s = example();
  s.palette.accent = "sage";
  assert.ok(validateSpec(scene, s).some((e) => /palette\.accent.*hex/.test(e)));
  s.palette.accent = "#8ed1b";
  assert.ok(validateSpec(scene, s).some((e) => /palette\.accent/.test(e)));
});

test("numbers out of range are errors", () => {
  const s = example();
  s.shots.payoff.lanes = 9;
  assert.ok(validateSpec(scene, s).some((e) => /shots\.payoff\.lanes/.test(e)));
  const t = example();
  t.shots.mechanism.frames = -5;
  assert.ok(validateSpec(scene, t).some((e) => /shots\.mechanism\.frames/.test(e)));
  const u = example();
  u.shots.mechanism.frames = "282";
  assert.ok(validateSpec(scene, u).some((e) => /shots\.mechanism\.frames.*number/.test(e)));
});

test("scan and log timing must sit inside the shot, commits after the log starts", () => {
  const s = example();
  s.shots.mechanism.logStart = 120;
  assert.ok(validateSpec(scene, s).some((e) => /commit 100.*before logStart 120/.test(e)));
  const t = example();
  t.shots.mechanism.scanUntil = 400;
  assert.ok(validateSpec(scene, t).some((e) => /scanUntil/.test(e)));
});

test("commits must be ascending", () => {
  const s = example();
  s.shots.mechanism.commits = [128, 100];
  assert.ok(validateSpec(scene, s).some((e) => /ascending/.test(e)));
});

test("checkpoints past a shot's frames are errors, and checkpoints name real shots", () => {
  const s = example();
  s.checkpoints.mechanism = [16, 400];
  assert.ok(validateSpec(scene, s).some((e) => /checkpoints\.mechanism.*400/.test(e)));
  const t = example();
  t.checkpoints.teaser = [1];
  assert.ok(validateSpec(scene, t).some((e) => /checkpoints\.teaser.*no such shot/.test(e)));
});

test("more copies than platform slots is an error", () => {
  const s = example();
  s.shots.payoff.commits = Array.from({ length: 30 }, (_, i) => 1 + i * 4);
  assert.ok(validateSpec(scene, s).some((e) => /slots/.test(e)));
});

test("labels must be strings", () => {
  const s = example();
  s.labels.source = 3;
  assert.ok(validateSpec(scene, s).some((e) => /labels\.source.*string/.test(e)));
});

test("shotCommands builds the blender build, render, encode chain", () => {
  const cmds = shotCommands({ sceneDir: "/p/3d/scene", specPath: "/s/spec.json", shot: "mechanism", out: "/o", blender: "/b/blender", kitDir: "/k", frames: 30, samples: 8 });
  assert.deepEqual(cmds.build.args.slice(0, 8), ["-b", "--factory-startup", "--python-exit-code", "1", "--python-expr", 'import sys; sys.path.insert(0, "/k")', "-P", "/p/3d/scene/build.py"]);
  assert.equal(pathExpr("/k"), cmds.build.args[5]);
  assert.deepEqual(cmds.build.args.slice(8), ["--", "/s/spec.json", "/o/mechanism.blend", "--shot", "mechanism", "--frames-dir", "/o/mechanism-frames", "--frames", "30", "--samples", "8"]);
  assert.equal(cmds.build.cmd, "/b/blender");
  assert.deepEqual(cmds.render.args, ["-b", "--factory-startup", "/o/mechanism.blend", "-a"]);
  const enc = cmds.encode.args.join(" ");
  assert.match(enc, /-framerate 30 -start_number 1 -i \/o\/mechanism-frames\/f_%04d\.png/);
  assert.match(enc, /-c:v libx264 -crf 16 -pix_fmt yuv420p/);
  assert.match(enc, /\/o\/mechanism\.mp4$/);
});

test("shotCommands omits overrides it was not given", () => {
  const cmds = shotCommands({ sceneDir: "sc", specPath: "s.json", shot: "payoff", out: "o", blender: "b", kitDir: "k" });
  assert.ok(!cmds.build.args.includes("--frames"));
  assert.ok(!cmds.build.args.includes("--samples"));
});

test("stillFrames keeps checkpoints inside the rendered range and falls back to the last frame", () => {
  assert.deepEqual(stillFrames([16, 60, 150, 275], 282), [16, 60, 150, 275]);
  assert.deepEqual(stillFrames([16, 60, 150, 275], 30), [16, 30]);
  assert.deepEqual(stillFrames([70, 135], 30), [30]);
  assert.deepEqual(stillFrames(undefined, 40), [40]);
});

test("parseArgs reads the scene folder, spec and the overrides", () => {
  const a = parseArgs(["p/3d/scene", "x.json", "--out", "/tmp/o", "--frames", "30", "--samples", "8", "--blender", "/bb", "--shot", "payoff"]);
  assert.deepEqual(a, { scene: "p/3d/scene", spec: "x.json", out: "/tmp/o", frames: 30, samples: 8, blender: "/bb", shot: "payoff" });
  assert.equal(parseArgs(["p/3d/scene", "x.json", "--out", "o", "--piece", "video-work/p"]).piece, "video-work/p");
  assert.throws(() => parseArgs(["p/3d/scene", "x.json"]), /--out/);
  assert.throws(() => parseArgs(["p/3d/scene"]), /<scene-dir>/);
  assert.throws(() => parseArgs(["p/3d/scene", "x.json", "--out", "o", "--frames", "zero"]), /--frames/);
});


// ---- fix round 1 ----
const PY_OK = spawnSync("python3", ["--version"]).status === 0;
function py(code) {
  const r = spawnSync("python3", ["-I", "-c", `import sys; sys.path.insert(0, ${JSON.stringify(KIT)}); import emission_policy as P\n${code}`], { encoding: "utf8" });
  if (r.status !== 0) throw new Error(r.stderr);
  return r.stdout.trim();
}

test("emission policy: steady surfaces cap at 1.0, momentary flashes may peak at 2.2", (t) => {
  if (!PY_OK) return t.skip("python3 is not available");
  assert.equal(py("print(P.limit(3.0))"), "1.0");
  assert.equal(py("print(P.limit(0.9, 'steady'))"), "0.9");
  assert.equal(py("print(P.limit(2.2, 'flash'))"), "2.2");
  assert.equal(py("print(P.limit(2.0, 'flash'))"), "2.0");
  assert.equal(py("print(P.limit(3.0, 'flash'))"), "2.2");
  assert.throws(() => py("P.limit(1.0, 'glow')"), /unknown emission kind/);
});

test("mechanism commits closer than the copy clear time are an error", () => {
  const s = example();
  s.shots.mechanism.commits = [100, 105, 156];
  assert.ok(validateSpec(scene, s).some((e) => /mechanism\.commits.*100 and 105.*10 frames/.test(e)));
});

test("payoff commits on the same lane closer than the clear time are an error; other lanes may be close", () => {
  const s = example();
  s.shots.payoff.lanes = 1;
  s.shots.payoff.commits = [1, 5, 40];
  assert.ok(validateSpec(scene, s).some((e) => /payoff\.commits.*1 and 5.*lane 0/.test(e)));
  const t = example();
  t.shots.payoff.commits = [1, 3, 5, 40];
  assert.deepEqual(validateSpec(scene, t), []);
});

test("a mechanism copy that lands after the shot ends is an error", () => {
  const s = example();
  s.shots.mechanism.commits = [100, 128, 156, 186, 240];
  assert.ok(validateSpec(scene, s).some((e) => /commit 240 lands at frame 292.*282/.test(e)));
});

test("a payoff copy must appear within the shot (an ongoing stream may still be in flight at the end)", () => {
  const s = example();
  s.shots.payoff.commits = [1, 11, 21, 35, 45, 55, 69, 79, 89, 130];
  assert.ok(validateSpec(scene, s).some((e) => /payoff\.commits.*commit 130 appears at frame 139.*135/.test(e)));
  const t = example();
  t.shots.payoff.commits = [1, 11, 21, 35, 45, 55, 69, 79, 89, 115];
  assert.deepEqual(validateSpec(scene, t), [], "commit 115 lands at 162, after the end, and is accepted");
});

test("the example keeps the approved beat7v2 payoff timing, last copies still in flight", () => {
  assert.deepEqual(example().shots.payoff.commits, [1, 11, 21, 35, 45, 55, 69, 79, 89, 103]);
});

test("scanUntil after logStart is an error", () => {
  const s = example();
  s.shots.mechanism.scanUntil = 50;
  assert.ok(validateSpec(scene, s).some((e) => /scanUntil 50 is after logStart 36/.test(e)));
});

test("scanUntil under 9 is an error, not a silent skip", () => {
  const s = example();
  s.shots.mechanism.scanUntil = 5;
  assert.ok(validateSpec(scene, s).some((e) => /shots\.mechanism\.scanUntil.*minimum 9/.test(e)));
});

test("unknown keys are errors, so typos are not silently dropped", () => {
  const s = example();
  s.palette.acent = "#8ed1b1";
  assert.ok(validateSpec(scene, s).some((e) => /palette\.acent: unknown key/.test(e)));
  const t = example();
  t.shots.mechanism.logstart = 36;
  assert.ok(validateSpec(scene, t).some((e) => /shots\.mechanism\.logstart: unknown key/.test(e)));
  const u = example();
  u.checkpoint = {};
  assert.ok(validateSpec(scene, u).some((e) => /checkpoint: unknown key/.test(e)));
});

test("payoff lanes are capped at 3 (the payoff camera frames three)", () => {
  const s = example();
  s.shots.payoff.lanes = 4;
  assert.ok(validateSpec(scene, s).some((e) => /shots\.payoff\.lanes.*maximum 3/.test(e)));
});

test("run.mjs refuses an invalid spec before touching Blender", () => {
  const dir = mkdtempSync(join(tmpdir(), "kit-bad-"));
  const bad = JSON.parse(readFileSync(join(FIXTURE, "example.json"), "utf8"));
  bad.checkpoints.hold = [12, 300];
  const p = join(dir, "bad.json");
  writeFileSync(p, JSON.stringify(bad));
  const r = spawnSync(process.execPath, [join(KIT, "run.mjs"), FIXTURE, p, "--out", join(dir, "o"), "--blender", "/no/blender"], { encoding: "utf8" });
  assert.equal(r.status, 1);
  assert.match(r.stdout, /KIT .*test-scene: FAIL/);
  assert.match(r.stdout, /frame 300 is past/);
});

test("the past scene's own rules still run (in-process, for the kit's tests)", async () => {
  const dir = mkdtempSync(join(tmpdir(), "kit-bad-"));
  const bad = example();
  bad.shots.mechanism.commits = [100, 300];
  const p = join(dir, "bad.json");
  writeFileSync(p, JSON.stringify(bad));
  const r = await runKit({ scene: SCENE_DIR, spec: p, out: join(dir, "o"), blender: "/no/blender", allowPast: true });
  assert.equal(r.ok, false);
  assert.ok(r.errors.some((e) => /commit 300 is past/.test(e)), r.errors.join("\n"));
});

test("run.mjs reports usage errors with exit 2", () => {
  const r = spawnSync(process.execPath, [join(KIT, "run.mjs"), FIXTURE, join(FIXTURE, "example.json")], { encoding: "utf8" });
  assert.equal(r.status, 2);
  assert.match(r.stdout, /KIT usage: FAIL/);
});

test("run.mjs renders a scene folder outside the kit: the craft helpers import, stills are non-blank", { timeout: 300000 }, async (t) => {
  if (!BLENDER_OK) return t.skip("Blender or ffmpeg is not available on this machine");
  const { cpSync } = await import("node:fs");
  const piece = mkdtempSync(join(tmpdir(), "kit-piece-"));
  const sceneDir = join(piece, "3d", "scene");
  cpSync(FIXTURE, sceneDir, { recursive: true });
  const r = spawnSync(process.execPath, [join(KIT, "run.mjs"), sceneDir, join(sceneDir, "example.json"), "--out", join(piece, "3d", "out"), "--frames", "12", "--samples", "4", "--blender", BLENDER], { encoding: "utf8" });
  assert.equal(r.status, 0, `run.mjs failed:\n${r.stdout}\n${r.stderr}`);
  assert.match(r.stdout, /KIT .*3d\/scene: PASS/);
  const stills = join(piece, "3d", "out", "hold-stills");
  assert.deepEqual(readdirSync(stills).filter((f) => f.endsWith(".png")), ["hold-f0012.png"]);
  const check = spawnSync(process.execPath, [join(KIT, "..", "scripts", "stills-check.mjs"), stills], { encoding: "utf8" });
  assert.equal(check.status, 0, check.stdout + check.stderr);
});

test("the past stream-from-log scene renders headlessly: 30-frame mechanism.mp4 with non-blank stills", { timeout: 900000 }, async (t) => {
  if (!BLENDER_OK) return t.skip("Blender or ffmpeg is not available on this machine");
  const out = mkdtempSync(join(tmpdir(), "kit-"));
  const r = await runKit({ scene: SCENE_DIR, spec: EXAMPLE, out, frames: 30, samples: 8, blender: BLENDER, allowPast: true });
  assert.ok(r.ok, (r.errors || []).join("\n"));
  const mp4 = join(out, "mechanism.mp4");
  assert.ok(existsSync(mp4));
  const n = spawnSync("ffprobe", ["-v", "error", "-count_frames", "-select_streams", "v", "-show_entries", "stream=nb_read_frames,width,height,pix_fmt", "-of", "csv=p=0", mp4], { encoding: "utf8" }).stdout.trim();
  assert.equal(n, "1920,1080,yuv420p,30");
  const stills = join(out, "mechanism-stills");
  assert.deepEqual(readdirSync(stills).filter((f) => f.endsWith(".png")).sort(), ["mechanism-f0016.png", "mechanism-f0030.png"]);
  const check = spawnSync(process.execPath, [join(KIT, "..", "scripts", "stills-check.mjs"), stills], { encoding: "utf8" });
  assert.equal(check.status, 0, check.stdout + check.stderr);
  assert.ok(existsSync(join(out, "payoff.mp4")));
  // The emission policy as written into the scene: flashes peak above 1.0, steady surfaces do not.
  const probe = `import bpy
def peak(m):
    ad = m.node_tree.animation_data
    vals = [m.node_tree.nodes[n].inputs["Emission Strength"].default_value for n in [x.name for x in m.node_tree.nodes if x.type == "BSDF_PRINCIPLED"]]
    if ad and ad.action:
        for L in ad.action.layers:
            for st in L.strips:
                cb = st.channelbag(ad.action_slot)
                for fc in (cb.fcurves if cb else []):
                    if fc.data_path.endswith("inputs[31].default_value") or "Emission Strength" in fc.data_path:
                        vals += [k.co[1] for k in fc.keyframe_points]
    return max(vals)
M = bpy.data.materials
blocks = max(peak(m) for m in M if m.name.startswith("P"))
print("PEAKS", round(blocks, 2), round(peak(M["Ring"]), 2), round(peak(M["LogEdge"]), 2), round(peak(M["LogM"]), 2), round(peak(M["Copy"]), 2))`;
  const pk = spawnSync(BLENDER, ["-b", "--factory-startup", join(out, "mechanism.blend"), "--python-expr", probe], { encoding: "utf8" });
  const m = pk.stdout.match(/PEAKS (\S+) (\S+) (\S+) (\S+) (\S+)/);
  assert.ok(m, pk.stdout + pk.stderr);
  const [blocks, ring, edge, log, copy] = m.slice(1).map(Number);
  assert.equal(blocks, 2.2, "commit flash peak");
  assert.equal(ring, 2.2, "scan ring peak");
  assert.ok(edge <= 1 && log <= 1 && copy <= 1, `steady surfaces must stay <= 1.0, got edge ${edge} log ${log} copy ${copy}`);
});

test("run.mjs runs from a path with a space in it (the main guard is path-safe)", async () => {
  const { cpSync } = await import("node:fs");
  const root = join(mkdtempSync(join(tmpdir(), "kit-")), "with space");
  cpSync(KIT, join(root, "kit"), { recursive: true });
  cpSync(join(KIT, "..", "scripts", "receipts.mjs"), join(root, "scripts", "receipts.mjs"));
  const r = spawnSync(process.execPath, [join(root, "kit", "run.mjs")], { encoding: "utf8" });
  assert.equal(r.status, 2, r.stdout + r.stderr);
  assert.match(r.stdout.split("\n")[0], /^KIT usage: FAIL/);
});

test("floor_falloff and top_fade validate as numbers in 0..1 on every past scene and the fixture", async () => {
  for (const dir of [...PAST_SCENES, FIXTURE]) {
    const type = await loadScene(dir);
    const s = JSON.parse(readFileSync(join(dir, "example.json"), "utf8"));
    assert.deepEqual(validateSpec(type, { ...s, floor_falloff: 0, top_fade: 0.35 }), [], dir);
    assert.ok(validateSpec(type, { ...s, floor_falloff: 1.5 }).some((e) => /floor_falloff: 1.5 is above the maximum 1/.test(e)), type);
    assert.ok(validateSpec(type, { ...s, top_fade: -0.1 }).some((e) => /top_fade: -0.1 is below the minimum 0/.test(e)), type);
    assert.ok(validateSpec(type, { ...s, top_fade: "yes" }).some((e) => /top_fade: must be a number/.test(e)), type);
  }
});

test("shotCommands: top_fade overlays a canvas-colour gradient at the top during encode; none without it", () => {
  const plain = shotCommands({ sceneDir: "sc", specPath: "s.json", shot: "payoff", out: "/o", blender: "b", kitDir: "k" });
  assert.ok(!plain.encode.args.includes("-filter_complex"));
  const c = shotCommands({ sceneDir: "sc", specPath: "s.json", shot: "payoff", out: "/o", blender: "b", kitDir: "k", topFade: 0.25, canvas: "#fbfbfc" });
  const fc = c.encode.args[c.encode.args.indexOf("-filter_complex") + 1];
  assert.match(fc, /r=251:g=251:b=252/);
  assert.match(fc, /270/, "a quarter of 1080 rows");
  assert.match(fc, /overlay/);
  assert.match(c.encode.args.join(" "), /\/o\/payoff\.mp4$/);
});

test("top_fade encode: the top row is the canvas, the bottom untouched", { skip: spawnSync("ffmpeg", ["-version"]).status !== 0 && "ffmpeg absent" }, () => {
  const out = mkdtempSync(join(tmpdir(), "kit-fade-"));
  const frames = join(out, "payoff-frames");
  mkdirSync(frames);
  for (const n of [1, 2]) spawnSync("ffmpeg", ["-v", "error", "-y", "-f", "lavfi", "-i", "color=c=0xff0000:s=1920x1080", "-frames:v", "1", join(frames, `f_000${n}.png`)]);
  const c = shotCommands({ sceneDir: "sc", specPath: "s.json", shot: "payoff", out, blender: "b", kitDir: "k", topFade: 0.3, canvas: "#204060" });
  const r = spawnSync(c.encode.cmd, c.encode.args, { encoding: "utf8" });
  assert.equal(r.status, 0, r.stderr);
  const px = (y) => {
    const p = spawnSync("ffmpeg", ["-v", "error", "-i", c.mp4, "-vf", `crop=2:2:960:${y},format=rgb24`, "-frames:v", "1", "-f", "rawvideo", "-pix_fmt", "rgb24", "-"], { encoding: "buffer" });
    assert.ok(p.stdout.length >= 3, p.stderr.toString());
    return [...p.stdout].slice(0, 3);
  };
  const near = (a, b) => a.every((v, i) => Math.abs(v - b[i]) <= 12);
  assert.ok(near(px(0), [0x20, 0x40, 0x60]), `top ${px(0)}`);
  assert.ok(near(px(1000), [255, 0, 0]), `bottom ${px(1000)}`);
});

test("floor_falloff 0 builds a flat, shadeless floor in the canvas colour; the default stays lit", { timeout: 300000 }, (t) => {
  if (!BLENDER_OK) return t.skip("Blender or ffmpeg is not available on this machine");
  const probe = `import bpy
m = bpy.data.materials["FloorM"]
b = next(n for n in m.node_tree.nodes if n.type == "BSDF_PRINCIPLED")
print("FLOOR", round(b.inputs["Emission Strength"].default_value, 3), round(max(b.inputs["Base Color"].default_value[:3]), 3), [round(x, 3) for x in b.inputs["Emission Color"].default_value[:3]])`;
  const runOne = (extra) => {
    const out = mkdtempSync(join(tmpdir(), "kit-floor-"));
    const s = { ...JSON.parse(readFileSync(EXAMPLE, "utf8")), ...extra };
    delete s.palette.floor; // the flat floor then takes the canvas colour
    const spec = join(out, "spec.json");
    writeFileSync(spec, JSON.stringify(s));
    const c = shotCommands({ sceneDir: SCENE_DIR, specPath: spec, shot: "mechanism", out, blender: BLENDER, frames: 1, samples: 1 });
    const b = spawnSync(c.build.cmd, c.build.args, { encoding: "utf8" });
    assert.equal(b.status, 0, b.stdout + b.stderr);
    const pk = spawnSync(BLENDER, ["-b", "--factory-startup", c.blend, "--python-expr", probe], { encoding: "utf8" });
    const m = pk.stdout.match(/FLOOR (\S+) (\S+) (\[.*\])/);
    assert.ok(m, pk.stdout + pk.stderr);
    return { strength: Number(m[1]), base: Number(m[2]), emission: JSON.parse(m[3]), canvas: s.palette.canvas };
  };
  const flat = runOne({ floor_falloff: 0 });
  assert.equal(flat.strength, 1);
  assert.equal(flat.base, 0);
  const lin = (h) => [1, 3, 5].map((i) => { const c = parseInt(h.slice(i, i + 2), 16) / 255; return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; });
  lin(flat.canvas).forEach((v, i) => assert.ok(Math.abs(v - flat.emission[i]) < 0.002, `floor emission ${flat.emission} is the canvas ${flat.canvas}`));
  const lit = runOne({});
  assert.equal(lit.strength, 0);
  assert.ok(lit.base > 0);
});
