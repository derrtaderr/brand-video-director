# The 3D kit

Read by SKILL.md stage 5 before any 3D beat is built, and by whoever adds a kit type.

Parameterised, headless Blender scenes for the mechanism beats a screen cannot show. A kit
type is a folder holding `build.py` (builds one shot as a `.blend`), `spec.schema.json` (what
a spec may say) and `example.json` (a validated spec with real values). The runner turns a
spec into rendered shots with no hand work in Blender.

```bash
node skills/video-direction/kit/run.mjs <type> <spec.json> --out <dir> \
  [--frames N] [--samples N] [--shot name] [--blender /path/to/Blender]
```

For each shot in `spec.shots` it runs, in order:

1. `blender -b --factory-startup --python-exit-code 1 --python-expr "" -P kit/<type>/build.py -- <spec> <dir>/<shot>.blend --shot <shot> --frames-dir <dir>/<shot>-frames`
2. `blender -b --factory-startup <dir>/<shot>.blend -a` (frames to `<dir>/<shot>-frames/f_####.png`)
3. ffmpeg encode to `<dir>/<shot>.mp4` (libx264, crf 16, yuv420p, 30 fps)
4. stills at the spec's `checkpoints[<shot>]` frames to `<dir>/<shot>-stills/<shot>-f####.png`

It prints `KIT <type>: PASS` or `KIT <type>: FAIL` with the reason. An invalid spec fails before
Blender starts. Read every still after a render; then run `scripts/stills-check.mjs` on each
stills folder.

`--frames N` renders only frames 1..N with the timing unchanged (checkpoints past N are dropped
and the last frame is added), and `--samples N` overrides the 64 EEVEE samples. Both are for fast
tests: `--frames 30 --samples 8` renders both shots of a type in under a minute.

## Types

### stream-from-log

A production stack streams changes through a transaction log onto a destination platform.
Ported from the hand-built reference scenes (`beat3v2.blend`, `beat7v2.blend`).

- **mechanism** (wide): a coral scan ring sweeps down the 3x3x4 stack until `scanUntil` while about
  55% of blocks flash coral; at `logStart` the log lights and its stripes move; at each frame in
  `commits` a stack block flashes, a copy appears on the log, slides, hops and lands on the
  platform as a row; idle blocks pulse calmly. The camera ends nearer the stack.
- **payoff**: no scan. `lanes` stacks (centre, then alternating sides 2.6 apart), each with its
  own angled log into the same platform (at most 3, which is what the payoff camera frames).
  Copies stream round-robin at `commits` (default: a generated rhythm) and stack into a second
  layer while the camera pulls back from the rows.

Timing rules `validateSpec` enforces:
- In the mechanism every copy must land inside the shot (commit + 52 frames). The payoff is an
  ongoing stream that fades into the logo, so a copy only has to appear inside it (commit + 9)
  and may still be in flight at the end.
- Copies on one log need at least 10 frames between their commits (in the payoff, lanes run
  round-robin, so this applies per lane).
- `scanUntil` runs from 9 up to `logStart`.
- An unknown key anywhere in the spec is an error, so a typo is never silently dropped.

Spec: `palette` (required `canvas, source, log, accent, destination, coral`; optional
`accentDeep, commit, stored, destinationDeep, floor, pulse`, derived when absent), `shots`,
`labels` (strings, carried for the 2D layer; the 3D scene renders no text), `checkpoints`,
optional `seed` (which blocks flash). Every colour is sRGB hex; the build converts to linear.

### boundary-check

Requests travel toward a gate, each is inspected, good ones pass to the destination and bad
ones are stopped. For security, identity, API-gateway and fraud companies. Same object language
as stream-from-log: source stacks of rounded blocks, striped lanes, the destination platform
with rows, travelling blocks with a top-down gradient.

- **mechanism** (pushed in on gate and platform, three-quarter view from the source side, the
  source stack cropping off the left edge so the gate and the verdict cubes are the largest
  things in frame): a source stack, one lane into a gate arch (blocks, glowing inner strips, a scan bar under the lintel), the lane
  continuing past the gate with accent edges to the platform. Each request in `requests`
  (`{t, ok}`) grows at the lane start at `t`, slides to the gate, the scan bar sweeps over it
  (flash), then the verdict flashes: `ok: true` turns accent, slides on and lands on the platform
  as a row; `ok: false` turns the blocked colour, holds in the gate, then sinks through the lane.
- **payoff**: `lanes` sources (at most 3, centre then alternating sides 1.44 apart) through the
  one gate, an opening and scan bar per lane, passes converging on the same platform; the
  mechanism's passes are already home. `requests` is optional (round-robin by lane, and `t` may
  be as early as -90 so the stream is already flowing at frame 1); the default is a generated
  stream with about one stop in four, timed so frame 1 already shows a stop in the gate and a pass
  landing. The camera starts close on the gate and pulls back, ending centred on gate and platform.

Why the camera is three-quarter, not square to the lane: square on, the arch is seen edge-on and
its near pillar hides the request stopped inside it, which is the subject of the claim (F2). At
about 33 degrees or more the sightline from the gate to the camera clears the near pillar; below
about 30 the pillar starts to cover the stop. Reframe by moving the camera target, not the
camera's angle to the gate.

Timing lives in one file, `boundary-check/timing.json`: `build.py` moves requests by it and
`runner-core.mjs` derives `GATE_TIMING` from it, so the two cannot drift. A shot may set
`hold_frames` (integer, 1 to 120; default mechanism 26, payoff 20): how long a stop sits in the
gate in the blocked colour. A pass and a stop take the same frames, so the pass's slide absorbs
the change (slide = hold + sink - 2 hop, at least 8 frames, so the mechanism holds at least 12
and the payoff at least 10). `boundary-check/timing.py` applies it for `build.py` and
`applyHold` the same rule for validation, and every rule below uses the spec's hold. Rules
`validateSpec` enforces:
- In the mechanism every outcome completes inside the shot: a pass lands, and a stop holds and
  sinks, 90 frames after `t`. A payoff request only has to appear (`t` + 5) and may be in flight
  at the end, as in stream-from-log.
- On one lane the next request waits scan + depart after a pass and scan + hold + sink after a
  stop, because a stop sits in the gate until it sinks (mechanism 20 and 50; payoff 14 and 38, per
  lane, round-robin). The generated payoff stream uses the same derivation.
- `t` ascending and inside the shot; the mechanism needs at least one pass and one stop (the
  claim compares them); passes fit the platform's 30 free slots; checkpoints inside real shots;
  unknown keys anywhere are errors.
- Every mechanism checkpoint must show the claim: some stop held in the gate in the blocked colour
  (54 to 78 frames after its `t`) and some pass already shown in the accent colour (from 54 frames
  after its `t`, travelling or home as a row). A checkpoint that hides either half is an error
  naming the held windows.

Spec: `palette` (required `canvas, source, gate, accent, blocked, destination`; optional
`request, scan, lane, accentDeep, blockedDeep, stored, destinationDeep, floor`, derived when
absent), `shots`, `checkpoints`, optional `seed` (the jitter in the generated payoff stream). No
`labels`: the scene renders no text and nothing reads them, so the key is rejected rather than
silently carried.

### Matching a flat 2D canvas (every type)

Two optional spec keys, both numbers from 0 to 1, validated like the rest:

- `floor_falloff`: how much the floor shades with the lights, so how much it darkens with
  distance. 1 (default) is the lit floor. 0 is flat: no diffuse or specular response, emission at
  exactly its colour (`palette.floor`, else the canvas), so the floor and the world are one colour
  and the 3D world sits on the same flat canvas as the 2D scenes around it.
- `top_fade`: the fraction of the frame height, from the top, faded into the canvas colour when
  the frames are encoded (absent or 0: none). Use it with `floor_falloff: 0` so the horizon
  dissolves into the canvas.

## Rules every type keeps (in `common.py`)

- Meshes via `bpy.data` + `bmesh` only, never `bpy.ops` (context breaks after read_homefile;
  `transform_apply` bakes location in 5.3). Saving the file is the one operator call.
- Shader nodes looked up by type, never by name. Engine `BLENDER_EEVEE` read from the enum and set
  in try/except. View transform Standard, world colour = palette canvas, raytracing on, 1920x1080,
  30 fps, 64 samples.
- Emission follows `emission_policy.py`. Steady surfaces (trails, log edges, the log, copies'
  glow) are capped at 1.0, because anything higher clips to white under Standard. Momentary
  flashes (commit flashes, the scan ring sweep) may peak at 2.2, as in the approved reference
  originals, because that peak is how the viewer sees a change commit.
- The "less plastic" pass: blocks at roughness 0.5, a top-down gradient (Generated Z through a
  ramp) on travelling objects and the platform, and the area key/rim/fill rig from the reference build.
- Shared helpers, so each type's build.py holds only its own scene: `parse_args` (the build.py
  command line), `lane_offsets(n, spacing)`, `camera(keys, frames)` (fractions of the shot),
  `ribbon(...)` (a striped lane or log with edges) and `striped_material` (moving wave bands; key
  its mapping to move them).

## Adding a type

Copy `stream-from-log/` or `boundary-check/`, keep the object language (blocks, log, platform, lanes) so the kit reads
as one system, add the type's cross-field rules to `crossChecks` in `runner-core.mjs`, and add
an example spec that `validateSpec` passes. Then render the example at full samples and read
the checkpoint stills before calling it done.
