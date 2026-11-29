# The 3D kit: a craft library and per-piece scenes

Read by SKILL.md stage 5 before any 3D beat is built, and by whoever writes a piece's scene.

**Reuse craft, never the image.** The kit holds the craft that is the same in every good 3D
beat: render settings, materials, lighting, camera easing, timing helpers and the gates. It holds
no scene a new piece may pick. The objects on screen and what they stand for are designed fresh
for each company, from its own product and story (SKILL.md stage 1b, `concept.md`), and written
as that piece's own scene folder.

```
kit/
  common.py            craft helpers (below), imported by every scene's build.py
  emission_policy.py   the emission caps (steady 1.0, flash 2.2)
  run.mjs              the headless runner
  runner-core.mjs      the runner's pure parts: scene checks, spec validation, commands
  past-scenes/         finished scenes from earlier pieces: history and code examples, refused by the runner
  fixtures/test-scene/ the smallest scene, for the kit's own tests (one box, not a starting image)
<piece>/3d/scene/      this piece's scene, written fresh: build.py + spec.schema.json (+ checks.mjs)
```

## Running a scene

```bash
node skills/video-direction/kit/run.mjs <scene-dir> <spec.json> --out <dir> \
  [--frames N] [--samples N] [--shot name] [--blender /path/to/Blender] [--piece <dir>]
```

`<scene-dir>` is normally `<piece>/3d/scene/`. It holds:

- `build.py`: builds one shot as a `.blend` (command line below). `import common as K` works from
  any folder, because the runner puts the kit on Blender's Python path.
- `spec.schema.json`: what a spec may say, in the JSON-schema subset `runner-core.mjs` checks
  (type, required, properties, additionalProperties false, additionalType, items, minimum,
  maximum, minItems, maxItems, pattern + patternName, `$ref` "#name" into `definitions`).
- `checks.mjs` (optional): `export function crossCheck(spec)` returning a list of error strings,
  for the rules a schema cannot say (timing that must fit inside a shot, counts that must fit a
  layout). It runs only on a spec that passed the schema and the runner contract.

The runner refuses any folder under `kit/past-scenes/`, and any folder whose `build.py` is a copy
of a past scene's, with a message saying it is an earlier piece's idea and this piece's scene
must be designed for this piece.

For each shot in `spec.shots` it runs, in order:

1. `blender -b --factory-startup --python-exit-code 1 --python-expr "<kit on sys.path>" -P <scene-dir>/build.py -- <spec> <dir>/<shot>.blend --shot <shot> --frames-dir <dir>/<shot>-frames [--frames N] [--samples N]`
2. `blender -b --factory-startup <dir>/<shot>.blend -a` (frames to `<dir>/<shot>-frames/f_####.png`)
3. ffmpeg encode to `<dir>/<shot>.mp4` (libx264, crf 16, yuv420p, 30 fps; `top_fade` applied here)
4. stills at the spec's `checkpoints[<shot>]` frames to `<dir>/<shot>-stills/<shot>-f####.png`

It prints `KIT <scene-dir>: PASS` or `KIT <scene-dir>: FAIL` with the reason (`not measured`,
exit 2, when Blender is missing). An invalid spec fails before Blender starts. A full render
writes `<piece>/receipts/kit.json`; a partial one (`--frames`, `--samples`, `--shot`) is a test
and writes none. Read every still after a render, then run `scripts/stills-check.mjs` on each
stills folder and `scripts/scene-similarity.mjs` on them against every earlier piece's 3D stills.

`--frames N` renders only frames 1..N with the timing unchanged (checkpoints past N are dropped
and the last frame is added), and `--samples N` overrides the 64 EEVEE samples. Both are for fast
tests.

## The runner contract (every scene)

- `shots`: an object, one key per shot, each with an integer `frames` of at least 1.
- `checkpoints` (optional): `{<shot>: [frame, ...]}`, naming real shots, frames inside them.
- `palette.canvas` (optional, but `top_fade` needs it): the canvas colour as `#rrggbb`.
- `floor_falloff` and `top_fade` (optional numbers 0 to 1), if the scene's schema allows them:
  `floor_falloff` 0 is a flat floor at exactly its colour, 1 the lit floor; `top_fade` is the
  fraction of the frame height, from the top, faded into the canvas at encode. Together they make
  the 3D world sit on the same flat canvas as the 2D scenes around it.
- An unknown key is an error if the schema says `additionalProperties: false` (do say it), so a
  typo is never silently dropped.

## Craft helpers (`common.py`)

| Helper | What it gives |
|---|---|
| `parse_args(argv)` | the build.py command line: spec path, blend path, `--shot`, `--frames-dir`, `--frames`, `--samples` |
| `clear_scene()` | an empty factory scene, without operators |
| `render_settings(scene, ...)` | EEVEE read from the enum, 1920x1080, 30 fps, samples, raytracing, Standard view transform, world colour = canvas, PNG frames to the frames dir |
| `hex_to_linear`, `srgb_to_linear`, `scale_rgb` | sRGB hex to the linear values node inputs need |
| `flat_material(...)` | a principled material, roughness 0.5 by default, emission capped by kind |
| `gradient_material(...)` | the "less plastic" top-down gradient (Generated Z through a ramp) for objects that move |
| `striped_material(...)` | moving wave bands through a two-stop ramp; key its mapping to move them |
| `box(...)`, `block(...)` | bmesh boxes with an optional bevel (rounded edges), smooth shading, scale and rotation |
| `ribbon(...)` | a flat band from one point to another with a thin edge either side, stripe density kept per mesh length |
| `floor(mat)`, `floor_material(spec, pal)` | the ground plane, lit or flat by `floor_falloff` |
| `area_light(...)`, `three_point_rig()` | area lights and the key/rim/fill rig |
| `empty(...)`, `camera_rig(keys)`, `camera(keys, frames)` | a camera tracking a keyed target; `camera` takes keys as fractions of the shot |
| `lane_offsets(n, spacing)` | 0, -s, +s, -2s ... for laying n things out from the centre |
| `key`, `key_input`, `key_node_input` | keyframes on objects, BSDF inputs (emission limited by kind) and node inputs |
| `cap(strength, kind)` | the emission policy (`emission_policy.py`): steady surfaces at most 1.0, momentary flashes at most 2.2 |

The helpers are craft. A band, a box or a camera move carries no meaning until a scene gives it
one, and that meaning comes from this piece's concept. Reusing `box` is fine; reusing an earlier
piece's boxes-on-a-track is not.

## Rules every scene keeps

- Meshes via `bpy.data` + `bmesh` only, never `bpy.ops` (context breaks after read_homefile;
  `transform_apply` bakes location in 5.3). Saving the file is the one operator call.
- Shader nodes looked up by type, never by name. Engine read from the enum and set in try/except.
- Emission follows `emission_policy.py`. Steady surfaces are capped at 1.0, because anything higher
  clips to white under Standard. Momentary flashes may peak at 2.2, because that peak is how the
  viewer sees a change happen.
- No text in the 3D. Labels stay in the 2D layer so they stay crisp.
- Write the timing the scene moves by in one place that both `build.py` and `checks.mjs` read
  (a JSON file next to them), so motion and validation cannot drift.

## Writing a piece's scene

1. Start from the picked concept in `<piece>/concept.md` (objects, shapes, composition, camera),
   after `scripts/concept-check.mjs` has passed it.
2. Write `<piece>/3d/scene/build.py` and `spec.schema.json` for those objects, using the helpers
   above. Add `checks.mjs` when a rule needs more than the schema.
3. Render a fast test (`--frames 30 --samples 8`), read the stills, then render in full.
4. Run `scripts/scene-similarity.mjs` on the stills against every earlier piece's 3D stills. A
   FAIL blocks the render: the scene is too close to an earlier piece's image.

## Scene similarity

`scripts/scene-similarity.mjs` is the check that a scene is new. It compares every still of
this piece with every 3D still of every earlier piece. Each still is made grayscale (the
earlier ones also inverted) and embedded with Apple Vision's image feature print; the score is
1 minus the distance between two prints, so 1 is identical and unrelated images sit near 0. A
learned embedding is used because edge and gradient maps could match the same framing but
could not tell the same objects from another camera apart from a different scene built with
the same lights, floor and camera height.

Calibration, on real renders (default threshold 0.21):

| Pair | Scores |
|---|---|
| an earlier piece's scene reused with new labels, another palette (light vs dark) and another camera | 0.25 to 0.54 (every pair) |
| one scene rendered in a light and a dark palette | 0.51 to 0.66 |
| a scene built with the same craft around different objects | at most 0.16 |
| 2D product UI frames, unrelated films | at most 0.13 |

`past-scenes/` shows how the helpers were used before (one scene with timing in a JSON file read
by both `build.py` and `checks.mjs`; a camera kept three-quarter so a near object does not hide
the subject). Read them for craft. Do not copy their objects, layout or metaphor.

## Decals (images on 3D surfaces)

Icons, avatars and logos placed on 3D objects load through `common.load_decal(path)`, which refuses
an image under 512px on its short side. A camera move puts a decal at several times its first size,
and a screenshot crop blurs (found on a live piece: 84px connector icons and a 198px avatar, soft at
every close-up). Take the site's own SVGs (the scrape collects `brands/`, `integrations/`,
`connectors/` and `icons/` paths; inline SVG avatars are in the page HTML) and rasterize them at
1024px with transparency, then sample them with cubic interpolation.

