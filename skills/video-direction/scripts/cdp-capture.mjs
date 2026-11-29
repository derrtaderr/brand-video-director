// skills/video-direction/scripts/cdp-capture.mjs
// Full-page capture over the Chrome DevTools Protocol, with no dependency: Node's built-in
// WebSocket talks to the headless browser directly. The plain `--screenshot` flag never
// scrolls, so content that reveals on scroll (lazy images, scroll-triggered sections)
// captures blank. This scrolls to the bottom in steps, waits, scrolls back, then captures.
import { spawn } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { summariseSurfaces } from "./brand-from-scrape-core.mjs";

const WIDTH = 1920;
const VIEW_H = 1080;

function launch(chrome, timeoutMs) {
  const profile = mkdtempSync(join(tmpdir(), "scrape-cdp-"));
  const proc = spawn(chrome, ["--headless=new", "--disable-gpu", "--hide-scrollbars", "--no-first-run", "--no-default-browser-check", "--remote-debugging-port=0", `--user-data-dir=${profile}`, `--window-size=${WIDTH},${VIEW_H}`, "about:blank"], { stdio: ["ignore", "ignore", "pipe"] });
  const cleanup = () => {
    try {
      proc.kill("SIGKILL");
    } catch {}
    try {
      rmSync(profile, { recursive: true, force: true });
    } catch {}
  };
  const ws = new Promise((resolve, reject) => {
    let err = "";
    const t = setTimeout(() => reject(new Error("no DevTools endpoint within timeout")), timeoutMs);
    proc.on("error", (e) => (clearTimeout(t), reject(e)));
    proc.on("exit", (code) => (clearTimeout(t), reject(new Error(`browser exited (${code}) before DevTools was ready`))));
    proc.stderr.on("data", (d) => {
      err += d;
      const m = err.match(/DevTools listening on (ws:\/\/\S+)/);
      if (m) {
        clearTimeout(t);
        resolve(m[1]);
      }
    });
  });
  return { ws, cleanup };
}

function connect(url) {
  return new Promise((resolve, reject) => {
    const sock = new WebSocket(url);
    let id = 0;
    const pending = new Map();
    const listeners = [];
    sock.onerror = () => reject(new Error("DevTools socket error"));
    sock.onmessage = (ev) => {
      const msg = JSON.parse(typeof ev.data === "string" ? ev.data : Buffer.from(ev.data).toString());
      if (msg.id && pending.has(msg.id)) {
        const { res, rej } = pending.get(msg.id);
        pending.delete(msg.id);
        msg.error ? rej(new Error(`${msg.error.message}`)) : res(msg.result);
      } else if (msg.method) {
        for (const l of listeners) l(msg);
      }
    };
    sock.onopen = () =>
      resolve({
        send(method, params = {}, sessionId) {
          return new Promise((res, rej) => {
            pending.set(++id, { res, rej });
            sock.send(JSON.stringify({ id, method, params, ...(sessionId ? { sessionId } : {}) }));
          });
        },
        once(method, timeoutMs) {
          return new Promise((res) => {
            const t = setTimeout(() => res(null), timeoutMs);
            const l = (msg) => {
              if (msg.method !== method) return;
              clearTimeout(t);
              listeners.splice(listeners.indexOf(l), 1);
              res(msg.params);
            };
            listeners.push(l);
          });
        },
        close() {
          try {
            sock.close();
          } catch {}
        },
      });
  });
}

// Runs in the page: scroll down a viewport at a time (the page may grow as it loads),
// pause at each step so observers and lazy loaders fire, then return to the top.
const SCROLL = `(async () => {
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  const H = () => Math.max(document.body ? document.body.scrollHeight : 0, document.documentElement.scrollHeight);
  let y = 0;
  for (let i = 0; i < 60 && y < Math.min(H(), MAXH); i++) {
    y += Math.round(window.innerHeight * 0.8);
    window.scrollTo(0, y);
    await wait(STEP);
  }
  window.scrollTo(0, H());
  await wait(STEP * 2);
  window.scrollTo(0, 0);
  await wait(STEP * 2);
  return H();
})()`;

// Runs in the page, scrolled to the top: every element that paints an opaque background
// (with the index of its nearest opaque-background ancestor and its page area), and the fill
// and text colour of every visible button and link. brand-from-scrape-core.mjs turns this
// into canvas-by-area and accent-by-CTA.
const SURFACES = `(() => {
  const W = document.documentElement.clientWidth || window.innerWidth;
  const H = Math.max(document.body ? document.body.scrollHeight : 0, document.documentElement.scrollHeight);
  const alpha = (c) => {
    if (!c || c === "transparent") return 0;
    const m = c.match(/\\(([^)]*)\\)/);
    if (!m) return 1;
    const a = m[1].split(/[\\s,\\/]+/).filter(Boolean)[3];
    return a === undefined ? 1 : a.endsWith("%") ? parseFloat(a) / 100 : parseFloat(a);
  };
  const area = (el) => {
    const r = el.getBoundingClientRect();
    const x0 = Math.max(0, r.left), x1 = Math.min(W, r.right);
    const y0 = Math.max(0, r.top + window.scrollY), y1 = Math.min(H, r.bottom + window.scrollY);
    return Math.max(0, x1 - x0) * Math.max(0, y1 - y0);
  };
  const html = document.documentElement, body = document.body;
  const hs = getComputedStyle(html), bs = body ? getComputedStyle(body) : null;
  // The page canvas: the html background, else the body's (CSS propagates it), else white.
  const rootBg = alpha(hs.backgroundColor) >= 1 ? hs.backgroundColor : bs && alpha(bs.backgroundColor) >= 1 ? bs.backgroundColor : "rgb(255, 255, 255)";
  const nodes = [{ i: 0, parent: -1, bg: rootBg, area: W * H }];
  const idx = new Map([[html, 0]]);
  if (body) idx.set(body, 0);
  const all = body ? body.querySelectorAll("*") : [];
  for (let k = 0; k < all.length && nodes.length < 6000; k++) {
    const el = all[k];
    const cs = getComputedStyle(el);
    if (cs.visibility === "hidden" || cs.display === "none" || parseFloat(cs.opacity) === 0) continue;
    if (alpha(cs.backgroundColor) < 1) continue;
    const a = area(el);
    if (!a) continue;
    let p = el.parentElement;
    while (p && !idx.has(p)) p = p.parentElement;
    const i = nodes.length;
    nodes.push({ i, parent: p ? idx.get(p) : 0, bg: cs.backgroundColor, area: a });
    idx.set(el, i);
  }
  const actions = [];
  for (const el of document.querySelectorAll("a[href], button, [role=button], input[type=submit], input[type=button]")) {
    if (actions.length >= 600) break;
    const cs = getComputedStyle(el);
    if (cs.visibility === "hidden" || cs.display === "none" || !area(el)) continue;
    actions.push({ bg: cs.backgroundColor, color: cs.color });
  }
  return { nodes, actions };
})()`;

// Writes a full-page PNG to `png` and, given viewportDir, one JPEG per viewport as
// vp-<scrollY>.jpg. Resolves { height, surfaces, viewports } or throws; the caller falls back.
export async function cdpCapture({ chrome, url, png, viewportDir = null, maxHeight = 16000, stepMs = 250, timeoutMs = 60000 }) {
  const { ws, cleanup } = launch(chrome, 15000);
  let client;
  let timer;
  const deadline = new Promise((_, rej) => (timer = setTimeout(() => rej(new Error("capture timed out")), timeoutMs)));
  try {
    const run = (async () => {
      client = await connect(await ws);
      const { targetId } = await client.send("Target.createTarget", { url: "about:blank" });
      const { sessionId } = await client.send("Target.attachToTarget", { targetId, flatten: true });
      const s = (m, p) => client.send(m, p, sessionId);
      await s("Page.enable");
      await s("Emulation.setDeviceMetricsOverride", { width: WIDTH, height: VIEW_H, deviceScaleFactor: 1, mobile: false });
      const loaded = client.once("Page.loadEventFired", 20000);
      await s("Page.navigate", { url });
      await loaded;
      const r = await s("Runtime.evaluate", { expression: SCROLL.replace("MAXH", String(maxHeight)).replaceAll("STEP", String(stepMs)), awaitPromise: true, returnByValue: true });
      const height = Math.min(Math.max(Number(r?.result?.value) || VIEW_H, VIEW_H), maxHeight);
      const shot = await s("Page.captureScreenshot", { format: "png", captureBeyondViewport: true, clip: { x: 0, y: 0, width: WIDTH, height, scale: 1 } });
      writeFileSync(png, Buffer.from(shot.data, "base64"));
      // Live surfaces are a best effort: a page that throws here still has its capture.
      let surfaces = null;
      try {
        const sv = await s("Runtime.evaluate", { expression: SURFACES, returnByValue: true });
        if (sv?.result?.value) surfaces = summariseSurfaces(sv.result.value.nodes, sv.result.value.actions);
      } catch {}
      // One capture per viewport, scrolled in viewport-height steps. A pinned or scroll-driven
      // section shows its UI only while the page is scrolled into it, so the full-page capture
      // (taken at the top) and its slices come out near-blank there; these keep the real UI.
      const viewports = [];
      if (viewportDir) {
        mkdirSync(viewportDir, { recursive: true });
        let last = -1;
        for (let y = 0; y < height && viewports.length < Math.ceil(maxHeight / VIEW_H); y += VIEW_H) {
          const at = await s("Runtime.evaluate", { expression: `(async () => { window.scrollTo(0, ${y}); await new Promise((r) => setTimeout(r, ${stepMs})); await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))); return Math.round(window.scrollY); })()`, awaitPromise: true, returnByValue: true });
          const sy = Number(at?.result?.value ?? y);
          if (sy === last) break; // the page cannot scroll further: the last viewport is already saved
          last = sy;
          const shot = await s("Page.captureScreenshot", { format: "jpeg", quality: 85 });
          const name = `vp-${String(sy).padStart(5, "0")}.jpg`;
          writeFileSync(join(viewportDir, name), Buffer.from(shot.data, "base64"));
          viewports.push(name);
        }
        await s("Runtime.evaluate", { expression: "window.scrollTo(0, 0)" });
      }
      return { height, surfaces, viewports };
    })();
    return await Promise.race([run, deadline]);
  } finally {
    clearTimeout(timer);
    client?.close();
    cleanup();
  }
}
