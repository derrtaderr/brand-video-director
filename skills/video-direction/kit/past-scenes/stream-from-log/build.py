# skills/video-direction/kit/past-scenes/stream-from-log/build.py
# A past scene (an earlier piece's idea, kept as a code example; run.mjs refuses it for a new piece).
# Builds one shot of the stream-from-log scene headlessly and saves it as a .blend.
#   blender -b --factory-startup --python-expr "import sys; sys.path.insert(0, '<kit>')" -P build.py -- <spec.json> <out.blend>
#           --shot mechanism|payoff --frames-dir <dir> [--frames N] [--samples N]
#
# Ported from the hand-built reference scenes (beat3v2.blend = mechanism, beat7v2.blend =
# payoff). Geometry and timing constants below are the values recovered from those files;
# every colour and every story beat (commits, scan, log start, lanes) comes from the spec.
#
# mechanism: a 3x3x4 production stack, a transaction-log ribbon, a lilac platform holding
#   stored rows. A coral scan ring sweeps down the stack while ~55% of blocks flash coral;
#   at logStart the log lights and its stripes move; at each commit a stack block flashes,
#   a copy appears on the log, slides, hops and lands on a platform slot as a row.
# payoff: no scan. N stacks (lanes), each with its own (angled) log into the same platform;
#   copies stream round-robin and stack into a second layer while the camera pulls back.
import sys
import os
import json
import random

sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", ".."))  # the kit; run.mjs also puts it on the path
import bpy  # noqa: E402
import common as K  # noqa: E402

# ---------- recovered constants (reference build) ----------
STACK_X = -2.25
BLOCK, PITCH = 0.42, 0.48          # size 0.42, gap 0.06
GRID = (3, 3, 4)                   # x, y, layers
PLAT_LOC, PLAT_DIMS = (2.3, 0.0, 0.11), (2.0, 1.7, 0.22)
BAR_DIMS = (0.82, 0.2, 0.12)
SLOT_X = (1.85, 2.75)
SLOT_ROWS = [0.67 - 0.27 * r for r in range(6)]
SLOT_Z0, SLOT_DZ, LAYERS = 0.28, 0.14, 2
STORED_ROWS = 3
COPY = 0.36
COPY_Z = 0.012 + COPY / 2
LOG_MESH_LEN, LOG_W, LOG_Z = 4.25, 0.5, 0.012
EDGE_OFF, EDGE_Z = 0.255, 0.02
LOG_START_X, LOG_END_X = -1.5, 1.25
LANE_SPACING = 2.6
LANE_END_PULL = 0.42 / 2.6         # side logs end this fraction of their lane offset from centre
LOG_RATE = 0.016                   # stripe travel per frame (mapping units)
SCAN_SHARE = 0.55
RING_TOP, RING_BOTTOM = 2.1, 0.05

TRAVEL = {  # frames after the commit: delay, grow, slide, hop; plus log offsets and hop height
    "mechanism": dict(delay=4, grow=6, slide=26, hop=8, in0=0.22, in1=0.20, hop_z=0.80),
    "payoff": dict(delay=3, grow=6, slide=24, hop=7, in0=0.25, in1=0.15, hop_z=0.85),
}
FLASH = {  # rise, peak, fall
    "scan": (3, 1.1, 8),
    "commit": {"mechanism": (3, 2.2, 18), "payoff": (3, 2.0, 14)},
    "pulse": {"mechanism": (8, 0.25, 16), "payoff": (8, 0.22, 14)},
}
MECH_CAMERA = [  # (fraction of the shot, camera, target); wide, ending nearer the stack
    (0.0, (-0.5, -7.4, 2.7), (-0.2, 0.0, 0.6)),
    (129 / 281, (-0.1, -7.1, 2.55), (0.0, 0.0, 0.6)),
    (221 / 281, (0.2, -7.0, 2.5), (0.1, 0.0, 0.6)),
    (1.0, (-0.7, -6.2, 2.2), (-0.8, 0.0, 0.75)),
]
PAYOFF_CAMERA = [  # close on the rows, pulling back to all lanes
    (0.0, (1.4, -3.4, 1.7), (2.2, 0.0, 0.35)),
    (1.0, (-0.6, -10.8, 6.2), (0.2, 0.0, 0.2)),
]


def palette(p):
    L = K.hex_to_linear
    out = {k: L(p[k]) for k in ("canvas", "source", "log", "accent", "destination", "coral")}
    out["accentDeep"] = L(p["accentDeep"]) if "accentDeep" in p else K.scale_rgb(out["accent"], 0.27)
    out["commit"] = L(p["commit"]) if "commit" in p else out["accent"]
    out["stored"] = L(p["stored"]) if "stored" in p else K.scale_rgb(out["destination"], 0.6)
    out["destinationDeep"] = L(p["destinationDeep"]) if "destinationDeep" in p else K.scale_rgb(out["destination"], 0.19)
    out["floor"] = L(p["floor"]) if "floor" in p else K.scale_rgb(out["canvas"], 1.25)
    out["pulse"] = L(p["pulse"]) if "pulse" in p else L("#6a6a6a")
    out["logDark"] = K.scale_rgb(out["log"], 0.378)
    return out


def slots():
    return [(x, y, SLOT_Z0 + SLOT_DZ * layer) for layer in range(LAYERS) for y in SLOT_ROWS for x in SLOT_X]


# ---------- builders ----------
class Stack:
    """A 3x3x4 stack of rounded blocks, each with its own material so it can flash alone."""

    def __init__(self, pal, y0, tag):
        self.blocks = {}
        self.events = {}
        for i in range(GRID[0]):
            for j in range(GRID[1]):
                for layer in range(GRID[2]):
                    name = f"P{tag}{i}{j}{layer}"
                    mat = K.flat_material(name, pal["source"], roughness=0.5, emission=pal["coral"], strength=0.0)
                    loc = (STACK_X + (i - 1) * PITCH, y0 + (j - 1) * PITCH, BLOCK / 2 + layer * PITCH)
                    ob = K.block(f"row{tag}_{i}{j}{layer}", BLOCK, loc, mat, bevel=0.05)
                    self.blocks[(i, j, layer)] = (ob, mat)
                    self.events[(i, j, layer)] = []

    def flash(self, cell, start, color, rise, peak, fall):
        self.events[cell].append((start, color, rise, peak, fall))

    def busy(self, cell, start, end):
        return any(not (end < s or start > s + r + f) for s, _, r, _, f in self.events[cell])

    def bake(self):
        for cell, evs in self.events.items():
            _, mat = self.blocks[cell]
            prev = None
            for start, color, rise, peak, fall in sorted(evs, key=lambda e: e[0]):
                if prev is not None and start - 1 > prev[0]:
                    K.key_input(mat, "Emission Color", start - 1, prev[1])
                K.key_input(mat, "Emission Color", start, color)
                K.key_input(mat, "Emission Strength", start, 0.0)
                K.key_input(mat, "Emission Strength", start + rise, peak, kind="flash")
                K.key_input(mat, "Emission Strength", start + rise + fall, 0.0)
                prev = (start, color)


def build_log(pal, mats, y_lane, tag):
    """One log ribbon from the stack face to the platform edge. Returns (start, unit, end)."""
    s = (LOG_START_X, y_lane)
    e = (LOG_END_X + (0.05 if y_lane else 0.0), y_lane * LANE_END_PULL)
    u, _ = K.ribbon(f"Log{tag}", s, e, mats["log"], mats["edge"], mesh_len=LOG_MESH_LEN, width=LOG_W, z=LOG_Z, edge_off=EDGE_OFF, edge_z=EDGE_Z, edge_name=f"LogEdge{tag}")
    return s, u, e


def log_materials(pal):
    m, mp = K.striped_material("LogM", pal["logDark"], pal["log"], scale=1.4, light_pos=0.78, roughness=0.6, strength=0.5)
    edge = K.flat_material("LogEdge", pal["accent"], roughness=0.4, emission=pal["accent"], strength=0.9)
    return {"log": m, "edge": edge, "mapping": mp}


def platform(pal):
    plat = K.gradient_material("Plat", pal["destinationDeep"], pal["destination"], roughness=0.38, emit_gradient=False)
    K.box("Platform", PLAT_DIMS, PLAT_LOC, plat, bevel=0.06)
    return K.flat_material("Stored", pal["stored"], roughness=0.45)


def bar(name, slot, mat):
    return K.box(name, BAR_DIMS, slot, mat, bevel=0.03)


def copy_material(pal):
    return K.gradient_material("Copy", pal["accentDeep"], pal["accent"], roughness=0.35, strength=0.2)


BAR_SCALE = tuple(d / COPY for d in BAR_DIMS)


def stream_copy(name, mat, commit, start, unit, end, slot, t):
    """Appear on the log, slide along it, hop and land on the slot stretched into a row."""
    p0 = (start[0] + unit[0] * t["in0"], start[1] + unit[1] * t["in0"], COPY_Z)
    p1 = (end[0] - unit[0] * t["in1"], end[1] - unit[1] * t["in1"], COPY_Z)
    mid = ((p1[0] + slot[0]) / 2, (p1[1] + slot[1]) / 2, t["hop_z"])
    ob = K.box(name, (COPY, COPY, COPY), p0, mat, bevel=0.035)
    f0 = commit + t["delay"]
    f1 = f0 + t["grow"]
    f2 = f1 + t["slide"]
    f3 = f2 + t["hop"]
    f4 = f3 + t["hop"]
    tiny, one = (0.001,) * 3, (1.0,) * 3
    for f, loc, scl in ((f0, p0, tiny), (f1, p0, one), (f2, p1, one), (f3, mid, one), (f4, slot, BAR_SCALE)):
        K.key(ob, "location", f, loc)
        K.key(ob, "scale", f, scl)
    return ob


def scan_ring(pal, stack, frames, scan_until, rng):
    """Four thin coral bars sweep down the stack; ~55% of blocks flash as the ring passes."""
    if scan_until < 9:  # validateSpec rejects this; kept as a guard for direct build.py runs
        raise SystemExit(f"scanUntil {scan_until} is too short for the ring to sweep (minimum 9)")
    ring_mat = K.flat_material("Ring", pal["coral"], roughness=0.4, emission=pal["coral"], strength=2.2, kind="flash")
    ring = K.empty("Ring", (STACK_X, 0.0, RING_TOP))
    for name, dims, loc in (
        ("rb_s", (1.62, 0.03, 0.03), (0.0, -0.78, 0.0)),
        ("rb_n", (1.62, 0.03, 0.03), (0.0, 0.78, 0.0)),
        ("rb_w", (0.03, 1.56, 0.03), (-0.8, 0.0, 0.0)),
        ("rb_e", (0.03, 1.56, 0.03), (0.8, 0.0, 0.0)),
    ):
        K.box(name, dims, loc, ring_mat, smooth=False, parent=ring)
    grow, bottom, gone = 3, scan_until - 6, scan_until - 3
    tiny, one = (0.001,) * 3, (1.0,) * 3
    for f, z, s in ((1, RING_TOP, tiny), (grow, RING_TOP, one), (bottom, RING_BOTTOM, one), (gone, RING_BOTTOM, tiny)):
        K.key(ring, "location", f, (STACK_X, 0.0, z))
        K.key(ring, "scale", f, s)
    rise, peak, fall = FLASH["scan"]
    for cell in stack.blocks:
        if rng.random() >= SCAN_SHARE:
            continue
        z = BLOCK / 2 + cell[2] * PITCH
        f = round(grow + (RING_TOP - z) / (RING_TOP - RING_BOTTOM) * (bottom - grow))
        stack.flash(cell, f, pal["coral"], rise, peak, fall)


def pulses(pal, stack, starts, period, frames, shot, rng, count):
    rise, peak, fall = FLASH["pulse"][shot]
    cells = [c for c in stack.blocks if not stack.events[c]]
    rng.shuffle(cells)
    for cell, start in zip(cells[:count], starts):
        f = start
        while f < frames:
            if not stack.busy(cell, f, f + rise + fall):
                stack.flash(cell, f, pal["pulse"], rise, peak, fall)
            f += period


def default_payoff_commits(frames, lanes, free):
    out, g = [], 0
    while True:
        for j in range(lanes):
            f = 1 + g * (lanes * 10 + 4) + j * 10
            if f > frames - 30 or len(out) >= free:
                return out
            out.append(f)
        g += 1


# ---------- shots ----------
def build_mechanism(spec, pal, frames):
    shot = spec["shots"]["mechanism"]
    rng = random.Random(spec.get("seed", 7))
    log_start = shot["logStart"]
    stack = Stack(pal, 0.0, "")
    mats = log_materials(pal)
    s, u, e = build_log(pal, mats, 0.0, "")
    mp = mats["mapping"]
    K.key_node_input(mp, "Location", 1, (0.0, 0.0, 0.0))
    K.key_node_input(mp, "Location", log_start, (0.0, 0.0, 0.0))
    K.key_node_input(mp, "Location", log_start + 16, (-0.08, 0.0, 0.0))
    K.key_node_input(mp, "Location", frames, (-0.08 - LOG_RATE * (frames - log_start - 16), 0.0, 0.0))
    for f, v in ((1, 0.0), (log_start, 0.0), (log_start + 16, 0.5), (frames, 0.5)):
        K.key_input(mats["log"], "Emission Strength", f, v)
    for f, v in ((1, 0.0), (log_start, 0.0), (log_start + 18, 0.9), (frames, 0.9)):
        K.key_input(mats["edge"], "Emission Strength", f, v)

    stored = platform(pal)
    sl = slots()
    for k in range(STORED_ROWS * 2):
        bar(f"bar{k}", sl[k], stored)

    scan_ring(pal, stack, frames, shot["scanUntil"], rng)

    cmat = copy_material(pal)
    rise, peak, fall = FLASH["commit"]["mechanism"]
    cells = [c for c in stack.blocks if c[1] == 0]  # commits flash on the camera-facing side
    rng.shuffle(cells)
    for n, c in enumerate(shot["commits"]):
        cell = cells[n % len(cells)]
        stack.flash(cell, c, pal["commit"], rise, peak, fall)
        stream_copy(f"Copy{n}", cmat, c, s, u, e, sl[STORED_ROWS * 2 + n], TRAVEL["mechanism"])

    pulses(pal, stack, [log_start + 12 + 11 * i for i in range(4)], 188, frames, "mechanism", rng, 4)
    stack.bake()
    K.camera(MECH_CAMERA, frames)


def build_payoff(spec, pal, frames):
    shot = spec["shots"]["payoff"]
    mech = spec["shots"]["mechanism"]
    rng = random.Random(spec.get("seed", 7) + 1)
    lanes = K.lane_offsets(shot["lanes"], LANE_SPACING)
    mats = log_materials(pal)
    stacks, logs = [], []
    for k, y in enumerate(lanes):
        tag = "" if k == 0 else f"_{y:+.1f}"
        stacks.append(Stack(pal, y, tag))
        logs.append(build_log(pal, mats, y, tag))
    K.key_node_input(mats["mapping"], "Location", 1, (0.0, 0.0, 0.0))
    K.key_node_input(mats["mapping"], "Location", frames, (-LOG_RATE * (frames - 1), 0.0, 0.0))

    stored = platform(pal)
    cmat = copy_material(pal)
    sl = slots()
    for k in range(STORED_ROWS * 2):
        bar(f"bar{k}", sl[k], stored)
    landed = STORED_ROWS * 2 + len(mech["commits"])
    for k in range(STORED_ROWS * 2, landed):  # the mechanism's copies, already home
        bar(f"Copy{k}", sl[k], cmat)

    commits = shot.get("commits") or default_payoff_commits(frames, len(lanes), len(sl) - landed)
    rise, peak, fall = FLASH["commit"]["payoff"]
    # the log-facing front column: the one face of each stack the pull-back keeps in frame
    order = [[c for c in st.blocks if c[0] == GRID[0] - 1 and c[1] == 0] for st in stacks]
    for cells in order:
        rng.shuffle(cells)
    for n, c in enumerate(commits):
        lane = n % len(lanes)
        cell = order[lane][(n // len(lanes)) % len(order[lane])]
        stacks[lane].flash(cell, c, pal["commit"], rise, peak, fall)
        s, u, e = logs[lane]
        stream_copy(f"Stream{n + 1}", cmat, c, s, u, e, sl[landed + n], TRAVEL["payoff"])

    for st in stacks:
        pulses(pal, st, [10 + 13 * i for i in range(5)], 48, frames, "payoff", rng, 5)
        st.bake()
    K.camera(PAYOFF_CAMERA, frames)


def main():
    spec_path, blend_path, opt = K.parse_args(sys.argv)
    with open(spec_path) as fh:
        spec = json.load(fh)
    shot = opt["shot"]
    if shot not in ("mechanism", "payoff"):
        raise SystemExit(f"stream-from-log has no shot named {shot!r}")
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
