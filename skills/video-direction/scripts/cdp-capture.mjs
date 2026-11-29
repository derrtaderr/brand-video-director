// skills/video-direction/scripts/cdp-capture.mjs
// Full-page capture over the Chrome DevTools Protocol, with no dependency: Node's built-in
// WebSocket talks to the headless browser directly. The plain `--screenshot` flag never
// scrolls, so content that reveals on scroll (lazy images, scroll-triggered sections)
// captures blank. This scrolls to the bottom in steps, waits, scrolls back, then captures.
import { spawn } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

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

// Writes a full-page PNG to `png`. Resolves { height } or throws; the caller falls back.
export async function cdpCapture({ chrome, url, png, maxHeight = 16000, stepMs = 250, timeoutMs = 45000 }) {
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
      return { height };
    })();
    return await Promise.race([run, deadline]);
  } finally {
    clearTimeout(timer);
    client?.close();
    cleanup();
  }
}
