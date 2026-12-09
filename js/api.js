// Control API shared by the block generator and the headless level tests.
// Every command is async and yields the simulation frame, so a block program
// reads top-to-bottom while the physics keeps running.

export function makeApi(rov, { yieldFrame, log = () => {} }) {
  const t = () => rov.time;
  let steps = 0;

  async function until(pred, maxSec, what) {
    const start = t();
    while (true) {
      await yieldFrame();
      if (pred()) return true;
      if (t() - start > maxSec) throw new Error(`超時：${what || '條件'}（${maxSec}s 內未達成）`);
    }
  }

  async function hold(sec) {
    const start = t();
    while (t() - start < sec) await yieldFrame();
  }

  const api = {
    // ---- sensor readers ------------------------------------------------
    depth: () => rov.depth,
    altitude: () => rov.altitude,
    heading: () => rov.heading,
    sonar: () => rov.sonar(),
    pitch: () => rov.pitch,
    speed: () => Math.hypot(rov.vel.x, rov.vel.z),
    currentSpeed: () => rov.currentSpeed,
    currentDir: () => rov.currentDir,
    time: () => rov.time,
    x: () => rov.pos.x,
    z: () => rov.pos.z,

    // ---- continuous holds ----------------------------------------------
    holdDepth(d) { rov.hold.depth = d; rov.hold.altitude = null; },
    holdAltitude(a) { rov.hold.altitude = a; rov.hold.depth = null; },
    holdHeading(deg) { rov.hold.heading = ((deg % 360) + 360) % 360; },
    station(x, z) { rov.hold.station = { x, z }; },
    clearHolds() { rov.clearHolds(); },

    // ---- closed-loop moves ---------------------------------------------
    async diveTo(d, tol = 0.25, maxSec = 40) {
      rov.hold.altitude = null;
      rov.hold.depth = d;
      await until(() => Math.abs(rov.depth - d) <= tol && Math.abs(rov.vel.y) < 0.25, maxSec, `下潛至 ${d} m`);
    },
    async ascendToAlt(a, tol = 0.25, maxSec = 40) {
      rov.hold.depth = null;
      rov.hold.altitude = a;
      await until(() => Math.abs(rov.altitude - a) <= tol, maxSec, `升至離底 ${a} m`);
    },
    async turnTo(deg, tol = 4, maxSec = 25) {
      const target = ((deg % 360) + 360) % 360;
      rov.hold.heading = target;
      await until(() => Math.abs(((rov.heading - target + 540) % 360) - 180) <= tol, maxSec, `轉至 ${deg}°`);
    },

    // ---- timed open-loop moves -----------------------------------------
    async forward(sec, power = 0.7) { rov.setThrust(power, rov.cmd.sway, rov.cmd.heave, rov.cmd.yaw); await hold(sec); },
    async backward(sec, power = 0.6) { rov.setThrust(-power, rov.cmd.sway, rov.cmd.heave, rov.cmd.yaw); await hold(sec); },
    async strafe(sec, power = 0.6) { rov.setThrust(rov.cmd.surge, power, rov.cmd.heave, rov.cmd.yaw); await hold(sec); },
    async ascend(sec, power = 0.6) { rov.hold.depth = null; rov.hold.altitude = null; rov.setThrust(rov.cmd.surge, rov.cmd.sway, power, rov.cmd.yaw); await hold(sec); },
    async descend(sec, power = 0.6) { rov.hold.depth = null; rov.hold.altitude = null; rov.setThrust(rov.cmd.surge, rov.cmd.sway, -power, rov.cmd.yaw); await hold(sec); },
    async yawBy(deg) { await api.turnTo(rov.heading + deg); },

    // ---- navigation helpers --------------------------------------------
    // dead-reckoning: point at the target, run forward, stop inside `tol`
    async reach(x, z, tol = 1.5, power = 0.75, maxSec = 90) {
      const start = t();
      rov.hold.station = null;
      rov.hold.heading = null;   // reach steers itself
      while (true) {
        const dx = x - rov.pos.x, dz = z - rov.pos.z;
        const dist = Math.hypot(dx, dz);
        if (dist <= tol) { rov.setThrust(0, 0, rov.cmd.heave, rov.cmd.yaw); return; }
        if (t() - start > maxSec) throw new Error(`超時：到 (${x}, ${z}) 失敗`);
        const bearing = (Math.atan2(dx, dz) * 180) / Math.PI;
        const err = ((bearing - rov.heading + 540) % 360) - 180;
        const yawCmd = Math.max(-1, Math.min(1, err * 0.03));
        const spd = Math.abs(err) > 40 ? 0.15 : Math.min(1, 0.35 + dist * 0.05) * power;
        rov.hold.station = null;
        rov.setThrust(spd, 0, rov.cmd.heave, yawCmd);
        await yieldFrame();
      }
    },

    // ---- loop plumbing -------------------------------------------------
    tick: () => yieldFrame(),
    guard: () => { if (++steps > 400000) throw new Error('迴圈次數過多（可能係無限迴圈）'); },
    async waitUntil(pred, maxSec = 120) { await until(pred, maxSec, '條件成立'); },

    async wait(sec) { rov.setThrust(0, rov.cmd.sway, rov.cmd.heave, rov.cmd.yaw); await hold(sec); },
    async stop() { rov.stop(); await yieldFrame(); },
    log(msg) { log(String(msg)); },
  };
  return api;
}