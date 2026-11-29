# skills/video-direction/kit/past-scenes/boundary-check/build.py
# A past scene (an earlier piece's idea, kept as a code example; run.mjs refuses it for a new piece).
# Builds one shot of the boundary-check scene headlessly and saves it as a .blend.
#   blender -b --factory-startup --python-expr "import sys; sys.path.insert(0, '<kit>')" -P build.py -- <spec.json> <out.blend>
#           --shot mechanism|payoff --frames-dir <dir> [--frames N] [--samples N]
#
# For security, identity, API-gateway and fraud companies: requests travel toward a gate, each
# is inspected, good ones pass to the destination and bad ones are stopped. Same object language
# as stream-from-log (rounded blocks, striped lanes, a destination platform with rows, travelling
# blocks with a top-down gradient) so the kit reads as one visual system.
#
# mechanism (one wide shot, the gate always in frame): a source stack on the left, one lane into a
#   gate arch (blocks, glowing inner strips, a scan bar), the lane continuing past the gate with
#   accent edges to the destination platform on the right. Each request grows at the lane start,
#   slides to the gate, the scan bar sweeps over it (flash), then the verdict flashes: a pass turns
#   the accent colour, slides on and lands on the platform as a row; a stop turns the blocked
#   colour, holds in the gate, then sinks through the lane.
# payoff: `lanes` sources (centre, then alternating sides) through the one gate (an opening and a
#   scan bar per lane), the passes converging on the same platform. The stream is already flowing
#   at frame 1 (requests may start before it). The camera starts close on the gate and pulls back.
import sys
import os
import json
import random
from math import hypot

sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", ".."))  # the kit; run.mjs also puts it on the path
import bpy  # noqa: E402
import common as K  # noqa: E402

# ---------- geometry (kit units; blocks and platform match stream-from-log) ----------
BLOCK, PITCH = 0.42, 0.48
SRC_X = -4.1
SRC_GRID = (2, 2, 3)               # x, y, layers
LANE_START_X, GATE_X, LANE_END_X = -3.55, 0.0, 2.05
LANE_W, LANE_Z, LANE_MESH_LEN = 0.5, 0.012, 4.25
EDGE_OFF, EDGE_Z = 0.255, 0.02
LANE_SPACING = 3 * PITCH           # lanes 1.44 apart, so one pillar sits between neighbours
LANE_END_PULL = 0.16               # side lanes end this fraction of their offset from centre
LANE_RATE = 0.016                  # stripe travel per frame (mapping units)
GATE_HALF = 1.5 * PITCH            # pillar centre to lane centre
GATE_LAYERS = 3
LINTEL_Z = BLOCK / 2 + GATE_LAYERS * PITCH
SCAN_TOP, SCAN_BOTTOM = LINTEL_Z - BLOCK / 2 - 0.08, 0.06
PLAT_LOC, PLAT_DIMS = (3.05, 0.0, 0.11), (2.0, 1.7, 0.22)
BAR_DIMS = (0.82, 0.2, 0.12)
SLOT_X = (2.6, 3.5)
SLOT_ROWS = [0.67 - 0.27 * r for r in range(6)]
SLOT_Z0, SLOT_DZ, LAYERS = 0.28, 0.14, 3
STORED_ROWS = 3
REQ = 0.36
REQ_Z = LANE_Z + REQ / 2
IN0, IN1 = 0.25, 0.2               # where a request appears / leaves the lane, from its ends
SINK_Z = -0.3

# Frames after a request leaves the source. timing.json is the one source of the defaults:
# checks.mjs derives GATE_TIMING (validation) from the same file. A shot's hold_frames
# overrides the hold (timing.py with_hold, mirrored by applyHold in checks.mjs); main()
# applies the spec's before any shot is built.
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import timing as GT  # noqa: E402

TIMING = GT.with_hold(GT.load_defaults(), {})


def clear_after(t, ok):
    """Frames the next request on a lane must wait (GATE_TIMING clear in checks.mjs)."""
    return t["scan"] + t["depart"] if ok else t["scan"] + t["hold"] + t["sink"]


GLOW = {"request": 0.15, "verdict": 0.5, "scan_rest": 0.6, "strip": 0.8, "gate": 0.05, "edge_gate": 0.6, "edge_accent": 0.9}
FLASH_PEAK = 2.2                   # emission_policy FLASH_MAX: the scan sweep and the verdict

# Both cameras look from the source side, high, 33 degrees or more off the lane's normal (measured
# from the gate). A camera square to the lane sees the arch edge-on and its near pillar hides the
# request stopped inside it, which is the one thing the claim needs seen (F2); below about 30
# degrees the pillar starts to cover it. Reframe by moving the target, not the angle to the gate.
MECH_CAMERA = [  # pushed in on gate -> platform; the source crops off the left edge
    (0.0, (-2.9, -4.4, 2.6), (1.6, 0.15, 0.5)),
    (1.0, (-2.6, -4.0, 2.4), (1.7, 0.15, 0.5)),
]
PAYOFF_CAMERA = [  # close on the gate, pulling back to all lanes, ending centred on gate + platform
    (0.0, (-3.6, -4.7, 3.4), (0.45, 0.0, 0.45)),
    (1.0, (-4.6, -6.4, 5.0), (0.35, 0.45, 0.3)),
]
# The generated payoff stream: per lane, a start frame (before frame 1, so the stream is already
# flowing) and a repeating verdict pattern. The centre lane is timed so that at frame 1 a pass is
# landing and a stop is held in the gate: the claim is in the very first frame.
PAYOFF_LANES = [
    (-60, [True, False, True, True, False, True, True, False]),
    (-52, [True, True, False, True, True, True, False, True]),
    (-44, [False, True, True, False, True, True, True, False]),
]


def lerp(a, b, k):
    return tuple(a[i] + (b[i] - a[i]) * k for i in range(3)) + (a[3],)


def palette(p):
    L = K.hex_to_linear
    white = (1.0, 1.0, 1.0, 1.0)
    out = {k: L(p[k]) for k in ("canvas", "source", "gate", "accent", "blocked", "destination")}
    opt = lambda k, default: L(p[k]) if k in p else default  # noqa: E731
    out["request"] = opt("request", lerp(out["source"], white, 0.45))
    out["requestDeep"] = K.scale_rgb(out["request"], 0.3)
    out["scan"] = opt("scan", lerp(out["gate"], white, 0.5))
    out["lane"] = opt("lane", K.scale_rgb(out["source"], 1.35))
    out["laneDark"] = K.scale_rgb(out["lane"], 0.378)
    out["accentDeep"] = opt("accentDeep", K.scale_rgb(out["accent"], 0.27))
    out["blockedDeep"] = opt("blockedDeep", K.scale_rgb(out["blocked"], 0.27))
    out["stored"] = opt("stored", K.scale_rgb(out["destination"], 0.6))
    out["destinationDeep"] = opt("destinationDeep", K.scale_rgb(out["destination"], 0.19))
    out["floor"] = opt("floor", K.scale_rgb(out["canvas"], 1.25))
    return out


def slots():
    return [(x, y, SLOT_Z0 + SLOT_DZ * layer) for layer in range(LAYERS) for y in SLOT_ROWS for x in SLOT_X]


# ---------- builders ----------
def source_stack(mat, y0, tag):
    for i in range(SRC_GRID[0]):
        for j in range(SRC_GRID[1]):
            for layer in range(SRC_GRID[2]):
                loc = (SRC_X + (i - 0.5) * PITCH, y0 + (j - 0.5) * PITCH, BLOCK / 2 + layer * PITCH)
                K.block(f"src{tag}_{i}{j}{layer}", BLOCK, loc, mat, bevel=0.05)


def ribbon(name, s, e, lane_mat, edge_mat):
    return K.ribbon(name, s, e, lane_mat, edge_mat, mesh_len=LANE_MESH_LEN, width=LANE_W, z=LANE_Z, edge_off=EDGE_OFF, edge_z=EDGE_Z)


def gate(pal, lanes):
    """One arch across every lane: a pillar either side of each lane, a lintel over all of them,
    glowing strips on each opening's inner faces (the scan plane's edges)."""
    gmat = K.flat_material("Gate", pal["gate"], roughness=0.45, emission=pal["gate"], strength=GLOW["gate"])
    strip = K.flat_material("GateStrip", pal["scan"], roughness=0.4, emission=pal["scan"], strength=GLOW["strip"])
    pillars = sorted({round(y + s * GATE_HALF, 3) for y in lanes for s in (-1, 1)})
    for y in pillars:
        for layer in range(GATE_LAYERS):
            K.block(f"gate_p{y:+.2f}_{layer}", BLOCK, (GATE_X, y, BLOCK / 2 + layer * PITCH), gmat, bevel=0.05)
    n = round((pillars[-1] - pillars[0]) / PITCH)
    for k in range(n + 1):
        K.block(f"gate_l{k}", BLOCK, (GATE_X, pillars[0] + k * PITCH, LINTEL_Z), gmat, bevel=0.05)
    inner = GATE_HALF - BLOCK / 2 - 0.02
    h = SCAN_TOP + 0.04
    for y in lanes:
        for s in (-1, 1):
            K.box(f"GateStrip{y:+.1f}{s:+d}", (0.05, 0.03, h), (GATE_X, y + s * inner, h / 2), strip, smooth=False)


class ScanBar:
    """One per lane: a bar under the lintel that sweeps down over each request (flash), then
    flashes the verdict colour and returns. Events on one lane never overlap their sweeps (the
    clear time); a verdict tail is cut short if the next sweep starts first."""

    def __init__(self, pal, y, tag, width):
        self.pal = pal
        self.y = y
        self.mat = K.flat_material(f"Scan{tag}", pal["gate"], roughness=0.4, emission=pal["gate"], strength=GLOW["scan_rest"])
        self.ob = K.box(f"ScanBar{tag}", (0.08, width, 0.04), (GATE_X, y, SCAN_TOP), self.mat, bevel=0.01, segments=2)
        self.events = []

    def add(self, arrive, decide, ok, fall):
        self.events.append((arrive, decide, ok, fall))

    def bake(self):
        pal, mat, ob = self.pal, self.mat, self.ob
        evs = sorted(self.events)
        for i, (arrive, decide, ok, fall) in enumerate(evs):
            nxt = evs[i + 1][0] if i + 1 < len(evs) else None
            end = decide + fall if nxt is None else min(decide + fall, nxt - 1)
            verdict = pal["accent"] if ok else pal["blocked"]
            K.key(ob, "location", arrive, (GATE_X, self.y, SCAN_TOP))
            K.key(ob, "location", decide - 2, (GATE_X, self.y, SCAN_BOTTOM))
            K.key(ob, "location", min(decide + 4, end), (GATE_X, self.y, SCAN_TOP))
            for f, col, s, kind in (
                (arrive, pal["gate"], GLOW["scan_rest"], "steady"),
                (arrive + 2, pal["scan"], FLASH_PEAK, "flash"),
                (decide - 1, pal["scan"], 1.2, "flash"),
                (decide + 1, verdict, FLASH_PEAK, "flash"),
                (end, pal["gate"], GLOW["scan_rest"], "steady"),
            ):
                K.key_input(mat, "Emission Color", f, col)
                K.key_input(mat, "Emission Strength", f, s, kind=kind)


def request_material(pal, name):
    return K.gradient_material(name, pal["requestDeep"], pal["request"], roughness=0.35, strength=GLOW["request"])


def key_ramp(mat, frame, bottom, top):
    ramp = next(n for n in mat.node_tree.nodes if n.type == "VALTORGB")
    for el, col in zip(ramp.color_ramp.elements, (bottom, top)):
        el.color = col
        el.keyframe_insert("color", frame=frame)


BAR_SCALE = tuple(d / REQ for d in BAR_DIMS)


def request(pal, n, r, lane_y, end_xy, slot, scan, t):
    """One request: grow, slide to the gate, be scanned, then pass (accent, on to the platform)
    or stop (blocked, hold in the gate, sink)."""
    mat = request_material(pal, f"Req{n}")
    u = (end_xy[0] - GATE_X, end_xy[1] - lane_y)
    ul = hypot(*u)
    u = (u[0] / ul, u[1] / ul)
    p0 = (LANE_START_X + IN0, lane_y, REQ_Z)
    pg = (GATE_X, lane_y, REQ_Z)
    p1 = (end_xy[0] - u[0] * IN1, end_xy[1] - u[1] * IN1, REQ_Z)
    ob = K.box(f"Request{n}", (REQ, REQ, REQ), p0, mat, bevel=0.035)
    f0 = r["t"]
    f1 = f0 + t["grow"]
    f2 = f1 + t["approach"]
    f3 = f2 + t["scan"]
    tiny, one = (0.001,) * 3, (1.0,) * 3
    keys = [(f0, p0, tiny), (f1, p0, one), (f2, pg, one), (f3, pg, one)]
    if r["ok"]:
        mid = ((p1[0] + slot[0]) / 2, (p1[1] + slot[1]) / 2, t["hop_z"])
        f4 = f3 + t["slide"]
        keys += [(f4, p1, one), (f4 + t["hop"], mid, one), (f4 + 2 * t["hop"], slot, BAR_SCALE)]
    else:
        f4 = f3 + t["hold"]
        keys += [(f4, pg, one), (f4 + t["sink"], (GATE_X, lane_y, SINK_Z), (0.6,) * 3)]
    for f, loc, scl in keys:
        K.key(ob, "location", f, loc)
        K.key(ob, "scale", f, scl)
    # colour: neutral until the verdict, then accent or blocked
    deep, top = (pal["accentDeep"], pal["accent"]) if r["ok"] else (pal["blockedDeep"], pal["blocked"])
    key_ramp(mat, f0, pal["requestDeep"], pal["request"])
    key_ramp(mat, f3 - 1, pal["requestDeep"], pal["request"])
    key_ramp(mat, f3 + 2, deep, top)
    # glow: steady, brightening as the scan bar passes over it, a verdict flash, then the verdict glow
    for f, s, kind in (
        (f0, GLOW["request"], "steady"),
        (f2, GLOW["request"], "steady"),
        (f2 + t["scan"] // 2, 1.4, "flash"),
        (f3 - 1, GLOW["request"], "steady"),
        (f3 + 2, FLASH_PEAK, "flash"),
        (f3 + 2 + t["flash_fall"], GLOW["verdict"], "steady"),
    ):
        K.key_input(mat, "Emission Strength", f, s, kind=kind)
    if not r["ok"]:
        K.key_input(mat, "Emission Strength", f4, GLOW["verdict"])
        K.key_input(mat, "Emission Strength", f4 + t["sink"], 0.0)
    scan.add(f2, f3, r["ok"], t["flash_fall"])
    return ob


def lanes_and_platform(pal, offsets, frames):
    lane_mat, mp = K.striped_material("Lane", pal["laneDark"], pal["lane"], scale=1.4, light_pos=0.78, roughness=0.6, strength=0.5)
    K.key_node_input(mp, "Location", 1, (0.0, 0.0, 0.0))
    K.key_node_input(mp, "Location", frames, (-LANE_RATE * (frames - 1), 0.0, 0.0))
    edge_gate = K.flat_material("EdgeGate", pal["gate"], roughness=0.4, emission=pal["gate"], strength=GLOW["edge_gate"])
    edge_accent = K.flat_material("EdgeAccent", pal["accent"], roughness=0.4, emission=pal["accent"], strength=GLOW["edge_accent"])
    src_mat = K.flat_material("Src", pal["source"], roughness=0.5)
    ends = []
    for k, y in enumerate(offsets):
        tag = "" if k == 0 else f"_{y:+.1f}"
        source_stack(src_mat, y, tag)
        ribbon(f"LaneIn{tag}", (LANE_START_X, y), (GATE_X, y), lane_mat, edge_gate)
        end = (LANE_END_X + (0.05 if y else 0.0), y * LANE_END_PULL)
        ribbon(f"LaneOut{tag}", (GATE_X, y), end, lane_mat, edge_accent)
        ends.append(end)
    plat = K.gradient_material("Plat", pal["destinationDeep"], pal["destination"], roughness=0.38, emit_gradient=False)
    K.box("Platform", PLAT_DIMS, PLAT_LOC, plat, bevel=0.06)
    stored = K.flat_material("Stored", pal["stored"], roughness=0.45)
    sl = slots()
    for k in range(STORED_ROWS * 2):
        K.box(f"bar{k}", BAR_DIMS, sl[k], stored, bevel=0.03)
    gate(pal, offsets)
    bar_w = 2 * (GATE_HALF - BLOCK / 2) - 0.08
    scans = [ScanBar(pal, y, "" if k == 0 else f"_{y:+.1f}", bar_w) for k, y in enumerate(offsets)]
    return ends, scans, sl


def default_payoff_requests(frames, lanes, free, rng):
    """[(lane, {t, ok})], safe by construction: each lane waits clear_after() (the same
    derivation as GATE_TIMING.payoff.clear) after a pass or a stop, plus 0-4 frames of jitter;
    passes stop when the slots run out."""
    t = TIMING["payoff"]
    out, passes = [], 0
    for lane in range(lanes):
        start, pattern = PAYOFF_LANES[lane]
        f, k = start, 0
        while f + t["grow"] <= frames:
            ok = pattern[k % len(pattern)]
            if ok and passes >= free:
                ok = False
            passes += ok
            out.append((lane, {"t": f, "ok": ok}))
            f += clear_after(t, ok) + rng.randint(0, 4)
            k += 1
    return out


# ---------- shots ----------
def build_mechanism(spec, pal, frames):
    shot = spec["shots"]["mechanism"]
    ends, scans, sl = lanes_and_platform(pal, [0.0], frames)
    slot = STORED_ROWS * 2
    for n, r in enumerate(shot["requests"]):
        request(pal, n, r, 0.0, ends[0], sl[slot] if r["ok"] else None, scans[0], TIMING["mechanism"])
        slot += r["ok"]
    for s in scans:
        s.bake()
    K.camera(MECH_CAMERA, frames)


def build_payoff(spec, pal, frames):
    shot = spec["shots"]["payoff"]
    mech = spec["shots"]["mechanism"]
    rng = random.Random(spec.get("seed", 7) + 1)
    offsets = K.lane_offsets(shot["lanes"], LANE_SPACING)
    ends, scans, sl = lanes_and_platform(pal, offsets, frames)
    landed = STORED_ROWS * 2 + sum(1 for r in mech["requests"] if r["ok"])
    home = K.gradient_material("ReqHome", pal["accentDeep"], pal["accent"], roughness=0.35, strength=GLOW["verdict"])
    for k in range(STORED_ROWS * 2, landed):  # the mechanism's passes, already home
        K.box(f"Home{k}", BAR_DIMS, sl[k], home, bevel=0.03)
    if "requests" in shot:
        stream = [(i % len(offsets), r) for i, r in enumerate(shot["requests"])]
    else:
        stream = default_payoff_requests(frames, len(offsets), len(sl) - landed, rng)
    # passes fill slots in landing order; every pass takes the same time, so that is t order
    order = sorted((r["t"], i) for i, (_, r) in enumerate(stream) if r["ok"])
    slot_of = {i: sl[landed + k] for k, (_, i) in enumerate(order)}
    for n, (lane, r) in enumerate(stream):
        request(pal, n, r, offsets[lane], ends[lane], slot_of.get(n), scans[lane], TIMING["payoff"])
    for s in scans:
        s.bake()
    K.camera(PAYOFF_CAMERA, frames)


def main():
    global TIMING
    spec_path, blend_path, opt = K.parse_args(sys.argv)
    with open(spec_path) as fh:
        spec = json.load(fh)
    TIMING = GT.with_hold(GT.load_defaults(), spec)
    shot = opt["shot"]
    if shot not in ("mechanism", "payoff"):
        raise SystemExit(f"boundary-check has no shot named {shot!r}")
    frames = spec["shots"][shot]["frames"]
    pal = palette(spec["palette"])
    scene = K.clear_scene()
    K.render_settings(
        scene,
        frames=frames,
        render_frames=int(opt["frames"]) if "frames" in opt else None,
        samples=int(opt.get("samples", 64)),
        canvas_hex=spec["palette"]["canvas"],
        frames_dir=os.path.abspath(opt["frames-dir"]),
    )
    K.floor(K.floor_material(spec, pal))
    K.three_point_rig()
    (build_mechanism if shot == "mechanism" else build_payoff)(spec, pal, frames)
    os.makedirs(os.path.dirname(os.path.abspath(blend_path)), exist_ok=True)
    bpy.ops.wm.save_as_mainfile(filepath=os.path.abspath(blend_path))
    print(f"KIT build {shot}: {blend_path} ({scene.frame_end} of {frames} frames)")


main()
