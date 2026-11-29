import test from "node:test";
import assert from "node:assert/strict";
import { existsSync, mkdtempSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { spawnSync } from "node:child_process";
import { validateSpec, PAST_SCENES, loadScene, shotCommands } from "./runner-core.mjs";
import { runKit } from "./run.mjs";

const KIT = dirname(fileURLToPath(import.meta.url));
// A past scene: refused for a new piece, kept working here as a code example of the craft.
const SCENE_DIR = join(KIT, "past-scenes", "boundary-check");
const { GATE_TIMING, gateTiming, applyHold } = await import("./past-scenes/boundary-check/checks.mjs");
const scene = await loadScene(SCENE_DIR);
const EXAMPLE = join(SCENE_DIR, "example.json");
const example = () => JSON.parse(readFileSync(EXAMPLE, "utf8"));
const BLENDER = process.env.BLENDER || "/Applications/Blender.app/Contents/MacOS/Blender";
const BLENDER_OK = existsSync(BLENDER) && spawnSync("ffmpeg", ["-version"]).status === 0;
const T = scene;
const has = (s, re) => validateSpec(T, s).some((e) => re.test(e));
const req = (t, ok) => ({ t, ok });

test("boundary-check is a past scene and its example validates clean", () => {
  assert.ok(PAST_SCENES.includes(SCENE_DIR));
  assert.deepEqual(validateSpec(T, example()), []);
});

test("a request past the shot's frames is an error", () => {
  const s = example();
  s.shots.mechanism.requests.push(req(400, true));
  assert.ok(has(s, /shots\.mechanism\.requests.*request at 400 is past the shot's 300 frames/));
});

test("a payoff request past its frames is an error", () => {
  const s = example();
  s.shots.payoff.requests = [req(1, true), req(200, false)];
  assert.ok(has(s, /shots\.payoff\.requests.*request at 200 is past the shot's 150 frames/));
});

test("request times must be ascending", () => {
  const s = example();
  s.shots.mechanism.requests = [req(80, true), req(10, false)];
  assert.ok(has(s, /shots\.mechanism\.requests: must be ascending/));
});

test("a request closer than the lane clear time after a pass is an error", () => {
  const s = example();
  const c = GATE_TIMING.mechanism.clear.pass;
  s.shots.mechanism.requests = [req(10, true), req(10 + c - 1, false), req(200, true)];
  assert.ok(has(s, new RegExp(`requests at 10 and ${10 + c - 1} are ${c - 1} frames apart.*after a pass.*${c}`)));
});

test("after a stopped request the lane is held longer, because the stop sits in the gate", () => {
  const s = example();
  const cp = GATE_TIMING.mechanism.clear.pass;
  const cb = GATE_TIMING.mechanism.clear.block;
  assert.ok(cb > cp);
  s.shots.mechanism.requests = [req(10, false), req(10 + cp + 2, true), req(200, true)];
  assert.ok(has(s, new RegExp(`requests at 10 and ${10 + cp + 2}.*after a stop.*${cb}`)));
  const t = example();
  t.shots.mechanism.requests = [req(10, false), req(10 + cb, true), req(200, false)];
  t.checkpoints.mechanism = [260]; // the stop at 200 is held, the pass at 60 is home
  assert.deepEqual(validateSpec(T, t), []);
});

test("payoff clear time applies per lane (round-robin); other lanes may be close", () => {
  const s = example();
  s.shots.payoff.lanes = 1;
  s.shots.payoff.requests = [req(1, true), req(4, false)];
  assert.ok(has(s, /shots\.payoff\.requests: requests at 1 and 4 on lane 0/));
  const t = example();
  t.shots.payoff.lanes = 3;
  t.shots.payoff.requests = [req(1, true), req(3, false), req(5, true), req(40, true)];
  assert.deepEqual(validateSpec(T, t), []);
});

test("a mechanism request whose outcome completes after the shot ends is an error", () => {
  const s = example();
  const o = GATE_TIMING.mechanism.outcome;
  const late = 300 - o + 1;
  s.shots.mechanism.requests = [req(10, true), req(30, false), req(late, true)];
  assert.ok(has(s, new RegExp(`request at ${late} reaches the destination at frame ${late + o}, after the shot's 300 frames`)));
  const t = example();
  t.shots.mechanism.requests = [req(10, true), req(30, false), req(late, false)];
  assert.ok(has(t, new RegExp(`request at ${late} is stopped and cleared at frame ${late + o}, after the shot's 300 frames`)));
});

test("payoff requests may end in flight; they only have to appear inside the shot", () => {
  const s = example();
  const a = GATE_TIMING.payoff.appear;
  s.shots.payoff.requests = [req(1, false), req(150 - a, true)];
  assert.deepEqual(validateSpec(T, s), [], "a request that appears on the last frame is accepted");
  s.shots.payoff.requests = [req(1, false), req(150 - a + 1, true)];
  assert.ok(has(s, new RegExp(`shots\\.payoff\\.requests: request at ${150 - a + 1} appears at frame ${151}`)));
});

test("payoff requests may start before frame 1, so the stream is already flowing", () => {
  const s = example();
  s.shots.payoff.requests = [req(-40, false), req(-10, true), req(30, true)];
  assert.deepEqual(validateSpec(T, s), []);
  s.shots.payoff.requests = [req(-500, false)];
  assert.ok(has(s, /shots\.payoff\.requests\[0\]\.t.*minimum/));
});

test("the mechanism must show both outcomes, or the claim has nothing to compare", () => {
  const s = example();
  s.shots.mechanism.requests = s.shots.mechanism.requests.map((r) => ({ ...r, ok: true }));
  assert.ok(has(s, /shots\.mechanism\.requests: needs at least one stopped request \(ok: false\)/));
  const t = example();
  t.shots.mechanism.requests = t.shots.mechanism.requests.map((r) => ({ ...r, ok: false }));
  assert.ok(has(t, /shots\.mechanism\.requests: needs at least one passing request \(ok: true\)/));
});

test("unknown keys anywhere are errors", () => {
  const s = example();
  s.palette.acent = "#8fc9a3";
  assert.ok(has(s, /palette\.acent: unknown key/));
  const t = example();
  t.shots.mechanism.requests[0].pass = true;
  assert.ok(has(t, /shots\.mechanism\.requests\[0\]\.pass: unknown key/));
  const u = example();
  u.shots.payoff.lane = 2;
  assert.ok(has(u, /shots\.payoff\.lane: unknown key/));
  const v = example();
  v.shots.teaser = { frames: 30 };
  assert.ok(has(v, /shots\.teaser: unknown key/));
});

test("bad hex colours and wrong types are errors", () => {
  const s = example();
  s.palette.blocked = "coral";
  assert.ok(has(s, /palette\.blocked.*hex/));
  const t = example();
  t.shots.mechanism.requests[0].ok = "yes";
  assert.ok(has(t, /shots\.mechanism\.requests\[0\]\.ok: must be a boolean/));
  const u = example();
  delete u.palette.gate;
  assert.ok(has(u, /palette\.gate: required/));
});

test("payoff lanes are capped at 3 (the payoff camera frames three)", () => {
  const s = example();
  s.shots.payoff.lanes = 4;
  assert.ok(has(s, /shots\.payoff\.lanes.*maximum 3/));
});

test("checkpoints must sit inside real shots", () => {
  const s = example();
  s.checkpoints.mechanism = [90, 400];
  assert.ok(has(s, /checkpoints\.mechanism: frame 400 is past/));
  const t = example();
  t.checkpoints.teaser = [1];
  assert.ok(has(t, /checkpoints\.teaser: no such shot/));
});

test("more passing requests than destination slots is an error", () => {
  const s = example();
  s.shots.payoff.lanes = 3;
  // 3 lanes, one passing request every 14 frames per lane from -60: far more than the slots.
  s.shots.payoff.requests = [];
  for (let t = -60; t + GATE_TIMING.payoff.appear <= 150; t += 14) for (let j = 0; j < 3; j++) s.shots.payoff.requests.push(req(t + j, true));
  s.shots.payoff.requests = s.shots.payoff.requests.slice(0, 30); // under the 40-item cap; 30 + the mechanism's 4 passes > 30 slots
  assert.ok(has(s, /passing requests need more than the destination's \d+ free slots/));
});

test("a mechanism checkpoint that hides the claim is an error (the F2 rule, machine-checked)", () => {
  const s = example();
  s.checkpoints.mechanism = [20];
  assert.ok(has(s, /checkpoints\.mechanism: frame 20 hides the claim \(no stop is held in the gate and no pass is shown yet\)/));
  const t = example();
  t.checkpoints.mechanism = [150]; // the first stop sank at 120, the next is not decided until 172
  assert.ok(has(t, /checkpoints\.mechanism: frame 150 hides the claim \(no stop is held in the gate\); stops are held at frames 84-108, 174-198, 244-268/));
  const u = example();
  u.shots.mechanism.requests = [req(10, false), req(60, true)];
  u.checkpoints.mechanism = [70]; // a stop is held, but the pass has not had its verdict yet
  assert.ok(has(u, /frame 70 hides the claim \(no pass is shown yet\)/));
  const v = example();
  v.checkpoints.mechanism = [84, 108, 174, 268];
  assert.deepEqual(validateSpec(T, v), [], "the edges of the held windows are accepted");
});

test("lane clear times derive from timing.json, the one source build.py also reads", () => {
  const raw = JSON.parse(readFileSync(join(SCENE_DIR, "timing.json"), "utf8"));
  for (const shot of ["mechanism", "payoff"]) {
    const t = raw[shot];
    assert.equal(GATE_TIMING[shot].clear.block, t.scan + t.hold + t.sink);
    assert.equal(GATE_TIMING[shot].clear.pass, t.scan + t.depart);
    assert.equal(GATE_TIMING[shot].outcome, t.grow + t.approach + t.scan + t.slide + 2 * t.hop);
  }
  const bad = structuredClone(raw);
  bad.payoff.sink += 1;
  assert.throws(() => gateTiming(bad), /payoff: a pass \(69\) and a stop \(70\) must take the same frames/);
});

test("labels are not part of boundary-check (nothing renders or reads them)", () => {
  const s = example();
  s.labels = { gate: "Policy check" };
  assert.ok(has(s, /^labels: unknown key/));
});

test("the past boundary-check scene renders headlessly: 30-frame shots with non-blank stills", { timeout: 900000 }, async (t) => {
  if (!BLENDER_OK) return t.skip("Blender or ffmpeg is not available on this machine");
  const out = mkdtempSync(join(tmpdir(), "kit-bc-"));
  const r = await runKit({ scene: SCENE_DIR, spec: EXAMPLE, out, frames: 30, samples: 8, blender: BLENDER, allowPast: true });
  assert.ok(r.ok, (r.errors || []).join("\n"));
  for (const shot of ["mechanism", "payoff"]) {
    const mp4 = join(out, `${shot}.mp4`);
    assert.ok(existsSync(mp4), `${shot}.mp4`);
    const n = spawnSync("ffprobe", ["-v", "error", "-count_frames", "-select_streams", "v", "-show_entries", "stream=nb_read_frames,width,height,pix_fmt", "-of", "csv=p=0", mp4], { encoding: "utf8" }).stdout.trim();
    assert.equal(n, "1920,1080,yuv420p,30");
    const stills = join(out, `${shot}-stills`);
    assert.ok(readdirSync(stills).some((f) => f.endsWith(".png")));
    const check = spawnSync(process.execPath, [join(KIT, "..", "scripts", "stills-check.mjs"), stills], { encoding: "utf8" });
    assert.equal(check.status, 0, check.stdout + check.stderr);
  }
  // The emission policy as written into the scene: flashes may peak at 2.2, steady surfaces stay <= 1.0.
  // Sampled frame by frame over the whole shot (the test render stops at 30, the keys do not).
  const probe = `import bpy
sc = bpy.context.scene
M = bpy.data.materials
def es(m):
    return next(n for n in m.node_tree.nodes if n.type == "BSDF_PRINCIPLED").inputs["Emission Strength"].default_value
flash = steady = 0.0
for f in range(1, 301):
    sc.frame_set(f)
    for m in M:
        if not m.use_nodes:
            continue
        v = es(m)
        if m.name.startswith(("Req", "Scan")):
            flash = max(flash, v)
        elif m.name.startswith(("Lane", "Edge", "Gate", "Plat", "Src", "Stored")):
            steady = max(steady, v)
print("PEAKS", round(flash, 2), round(steady, 2))`;
  const pk = spawnSync(BLENDER, ["-b", "--factory-startup", join(out, "mechanism.blend"), "--python-expr", probe], { encoding: "utf8" });
  const m = pk.stdout.match(/PEAKS (\S+) (\S+)/);
  assert.ok(m, pk.stdout + pk.stderr);
  const [flash, steady] = m.slice(1).map(Number);
  assert.equal(flash, 2.2, "decision and scan flashes peak at 2.2");
  assert.ok(steady <= 1, `steady surfaces must stay <= 1.0, got ${steady}`);
});

// A spec whose only constraint is the lane clear after one stop: valid at the default hold (26).
const holdSpec = (hold) => {
  const s = example();
  s.shots.mechanism = { frames: 150, requests: [req(1, false), req(51, true)], ...(hold === undefined ? {} : { hold_frames: hold }) };
  s.checkpoints = { payoff: s.checkpoints.payoff };
  return s;
};

test("hold_frames sets how long a stop sits in the gate, and the lane clear time follows it", () => {
  assert.deepEqual(validateSpec(T, holdSpec()), []);
  assert.deepEqual(validateSpec(T, holdSpec(26)), [], "the default hold, stated");
  assert.ok(has(holdSpec(40), /requests at 1 and 51 are 50 frames apart; after a stop .* needs at least 64/), validateSpec(T, holdSpec(40)).join("\n"));
  const raw = JSON.parse(readFileSync(join(SCENE_DIR, "timing.json"), "utf8"));
  const t = gateTiming(applyHold(raw, { shots: { mechanism: { hold_frames: 40 } } }));
  assert.deepEqual(t.mechanism.stopHeld, [54, 92]);
  assert.equal(t.payoff.clear.block, GATE_TIMING.payoff.clear.block, "only the shot that sets it changes");
});

test("hold_frames is validated: an integer, and long enough that a pass still slides", () => {
  assert.ok(has(holdSpec(0), /shots\.mechanism\.hold_frames: 0 is below the minimum 1/));
  assert.ok(has(holdSpec(2.5), /hold_frames: must be a number \(an integer\)/));
  assert.ok(has(holdSpec(6), /shots\.mechanism\.hold_frames: 6 is too short; a pass would slide to the platform in 2 frames \(at least 8\), so hold at least 12/));
  const s = example();
  s.shots.payoff.hold_frames = 200;
  assert.ok(has(s, /shots\.payoff\.hold_frames: 200 is above the maximum 120/));
});

test("build.py and runner-core apply hold_frames the same way (timing.py mirrors applyHold)", (t) => {
  if (spawnSync("python3", ["--version"]).status !== 0) return t.skip("python3 is not available");
  const spec = { shots: { mechanism: { hold_frames: 40 }, payoff: { hold_frames: 14 } } };
  const py = spawnSync("python3", ["-c", `import sys, json; sys.path.insert(0, ${JSON.stringify(join(SCENE_DIR))}); import timing as T; print(json.dumps(T.with_hold(T.load_defaults(), json.loads(sys.argv[1]))))`, JSON.stringify(spec)], { encoding: "utf8" });
  assert.equal(py.status, 0, py.stderr);
  const raw = JSON.parse(readFileSync(join(SCENE_DIR, "timing.json"), "utf8"));
  delete raw.$comment;
  assert.deepEqual(JSON.parse(py.stdout), applyHold(raw, spec));
});

test("build.py moves a stop by the spec's hold_frames", { timeout: 300000 }, (t) => {
  if (!BLENDER_OK) return t.skip("Blender or ffmpeg is not available on this machine");
  const out = mkdtempSync(join(tmpdir(), "kit-hold-"));
  const s = example();
  s.shots.mechanism.hold_frames = 40;
  const spec = join(out, "spec.json");
  writeFileSync(spec, JSON.stringify(s));
  const c = shotCommands({ sceneDir: SCENE_DIR, specPath: spec, shot: "mechanism", out, blender: BLENDER, frames: 1, samples: 1 });
  const b = spawnSync(c.build.cmd, c.build.args, { encoding: "utf8" });
  assert.equal(b.status, 0, b.stdout + b.stderr);
  const r1 = s.shots.mechanism.requests[1];
  assert.equal(r1.ok, false, "example request 1 is a stop");
  const raw = JSON.parse(readFileSync(join(SCENE_DIR, "timing.json"), "utf8")).mechanism;
  const verdict = r1.t + raw.grow + raw.approach + raw.scan;
  // z of the stopped request: still in the gate 38 frames after its verdict (the default hold of
  // 26 would have sunk it by then), and sunk once the spec's hold of 40 plus the sink have passed.
  const probe = `import bpy
sc = bpy.context.scene
ob = bpy.data.objects["Request1"]
zs = []
for f in (${verdict}, ${verdict + 38}, ${verdict + 40 + raw.sink}):
    sc.frame_set(f)
    zs.append(round(ob.matrix_world.translation.z, 3))
print("Z", zs)`;
  const pk = spawnSync(BLENDER, ["-b", "--factory-startup", c.blend, "--python-expr", probe], { encoding: "utf8" });
  const m = pk.stdout.match(/Z (\[.*\])/);
  assert.ok(m, pk.stdout + pk.stderr);
  const [atVerdict, late, sunk] = JSON.parse(m[1]);
  assert.equal(late, atVerdict, `still held in the gate: ${m[1]}`);
  assert.ok(sunk < atVerdict - 0.2, `sunk after hold + sink: ${m[1]}`);
});
