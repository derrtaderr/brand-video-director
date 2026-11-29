# skills/video-direction/kit/fixtures/test-scene/build.py
# A test fixture, not a starting image: the smallest scene the runner can build, so the kit's
# tests prove a scene folder outside the kit imports the craft helpers and renders. One shot,
# one rounded box on the floor, the three-point rig and an eased camera.
import sys
import os
import json

import bpy  # noqa: E402
import common as K  # noqa: E402  (on the path because run.mjs puts the kit there)


def main():
    spec_path, blend_path, opt = K.parse_args(sys.argv)
    with open(spec_path) as fh:
        spec = json.load(fh)
    shot = opt["shot"]
    frames = spec["shots"][shot]["frames"]
    pal = spec["palette"]
    scene = K.clear_scene()
    K.render_settings(
        scene,
        frames=frames,
        render_frames=int(opt["frames"]) if "frames" in opt else None,
        samples=int(opt.get("samples", 64)),
        canvas_hex=pal["canvas"],
        frames_dir=os.path.abspath(opt["frames-dir"]),
    )
    K.floor(K.floor_material(spec, {"floor": K.hex_to_linear(pal.get("floor", pal["canvas"]))}))
    K.three_point_rig()
    K.box("Subject", (1.0, 1.0, 1.0), (0.0, 0.0, 0.5), K.flat_material("SubjectM", K.hex_to_linear(pal["subject"])), bevel=0.08)
    K.camera([(0.0, (4.0, -5.0, 3.0), (0.0, 0.0, 0.5)), (1.0, (3.2, -4.2, 2.6), (0.0, 0.0, 0.5))], frames)
    os.makedirs(os.path.dirname(os.path.abspath(blend_path)), exist_ok=True)
    bpy.ops.wm.save_as_mainfile(filepath=os.path.abspath(blend_path))
    print(f"KIT build {shot}: {blend_path} ({scene.frame_end} of {frames} frames)")


main()
