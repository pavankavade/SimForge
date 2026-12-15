// Page-side half of the dungeon-explorer benchmark (scripts/explorer-bench/run.mjs injects it).
// Plain browser JS, no build step: `window.__simforgeBench.load()` and `.measure(ms, keys)`.
(() => {
  const pct = (xs, p) => {
    if (!xs.length) return 0;
    const s = [...xs].sort((a, b) => a - b);
    return s[Math.min(s.length - 1, Math.floor((p / 100) * s.length))];
  };
  const r2 = (v) => Math.round(v * 100) / 100;

  /** The `?perf` overlay under the FPS counter: "frame 6.9 ms · loop 2.1 ms", "120 draws · 340k tris", ... */
  const overlay = () => {
    const t = document.body.innerText;
    const num = (re) => {
      const m = t.match(re);
      return m ? Number(m[1]) : null;
    };
    return {
      fps: num(/(\d+) FPS/),
      loopMs: num(/loop ([\d.]+) ms/),
      draws: num(/(\d+) draws/),
      ktris: num(/([\d.]+)k tris/),
      lights: num(/(\d+) lights/),
      shaders: num(/(\d+) shaders/),
    };
  };

  /** Hold keys down (the game reads `code` on window keydown/keyup). */
  const hold = (codes, down) => {
    for (const code of codes) window.dispatchEvent(new KeyboardEvent(down ? "keydown" : "keyup", { code, key: code.replace(/^Key/, "").toLowerCase(), bubbles: true }));
  };

  window.__simforgeBench = {
    /** Page load: navigation timing and what came over the wire. */
    load() {
      const nav = performance.getEntriesByType("navigation")[0];
      const res = performance.getEntriesByType("resource");
      const sum = (f) => res.filter(f).reduce((a, e) => a + (e.transferSize || e.encodedBodySize || 0), 0);
      return {
        ttfbMs: nav ? r2(nav.responseStart) : null,
        domContentLoadedMs: nav ? r2(nav.domContentLoadedEventEnd) : null,
        requests: res.length,
        transferKB: r2(sum(() => true) / 1024),
        jsKB: r2(sum((e) => /\.m?js(\?|$)/.test(e.name)) / 1024),
        glbKB: r2(sum((e) => /\.glb(\?|$)/.test(e.name)) / 1024),
      };
    },
    /** Is the game up (the HUD's run clock showing, no loading screen)? */
    ready() {
      const t = document.body.innerText;
      return /Portals open|portals? (are )?open/i.test(t) && /loop [\d.]+ ms/.test(t);
    },
    /** Frames for `ms`: rAF intervals, long tasks, the game's own overlay, heap. `keys` are held meanwhile. */
    async measure(ms, keys = []) {
      const gaps = [];
      let longMs = 0;
      let longN = 0;
      const po = new PerformanceObserver((l) => {
        for (const e of l.getEntries()) {
          longMs += e.duration;
          longN++;
        }
      });
      try {
        po.observe({ type: "longtask", buffered: false });
      } catch {
        // no long-task API
      }
      const samples = [];
      const heap0 = performance.memory?.usedJSHeapSize ?? null;
      if (keys.length) hold(keys, true);
      const t0 = performance.now();
      let last = t0;
      let nextSample = t0 + 250;
      await new Promise((done) => {
        const tick = (now) => {
          gaps.push(now - last);
          last = now;
          if (now >= nextSample) {
            samples.push(overlay());
            nextSample += 250;
          }
          if (now - t0 < ms) requestAnimationFrame(tick);
          else done();
        };
        requestAnimationFrame(tick);
      });
      if (keys.length) hold(keys, false);
      po.disconnect();
      const elapsed = performance.now() - t0;
      const avg = (k) => {
        const v = samples.map((s) => s[k]).filter((x) => typeof x === "number");
        return v.length ? r2(v.reduce((a, b) => a + b, 0) / v.length) : null;
      };
      const heap1 = performance.memory?.usedJSHeapSize ?? null;
      return {
        seconds: r2(elapsed / 1000),
        rafFps: r2(gaps.length / (elapsed / 1000)),
        frameMs: { p50: r2(pct(gaps, 50)), p95: r2(pct(gaps, 95)), p99: r2(pct(gaps, 99)), max: r2(Math.max(...gaps)) },
        jank: { over33ms: gaps.filter((g) => g > 33.4).length, over50ms: gaps.filter((g) => g > 50).length },
        longTasks: { count: longN, totalMs: r2(longMs) },
        game: { fps: avg("fps"), loopMs: avg("loopMs"), draws: avg("draws"), ktris: avg("ktris"), lights: avg("lights"), shaders: avg("shaders") },
        heapMB: heap1 === null ? null : { start: r2(heap0 / 2 ** 20), end: r2(heap1 / 2 ** 20) },
      };
    },
  };
  return true;
})();
