# skills/video-direction/kit/past-scenes/boundary-check/timing.py
# Pure (no bpy): the per-spec request timing. timing.json holds the defaults; a shot's optional
# `hold_frames` sets how long a stop sits in the gate. A pass and a stop must take the same
# frames, so the pass's slide to the platform absorbs the change: slide = hold + sink - 2*hop.
# checks.mjs applyHold() is the same rule for validation; keep the two in step.
import json
import os

MIN_SLIDE = 8  # frames; a faster slide reads as a jump, not travel (MIN_SLIDE in checks.mjs)


def load_defaults():
    with open(os.path.join(os.path.dirname(os.path.abspath(__file__)), "timing.json")) as fh:
        return {k: v for k, v in json.load(fh).items() if not k.startswith("$")}


def with_hold(raw, spec):
    out = {}
    for name, t in raw.items():
        t = dict(t)
        hold = spec.get("shots", {}).get(name, {}).get("hold_frames")
        if hold is not None:
            t["hold"] = int(hold)
            t["slide"] = t["hold"] + t["sink"] - 2 * t["hop"]
        assert t["slide"] + 2 * t["hop"] == t["hold"] + t["sink"], f"{name}: a pass and a stop must take the same time"
        out[name] = t
    return out
