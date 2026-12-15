# Dungeon explorer benchmark history

Written by `node scripts/explorer-bench/run.mjs` (see README.md). Medians per quality.

| date | label | commit | quality | playable s | idle fps | idle loop ms | walk fps | walk loop ms | p95 frame ms | jank >33ms | long tasks ms | draws | k tris | heap MB | file |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 2026-12-15 15:55 | before-engine-fixes | ea0b9df | high | 29.2 | 49.05 | 19.74 | 37.06 | 25.89 | 45.4 | 76 | 0 | 1660.25 | 9872.75 | 615.89 | 2026-12-15T15-55-42-before-engine-fixes.json |
| 2026-12-15 15:55 | before-engine-fixes | ea0b9df | low | 26.5 | 80.31 | 5.81 | 80.85 | 5.78 | 22.75 | 4 | 245.5 | 301.67 | 1225.32 | 612.67 | 2026-12-15T15-55-42-before-engine-fixes.json |
| 2026-12-15 16:37 | after-engine-fixes | f2bf74a | high | 30.2 | 48.6 | 19.78 | 34.81 | 28.4 | 42.6 | 63 | 0 | 1903.44 | 10030.38 | 620.58 | 2026-12-15T16-37-56-after-engine-fixes.json |
| 2026-12-15 16:37 | after-engine-fixes | f2bf74a | low | 29.6 | 81.15 | 6.06 | 82.06 | 7.29 | 25.6 | 0 | 0 | 311.5 | 1227.25 | 605.98 | 2026-12-15T16-37-56-after-engine-fixes.json |
