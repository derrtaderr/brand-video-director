# skills/video-direction/kit/common.py
# Shared Blender craft for every piece's scene: palette conversion, materials (the
# "less plastic" pass), rounded blocks, the area key/rim/fill rig, a tracked camera, render
# settings, and keyframe helpers.
#
# Rules learned building the reference scenes by hand, kept here so no type relearns them:
# - Meshes are built with bpy.data + bmesh only. Never bpy.ops: context breaks after
#   read_homefile, and transform_apply also bakes location in 5.3.
# - Shader nodes are looked up by type, never by name (names are localized).
# - Colours arrive as sRGB hex and are converted to linear before touching a node input.
# - Emission strength on steady surfaces is capped at 1.0 (higher clips to white under the
#   Standard view transform); momentary flashes may peak at 2.2. See emission_policy.py.
import os
import sys
from math import atan2, cos, sin, hypot

import bpy
import bmesh

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import emission_policy  # noqa: E402

MAX_EMISSION = emission_policy.STEADY_MAX
FPS = 30


# ---------- colour ----------
def srgb_to_linear(c):
    return c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4


def hex_to_linear(h, alpha=1.0):
    h = h.lstrip("#")
    return tuple(srgb_to_linear(int(h[i:i + 2], 16) / 255.0) for i in (0, 2, 4)) + (alpha,)


def scale_rgb(rgba, k):
    return (rgba[0] * k, rgba[1] * k, rgba[2] * k, rgba[3])


def cap(strength, kind="steady"):
    return emission_policy.limit(strength, kind)


# ---------- build.py command line ----------
def parse_args(argv):
    """build.py -- <spec.json> <out.blend> --shot <name> --frames-dir <dir> [--frames N] [--samples N]"""
    rest = argv[argv.index("--") + 1:] if "--" in argv else []
    pos, opt = [], {}
    i = 0
    while i < len(rest):
        if rest[i].startswith("--"):
            opt[rest[i][2:]] = rest[i + 1]
            i += 2
        else:
            pos.append(rest[i])
            i += 1
    if len(pos) < 2 or "shot" not in opt or "frames-dir" not in opt:
        raise SystemExit("usage: build.py -- <spec.json> <out.blend> --shot <name> --frames-dir <dir> [--frames N] [--samples N]")
    return pos[0], pos[1], opt


def lane_offsets(n, spacing):
    """0, -s, +s, -2s, +2s ... (centre first, then alternating sides)."""
    out, k = [0.0], 1
    while len(out) < n:
        out.append(-k * spacing)
        if len(out) < n:
            out.append(k * spacing)
        k += 1
    return out


# ---------- scene ----------
def clear_scene():
    """Empty the factory scene without operators."""
    for coll in (bpy.data.objects, bpy.data.meshes, bpy.data.materials, bpy.data.lights, bpy.data.cameras):
        for idb in list(coll):
            coll.remove(idb)
    return bpy.context.scene


def set_engine_eevee(scene):
    ids = [i.identifier for i in bpy.types.RenderSettings.bl_rna.properties["engine"].enum_items]
    want = "BLENDER_EEVEE" if "BLENDER_EEVEE" in ids else next((i for i in ids if "EEVEE" in i), ids[0])
    try:
        scene.render.engine = want
    except TypeError as e:  # the message lists the valid engines
        raise RuntimeError(f"could not select EEVEE ({want}): {e}")


def render_settings(scene, *, frames, render_frames, samples, canvas_hex, frames_dir):
    set_engine_eevee(scene)
    r = scene.render
    r.resolution_x, r.resolution_y, r.resolution_percentage = 1920, 1080, 100
    r.fps = FPS
    r.film_transparent = False
    scene.frame_start = 1
    scene.frame_end = min(frames, render_frames) if render_frames else frames
    ev = scene.eevee
    ev.taa_render_samples = samples
    for attr, val in (("use_raytracing", True), ("use_shadows", True)):
        if hasattr(ev, attr):
            setattr(ev, attr, val)
    scene.view_settings.view_transform = "Standard"
    scene.view_settings.look = "None"
    scene.view_settings.exposure = 0.0
    scene.view_settings.gamma = 1.0
    world = scene.world or bpy.data.worlds.new("World")
    scene.world = world
    world.use_nodes = True
    bg = next(n for n in world.node_tree.nodes if n.type == "BACKGROUND")
    bg.inputs["Color"].default_value = hex_to_linear(canvas_hex)
    bg.inputs["Strength"].default_value = 1.0
    r.image_settings.file_format = "PNG"
    r.image_settings.color_mode = "RGB"
    r.filepath = frames_dir.rstrip("/") + "/f_"


# ---------- materials ----------
def _principled(mat):
    mat.use_nodes = True
    return next(n for n in mat.node_tree.nodes if n.type == "BSDF_PRINCIPLED")


def flat_material(name, base, *, roughness=0.5, emission=None, strength=0.0, kind="steady"):
    """A plain principled material. base/emission are linear RGBA."""
    mat = bpy.data.materials.new(name)
    b = _principled(mat)
    b.inputs["Base Color"].default_value = base
    b.inputs["Roughness"].default_value = roughness
    b.inputs["Metallic"].default_value = 0.0
    b.inputs["Emission Color"].default_value = emission or base
    b.inputs["Emission Strength"].default_value = cap(strength, kind)
    return mat


def gradient_material(name, bottom, top, *, roughness=0.45, strength=0.0, emit_gradient=True):
    """The subtle top-down gradient for travelling objects: Generated Z through a ramp."""
    mat = bpy.data.materials.new(name)
    b = _principled(mat)
    nt = mat.node_tree
    tc = nt.nodes.new("ShaderNodeTexCoord")
    sep = nt.nodes.new("ShaderNodeSeparateXYZ")
    ramp = nt.nodes.new("ShaderNodeValToRGB")
    ramp.color_ramp.elements[0].color = bottom
    ramp.color_ramp.elements[1].color = top
    nt.links.new(tc.outputs["Generated"], sep.inputs[0])
    nt.links.new(sep.outputs["Z"], ramp.inputs[0])
    nt.links.new(ramp.outputs["Color"], b.inputs["Base Color"])
    if emit_gradient:
        nt.links.new(ramp.outputs["Color"], b.inputs["Emission Color"])
    b.inputs["Roughness"].default_value = roughness
    b.inputs["Metallic"].default_value = 0.0
    b.inputs["Emission Strength"].default_value = cap(strength)
    return mat


def striped_material(name, dark, light, *, scale=1.4, light_pos=0.78, roughness=0.6, strength=0.5):
    """The kit's lane/log ribbon: wave bands along X through a two-stop ramp, emitting its own
    colour (steady). Returns (material, mapping node); key the mapping's Location to move the
    stripes."""
    mat = bpy.data.materials.new(name)
    b = _principled(mat)
    nt = mat.node_tree
    tc = nt.nodes.new("ShaderNodeTexCoord")
    mp = nt.nodes.new("ShaderNodeMapping")
    wave = nt.nodes.new("ShaderNodeTexWave")
    wave.wave_type = "BANDS"
    wave.bands_direction = "X"
    wave.inputs["Scale"].default_value = scale
    ramp = nt.nodes.new("ShaderNodeValToRGB")
    ramp.color_ramp.elements[0].color = dark
    ramp.color_ramp.elements[1].position = light_pos
    ramp.color_ramp.elements[1].color = light
    nt.links.new(tc.outputs["Object"], mp.inputs["Vector"])
    nt.links.new(mp.outputs["Vector"], wave.inputs["Vector"])
    nt.links.new(wave.outputs["Fac"], ramp.inputs[0])
    nt.links.new(ramp.outputs["Color"], b.inputs["Base Color"])
    nt.links.new(ramp.outputs["Color"], b.inputs["Emission Color"])
    b.inputs["Roughness"].default_value = roughness
    b.inputs["Emission Strength"].default_value = cap(strength)
    return mat, mp


def bsdf(mat):
    return next(n for n in mat.node_tree.nodes if n.type == "BSDF_PRINCIPLED")


# ---------- geometry ----------
def box(name, dims, loc, mat, *, bevel=0.0, segments=5, smooth=True, scale=(1.0, 1.0, 1.0), rot_z=0.0, parent=None):
    """A box of the given dimensions, built in bmesh and linked to the scene collection."""
    me = bpy.data.meshes.new(name)
    bm = bmesh.new()
    bmesh.ops.create_cube(bm, size=1.0)
    for v in bm.verts:
        v.co.x *= dims[0]
        v.co.y *= dims[1]
        v.co.z *= dims[2]
    for f in bm.faces:
        f.smooth = smooth
    bm.to_mesh(me)
    bm.free()
    ob = bpy.data.objects.new(name, me)
    bpy.context.scene.collection.objects.link(ob)
    ob.location = loc
    ob.scale = scale
    ob.rotation_euler = (0.0, 0.0, rot_z)
    if parent is not None:
        ob.parent = parent
    if mat is not None:
        me.materials.append(mat)
    if bevel > 0:
        m = ob.modifiers.new("Bevel", "BEVEL")
        m.width = bevel
        m.segments = segments
        m.limit_method = "ANGLE"
    return ob


def block(name, size, loc, mat, bevel=0.05):
    """The kit's rounded cube."""
    return box(name, (size, size, size), loc, mat, bevel=bevel)


def empty(name, loc=(0.0, 0.0, 0.0)):
    ob = bpy.data.objects.new(name, None)
    bpy.context.scene.collection.objects.link(ob)
    ob.location = loc
    return ob


# ---------- light and camera ----------
def area_light(name, loc, rot_deg, energy, size, color=(1.0, 1.0, 1.0)):
    from math import radians
    ld = bpy.data.lights.new(name, "AREA")
    ld.energy = energy
    ld.size = size
    ld.color = color
    ld.use_shadow = True
    # "Contact shadows on": EEVEE Legacy had a per-light toggle; EEVEE Next (4.2+) traces
    # shadows by default and has no such property. Set it where it exists.
    if hasattr(ld, "use_contact_shadow"):
        ld.use_contact_shadow = True
    ob = bpy.data.objects.new(name, ld)
    bpy.context.scene.collection.objects.link(ob)
    ob.location = loc
    ob.rotation_euler = tuple(radians(a) for a in rot_deg)
    return ob


def three_point_rig():
    """Area key/rim/fill as lit on the reference build."""
    return [
        area_light("Key", (-2, -4, 7), (35, 0, -20), 850, 6),
        area_light("Rim", (1, 6, 4), (-60, 0, 180), 450, 8, (0.85, 0.8, 1.0)),
        area_light("Fill", (6, -6, 2), (70, 0, 40), 140, 6),
    ]


def camera_rig(keys, lens=34.0):
    """keys: [(frame, (cam xyz), (target xyz))]. Camera tracks an empty; both are keyed."""
    cd = bpy.data.cameras.new("Cam")
    cd.lens = lens
    cd.sensor_width = 36.0
    cam = bpy.data.objects.new("Cam", cd)
    bpy.context.scene.collection.objects.link(cam)
    target = empty("CamTarget")
    con = cam.constraints.new("TRACK_TO")
    con.target = target
    con.track_axis = "TRACK_NEGATIVE_Z"
    con.up_axis = "UP_Y"
    for f, c, t in keys:
        key(cam, "location", f, c)
        key(target, "location", f, t)
    bpy.context.scene.camera = cam
    return cam, target


def camera(keys, frames, lens=34.0):
    """keys: [(fraction of the shot 0..1, camera xyz, target xyz)], spread over frames 1..frames."""
    return camera_rig([(1 + round(fr * (frames - 1)), c, t) for fr, c, t in keys], lens=lens)


def ribbon(name, start, end, ribbon_mat, edge_mat, *, mesh_len, width, z, edge_off, edge_z, edge_name=None):
    """A flat striped ribbon (a log or a lane) from start to end (xy), with a thin edge either side.
    The mesh keeps mesh_len and is scaled along its length, so the stripe density is the same
    for every ribbon of one mesh_len. Returns (unit direction, length)."""
    dx, dy = end[0] - start[0], end[1] - start[1]
    length = hypot(dx, dy)
    ang = atan2(dy, dx)
    c = ((start[0] + end[0]) / 2, (start[1] + end[1]) / 2)
    sx = length / mesh_len
    box(name, (mesh_len, width, 0.01), (c[0], c[1], z), ribbon_mat, smooth=False, scale=(sx, 1, 1), rot_z=ang)
    for side in (-1, 1):
        n = (-sin(ang) * edge_off * side, cos(ang) * edge_off * side)
        box(f"{edge_name or name + 'Edge'}{side:+d}", (mesh_len, 0.018, 0.012), (c[0] + n[0], c[1] + n[1], edge_z), edge_mat, smooth=False, scale=(sx, 1, 1), rot_z=ang)
    return (dx / length, dy / length), length


def floor(mat):
    return box("Floor", (200.0, 200.0, 0.02), (0.0, 0.0, -0.01), mat, smooth=False)


def floor_material(spec, pal):
    """The floor, from the spec's optional floor_falloff (0..1, validated by runner-core.mjs).
    1 (default) is the lit floor: it shades with the lights, so it darkens with distance.
    0 is flat: no diffuse or specular response and emission at exactly its colour, so every
    pixel of it is that colour and the 3D world matches a flat 2D canvas. Between, a blend.
    A floor that is not fully lit defaults to the canvas colour when palette.floor is absent."""
    f = max(0.0, min(1.0, float(spec.get("floor_falloff", 1.0))))
    colour = pal["floor"]
    if f < 1.0 and "floor" not in spec["palette"]:
        colour = hex_to_linear(spec["palette"]["canvas"])
    mat = flat_material("FloorM", scale_rgb(colour, f), roughness=0.85, emission=colour, strength=1.0 - f)
    b = bsdf(mat)
    for name in ("Specular IOR Level", "Specular"):
        if name in b.inputs:
            b.inputs[name].default_value = b.inputs[name].default_value * f
            break
    return mat


# ---------- decals ----------
def load_decal(path, *, min_px=512):
    """Load an image for a decal on a 3D surface (an icon on a sphere, an avatar on a core).
    Refuses anything under min_px on its short side: a decal is seen large when the camera moves
    in, and a small raster (a screenshot crop, an 84px icon) blurs. Rasterize the site's SVG at
    1024px instead (scrape collects brand/integration SVGs into icons/)."""
    img = bpy.data.images.load(os.path.abspath(path))
    w, h = img.size
    if min(w, h) < min_px:
        raise SystemExit(f"decal {path} is {w}x{h}px, under the {min_px}px floor: use a vector source "
                         f"rasterized at 1024px, never a screenshot crop")
    return img


# ---------- animation ----------
def key(ob, path, frame, value):
    setattr(ob, path, value)
    ob.keyframe_insert(data_path=path, frame=frame)


def key_input(mat, socket_name, frame, value, kind="steady"):
    """Key a principled BSDF input. Emission strength is limited by kind (steady or flash)."""
    sock = bsdf(mat).inputs[socket_name]
    if socket_name == "Emission Strength":
        value = cap(value, kind)
    sock.default_value = value
    sock.keyframe_insert("default_value", frame=frame)


def key_node_input(node, index_or_name, frame, value):
    sock = node.inputs[index_or_name]
    sock.default_value = value
    sock.keyframe_insert("default_value", frame=frame)
