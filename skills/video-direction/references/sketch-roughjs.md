# Draft-to-finished with Rough.js

The move behind the Roundup archetype's signature: a thing arrives as a pencil sketch, then
becomes the real version in the same spot. In the choreography columns it is two names, an
Entrance of `svg-path-draw` and a State change of `scale-swap-transition`. This file is the
part neither of those recipes covers: making the sketch look hand-drawn, and keeping it
identical on every render.

[Rough.js](https://github.com/rough-stuff/rough) (MIT) draws shapes with a hand-drawn wobble.
It runs in the browser and needs no account or key.

## Load it

One script tag in the composition's `<head>`, pinned to a version, beside GSAP:

```html
<script src="https://cdn.jsdelivr.net/npm/roughjs@4.6.6/bundled/rough.js"></script>
```

## The three rules

1. **Always pass a `seed`.** Rough.js picks its wobble at random unless told otherwise, and a
   composition with unseeded randomness is not deterministic: a frame drawn twice differs,
   and the render flickers. Give every shape `seed: <a fixed number>`. With a seed, two
   renders of the same composition match frame for frame.
2. **Draw the sketch and the finished version from one shape list.** Keep each item's
   geometry as data (lines, ellipses, circles with their coordinates) and build both versions
   from it. Then the pencil drawing and the real one line up exactly when they swap, and a
   change to the drawing changes both.
3. **Build the sketch once, at load, before the timeline.** Rough.js returns ordinary SVG
   paths. Measure each with `getTotalLength()`, hide it with `stroke-dasharray` and
   `stroke-dashoffset`, and let the timeline tween the offset to zero. Nothing is drawn or
   randomised while the film plays.

## Recipe

```js
// One list per item. Both versions read it.
const SHAPES = [
  { t: "line", a: [310, 470, 310, 215] },             // x1, y1, x2, y2
  { t: "ellipse", a: [262, 372, 96, 34], rot: 28 },   // cx, cy, width, height
  { t: "circle", a: [310, 180, 54] },                 // cx, cy, diameter
];

// Pencil version. svg is an <svg id="b2-sketch" data-rule="svg-path-draw"> in the beat.
function sketch(svg, shapes, seed) {
  const rc = rough.svg(svg);
  const paths = [];
  shapes.forEach((s, i) => {
    const o = { seed: seed + i, roughness: 1.5, bowing: 1.2, stroke: "#4a463c", strokeWidth: 2.4 };
    const node = s.t === "line" ? rc.line(...s.a, o) : s.t === "circle" ? rc.circle(...s.a, o) : rc.ellipse(...s.a, o);
    if (s.rot) node.setAttribute("transform", `rotate(${s.rot} ${s.a[0]} ${s.a[1]})`);
    svg.appendChild(node);
    node.querySelectorAll("path").forEach((p) => {
      const len = p.getTotalLength();
      p.style.strokeDasharray = len;
      p.style.strokeDashoffset = len;
      p.style.fill = "none";
      paths.push(p);
    });
  });
  return paths;
}

// The pencil traces the shapes one after another...
const paths = sketch(document.querySelector("#b2-sketch"), SHAPES, 60);
paths.forEach((p, i) => tl.to(p, { strokeDashoffset: 0, duration: 0.45, ease: "power1.inOut" }, start + 0.45 + (1.25 * i) / paths.length));

// ...then the swap: the sketch shrinks away as the finished drawing pops in over it.
// #b2-real is a second <svg data-rule="scale-swap-transition"> in the same box, built from
// SHAPES with clean fills, set to opacity 0 and scale 0.9 before the timeline starts.
tl.to("#b2-sketch", { scale: 0.9, opacity: 0, duration: 0.25, ease: "power2.in" }, start + 2.25);
tl.to("#b2-real", { scale: 1, opacity: 1, duration: 0.5, ease: "back.out(1.8)" }, start + 2.35);
```

## Starting values

These are the values the test film used. They are a starting point, not a tested range; look
at a still of your own sketch before settling.

- `roughness: 1.5` and `bowing: 1.2`, which read as a confident pencil at 1080 wide.
- Stroke 2.4px in a warm dark grey (`#4a463c`), not pure black.
- About 1.25s to trace an item, a short rest, the swap at 2.25s into the beat, and the
  finished version on screen for the remaining 2s of a 4.8s beat.
- Give the finished version a small continuing move (a sway, a pulse, a count) until the beat
  leaves. Without one the frame sits still and the pixel motion gate measures it.

## What it has been tested on

A 26-second, four-item roundup for the example brand: `npx hyperframes check` passed with no
errors, the render passed the pixel motion gate at 2.7% frozen, and two separate renders
matched frame for frame at three sampled moments, one of them mid-sketch.
