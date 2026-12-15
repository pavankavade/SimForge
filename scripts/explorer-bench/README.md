# Dungeon explorer benchmark

A repeatable performance check of the game (live site or a local build).

```pwsh
node scripts/explorer-bench/run.mjs --label before-my-change        # live site, High + Low, 2 runs each
node scripts/explorer-bench/run.mjs --label after-my-change --runs 3
node scripts/explorer-bench/run.mjs --url http://localhost:5395/ --label local --runs 1 --qualities low
node scripts/explorer-bench/run.mjs --compare docs/benchmarks/explorer/<a>.json docs/benchmarks/explorer/<b>.json
```

## What it does

- Launches Chrome with a **throwaway profile** (`--user-data-dir` in the temp folder), so no real
  save, account or cloud sync is touched. Background/occlusion throttling and vsync are off, so the
  window can be covered and the game's own frame cap (100) is the ceiling.
- Plays as a fresh guest with fixed graphics (`quality` High or Low, `autoRes` off, `?perf` overlay on).
- Loads `?seed=1337&rooms=8&theme=verdant&place=dungeon&perf=1`: the same dungeon floor every time.
- Waits until the HUD shows "Portals open", settles 5 s (shader compiles), then measures:
  idle 10 s, walk forward (`W`) 8 s, walk back (`S`) 8 s.
- Per step: rAF fps and frame-time p50/p95/p99, jank (frames over 33/50 ms), long tasks, the game's
  overlay (fps, loop ms, draws, k tris, lights, shaders) and JS heap. Plus load timing and bytes.

`page-bench.js` is the in-page half (injected with `Page.addScriptToEvaluateOnNewDocument`).

## Results

Each run writes `docs/benchmarks/explorer/<date>-<label>.json` (every run, plus a median summary
per quality) and appends a row per quality to `docs/benchmarks/explorer/history.md`.

- Only compare runs from the same machine (the JSON records CPU, GPU and browser).
- Load time depends on the network and the CDN cache; fps, loop ms, draws and tris are the stable
  numbers. Use `--runs 3` for anything you want to keep.
- Pass `--verbose` to see each step as it finishes, `--chrome <path>` if Chrome is not found.
