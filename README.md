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
node test/levels.mjs                        # 6 levels × 4 seeds, randomized water
SEEDS=3,7,11,42,99,2024,555 node test/levels.mjs
```

## Controls

- **Right-drag** the 3D view to orbit around the ROV (works in every camera mode)
- **Wheel** zooms, **double-click** resets the view; 追尾 / 環繞 / 俯視 switch the framing
- **流箭** toggles the current arrows in the scene
- Left-drag is deliberately inert so it can never fight a right-drag

## Water

Every run gets a fresh random current (seeded, so a run is reproducible if pinned):
a mean flow per level plus 4 travelling sine lobes and a slow gust envelope
(`CurrentField` in `js/rov.js`). `turbulence` in a level world is an RMS speed in m/s
(e.g. L6: 0.55 m/s east + 0.3 RMS gusts). The ROV feels drag relative to the water,
the HUD shows live 水流/流向, sensor blocks expose both, and the bubbles drift with it.

56 arrows drift through the water showing direction (position) and speed (length + colour,
teal → orange). They sample the same `CurrentField` as the ROV, so what you see is what
pushes you; the 流箭 button hides them.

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
- all 6 levels completable (headless `node` **and** in-page demo runs, 4× speed) across 7 random-current seeds
- randomized water: mean current + turbulence + gusts, live HUD 水流/流向, sensor blocks, bubbles drift
- 56 drifting current arrows (direction + speed as length/colour) sampling the same field, toggleable
- right-drag orbit / wheel zoom / double-click reset in all 3 camera modes
- Blockly → code → run path (dive/wait, while, if/else, log) — completes L1/L2
- collision failure, stop mid-run, progress pill/localStorage, 3-column desktop layout (1440×900) + stacked <940 px
- zero external network requests (Blockly media self-hosted, favicon added)

Not yet built:
- block workspace persistence (reload loses the student's program) / save-load-share JSON
- level locking + per-level tutorial overlay; hint is text-only
- scoring beyond par time (no stars/pass mark), no teacher view
- touch-friendly block drag on tablets (desktop-oriented)
- no git repo yet