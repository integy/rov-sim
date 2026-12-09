// Headless sweep: proves every mission is completable with the documented API,
// under randomized water. Each level is solved once per seed.
//   node test/levels.mjs
//   SEEDS=7,11,23,99 node test/levels.mjs
import { Rov } from '../js/rov.js';
import { LEVELS, Mission } from '../js/levels.js';
import { makeApi } from '../js/api.js';

const DT = 1 / 120;
const SEEDS = (process.env.SEEDS || '7,11,42,99').split(',').map(Number).filter((n) => !Number.isNaN(n));

// A representative "good" program per level, written against the same API the
// blocks compile to. If a level cannot be solved here, it cannot be solved in
// the browser either.
const PROGRAMS = {
  1: async (a) => { await a.diveTo(5); await a.wait(4.5); },
  2: async (a) => { await a.diveTo(5); await a.holdHeading(0); await a.reach(0, 18, 2.0); await a.stop(); },
  3: async (a) => {
    await a.ascendToAlt(1.5); await a.holdHeading(0);
    await a.reach(0, 15, 3.2); await a.reach(0, 30, 3.2); await a.reach(0, 45, 3.2);
    await a.stop();
  },
  4: async (a) => {
    for (const wp of [[12, 20, 6], [-8, 34, 8], [0, 48, 5]]) {
      await a.diveTo(wp[2], 0.6);
      await a.reach(wp[0], wp[1], 1.8);
    }
    await a.stop();
  },
  5: async (a) => {
    await a.ascendToAlt(2); await a.holdHeading(0);
    await a.reach(0, 20, 2.0); await a.reach(0, 45, 2.0); await a.reach(0, 70, 2.0);
    await a.stop();
  },
  6: async (a) => { await a.station(0, 25); await a.diveTo(6, 0.4); await a.wait(16); },
};

async function runLevel(level, seed) {
  const world = level.world();
  world.seed = seed;                    // pin the water so a failure is reproducible
  const rov = new Rov(world);
  rov.reset(level.start);
  const mission = new Mission(level);

  let resolveFrame = null;
  const yieldFrame = () => new Promise((r) => { resolveFrame = r; });

  const logs = [];
  const api = makeApi(rov, { yieldFrame, log: (m) => logs.push(m) });

  let finished = false, error = null;
  PROGRAMS[level.id](api)
    .then(() => { finished = true; })
    .catch((e) => { finished = true; error = e; });

  let steps = 0, curMin = Infinity, curMax = 0;
  const maxSteps = 120 * 400; // 400 s of sim time
  while (!finished && !mission.done && !mission.failed && steps < maxSteps) {
    rov.step(DT);
    mission.check({ ...rov.sensors, pos: rov.pos, collided: rov.collided, collisionWith: rov.collisionWith }, DT);
    curMin = Math.min(curMin, rov.currentSpeed);
    curMax = Math.max(curMax, rov.currentSpeed);
    steps++;
    const r = resolveFrame; resolveFrame = null; if (r) r();
    await new Promise((res) => setImmediate(res));
  }
  await new Promise((res) => setImmediate(res));

  return {
    id: level.id,
    name: level.name,
    seed,
    ok: mission.done,
    failed: mission.failed,
    reason: mission.reason,
    objectivesDone: `${mission.index}/${level.objectives.length}`,
    simTime: +rov.time.toFixed(1),
    pos: [+rov.pos.x.toFixed(1), +rov.pos.y.toFixed(1), +rov.pos.z.toFixed(1)],
    depth: +rov.depth.toFixed(2),
    alt: +rov.altitude.toFixed(2),
    curMin: +curMin.toFixed(2),
    curMax: +curMax.toFixed(2),
    error: error ? error.message : null,
  };
}

const results = [];
for (const lv of LEVELS) {
  for (const seed of SEEDS) results.push(await runLevel(lv, seed));
}

let allOk = 0;
for (const lv of LEVELS) {
  const rows = results.filter((r) => r.id === lv.id);
  const ok = rows.filter((r) => r.ok).length;
  if (ok === rows.length) allOk++;
  const curMin = Math.min(...rows.map((r) => r.curMin));
  const curMax = Math.max(...rows.map((r) => r.curMax));
  const tMax = Math.max(...rows.map((r) => r.simTime));
  console.log(
    `${ok === rows.length ? 'PASS' : 'FAIL'}  L${lv.id} ${lv.name.padEnd(6)} ` +
    `seeds ${ok}/${rows.length}  t<=${tMax}s  current ${curMin.toFixed(2)}-${curMax.toFixed(2)} m/s`
  );
  for (const r of rows.filter((x) => !x.ok)) {
    console.log(`        seed ${r.seed}: obj ${r.objectivesDone} t=${r.simTime}s ` +
      `pos=${JSON.stringify(r.pos)} depth=${r.depth} alt=${r.alt}` +
      (r.reason ? `  reason=${r.reason}` : '') + (r.error ? `  err=${r.error}` : ''));
  }
}
console.log(`\n${allOk}/${LEVELS.length} levels solvable across ${SEEDS.length} seeds (${SEEDS.join(',')})`);
process.exit(allOk === LEVELS.length ? 0 : 1);