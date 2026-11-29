---
name: video-direction
description: Use when creating, directing, or art-directing any brand video, promo, launch film, product story, social card, or motion graphic, or before writing or editing any video composition intended to ship. Also fires when choosing how a video should look, move, or sound, or when an AI-made video "looks generic" and needs a look decision forced.
---

# Video Direction

Act as the director of a small studio. The process supplies the taste: look, timing,
and sound are explicit staged artifacts with gates, so output quality never depends on
a vague prompt or anyone's eye on the day. The single failure this process exists to
prevent: AI-generated videos that all look the same because nothing forced a look
decision.

This skill owns the **direction** — the plan for a video worth rendering. It does not
render anything itself. Rendering is a separate framework (see **Execution layer**
below). Read that section before the pipeline so the plan and the renderer mesh.

## Execution layer — this process directs, HyperFrames renders

The direction pipeline produces a plan. **HyperFrames** turns the plan into pixels and
an MP4. The user installs HyperFrames separately; it is fetched on demand via `npx`, so
there is nothing to install ahead of time beyond Node 22+ and ffmpeg.

- Invoke the **`hyperframes`** skill to author and render. It is a full second process
  with its own vocabulary (project state, a workflow route table, an intent interview,
  a composition contract). Your direction artifacts are the input to it, not a rival to
  it.
- **Preflight once, before building:** `npx hyperframes doctor` (checks Chrome, ffmpeg,
  Node). Fix what it names before rendering. Announce that this runs and may take ~30s
  on a cold `npx` fetch (see **Announce stages**).

**How the six direction stages map onto the HyperFrames workflow:**

| Direction stage | HyperFrames handoff |
|---|---|
| 0. Scrape | No HyperFrames step. For a real company, the capture (`scripts/scrape.mjs`) and the brand file it seeds (`scripts/brand-from-scrape.mjs`) land on disk before the treatment; every `[ui]` beat is later built from that capture. Pipeline step 0 has the commands. |
| 1. Treatment | Becomes the brief. HyperFrames' intent interview / `BRIEF.md` is already answered by your treatment — hand it over instead of re-interviewing from scratch. |
| 1b. Visual concept | No HyperFrames step. `concept.md` (three concepts from the company's own product, story and words, one picked) is written and passes `scripts/concept-check.mjs` against the project's `concept-ledger.jsonl` before any style or 3D work. The picked concept's objects, shapes and camera become the boards' 3D rows and the piece's own scene in `3d/scene/`. |
| 2. Style direction | Picks the workflow route. Short motion-first card → the motion-graphics route; longer narrative/product film → the product-launch route. When unsure, take the LIGHTER route and build directly against the composition contract rather than running heavy narrative ceremony. |
| 3. Boardomatic | The beat table drives the composition's timeline (clip timing, cuts on beat/VO boundaries). |
| 3b. Choreography | Each beat's Camera / Entrance / State change / Transition out names a recipe: `hyperframes-animation` rules (`rules/<name>.md`), blueprints (`blueprints/<id>.md`) or a transition. The build instantiates exactly those. |
| 4. Styleframes | Scaffold first (`npx hyperframes init` inside the piece's `composition/` folder — note `init` may nest a subfolder named after the project; check where it put the files and flatten them into `composition/` if it did), build the still frame, render it with `npx hyperframes snapshot` (skip `check` on deliberate stills — it flags motionless frames), then Read the image and art-direct it. |
| 5. Build | For a Mechanism Explainer, or any narrative piece with product UI and a 3D beat, start from the collision-safe starter at `templates/explainer-16x9` (its README carries the nine choreography rules); render each 3D beat from the piece's own scene with the kit runner, `node <plugin>/skills/video-direction/kit/run.mjs video-work/<slug>/3d/scene <spec.json> --out video-work/<slug>/3d --piece video-work/<slug>`, then `node <plugin>/skills/video-direction/scripts/scene-similarity.mjs video-work/<slug>/3d/<shot>-stills --against <each earlier piece's 3D stills> --piece video-work/<slug>`; a FAIL blocks the render. Write the HyperFrames composition (the `index.html` with `class="clip"` elements and `data-*` timing attributes). Invoke the `hyperframes` authoring skills for the composition contract. Once your own `index.html` stands, delete the scaffold's example sub-compositions (`compositions/*.html`) it no longer references — `check` scans them anyway, and their errors muddy yours. **Then verify with `npx hyperframes check`** before rendering — it catches timing, font, and determinism errors, and its output now speaks only about files you wrote. **Then the two source gates:** `node <plugin>/skills/video-direction/scripts/css-collision.mjs video-work/<slug>/composition` and `node <plugin>/skills/video-direction/scripts/unfilled.mjs video-work/<slug>/composition` (pipeline step 5 has the rules). **Then run the motion critic, before any render:** `node <plugin>/skills/video-direction/scripts/motion-floor.mjs --piece video-work/<slug> --brand motion-brand.md --ledger style-ledger.md` (the `<plugin>` root is the folder this SKILL.md lives two levels under). It runs the animation skill's animation-map on the composition and reconciles it against the beat table and the archetype's motion floor. `MOTION FLOOR <archetype>: FAIL` names the check and the beat that failed; fix the composition or the choreography columns and re-run. `not measured` is a fail, never a warning: a piece whose motion cannot be measured does not render. The first critic run may need to install the animation map's packages; it stops and names `HYPERFRAMES_SKILL_BOOTSTRAP_DEPS=1` when it does, and you re-run with that set. Announce the run; the map takes ~30-60s. **Then the caption gate** for any captioned piece: `node <plugin>/skills/video-direction/scripts/caption-check.mjs video-work/<slug>/composition` (pipeline step 5 has the rules). |
| 6. QC | **Render with `npx hyperframes render`** for the MP4, then the stage-6 checklist in this order: `scripts/stills-plan.mjs --full` and extract every still, `scripts/contact-sheet.mjs --plan` (read every sheet), `scripts/stills-check.mjs` (blank stills), `scripts/motion-pixels.mjs` (frozen picture), `scripts/review-pack.mjs` on the unbaked render (it also checks the gate receipts, `kit` and `scene-similarity` among them when a board row says 3D), the second review on two independent fresh subagents, `scripts/review-verdict.mjs` on both replies, and only on PASS `scripts/bake-poster.mjs` and then the one ledger row. Pipeline step 6 has the commands. |

If a HyperFrames command fails, re-run `npx hyperframes doctor` and `npx hyperframes
check`, and report the finding with its fix rather than a raw stack trace. Note:
HyperFrames maps some fonts to its own set at render time (a hand-picked serif/sans may
be substituted) and its starter scaffold defaults to 1920×1080 — set your delivery
aspect (e.g. 1080×1080) in the composition explicitly if the brand calls for it.

## The brand file — `motion-brand.md`

Read the brand's motion system file FIRST. It lives in the user's project as
`motion-brand.md` and is the source of truth for every video.

**When there is no `motion-brand.md` at all** (empty state): the user has not run
`/brand-init` yet. Point them there first — the brand file is what stops every video looking
the same. If they only want a throwaway test before committing to their own brand, offer the
bundled example: `examples/fern-and-field/motion-brand.md` (a fictional garden-supply brand,
with a matching sample render alongside it). Copy it in or read it directly, run one video
against it to see the process, then run `/brand-init` for real. Do not invent a brand
silently.

A brand file should carry these sections:

- **Constants** — what every video keeps (world/background, type, texture, logo,
  register). Never broken.
- **Styles / roster** — the named looks, each tied to a message type. These are the six
  archetypes (Launch Film, Mechanism Explainer, Kinetic Essay, Announcement Card, Content
  Hero, Roundup); their neutral spec — skeleton, audio default, length, variant axes, kind — lives
  in `references/style-archetypes.md`, the single source both this skill and `/brand-init`
  read.
- **Selection rules** — how to pick a style when the message type is ambiguous.
- **Audio** — bed/VO defaults and whether silent is permitted.
- **Delivery** — aspect, size budget, sound-off legibility.

Constants are never broken. Differentiation happens between styles and along the
variant axes, never by bending a constant.

**Mascot handling.** The brand's mascot policy is one of: none, an ident/charm mark, or a
character. A character mascot renders from its own artwork (a character sheet or sprite),
never improvised — its geometry comes from the sheet, never a guess. So a character mascot
needs its asset present in the project. When the brand file names a character asset path,
use it. When the policy reads `character (asset pending)` (declared, no sheet in the
project), OMIT the character from every frame and say so in one line ("character mascot
declared but no sheet in the project; add one to include it"). Never draw an improvised
character to fill the gap. An ident/charm mark, by contrast, is geometry you can build
(a mark that draws itself, a charm that reacts).

**When a section is missing** (hand-written brand files often lack one): do not assume
it exists and do not invent a rule the brand did not choose. Infer conservatively from
the Constants, do the smallest safe thing, note the gap in one line, and suggest the
user add it (via `/brand-init`, or by hand — see the template). Examples:

- No **selection rules** and the message type is ambiguous → pick the closest style by
  its described message type, name the pick and why, move on. Do not stall asking.
- No **delivery** spec → default to a common social spec (square 1080×1080, sound-off
  legible) and note it as an assumption.
- No **audio** section → treat as "bed preferred, silent permitted" and note it.

## Where artifacts live

One folder per piece: `video-work/<slug>/`. Inside it (note: HyperFrames may write renders into `composition/renders/` — copy the FINAL file up to the piece's `renders/` so deliverables live in one place). Every command in this skill runs from the project root, so every path in it is written from there, `video-work/<slug>/...`:

- `scrape/` — the stage-0 capture of the real product (tokens, logo, icons, full-page
  slices, one capture per viewport in `viewport/`, `manifest.json`). `review-pack.mjs` hands it to the second reviewer as the F1
  reference.
- `treatment.md`, `concept.md`, `style.md`, `boards.md` — the direction docs (treatment, the
  stage-1b visual concept, the stage-2 style direction, and the boardomatic).
- `vo/` — one audio file per VO line plus `lines.json` (the script `vo-check.mjs` and the
  reviewer read).
- `styleframes/` — the still-frame explorations (A/B pairs).
- `sfx/` — the sound library (`library.json`, one mp3 per sound) and `sfx-bus.wav`;
  `sfx.json` (the cue list) and `mix.json` (the master plan) sit beside `boards.md`.
- `3d/scene/`: this piece's own 3D scene (`build.py`, `spec.schema.json`, optional
  `checks.mjs`), written fresh from the picked concept with the kit's craft helpers.
- `3d/` — kit renders (`<shot>.mp4` and `<shot>-stills/`) before they are copied into
  `composition/assets/`. The stills are what later pieces' `scene-similarity.mjs` compares
  against, so keep them.
- `composition/` — the HyperFrames project (index.html, assets, `audio/track.wav`).
- `stills/`, `sheets/` — the QC stills and their contact sheets.
- `receipts/` — one `<gate>.json` per gate that passed (`css-collision`, `unfilled`, `kit`,
  `scene-similarity`, `vo-check`, `mix`, `motion-floor`, `motion-pixels`), written by the gates themselves with the sha256 of what they judged,
  deleted when the gate fails, and checked by `review-pack.mjs`.
- `review/` — the second-review pack `review-pack.mjs` writes (cleared on every run).
- `renders/` — the final MP4 and poster.

A skeleton for the per-piece direction docs (the `treatment.md`, `style.md`, and
`boards.md` structures plus this folder contract) is at
`templates/production-doc-template.md`.

State everything to disk as you go. The `.md` files and the composition ARE the memory;
a run that dies mid-way resumes from the last stage on disk, not from chat.

## Solo-user mode

When the director and the client are the same person (a solo founder shipping their own
brand), the approval gates collapse to **self-review checkpoints**. "Post the A/B pair
for a pick" becomes "render both, Read both, pick the stronger and record why." "Render
only after the user approves" is a checkpoint you clear yourself. Do not stall waiting
for a second human who is not there — but do still stop, look, and decide at each gate.

## Announce stages

Never run a multi-minute step silently. Before each stage and each render, say what is
about to happen and roughly how long ("boards locked · rendering styleframes, ~40s").
Flag the cold-`npx` pause on the first HyperFrames call so a first-timer does not Ctrl-C
thinking it hung. Renders longer than ~60s should surface progress.

## The pipeline (produce each artifact in order; each gates the next)

0. **Scrape** (any real company: the user's own product, a client, a named tool). Before
   the treatment, capture the real product:
   `node <plugin>/skills/video-direction/scripts/scrape.mjs <url> --out video-work/<slug>/scrape --name <Brand>`.
   The full-page capture runs headless Chrome from its macOS install path
   (`/Applications/Google Chrome.app/Contents/MacOS/Google Chrome`); anywhere else, or for
   Chromium, pass `--chrome <path to the browser binary>`. A missing browser is a FAIL that
   names the path it tried.
   It writes the tokens, the logo, the icons, a full-page capture with slices, and a
   `manifest.json` whose `hasProductVisuals` says whether a product screen was found. The
   capture drives the browser over the DevTools protocol and scrolls the page first, so
   scroll-revealed content renders (`captureMethod`; it falls back to the plain screenshot
   flag, which does not scroll). Over CDP it also saves one capture per viewport, scrolled
   in viewport-height steps, as `viewport/vp-<scrollY>.jpg` (`viewports`, `viewportCount`):
   a pinned or scroll-driven section shows its UI only while scrolled into, so its slices of
   the full-page capture come out near-blank and these are where its real UI is. `hasProductVisuals` is true only when the HTML suggests a
   product screen AND at least 2 slices are non-blank (`blankSlices`, `visualsReason`); a
   mostly blank capture prints a WARNING line. The logo falls back to a header `<img>`
   (`logoSource`). It
   FAILs when nothing was captured; a fail is fixed (a different URL, the app's own page,
   `--confirm-visuals` after reading the slices yourself), never skipped. When there is no
   `motion-brand.md` yet, seed one from the capture:
   `node <plugin>/skills/video-direction/scripts/brand-from-scrape.mjs video-work/<slug>/scrape --name <Brand> --out motion-brand.md`
   (when the CDP capture recorded live `surfaces`, the canvas is the background covering the
   most page area and the accent the saturated colour the buttons and links wear most; else
   accent and CTA ranked by how much the site uses them), then read it and correct what
   the capture could not know. **Every `[ui]` beat is built from this capture** (its
   tokens, its icons, its real layout from the slices), never an invented interface; the
   second review's F1 compares the frames against it. A fictional brand (the bundled
   example) has nothing to scrape; say so in one line and skip.
1. **Treatment** — one paragraph: the ONE idea, the arc, runtime budget, audio mode,
   destination list. Write the audio mode under its own label, `**Audio mode.** VO` (or
   `music` / `silent`), in `treatment.md`; review-pack reads that label. Audio mode follows
   the brand file (see **Audio precedence**). If
   the message type is ambiguous, pick per the brand's selection rules; if there are
   none, pick the closest style and say why. Do not ask.
   **The 3D rule.** 3D is only for what a screen cannot show (a mechanism inside a system,
   data moving between places), never a decoration on something a UI beat could show.
   One object, one meaning, shown twice: the mechanism beat introduces it and the payoff
   returns the same object, so the viewer recognises it. 3D sits mid-video, never as the
   opener (the hook is the product or the claim). The cut test: if the 3D beat could be
   cut and the argument still lands, cut it. **Claim line:** under the treatment, write
   one line per 3D beat naming the VO claim it proves ("beat 3 proves *changes stream as
   they happen*") and confirm the claim's subject stays in frame for the whole beat; a
   claim whose subject leaves the frame fails F2 in the second review.
1b. **Visual concept** (before style, before any 3D). Reuse craft, never the image: render
   settings, materials, lighting, camera easing, timing helpers and the gates carry from piece
   to piece; the objects on screen and what they stand for never do. An earlier piece's
   cubes, track and platform with new labels is the same film for a different company.
   Write `video-work/<slug>/concept.md` with three visual concepts drawn from this company's
   own product, story and words (its scrape, its docs, how its users talk). A concept is an
   idea about what the viewer sees, not a layout. Under `## Concepts`, one `### ` heading per
   concept, each with:
   - `Metaphor:` X stands for Y, in one sentence.
   - `Objects:` the things on screen, comma separated.
   - `Shapes:` the shapes they are made of.
   - `Composition/camera:` where things sit and how the camera moves.
   - `Medium:` 2D, 3D or mixed. 3D only for what a screen cannot show (stage 1's 3D rule).
   - `Why this company:` one line on why it belongs to this company and no other.

   The three differ from each other in objects and in metaphor. Then `## Picked` names one,
   with `Metaphor:`, `Objects:` and `Shapes:` lines and a line on why. In client work the
   user picks; present the three and wait. Then run the concept gate against the project's
   cross-company ledger, `concept-ledger.jsonl` at the project root beside `style-ledger.md`:
   `node <plugin>/skills/video-direction/scripts/concept-check.mjs video-work/<slug>/concept.md --ledger concept-ledger.jsonl --record <slug>`.
   It FAILs when the picked objects share a synonym group (cube, block, box and tile are one
   group; track, lane, belt and log another; gate, arch, portal and door another) with any
   earlier piece's, naming the piece and the word, and when there are fewer than three
   concepts or two of them share an object group. On PASS, `--record` adds the pick to the
   ledger, so the next company is checked against this one. A FAIL means new objects from
   this company's product, never new names for the old ones.
   When the picked concept has a 3D beat, its scene is written fresh as
   `video-work/<slug>/3d/scene/build.py` (with `spec.schema.json`) from the concept's
   objects, shapes and camera, using the kit's craft helpers (`kit/README.md`). The kit holds
   no scene to pick: finished scenes sit in `kit/past-scenes/` as code examples, and the
   runner refuses them and copies of them.
2. **Style direction** — name the style from the roster, list the 2–3 signature moves
   this video uses, and note the variant axes chosen (so repeat videos vary
   deliberately). This pick also selects the HyperFrames workflow route. Read the
   project's **`style-ledger.md`** here (one row per shipped video; `/brand-init`
   scaffolds it from `templates/style-ledger-template.md`): vary the variant axes
   against the recent rows and never repeat the last video's combination — and cite the
   ledger in one line when you do ("last card was centered, seedling charm — going
   left-aligned, accent on the CTA"). No ledger on disk (a hand-written brand setup)?
   Note it once, suggest copying the template in, and continue.
3. **Boardomatic** — the beat table: one row per beat with start time, role, and
   content. Run the **structure check** for the style's kind (below) before timing.
   Music-driven pieces choose the actual track NOW (cuts land on beats); VO pieces lock
   the script now, then generate the VO now too (one `<id>.mp3` per line into
   `video-work/<slug>/vo/`, with `vo/lines.json` as `{"lines":[{"id","text"}]}` holding the
   script as written, via `references/audio-elevenlabs.md` or the keyless tier), so the
   boards are timed to real line lengths rather than guesses. **Then the VO check:**
   `node <plugin>/skills/video-direction/scripts/vo-check.mjs video-work/<slug>/vo --lines video-work/<slug>/vo/lines.json --terms "<Brand>,<key terms>" --piece video-work/<slug>`
   (`--piece` is required here: `composition/` does not exist yet at stage 3, so the gate
   cannot find the piece on its own and would print `no receipt: piece not found, pass --piece`).
   It transcribes every line with `whisper-cli` (model at
   `~/.cache/whisper-models/ggml-small.en.bin`) and FAILs a line whose brand or key term
   comes back misheard, matching whole tokens, so "Oss-aby" for "Ossaby" fails. Respell the term
   phonetically in that line's TTS input only (`lines.json` keeps the real spelling),
   regenerate the line, and re-run until PASS. A PASS writes `receipts/vo-check.json` in
   the piece. `not measured` (no whisper) is a fail;
   install it rather than skip, because a misheard brand name is the cheapest error to
   ship and the most embarrassing.
3b. **Choreography** (stage 3b, the Motion Designer) — fill the four motion columns of the
   beat table (Camera, Entrance, State change, Transition out) with names from
   `references/motion-vocabulary.md`. Begin any beat that shows an interface with `[ui]` in
   its Content cell. Every signature move from stage 2 must appear in the columns. Read
   `style-ledger.md`'s **Rules used** column and choose at least two names the brand has not
   used in its last two videos, so the library gets used over time. Write one line under the
   table naming the piece's **motion signature**. Two bindings are mandatory: a `[ui]` beat
   names `cursor-ui-demo` or another state-change rule; a hero reveal names
   `zoom-out-workspace-reveal` or `camera-journey`. `hold`, `none` and `cut` are names; never
   `hold` in every camera cell, never `cut` at every boundary.
4. **Styleframes** — NOTE for static single-frame styles (announcement cards, held-frame pieces): stages 4 and 5 naturally collapse — you must build the composition to produce the styleframe, so build the frame first, snapshot it, review it as the styleframe, then finish the motion pass. Say so when it happens; do not pretend two stages ran. The motion critic still runs before the final render. For flagship pieces (launch films, anything flagged important):
   render TWO fully-designed still frames of the same hero moment in two directions and
   present them for an A/B pick before building. For routine pieces, render ONE
   styleframe and self-check it against the look rubric. A/B comparison happens on
   STILLS only — never render two videos. Present the candidate frames beside the canon
   reference frame the chosen style anchors to (the archetype's teardown in
   `references/canon-deck.md`, when one exists), so the pick is judged against a
   known-good standard, not in a vacuum.
   **Re-roll bound.** When the user rejects the presented frame(s), ask what's wrong in
   their words and re-render ONE revised pair that incorporates it. Two re-rolls per
   piece. After the second rejection, stop re-rendering and recommend editing
   `motion-brand.md` directly, naming the section their objections point at (world,
   type, accent, styles/roster — infer it from what they said). Track the count; it is
   the `rerolls` value QC's telemetry reports. In solo-user mode the pick is a
   self-review, but the bound still caps re-renders.
5. **Build** — the composition, per the build contract below.
   **Start from the starter, not a blank file.** A Mechanism Explainer, or any narrative
   16:9 piece with product UI and a 3D beat, copies `templates/explainer-16x9` into the
   piece (its README has the copy commands and the replace order) and keeps its structure.
   The starter ships passing `hyperframes check`, `css-collision.mjs` and the motion critic,
   and its README's nine choreography rules are why; read them before moving a tween.
   **3D beats are this piece's own scene, rendered by the kit runner**, never hand-built in
   Blender and never an earlier piece's scene. The scene is `video-work/<slug>/3d/scene/`
   (`build.py` + `spec.schema.json`, optional `checks.mjs`), written at stage 1b from the
   picked concept with the kit's craft helpers (`kit/README.md` lists them):
   `node <plugin>/skills/video-direction/kit/run.mjs video-work/<slug>/3d/scene <spec.json> --out video-work/<slug>/3d --piece video-work/<slug>`
   (headless Blender). It refuses any folder under `kit/past-scenes/` and any copy of one.
   The spec's palette comes from `motion-brand.md`. Render a fast test first
   (`--frames 30 --samples 8`), read every checkpoint still it writes, run
   `stills-check.mjs` on each stills folder. **Then the scene-similarity gate**, after every
   full render:
   `node <plugin>/skills/video-direction/scripts/scene-similarity.mjs video-work/<slug>/3d/<shot>-stills [...] --against <earlier piece>/3d/<shot>-stills [--against ...] --piece video-work/<slug>`,
   with one `--against` for every earlier piece's 3D stills folder (every other
   `video-work/*/3d/*-stills` in the project, and the earlier pieces the concept ledger
   names). It compares every still with every earlier still, independent of colour, and a
   FAIL blocks the render: the scene shows an earlier piece's objects again, so go back to
   stage 1b. The first piece with 3D passes `--first-piece` instead of `--against`. It needs
   macOS (Apple Vision, compiled once with `swiftc`); `not measured` is a fail. Only after it
   passes, copy the shot MP4s into `composition/assets/` under the names the composition's
   `<video>` clips point at. Kit rulings for every scene: emission on anything continuous
   (lines, trails, surfaces) stays at or under 1.0, and only a momentary flash may peak at
   2.2; any timing rule the scene needs (an object must land inside the shot) goes in its
   `checks.mjs`, so the runner refuses a spec that breaks it. A full render (no `--frames`,
   `--samples` or `--shot`) writes `receipts/kit.json`; a fast partial render is a test and
   writes none. A scene-similarity PASS writes `receipts/scene-similarity.json`.
   **Audio sub-step (before the final render).** One rule covers every tier: a finished
   drop-in track already in `composition/audio/` is used as-is and skips the mix (and its
   receipt); otherwise the audio is built here, the stage-3 VO lines (or the tier's
   generated bed or music) feed `video-work/<slug>/mix.json`, and **`scripts/mix.mjs` always masters it**.
   Which tier generates the parts follows the Audio precedence tiers: with the user's
   ElevenLabs key (`ELEVENLABS_API_KEY`, or a key file the user points at) and a vo or
   music treatment, generate via `references/audio-elevenlabs.md`; else keyless-local
   (`npx hyperframes tts` / MusicGen); else silent per the brand file. A generation failure
   falls back a tier and never blocks the render. Record the mode that actually shipped
   (vo / music / silent) for QC.
   **Music (stage 3, with the bed).** Follow the music recipe in `references/audio-elevenlabs.md`:
   one of three palettes (felt piano and pads, minimal pluck or arp, marimba motif), about
   100 BPM, one key that the SFX share, a composition plan whose sections carry the arc
   (motif from 0 s, layers not volume under the mechanism, the lift at the payoff, a tonic
   resolve with a 1.5-2 s ring-out at the logo), instrumental, negative styles "abrupt ending,
   vocals, drops, risers, dramatic dynamics", generated at 47-48 s for 45 s and trimmed to the
   first transient.
   **Sound design** (any piece with UI actions, a 3D mechanism or a wordmark, when a key is
   available): write a cue list (`[{sound, t, gainDb}]`) against the locked timeline from the
   palette in `references/sound-design.md`: 3-4 soft-attack UI ticks pitched to the music key,
   1-2 airy whooshes on scene changes only, one tuned pad swell into the 3D beat, one soft low
   bloom at the payoff, a two-note rising chime on the logo; 6-9 in about 45 s, on motion and
   never on every graphic, and never plain sine beeps. Build the library once, in the bed's key, with
   `node <plugin>/skills/video-direction/scripts/sfx.mjs generate --names tick,whoosh,swell,bloom,chime --key "<music key>" --out video-work/<slug>/sfx [--key-file <json with api_key>]`
   (ElevenLabs sound generation on the user's own key, read from `ELEVENLABS_API_KEY` or the
   key file the user points at, never bundled or committed; a near-silent result, by peak or
   by its loudest 400 ms, is regenerated once and then refused). `sfx.mjs mix` warns when the
   cue count is outside 6-9 per 45 s. `sfx.mjs derive --from <sound> --name tick --lib video-work/<slug>/sfx`
   cuts short ticks from a sound already in the library and needs no key. Then
   `sfx.mjs mix --cues video-work/<slug>/sfx.json --lib video-work/<slug>/sfx --duration <seconds> --out video-work/<slug>/sfx/sfx-bus.wav`.
   Master:
   `node <plugin>/skills/video-direction/scripts/mix.mjs --plan video-work/<slug>/mix.json --out video-work/<slug>/composition/audio/track.wav`,
   where the plan is `{vo:[{file,offsetMs}], bed, sfx?, duration}` with the VO offsets read
   off the boards; paths inside it are relative to the plan file (`vo/b1.mp3`,
   `sfx/sfx-bus.wav`). Levels come from measurement, never a fixed gain (generated beds differ
   by 10 dB or more): each stem is measured first, the VO set to -16 LUFS, the bed to about
   -22 LUFS on its own with a 2.5 dB dip at 2.5 kHz under one VO-keyed ducker (about 8 dB,
   18 ms attack, 500 ms release; no extra static cut), the SFX bus to peak 8 dB under the VO
   peaks; `swellFrom` lifts the bed gently into the end. It masters two-pass to -14 LUFS / -1.5 dBTP, FAILs on dead air,
   and runs the bed gate: in every VO gap of 0.4 s or more it reads the bed's momentary
   loudness (a 3 s short-term window cannot resolve a gap that short) and FAILs when the bed
   is below -32 LUFS there (inaudible), or when under any line it sits within 10 dB of the VO
   (masking). It prints every gap's number and writes them into the receipt. On
   PASS writes `receipts/mix.json`. A bed shorter than the piece fails; crossfade-extend it
   first.
   **Before any render, five gates in this order.** First `npx hyperframes check`. Then the
   CSS collision gate:
   `node <plugin>/skills/video-direction/scripts/css-collision.mjs video-work/<slug>/composition`.
   It FAILs when one class or id is styled twice as the sole selector with different
   declarations, the bug where a later scene's `.url` restyled an earlier scene's. Scope
   the rule to its scene (`#beat-4 .url`) or rename the class, and re-run. Then the unfilled
   gate: `node <plugin>/skills/video-direction/scripts/unfilled.mjs video-work/<slug>/composition`.
   It FAILs on any `{{`, `example.com` or `PLACEHOLDER-` left from the template; the starter
   fails it on purpose until every placeholder is replaced. For both, `not measured` is a
   fail, and a PASS writes the gate's receipt to `video-work/<slug>/receipts/` (QC step 6
   refuses to pack a review without it). Then the motion critic: `node <plugin>/skills/video-direction/scripts/motion-floor.mjs --piece
   video-work/<slug> --brand motion-brand.md --ledger style-ledger.md`. A PASS writes
   `receipts/motion-floor.json` (hashing `composition/index.html`, so any later edit to it
   means re-running the critic). A FAIL, including `not measured`, means the
   piece does not render; fix the composition or the choreography columns and re-run. The
   first critic run may need to install the animation map's packages; it stops and names
   `HYPERFRAMES_SKILL_BOOTSTRAP_DEPS=1` when it does, and you re-run with that set. Known
   upstream caveat: the HyperFrames animation map reports tween times about 0.2 to 0.3s
   late, by an amount that varies per run, so a borderline timing can pass one run and fail
   the next. Leave at least 0.3s of margin on every read time and between overlapping
   tweens rather than tuning to the edge of a threshold. The handoff table's stage 5 row
   carries the full instruction. Then, for any piece with
   captions, the caption gate: `node <plugin>/skills/video-direction/scripts/caption-check.mjs
   video-work/<slug>/composition`. It seeks the composition every 0.25s and fails on any
   element that draws (a prop, a sprite, a chart piece) under a visible caption. Captions are
   found by `[data-caption], .caption, .cap`; pass `--caption <selector>` when the piece names
   them otherwise. Mark a deliberate underlay, such as a floor rule the caption pill sits over,
   with `data-caption-ok`. FAIL names the time and the element; move the set or the band and
   re-run. `not measured` is a fail, and so is a PASS reporting 0 captioned samples on a
   captioned piece (the selector missed). Why it exists: a film's caption sat on a prop through
   a push-in, and the motion critic and the three-stills-per-beat pass both missed it.
6. **QC** — a checklist, run in this order every time. Each step gates the next, and a
   fail at any step routes back to the stage that owns it, then the checklist restarts at
   step 1. (After QC closes, fire the consent-gated telemetry events per
   `references/telemetry.md`: render_complete on success, render_failed on a failed run;
   silent no-op without consent.)
   1. **Render** with `npx hyperframes render`, copy the file to the piece's `renders/`, and
      verify it against the delivery spec (duration, aspect, size, captions where words
      carry, hook inside 2s). Keep this file unbaked until step 9.
   2. **Pull the full stills plan**:
      `node <plugin>/skills/video-direction/scripts/stills-plan.mjs video-work/<slug>/composition/index.html --full > video-work/<slug>/stills-plan.tsv`.
      It prints one `name<TAB>seconds` line per still: three stills per beat (`beat1-in`,
      `beat1-hold`, `beat1-out`), one at the middle of every transition's overlap window
      (`beat1-to-2-mid`), `video-<id>-{in,mid,out}` for every 3D clip, and `first` and
      `last`, so the review sees the motion and not the pose, from the first frame to the
      last. Create the folder once with `mkdir -p video-work/<slug>/stills`, then extract each with
      `ffmpeg -ss <seconds> -i video-work/<slug>/renders/<file>.mp4 -frames:v 1 video-work/<slug>/stills/<name>.png`.
   3. **Contact sheets**:
      `node <plugin>/skills/video-direction/scripts/contact-sheet.mjs video-work/<slug>/stills --out video-work/<slug>/sheets --plan video-work/<slug>/stills-plan.tsv`.
      It FAILs when a planned still is missing. **Read every sheet in full**, not a sample,
      for overflow, collisions, low contrast, a muddy double exposure (see the build
      contract) and frames that do not match the boards, and fix the composition before
      going on. **Any change re-runs the full stills, never only the changed scenes**: a fix
      in one beat moves shared classes, timings and transitions elsewhere, and the sheets
      are the only place that shows it.
   4. **Blank-still gate**:
      `node <plugin>/skills/video-direction/scripts/stills-check.mjs video-work/<slug>/stills`.
      A still that reads BLANK is a beat that rendered nothing; fix the composition and
      re-render. A deliberate black hold is named with `--allow` (the still name with or
      without `.png`, or a glob such as `beat3-*`).
   5. **Pixel motion gate** on the rendered file:
      `node <plugin>/skills/video-direction/scripts/motion-pixels.mjs video-work/<slug>/renders/<file>.mp4 --piece video-work/<slug> --brand motion-brand.md`.
      The motion critic counted the animation the composition declares; this measures
      whether the rendered picture changes, using ffmpeg's freeze detector (0.5s or longer
      with no change between frames). It fails when the frozen share of the runtime is over
      the archetype's dead-zone cap, when one freeze runs longer than 2s (`--max-freeze`
      changes it), when a beat never moves, and, for every archetype, when the file is
      frozen end to end. FAIL names the beat and the second; give that hold a drift, a
      content move or a shorter dwell and re-render. A hold that is the point of the beat is
      named with `--allow beat-<n>` and the reason goes under the beat table in `boards.md`.
      Archetypes with no dead-zone cap (a held card) are only checked for the whole file
      being frozen. `not measured` is a fail. A PASS writes `receipts/motion-pixels.json`
      hashing this MP4; a re-render needs a re-run. Why it exists: a launch film passed the motion
      critic at 0.0% dead and its render held one identical frame for over three seconds.
   6. **Review pack**, on the UNBAKED render from step 1:
      `node <plugin>/skills/video-direction/scripts/review-pack.mjs video-work/<slug> --mp4 video-work/<slug>/renders/<file>.mp4`
      (without `--mp4` it takes the newest MP4 in `renders/`). It extracts every `--full`
      still, packs the sheets, copies `boards.md`, `vo/lines.json` and every image under
      `scrape/` (nested folders such as `viewport/` included, flattened to names like
      `viewport-vp-07020.jpg`, at most 40, evenly sampled) as `reference/`, lists that set in
      the prompt so the reviewer knows what real UI it holds, and writes `review/prompt.md` = `references/second-review.md` +
      `references/fix-notes.md` F1-F18 (`--reference <dir>` points it at other product
      screens). It FAILs when the video cannot be seen in full, and when a gate receipt is
      missing from `video-work/<slug>/receipts/`. Exactly eight gates write a receipt, as
      `<gate>.json` there on PASS: `css-collision.mjs`, `unfilled.mjs`, `motion-floor.mjs`
      (hashing `composition/index.html`) and `motion-pixels.mjs` (hashing the render), all
      required on every piece; `kit/run.mjs` on a full render and `scene-similarity.mjs`
      (hashing the 3D stills and every earlier still it compared), both required when a
      board row says 3D; `vo-check.mjs` and `mix.mjs`, required whenever `vo/*.mp3` files exist (or the
      treatment's audio mode says VO and `vo/lines.json` is written).
      The motion-pixels receipt must also be for the MP4 under review. Each receipt carries the sha256 of the files
      the gate judged, and a gate that FAILs or cannot measure deletes its receipt, so an
      edit after a PASS shows as `stale: <gate>` and a later fail shows as missing. The FAIL
      lists every missing or stale receipt; run those gates to a PASS and rebuild the pack.
      Never write a receipt by hand.
   7. **Second review on two fresh subagents.** The director never grades their own film
      alone, and one reviewer is not enough: a single reviewer once called real UI
      "invented". Hand `review/` to **two fresh subagents**, independently and in parallel,
      neither of which has seen this session, the brief, the boards discussion or the other's
      reply: each one's whole input is `review/prompt.md` and the files beside it. Save their
      replies verbatim to `video-work/<slug>/review/reply-a.md` and `reply-b.md`.
   8. **Verdict**:
      `node <plugin>/skills/video-direction/scripts/review-verdict.mjs video-work/<slug>/review/reply-a.md video-work/<slug>/review/reply-b.md`.
      Only that script's PASS counts, and it needs BOTH replies clean (a ledger line for
      every F-id, none `fail`, `unverified` or `NEW`, no numbered finding, last line exactly
      `PASS`); never read the replies and decide they are close enough. On disagreement it
      prints `reviewers disagree on F<n>`; look at that F-id's stills against `reference/`
      yourself, fix what is real, and never break the tie by picking the kinder reply. **A non-PASS goes back to the stage the finding
      names, never to the user**: F1 to stage 0 and the `[ui]` beats; F2 and F3 to the
      stage-1 claim line, the stage-1b concept and the piece's scene spec; F5 to the boards and the build (the opening
      beat's timing and its first frame's scale and contrast); F10 to the boards; F9 to the
      choreography columns; F4 (with `css-collision.mjs` re-run), F6 and F8 to the build; F7
      to the caption gate; F11, F13, F14 and F18 to the build (the template README states them as build rules); F12 to the caption gate; F15 to the scene spec beside the UI beats it must agree with; F16 and F17 to the boards and VO script; a NEW finding to whichever stage owns what it describes. Fix,
      then restart this checklist at step 1 and review again on two other fresh subagents.
      **Stopping rule (2026-11-29; fresh reviewers find new polish every round, so a loop
      with no end never converges):** the second round is a fix-check. Archive the first
      round's replies, re-pack with `review-pack.mjs <piece> --prior <that archive>`, and run
      the verdict with `--prior <piece>/review/prior-findings.md`: every earlier finding needs
      a passing `FIX<n>` line, every F-id is graded again, and only a `NEW` blocker fails
      (a `NEW` note is printed for the backlog and never fails). After the second round the
      film goes to the user with whatever is left listed plainly, pass or not; a third round
      runs only on the user's yes. A note that turns up on two films becomes a fix note. A
      missing product reference (`F1: unverified`) is fixed by supplying one, not by
      presenting anyway. No poster is baked and no ledger row is written on a non-PASS.
   9. **Only on PASS: bake the poster.** Pull the HOLD still (`beat<n>-hold`) of the
      boards' strongest beat (typically the resolve or hero moment) and save it as
      `video-work/<slug>/renders/poster.jpg`. The poster is always a settled frame, with its text fully in
      and no transition under way; never an in, out or mid-transition still. Bake it in as
      the MP4's first frame, because feeds and players use the first frame as the thumbnail:
      `node <plugin>/skills/video-direction/scripts/bake-poster.mjs video-work/<slug>/renders/<file>.mp4 video-work/<slug>/renders/poster.jpg`.
      It replaces frame 0 rather than adding one, so the frame count, duration and audio
      sync stay as rendered; it probes before and after and keeps the original if anything
      moved.
   10. **Then append the ledger row, once.** Append one row to the project's
      `style-ledger.md` using the template's exact columns (Date, Video, Tier, Style, Audio,
      Camera, Hero techniques, New capabilities tried, Destinations, Perf note): the piece's
      slug, its style and kind of audio/camera actually shipped, and the destinations it
      went to, including the **Rules used** column (the union of the piece's four
      choreography column names, excluding `hold`, `none` and `cut`, and the stamped
      `data-rule` names, comma-separated, deduplicated). One row per shipped piece, so a
      piece that loops through review gets one row at the end, not one per pass. No ledger
      on disk? Note it once (same posture as a missing brand-file section) and continue.
   11. **Close user-facing, never on bookkeeping.** Present the MP4 path, the poster, and a
      one-line QC summary, then end on the three options: **ship it** (done), **change X**
      (name the artifact the change routes to: `boards.md` for timing, `style.md` or
      `motion-brand.md` for the look, `treatment.md` for the idea, or `boards.md`'s
      choreography columns for motion, then re-run the motion critic; edit it and rebuild
      from that stage, through every gate after it and this whole checklist again), or
      **re-roll** (a look-level objection consumes the stage-4 re-roll bound; timing or
      content objections are a rebuild from the named artifact, not a re-roll). Add one
      line inviting them to post their first video to the repo's **"Show your first
      video"** GitHub Discussion, an invitation, not a demand.

### Structure check — scope it to the style's kind

Not every video is an argument. Run the check that fits:

- **Narrative styles** (product story, explainer, launch film, anything that makes a
  case over time): the **story-spine check**. Every beat carries a named role (setup /
  turn / transfer / bridge / evidence / thesis / resolve) and consecutive beats connect
  with "but" or "therefore," never "and then." Compress the ARGUMENT, not just the best
  lines — an evidence beat without its bridge floats.
- **Static / stacked-info styles** (a launch card, a price card, a stacked-info
  composition where the whole point is one held frame): a lighter **hierarchy check**
  instead. One idea per zone, a clear reading order (eye lands where it should first),
  and the punchline (price, CTA, date) lands LAST in the reading order. Do not force
  "but/therefore" onto a card that is not making an argument.

Decide which kind the chosen style is at stage 2 and state it, so the right check runs.

### Audio precedence

Teach the audio floor. No shipped video should be silent by accident. A bed or VO carries
mood and holds attention (ambient site loops excepted). **But the user's brand file
wins.** If `motion-brand.md` permits silent, a silent render is correct. Render it silent
and add a one-line note, then move on. Never lecture a user whose own brand chose silence,
and never block a render to go source a track they did not ask for.

**Three ways a video gets scored, in this order of precedence:**

1. **A drop-in track.** Any audio file already sitting in the piece's
   `composition/audio/` scores the render as-is. Check this folder first; if a track is
   there, use it and generate nothing.
2. **Local keyless models (the default).** HyperFrames ships optional local models for
   voice (`npx hyperframes tts`, Kokoro) and background music (MusicGen). No key, no
   account, nothing leaves the machine. This is the default path when no ElevenLabs key
   is set.
3. **ElevenLabs premium (the upgrade).** When the user's key is available
   (`ELEVENLABS_API_KEY` in the environment, or a key file the user points at, such as
   `sfx.mjs --key-file`) AND the treatment's audio mode is vo or music, generate studio VO or
   scored music via `references/audio-elevenlabs.md` (a self-contained recipe the skill
   runs against the user's own key, exactly like `references/telemetry.md`). This is
   bring-your-own-key. The key is never bundled and never leaves the user's machine.

The brand file's Audio section governs all three. Keyless-local stays the default when no
key is present; ElevenLabs is the upgrade chosen when the key is present and the treatment
calls for VO or scored music. Whichever tier runs, the note for a silent-by-brand render
still points the user at their options ("silent per brand; drop a track at
`composition/audio/`, generate one with `npx hyperframes tts`, or set `ELEVENLABS_API_KEY`
for studio audio").

## Build contract

- Camera on every scene where the style calls for one: cut to change ideas, move to
  direct attention within one idea. Eased push-ins, hold, never yo-yo. A static centered
  window may hold for at most one beat. **Punch-in framing is checked against WORLD
  BOUNDS, not just the focal point** — the viewport spans cx ± (halfWidth/scale),
  cy ± (halfHeight/scale) (plus any drift amplitude), and every edge must stay inside
  the surface being framed, or the void behind it shows. Verify with a still at the
  beat's dwell before rendering.
- **Scene clips carry the beat number and the stamps carry the rule.** Each beat's scene
  clip is `<section id="beat-<n>" class="clip" data-start data-duration>`; a declared
  transition out goes on it as `data-transition="<name>"` and the next clip's `data-start`
  begins before this one ends (the overlap window). Each scene's camera wrapper is
  `<div id="cam-beat-<n>" class="camera">`. Every element that instantiates a vocabulary
  rule carries both an `id` and `data-rule="<name>"`; the motion critic finds elements by
  id, so a stamp without an id is a fail.
- Camera moves are transform tweens on `#cam-beat-<n>` (scale, x, y, rotation); an opacity
  tween on the camera is not a move.
- Multi-panel scenes with content-level motion (typing, line-draws, traveling chips)
  may hold a static camera — the camera rule targets single-window screen-recording
  sameness, not composed diagram scenes.
- ONE ease/spring system declared once and reused for every entrance. Staggered reveals
  (nothing arrives all at once).
- **Text holds long enough to read.** Pace comes from motion and cuts, never from pulling
  text away early. Any line the viewer is meant to read stays fully visible and settled
  for 0.3s per word (never under 0.8s, even for a short label), counted from when the
  whole line is on screen until its exit starts. The motion critic measures it: each text
  element with an id (or inside one) is timed from the end of its own and its ancestors'
  entrances to the first tween that fades it out, or to its clip's end (the next clip's
  start when they overlap). Text that is only texture (a scrolling log, a background
  grid of labels) is not meant to be read; stamp it `data-texture` on the element or a
  wrapper and the critic skips it.
- Accent color carries MEANING (the metric, the state change, the price, the CTA),
  never decoration. Count accent uses per frame against the brand's scarcity rule.
  **Logo/wordmark exemption:** a persistent logo or wordmark that carries the accent
  (e.g. a colored "&" in the wordmark) is identity, not a competing accent, and is
  exempt from the per-frame count — PROVIDED it does not share a frame with a second
  meaning-bearing use of the same accent. When it would (the accent wordmark on the same
  card as the accent price), resolve it explicitly: hold the wordmark in a neutral/mono
  weight everywhere except the final resolve frame, where it becomes the single accent.
  State the resolution; do not leave two accents competing.
- Text on screen follows the brand's voice/type rules. Numbers shown must be true and
  sourced from the request or the brand's verified materials — never invented.
- **No real private data, anywhere.** Never carry secrets, API keys, tokens, internal
  hostnames or URLs, real customer or user names, email addresses, or other personal data
  into the treatment, the boards, the composition or the render. When a real interface
  (a `[ui]` beat, a screenshot, a recording) shows such data, swap in plausible fictional
  stand-ins and note each swap under the beat table in `boards.md`.
- Deterministic and seek-safe: single paused timeline, hard-set state at every scene
  boundary, no wall-clock or randomness.
- **Tween stamped and drawn elements by id.** The animation map measures a tween by its
  selector. A tween handed an element with no id (a generated SVG path, say) is measured as
  the first element of that tag in the document, so every such tween shares one box and they
  all read as colliding. Give generated elements an id and tween `"#that-id"`.
- **Anything over about 30% of the frame counts as colliding with the camera.** The map flags
  two tweens that overlap in time when one covers more than 30% of the other's box. A hero
  card that large cannot animate while its camera wrapper is moving: let the camera rest for
  the card's entrance or swap, and resume after. A large drawn outline is the same problem;
  draw it as separate lines.
- **A staged transition must not arrive empty.** When the old scene leaves and then the new
  one arrives, the new scene's first frames show only what is already visible in it. Let the
  scene's heading ride in with the transition instead of fading in afterwards, or the piece
  opens every beat on a near-empty frame (the pixel motion gate measures this).
- **No muddy double exposures.** A plain crossfade between two busy layouts stacks both
  at half opacity and reads as mud. Stagger it (the old content leaves, then the new
  content arrives) or dip through the background between them. The mid-transition still
  QC pulls is where this is checked.
- Camera and content tweens on the same element in the same window read as a collision in
  the animation map. Put the camera move on the camera wrapper and content motion on
  children, and stagger arrivals.
- **Start each camera phase before the content that moves under it.** The map compares two
  overlapping tweens by the earlier one's box, so a full-frame camera tween that starts
  first never collides with a child, while a child tween already running when a camera
  phase begins always does. The same holds for full-frame transition wrappers: end the
  camera move before a scene's out-transition starts, and let the old scene leave before
  the new one arrives rather than running both at once. For a deep close-up (the 4–12x
  open of `zoom-out-workspace-reveal`), size the camera wrapper so the focal point sits at
  its center; a wrapper scaled far off its own center reads as offscreen.

## Critic rubrics (run both before QC; they answer different questions)

- **Look critic** (after styleframes): anti-slop checklist — static centered window that
  never moves, style drift between scenes, default-font reflexes, decoration-only
  accent, more than the brand's allowed accent per frame, containers nested more than
  ~2 deep, off-register energy, and (once the mid-transition stills exist) a crossfade
  between two busy layouts that reads as a double exposure instead of staggering or
  dipping through the background. Compare the frame side-by-side with the style's canon
  reference if one is named (canon references live in `references/canon-deck.md` — the
  teardown for the archetype the piece anchors to), and against the brand constants, and
  name which anchor was used when the archetype has both a restrained and a **high-motion**
  anchor in `references/canon-deck.md`.
- **Timing critic** (after boards): every beat earns its seconds; cuts land on beat/VO
  boundaries; total fits the runtime budget; the hook lands inside 2 seconds; and — for
  narrative styles — the story spine holds (read the beats as a chain, flag "and then"
  joins and evidence beats whose setup was cut). For static/stacked styles, check the
  hierarchy instead: reading order and the punchline landing last. Then the stranger
  test, for every style: after one viewing, someone who has never heard of the thing
  knows what it is, who it is for, and how to get it. A beat that assumes the viewer
  already knows fails it.
- **VO check** (stage 3, once the VO exists): `scripts/vo-check.mjs`. A transcript, not a
  listen: every brand and key term heard as written.
- **CSS collision and unfilled gates** (end of build, before render):
  `scripts/css-collision.mjs` (no class or id styled twice as the sole selector with
  different rules) and `scripts/unfilled.mjs` (no template placeholder left). Source text,
  not an opinion.
- **Caption gate** (end of build, before render): `scripts/caption-check.mjs`. Geometry, not
  an opinion: no drawn element under a visible caption at any 0.25s sample.
- **Motion critic** (end of build, before render): `scripts/motion-floor.mjs`. A count, not
  an opinion: camera move per scene, declared rules that animate, distinct rules against the
  archetype floor, named transitions with overlap windows, a state change in every `[ui]`
  beat, dead zones under the cap, read time on every line that is not `data-texture`, and
  the animation map's own flags (offscreen, invisible, degenerate, collision). The floor per archetype is in `references/style-archetypes.md`; a
  brand may raise it in `motion-brand.md`'s Motion section and never lower it.
- **Pixel motion gate** (QC, on the rendered MP4): `scripts/motion-pixels.mjs`. A measurement
  of the file, not of the plan: frozen share against the same dead-zone cap, the longest
  single freeze, a beat that never moves, a render frozen end to end. The motion critic
  passing says the motion was declared; this says it reached the screen.
- **Second review** (QC, last before presenting): `scripts/review-pack.mjs`, two fresh
  subagentss, then `scripts/review-verdict.mjs` on both replies. Eyes that did not make the film,
  graded against every fix note by id; the verdict is parsed, never judged by the session
  that wants it to pass.

## Craft rules (earned in production; do not relearn them)

1. The generic look is a briefing failure, not a model limitation — vague direction gets
   the statistical average of the training set. The roster and the boards ARE the
   briefing; specificity is the whole job.
2. A house style is 2–3 signature motifs applied with system-level consistency.
   Consistency is the brand; the eased camera is the craft; the cold-open arc is the
   difference between a demo and a film.
3. Compress the argument, not just the best lines. A punchline pulled without its setup
   floats — cut whole beats, never a beat's connective tissue.
4. Music-driven cutting: choose the track before animating and align the first beat to a
   known grid time, then place cuts ON the grid by construction (pad the track head so
   beat one lands exactly on the first cut).
5. Accent carries meaning, never decoration. One meaning-bearing accent moment per
   frame; the eye should always know where the point is.
6. If a brand element performs (an ident, a chip, a character where the brand has one):
   the performed action correlates with the title taken literally, worn/silhouette-scale
   elements beat hand-scale ones, and the action should emit a visible effect that
   carries the verb.
7. The stills loop is how frames get directed: render, Read the image, art-direct your
   own frame, iterate. Long iteration counts are normal; budget for them by importance.
   A frame you never looked at is a frame you never directed.
8. Never gate the underlying content on the video — if the video is not ready, the
   content ships without it.
