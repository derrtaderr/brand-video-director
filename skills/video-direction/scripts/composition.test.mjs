import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { parseComposition, parseReadables, parseFrame } from "./composition.mjs";

const HTML = `
<div id="root" data-width="1920" data-height="1080">
  <section id="beat-1" class="clip" data-start="0" data-duration="4" data-transition="push-left">
    <div id="cam-beat-1" class="camera">
      <h1 id="h1" data-rule="press-release-spring">Every top model.</h1>
    </div>
  </section>
  <section id="beat-2" class="clip" data-start="3.5" data-duration="4.5">
    <div id="cam-beat-2" class="camera">
      <div id="picker" data-rule="cursor-ui-demo"></div>
      <div id="ripple" data-rule="cursor-click-ripple"></div>
    </div>
  </section>
  <section id="beat-3" class="clip" data-start="8" data-duration="3">
    <div id="wordmark" data-rule="press-release-spring"></div>
  </section>
</div>`;

test("parses clips, cameras, stamps and transitions in order", () => {
  const { clips } = parseComposition(HTML);
  assert.equal(clips.length, 3);
  assert.deepEqual(clips[0], { id: "beat-1", n: 1, start: 0, end: 4, transition: "push-left", cameraId: "cam-beat-1", stamps: [{ id: "h1", rule: "press-release-spring" }] });
  assert.equal(clips[1].transition, null);
  assert.deepEqual(clips[1].stamps.map((s) => s.rule), ["cursor-ui-demo", "cursor-click-ripple"]);
  assert.equal(clips[2].cameraId, null);
  assert.equal(clips[2].n, 3);
});

test("a stamp without an id is reported, not silently dropped", () => {
  const html = `<section id="beat-1" class="clip" data-start="0" data-duration="2"><div data-rule="press-release-spring"></div></section>`;
  const { clips, problems } = parseComposition(html);
  assert.equal(clips[0].stamps.length, 0);
  assert.match(problems[0], /data-rule="press-release-spring" has no id/);
});

test("hyphenated class names are not clips or cameras", () => {
  const html = `<section id="beat-1" class="clip" data-start="0" data-duration="2"><div id="cam-beat-1" class="world-map"></div><div id="x" class="clip-path" data-start="9" data-duration="1"></div></section>`;
  const { clips } = parseComposition(html);
  assert.equal(clips.length, 1);
  assert.equal(clips[0].cameraId, null);
});

test("camera is the element whose id is cam-<clip id>, not the first camera-class element", () => {
  const html = `<section id="beat-1" class="clip" data-start="0" data-duration="2"><div id="other" class="camera"></div><div id="cam-beat-1" class="camera"></div></section>`;
  assert.equal(parseComposition(html).clips[0].cameraId, "cam-beat-1");
});

test("a stray camera between clips is not attributed to the previous clip", () => {
  const html = `<section id="beat-1" class="clip" data-start="0" data-duration="2"></section><div id="stray-camera" class="camera"></div><section id="beat-2" class="clip" data-start="2" data-duration="2"></section>`;
  const { clips } = parseComposition(html);
  assert.equal(clips[0].cameraId, null);
  assert.equal(clips[1].cameraId, null);
});

test("the feature-beat template is a stamped [ui] beat with a camera", () => {
  const html = readFileSync(new URL("../../../templates/feature-beat/index.html", import.meta.url), "utf8");
  const { clips, problems } = parseComposition(html);
  assert.equal(problems.length, 0);
  assert.equal(clips.length, 1);
  assert.equal(clips[0].id, "beat-1");
  assert.equal(clips[0].cameraId, "cam-beat-1");
  const rules = clips[0].stamps.map((s) => s.rule);
  assert.ok(rules.includes("press-release-spring"));
  assert.ok(rules.includes("cursor-ui-demo"));
  assert.ok(rules.includes("cursor-click-ripple"));
});

test("readables: text belongs to its nearest id, with words and in-clip ancestors", () => {
  const html = `<section id="beat-1" class="clip" data-start="0" data-duration="4"><div id="cam-beat-1" class="camera"><div id="card"><h2 id="title">Seedlings, <em>monthly</em>.</h2><p class="body">Fern &amp; Field ships them</p></div></div></section>`;
  const readables = parseReadables(html);
  assert.deepEqual(readables, [
    { id: "title", clip: "beat-1", words: ["Seedlings,", "monthly"], ancestors: ["card"], texture: false },
    { id: "card", clip: "beat-1", words: ["Fern", "Field", "ships", "them"], ancestors: [], texture: false },
  ]);
});

test("readables: data-texture marks an element and everything inside it as texture", () => {
  const html = `<section id="beat-1" class="clip" data-start="0" data-duration="4"><div id="ticker" data-texture><span id="t1">rows rows rows</span></div><h1 id="h1">Read me</h1></section>`;
  const byId = Object.fromEntries(parseReadables(html).map((r) => [r.id, r]));
  assert.equal(byId.t1.texture, true);
  assert.equal(byId.h1.texture, false);
});

test("readables: a data-texture child without an id never adds words to its owner, wherever it sits", () => {
  const before = `<section id="beat-1" class="clip" data-start="0" data-duration="4"><div id="card">Two words<span data-texture>row row row row row row row row</span></div></section>`;
  const first = `<section id="beat-1" class="clip" data-start="0" data-duration="4"><div id="card"><span data-texture>row row row row row row row row</span>Two words</div></section>`;
  for (const html of [before, first]) {
    const [card] = parseReadables(html);
    assert.equal(card.id, "card");
    assert.deepEqual(card.words, ["Two", "words"], html);
    assert.equal(card.texture, false, "the owner's own text is still read");
  }
  const deep = `<section id="beat-1" class="clip" data-start="0" data-duration="4"><div id="card">Kept<div><ul data-texture><li><b>a b c d</b></li></ul></div></div></section>`;
  assert.deepEqual(parseReadables(deep)[0].words, ["Kept"]);
});

test("readables: text outside clips, in scripts and styles, and owned by no id is skipped", () => {
  const html = `<div id="persistent">Fern and Field</div><style>.a { color: red }</style><section id="beat-1" class="clip" data-start="0" data-duration="4"><p>no owner here</p><script>const x = "words";</script><br/><img src="a.png"><h1 id="h1">Kept</h1></section>`;
  assert.deepEqual(parseReadables(html).map((r) => [r.id, r.words]), [["h1", ["Kept"]]]);
});

test("readables: the feature-beat template's lines are all readable, none texture", () => {
  const html = readFileSync(new URL("../../../templates/feature-beat/index.html", import.meta.url), "utf8");
  const ids = parseReadables(html).map((r) => r.id);
  assert.ok(ids.includes("headline"));
  assert.ok(ids.includes("row-1"));
});

test("parseFrame reads the authored size off the root composition element", () => {
  assert.deepEqual(parseFrame('<div id="root" data-composition-id="main" data-start="0" data-width="1080" data-height="1350" data-duration="12">'), { width: 1080, height: 1350 });
});

test("parseFrame returns null when there is no root composition or no size on it", () => {
  assert.equal(parseFrame('<div id="root" data-width="1080" data-height="1350">'), null);
  assert.equal(parseFrame('<div id="root" data-composition-id="main">'), null);
});
