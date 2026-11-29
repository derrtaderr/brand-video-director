# Explainer 16:9 starter

The starting composition for a Mechanism Explainer (or any narrative piece with product UI
and a 3D beat): 44.5s, 1920×1080, eight beats. It was derived from a shipped build and comes
out of the box passing `hyperframes check`, `css-collision.mjs` and the motion critic on the
placeholder boards in `boards.example.md`, and FAILING `unfilled.mjs` until every placeholder
(`{{...}}`, `example.com`, `assets/PLACEHOLDER-*`) is replaced. Every timing is deliberate.
Read the rules below before you move a tween.

| Beat | Role | What is in it |
|---|---|---|
| 1 | setup | headline outside the camera, a data card, one `--f` clock flip |
| 2 | turn | two cards, one `--load` tween drives a meter and three threshold flips |
| 3 | mechanism | optional 3D slot (`assets/PLACEHOLDER-3d-a.mp4`) under four 2D labels |
| 4 | step 1 + 2 | app shell, cursor + click ring, `--on` per option, item and toggle |
| 5 | step 3 | cursor presses the CTA (`--on` morph), rows flip, targets land |
| 6 | evidence | slammed claim, texture tiles, one `--v` count-up |
| 7 | payoff | optional 3D slot (`assets/PLACEHOLDER-3d-b.mp4`) under a legend from depth |
| 8 | thesis | brand shapes, wordmark, line, CTA |

## Start a piece from it

```bash
mkdir -p video-work/<slug>/composition
cp -R <plugin>/templates/explainer-16x9/{index.html,hyperframes.json,meta.json,package.json,assets} video-work/<slug>/composition/
cp <plugin>/templates/explainer-16x9/boards.example.md video-work/<slug>/boards.md
cp <plugin>/templates/explainer-16x9/style.example.md  video-work/<slug>/style.md
```

Then replace, in this order: the `:root` tokens (from `motion-brand.md`), every `{{...}}`
(copy, values, the `DATA` numbers at the top of the script, the brand-shape blocks), the
`.ico` placeholders (swap each `::after` square for an `<img>`), the wordmark spans in beat 8
(keep class `b8-wl` and ids `wl-n` on each piece of your SVG), the captions (retime to your
VO), and the two 3D clips.

**3D clips.** Both 3D slots are optional, and where 3D goes is decided by the piece's boards,
which follow its visual concept (SKILL.md stage 1b), not by this starter. Beats 3 and 7 are
where the example boards put a mechanism and a payoff; a piece whose concept puts 3D
elsewhere, or nowhere, moves or deletes the slots. `assets/PLACEHOLDER-3d-a.mp4` (9.4s) and
`assets/PLACEHOLDER-3d-b.mp4` (4.5s) are solid colour placeholders. Render the piece's own
scene (`kit/README.md`) under a new name, point the `src` at it, and delete the placeholder. Render at 1920×1080/30fps, at least as long as the `<video>`'s
`data-duration`, flat brand palette, no UI inside the 3D (labels stay 2D so they stay crisp).
A beat with no 3D clip: delete its wrapper and give the section a 2D background instead.

**Audio.** The template ships silent. Mix VO + bed + sfx into `audio/track.wav` and add
`<audio id="mix" src="audio/track.wav" data-start="0" data-duration="44.5" data-track-index="10" data-volume="1"></audio>`
as the last child of `#root`. Do not leave it in, commented or not, before the file exists:
`hyperframes check` reads the commented tag and fails with `audio_src_not_found`.

## The choreography rules

The HyperFrames animation map flags a **collision** when two tweens overlap in time and the
earlier one's box is more than 30% covered by the later one's. The motion critic fails on any
collision, offscreen, invisible or degenerate tween. These rules are how the template never
produces one, and each was paid for in a failed build.

1. **The camera moves only while its content is still, with one exception.** A
   `cam-beat-<n>` tween is full frame, so an element whose tween starts BEFORE the camera
   move and is still running when it starts is covered by it: a collision. Entrances finish,
   then the camera moves; the camera settles, then the cursor moves. The exception is rule 4:
   a small element may START during a camera move that is already running, because the map
   judges the earlier tween's box. Beats 3 and 7 rely on it: their slow camera drifts across
   the 3D clip while the labels enter on top.
2. **The next scene animates only after the previous `tx` has left.** Sections overlap so
   the transition has a window, but nothing in the new beat tweens until the old `tx-<n>`
   exit has finished.
3. **A state change is one property tween on one element.** `--f` flips a `.flip` pair
   (`.flip > :first-child {opacity:calc(1 - var(--f))}`), `--on` drives every part of a
   toggle or button, `--load` drives a meter and every threshold flip under it, `--v` drives
   a counter. Never two opacity tweens on two spans: they are two boxes on one spot, which is
   a collision.
4. **When two tweens must overlap, the bigger element's starts first.** The map judges the
   earlier tween's box, so a small label starting inside a running full-frame camera move is
   fine, and the reverse is a collision.
5. **Dip through the canvas into and out of 3D.** In: the 2D `tx` leaves, then the 3D
   wrapper's opacity tween starts, then the camera. Out: labels and camera finish, the
   wrapper fades to canvas, then the `tx` exits, then the next beat enters. Never crossfade
   a 3D clip over busy 2D.
6. **A transition's exit starts at the next beat's `data-start`.** The critic needs the
   stamped exit tween inside `[next start, this end]`. Starting it there also keeps the pass
   honest: the animation map reports tween times offset by the timeline's creation time
   (about 0.2 to 0.3s), and an exit placed before the window only passes while that offset
   lasts. The template passes with and without the offset.
7. **Read time.** Every readable line holds 0.3s per word (never under 0.8s) between the end
   of its entrance and the start of its exit. Lists the eye is not meant to read go in a
   `data-texture` wrapper.
8. **Cursor and click ring move with x/y only.** Left/top tweens fail lint. The cursor enters
   from a point already inside the settled frame; the ring is placed with `tl.set(x, y)`,
   pulses, and is hidden by a zero-length set before the state change it triggers (the
   `click()` helper).
9. **Framing keeps content above ~980px.** Captions sit at the bottom 40px. Use
   `F(px, py, S)` (puts canvas point `px,py` at frame centre at scale `S`) and check the
   lowest readable thing in each framing.

## Build rules from review

Each of these is a fix note the second review grades (`references/fix-notes.md`). Build to
them and the review has nothing to find.

1. **Headings clear every card by at least 40px (F11).** Measure from the heading's box to the
   nearest card, panel or table edge at 1920 wide, in the settled framing, not the entrance.
2. **A caption never repeats on-screen text verbatim (F12).** If the caption would say what the
   headline says, change one of them; the caption adds what the screen does not show.
3. **The cursor leaves or fades after its click lands (F13).** It never rests on the label it
   clicked. Move it off or fade it before the state change it triggered is read.
4. **The end lockup is vertically centred (F14).** Wordmark, line and address as one block,
   centred in the 1080 frame once beat 8 settles.
5. **3D outcomes match the UI scenes' outcomes (F15).** Whatever the UI shows blocked, allowed
   or counted, the 3D clip shows the same items in the same state and number.
6. **The buyer is named once (F16).** One headline, caption or VO line says who it is for; no
   other beat repeats it.
7. **The closing address reads at phone size and is offered as where to go (F17).** Large
   enough to read at 480px wide, high contrast, and said in the VO or shown with a line that
   sends the viewer there.
8. **The one thing each beat is about is at least 40px at 1920 (F18),** and the largest or most
   contrasting thing in its frame.

## The structure contract

- One ease system, `E` (entrances `power3.out`, camera `power2.inOut`, drifts `sine.inOut`).
- Sections are `id="beat-<n>" class="clip"` with `data-transition`; inside each, a
  `tx-<n>` wrapper (the transition) and a `cam-beat-<n>` camera.
- 3D videos are `<video class="clip">` inside UNTIMED wrappers at the root. Never nest a
  timed video inside a timed element.
- Every animating element the boards name carries `data-rule="<vocabulary name>"` and an
  `id`; the critic finds stamps by id.
- Every class is prefixed by scene (`b1-`, `b2-`, ...) except the shared primitives in the
  one marked block at the top of the `<style>`. A new scene gets a new prefix. Never restyle
  a primitive inside a scene block: `css-collision.mjs` fails a selector styled twice.

## Verify

Run from the project root (the folder holding `motion-brand.md` and `video-work/`):

```bash
(cd video-work/<slug>/composition && npx --yes hyperframes@0.8.98 check)
node <plugin>/skills/video-direction/scripts/css-collision.mjs video-work/<slug>/composition
node <plugin>/skills/video-direction/scripts/unfilled.mjs video-work/<slug>/composition
HYPERFRAMES_SKILL_BOOTSTRAP_DEPS=1 \
PRODUCER_HEADLESS_SHELL_PATH=$(find ~/.cache/hyperframes/chrome -name chrome-headless-shell -type f | head -1) \
node <plugin>/skills/video-direction/scripts/motion-floor.mjs --piece video-work/<slug> --brand motion-brand.md --ledger style-ledger.md
```

`unfilled.mjs` prints `UNFILLED <dir>: PASS|FAIL` and lists every `{{`, `example.com` and
`PLACEHOLDER-` left in `index.html` with its line number. It fails on the raw template on
purpose; it must pass before render.

`check` reports camera-crop `canvas_overflow` and `panel_out_of_canvas` lines as info, and
the composition-size and caption `clip`-class lines as warnings. Those are expected (the
camera pushes in past the card edges, and captions stay off `.clip` so the critic does not
read them as beats). Errors are not.
