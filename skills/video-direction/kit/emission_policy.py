# skills/video-direction/kit/emission_policy.py
# How bright an emissive surface may get. Pure Python (no bpy) so it is unit-testable.
#
# steady: anything continuously on screen (log edges, the log, copies' glow, trails, any
#   surface that holds its emission). Capped at 1.0: higher clips to white under the
#   Standard view transform (the reference trails came out white at 3.0).
# flash: a momentary peak that rises and falls within a few frames (commit flashes, the
#   scan ring sweep). May peak at 2.2, as in the approved reference originals; that brightness
#   is how the viewer sees a change commit.
STEADY_MAX = 1.0
FLASH_MAX = 2.2
LIMITS = {"steady": STEADY_MAX, "flash": FLASH_MAX}


def limit(strength, kind="steady"):
    if kind not in LIMITS:
        raise ValueError(f"unknown emission kind {kind!r} (use one of {sorted(LIMITS)})")
    return min(float(strength), LIMITS[kind])
