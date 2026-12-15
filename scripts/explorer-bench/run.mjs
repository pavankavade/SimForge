// Dungeon-explorer performance benchmark: launches Chrome with a throwaway profile (so no real save
// or account is touched, and nothing is throttled when the window is covered), loads the game
// straight into a fixed dungeon floor, and measures load, idle and walking. Results are saved as
// JSON under docs/benchmarks/explorer/ and appended to its history.md.
//
//   node scripts/explorer-bench/run.mjs --label before
//   node scripts/explorer-bench/run.mjs --url http://localhost:5395/ --label local --runs 1
//   node scripts/explorer-bench/run.mjs --compare docs/benchmarks/explorer/a.json docs/benchmarks/explorer/b.json
import { spawn, execSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const ROOT = process.cwd();
const OUT_DIR = path.join(ROOT, "docs", "benchmarks", "explorer");
const PAGE_JS = fs.readFileSync(path.join(ROOT, "scripts", "explorer-bench", "page-bench.js"), "utf8");

const args = process.argv.slice(2);
const opt = (name, d) => {
  const i = args.indexOf(`--${name}`);
  return i >= 0 ? args[i + 1] : d;
};

const SCENE = { seed: 1337, rooms: 8, theme: "verdant" };
const SETTLE_MS = 5000;
const STEPS = [
  { name: "idle", ms: 10_000, keys: [] },
  { name: "walkForward", ms: 8000, keys: ["KeyW"] },
  { name: "walkBack", ms: 8000, keys: ["KeyS"] },
];

const median = (xs) => {
  const v = xs.filter((x) => typeof x === "number").sort((a, b) => a - b);
  if (!v.length) return null;
  const m = Math.floor(v.length / 2);
  return v.length % 2 ? v[m] : Math.round(((v[m - 1] + v[m]) / 2) * 100) / 100;
};

// ---------------------------------------------------------------------------------------- compare
if (args.includes("--compare")) {
  const i = args.indexOf("--compare");
  const [a, b] = [args[i + 1], args[i + 2]].map((f) => JSON.parse(fs.readFileSync(f, "utf8")));
  console.log(`A: ${a.label} (${a.commit}, ${a.date})\nB: ${b.label} (${b.commit}, ${b.date})\n`);
  const rows = [];
  for (const q of Object.keys(a.summary)) {
    if (!b.summary[q]) continue;
    for (const k of Object.keys(a.summary[q])) {
      const x = a.summary[q][k];
      const y = b.summary[q][k];
      if (typeof x !== "number" || typeof y !== "number") continue;
      const pctd = x ? ((y - x) / x) * 100 : 0;
      rows.push({ quality: q, metric: k, A: x, B: y, change: `${pctd >= 0 ? "+" : ""}${pctd.toFixed(1)}%` });
    }
  }
  console.table(rows);
  process.exit(0);
}

// ----------------------------------------------------------------------------------------- chrome
function findChrome() {
  const given = opt("chrome", process.env.CHROME_PATH);
  const list = [
    given,
    "C:/Program Files/Google/Chrome/Application/chrome.exe",
    "C:/Program Files (x86)/Google/Chrome/Application/chrome.exe",
    path.join(process.env.LOCALAPPDATA ?? "", "Google/Chrome/Application/chrome.exe"),
    "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
    "/usr/bin/google-chrome",
    "/usr/bin/chromium",
  ].filter(Boolean);
  const hit = list.find((p) => fs.existsSync(p));
  if (!hit) throw new Error("Chrome not found: pass --chrome <path>");
  return hit;
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const VERBOSE = args.includes("--verbose");
const step = (s) => VERBOSE && process.stdout.write(`[${s}] `);

async function launch(width, height, port) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "simforge-bench-"));
  const proc = spawn(
    findChrome(),
    [
      `--remote-debugging-port=${port}`,
      `--user-data-dir=${dir}`,
      `--window-size=${width},${height}`,
      "--window-position=0,0",
      "--no-first-run",
      "--no-default-browser-check",
      "--disable-extensions",
      "--mute-audio",
      // Keep frames coming while the window is covered or in the background.
      "--disable-background-timer-throttling",
      "--disable-backgrounding-occluded-windows",
      "--disable-renderer-backgrounding",
      // Frames are not tied to this monitor's refresh: the game's own cap (100) is the ceiling.
      "--disable-gpu-vsync",
      "--disable-frame-rate-limit",
      "--enable-precise-memory-info",
      "about:blank",
    ],
    { stdio: "ignore" },
  );
  let wsUrl = null;
  for (let i = 0; i < 100 && !wsUrl; i++) {
    await sleep(200);
    try {
      const list = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json();
      wsUrl = list.find((t) => t.type === "page")?.webSocketDebuggerUrl ?? null;
    } catch {
      // not up yet
    }
  }
  if (!wsUrl) throw new Error("Chrome did not open its debugging port");
  let version = "";
  try {
    version = (await (await fetch(`http://127.0.0.1:${port}/json/version`)).json()).Browser;
  } catch {
    // unknown
  }
  const close = async () => {
    proc.kill();
    await sleep(800);
    try {
      fs.rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 500 });
    } catch {
      // Chrome still holds a file: the OS temp cleaner gets it later.
    }
  };
  return { wsUrl, version, close };
}

function cdp(wsUrl) {
  const ws = new WebSocket(wsUrl);
  let id = 0;
  const waiting = new Map();
  ws.onmessage = (e) => {
    const m = JSON.parse(e.data);
    if (m.id && waiting.has(m.id)) {
      const { ok, fail } = waiting.get(m.id);
      waiting.delete(m.id);
      if (m.error) fail(new Error(m.error.message));
      else ok(m.result);
    }
  };
  const ready = new Promise((r, j) => {
    ws.onopen = r;
    ws.onerror = j;
  });
  ws.onclose = () => {
    for (const { fail } of waiting.values()) fail(new Error("Chrome closed the debugging connection"));
    waiting.clear();
  };
  const send = (method, params = {}, timeoutMs = 120_000) =>
    new Promise((ok, fail) => {
      const n = ++id;
      const timer = setTimeout(() => {
        waiting.delete(n);
        fail(new Error(`${method} timed out`));
      }, timeoutMs);
      waiting.set(n, {
        ok: (v) => (clearTimeout(timer), ok(v)),
        fail: (e) => (clearTimeout(timer), fail(e)),
      });
      ws.send(JSON.stringify({ id: n, method, params }));
    });
  const evaluate = async (expression) => {
    const r = await send("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true });
    if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description ?? r.exceptionDetails.text);
    return r.result.value;
  };
  return { ready, send, evaluate, close: () => ws.close() };
}

// ------------------------------------------------------------------------------------------- runs
async function oneRun(baseUrl, quality, width, height, port) {
  const chrome = await launch(width, height, port);
  const c = cdp(chrome.wsUrl);
  await c.ready;
  await c.send("Page.enable");
  await c.send("Runtime.enable");
  try {
    const origin = new URL(baseUrl).origin;
    // A fresh guest with fixed graphics (no account: nothing is synced anywhere).
    await c.send("Page.navigate", { url: `${origin}/CREDITS.md` });
    await sleep(1500);
    const graphics = { quality, showFps: true, frameCap: 100, autoRes: false, showPerf: true, lookSens: 1, invertY: false, volume: 0 };
    await c.evaluate(`localStorage.clear(); localStorage.setItem("simforge.explorer.graphics.v1", ${JSON.stringify(JSON.stringify(graphics))}); true`);

    const q = new URLSearchParams({ seed: String(SCENE.seed), rooms: String(SCENE.rooms), theme: SCENE.theme, place: "dungeon", perf: "1" });
    const url = `${baseUrl}${baseUrl.includes("?") ? "&" : "?"}${q}`;
    await c.send("Page.addScriptToEvaluateOnNewDocument", { source: PAGE_JS });
    const t0 = Date.now();
    await c.send("Page.navigate", { url });
    let playableMs = null;
    for (let i = 0; i < 360; i++) {
      await sleep(500);
      const up = await c.evaluate("!!window.__simforgeBench && window.__simforgeBench.ready()").catch(() => false);
      if (up) {
        playableMs = Date.now() - t0;
        break;
      }
    }
    if (playableMs === null) throw new Error("the game never became playable (3 min)");
    step(`playable ${playableMs}`);
    const load = await c.evaluate("__simforgeBench.load()");
    // Shaders compile and textures upload in the first seconds: let them settle.
    const warmup = await c.evaluate(`__simforgeBench.measure(${SETTLE_MS})`);
    step("warmup");
    const steps = {};
    for (const s of STEPS) {
      steps[s.name] = await c.evaluate(`__simforgeBench.measure(${s.ms}, ${JSON.stringify(s.keys)})`);
      step(s.name);
    }
    const gl = await c.evaluate(`(() => {
      const g = document.createElement("canvas").getContext("webgl2");
      const x = g && g.getExtension("WEBGL_debug_renderer_info");
      return x ? g.getParameter(x.UNMASKED_RENDERER_WEBGL) : null;
    })()`);
    return { playableMs, load, warmup, steps, gpu: gl, browser: chrome.version };
  } finally {
    c.close();
    await chrome.close();
  }
}

function summarize(runs) {
  const pick = (f) => median(runs.map(f));
  const all = (f) => median(runs.map((r) => median(STEPS.map((s) => f(r.steps[s.name])))));
  return {
    playableMs: pick((r) => r.playableMs),
    transferKB: pick((r) => r.load.transferKB),
    warmupFps: pick((r) => r.warmup.game.fps),
    warmupLongTaskMs: pick((r) => r.warmup.longTasks.totalMs),
    idleFps: pick((r) => r.steps.idle.game.fps),
    idleLoopMs: pick((r) => r.steps.idle.game.loopMs),
    walkFps: pick((r) => r.steps.walkForward.game.fps),
    walkLoopMs: pick((r) => r.steps.walkForward.game.loopMs),
    frameP95Ms: all((s) => s.frameMs.p95),
    frameP99Ms: all((s) => s.frameMs.p99),
    jankOver33: all((s) => s.jank.over33ms),
    longTaskMs: all((s) => s.longTasks.totalMs),
    draws: all((s) => s.game.draws),
    ktris: all((s) => s.game.ktris),
    heapEndMB: pick((r) => r.steps.walkBack.heapMB?.end ?? null),
  };
}

const baseUrl = opt("url", "https://simforge-game.pages.dev/");
const label = opt("label", "run");
const runsN = Math.max(1, Number(opt("runs", "2")));
const qualities = opt("qualities", "high,low").split(",");
const width = Number(opt("width", "1600"));
const height = Number(opt("height", "900"));
const port = Number(opt("port", "9333"));

let commit = "unknown";
try {
  commit = execSync("git rev-parse --short HEAD", { cwd: ROOT }).toString().trim();
} catch {
  // not a checkout
}

const result = {
  label,
  date: new Date().toISOString(),
  url: baseUrl,
  commit,
  machine: { cpu: os.cpus()[0]?.model, cores: os.cpus().length, memGB: Math.round(os.totalmem() / 2 ** 30), platform: `${os.platform()} ${os.release()}` },
  scene: SCENE,
  window: { width, height },
  steps: STEPS.map((s) => ({ name: s.name, ms: s.ms, keys: s.keys })),
  runs: {},
  summary: {},
};

for (const q of qualities) {
  result.runs[q] = [];
  for (let i = 0; i < runsN; i++) {
    process.stdout.write(`${q} run ${i + 1}/${runsN}... `);
    let r;
    try {
      r = await oneRun(baseUrl, q, width, height, port);
    } catch (e) {
      console.log(`failed: ${e.message}`);
      result.failures = [...(result.failures ?? []), { quality: q, run: i + 1, error: String(e.message) }];
      continue;
    }
    result.runs[q].push(r);
    result.gpu ??= r.gpu;
    result.browser ??= r.browser;
    console.log(`playable ${(r.playableMs / 1000).toFixed(1)} s, idle ${r.steps.idle.game.fps} fps (loop ${r.steps.idle.game.loopMs} ms), walk ${r.steps.walkForward.game.fps} fps`);
  }
  if (result.runs[q].length) result.summary[q] = summarize(result.runs[q]);
}

fs.mkdirSync(OUT_DIR, { recursive: true });
const stamp = result.date.replace(/[:.]/g, "-").slice(0, 19);
const file = path.join(OUT_DIR, `${stamp}-${label.replace(/[^\w.-]+/g, "_")}.json`);
fs.writeFileSync(file, JSON.stringify(result, null, 2));

const hist = path.join(OUT_DIR, "history.md");
if (!fs.existsSync(hist)) {
  fs.writeFileSync(
    hist,
    "# Dungeon explorer benchmark history\n\nWritten by `node scripts/explorer-bench/run.mjs` (see README.md). Medians per quality.\n\n" +
      "| date | label | commit | quality | playable s | idle fps | idle loop ms | walk fps | walk loop ms | p95 frame ms | jank >33ms | long tasks ms | draws | k tris | heap MB | file |\n" +
      "| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |\n",
  );
}
for (const q of qualities) {
  const s = result.summary[q];
  if (!s) continue;
  const cell = (v) => (v === null || v === undefined ? "-" : v);
  fs.appendFileSync(
    hist,
    `| ${result.date.slice(0, 16).replace("T", " ")} | ${label} | ${commit} | ${q} | ${cell(s.playableMs && (s.playableMs / 1000).toFixed(1))} | ${cell(s.idleFps)} | ${cell(s.idleLoopMs)} | ${cell(s.walkFps)} | ${cell(s.walkLoopMs)} | ${cell(s.frameP95Ms)} | ${cell(s.jankOver33)} | ${cell(s.longTaskMs)} | ${cell(s.draws)} | ${cell(s.ktris)} | ${cell(s.heapEndMB)} | ${path.basename(file)} |\n`,
  );
}

console.log(`\nSaved ${path.relative(ROOT, file)}`);
console.table(result.summary);
