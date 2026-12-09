# ROV-SIM · 水底機械人編程模擬器

**Live:** https://integy.github.io/rov-sim/

Browser-based ROV programming sim for teaching: Blockly blocks → async program → 3D underwater physics sim with mission objectives.

## Run

```bash
cd ~/.hermes/workspace/rov-sim
python3 -m http.server 8123
# open http://127.0.0.1:8123/
```

No build step. Everything is vendored (three.js r1xx module, Blockly, Blockly media) — works offline.

## Test

```bash
node test/levels.mjs     # headless: solves all 6 levels against the real physics + API
```

## Layout

| File | Role |
|---|---|
| `js/rov.js` | ROV physics, sonar raycast, collision, holds (depth/altitude/heading/station), current |
| `js/levels.js` | 6 mission definitions + `Mission` objective evaluator (sequential, hold timers, fail on collision) |
| `js/api.js` | Async control API (`diveTo`, `reach`, `station`, `waitUntil`…) shared by blocks and tests |
| `js/blocks.js` | Block definitions, toolbox, hand-written async JS generator |
| `js/ocean.js` | Three.js scene: seabed, gates, pipeline, rocks, bubbles, ROV model, 3 cameras |
| `js/app.js` | Wiring, run loop (120 Hz fixed step × speed), HUD, demos, `window.__sim` test hook |
| `test/levels.mjs` | Node headless solver per level |

## Missions

1. 定深懸停 — depth hold
2. 穿越閘門 — heading hold + forward sonar
3. 貼底巡航 — altitude hold over ridges
4. 聲納定位 — dead reckoning in low visibility
5. 管道檢查 — long straight run at 2 m altitude
6. 海流定點 — station keeping against 0.55 m/s current

## Status (2026-12-09)

Done & verified in a real browser:
- all 6 levels completable (headless `node` **and** in-page demo runs, 4× speed)
- Blockly → code → run path (dive/wait, while, if/else, log) — completes L1/L2
- collision failure, stop mid-run, progress pill/localStorage, 3-column desktop layout (1440×900) + stacked <940 px
- zero external network requests (Blockly media self-hosted, favicon added)

Not yet built:
- block workspace persistence (reload loses the student's program) / save-load-share JSON
- level locking + per-level tutorial overlay; hint is text-only
- scoring beyond par time (no stars/pass mark), no teacher view
- touch-friendly block drag on tablets (desktop-oriented)
- no git repo yet