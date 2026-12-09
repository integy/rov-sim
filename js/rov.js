// ROV physics + sensors — pure ES module, no three.js, importable in Node.
// Frame: x = east, y = up, z = north. depth = -y. heading 0 = +z, 90 = +x (compass, clockwise).

export const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
export const rad = d => (d * Math.PI) / 180;
export const deg = r => ((r * 180) / Math.PI + 360) % 360;

// first-order lag toward target (used for thrusters and heading response)
const lag = (cur, target, dt, tau) => cur + (target - cur) * clamp(dt / tau, 0, 1);

// small deterministic PRNG so a run's water can be replayed if needed
function mulberry32(a) {
  return function () {
    a |= 0; a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// Ocean current: a steady mean plus smooth, spatially-varying turbulence.
// Each lobe is a travelling sine wave with its own direction, frequency and
// phase, so the flow wanders like real water instead of pulsing uniformly.
export class CurrentField {
  constructor(base = { x: 0, z: 0 }, { seed = 1, turbulence = 0 } = {}) {
    this.base = { x: +base.x || 0, z: +base.z || 0 };
    this.turbulence = Math.max(0, +turbulence || 0);
    const rnd = mulberry32((seed >>> 0) || 1);
    this.lobes = [];
    let norm = 0;
    for (let i = 0; i < 4; i++) {
      const ang = rnd() * Math.PI * 2;
      const amp = 0.55 + rnd() * 0.45;
      norm += amp;
      this.lobes.push({
        ux: Math.cos(ang), uz: Math.sin(ang),
        w: 0.07 + rnd() * 0.23,          // rad/s: 10–90 s per cycle
        p: rnd() * Math.PI * 2,
        kx: (rnd() - 0.5) * 0.07,        // spatial phase drift
        kz: (rnd() - 0.5) * 0.07,
        amp,
      });
    }
    this.norm = norm || 1;
    // slow gust envelope: 0.45–1.0 of the nominal turbulence
    this.gust = { w: 0.035 + rnd() * 0.03, p: rnd() * Math.PI * 2 };
    this.last = { x: this.base.x, z: this.base.z };
  }

  sample(t, x = 0, z = 0) {
    let dx = 0, dz = 0;
    for (const l of this.lobes) {
      const s = Math.sin(l.w * t + l.p + l.kx * x + l.kz * z);
      dx += l.ux * l.amp * s;
      dz += l.uz * l.amp * s;
    }
    const env = 0.62 + 0.38 * Math.sin(this.gust.w * t + this.gust.p);
    // CAL makes `turbulence` read as an RMS speed: 0.3 → ~0.3 m/s typical,
    // with gusts peaking near 2.5× that.
    const CAL = 4.2;
    const k = (this.turbulence * CAL * Math.max(0.15, env)) / this.norm;
    this.last = { x: this.base.x + dx * k, z: this.base.z + dz * k };
    return this.last;
  }
}

export function defaultWorld() {
  return {
    // flat seabed unless a level supplies terrain(x,z)
    terrain: () => -12,
    obstacles: [],      // [{type:'box', cx,cy,cz, hx,hy,hz} | {type:'sphere', cx,cy,cz, r}]
    current: { x: 0, z: 0 },
    // visibility / mood only; physics ignores these
    fog: 0.055,
    ambient: 0.55,
    startX: 0, startZ: 0,
  };
}

export class Rov {
  constructor(world = defaultWorld()) {
    this.world = world;
    // each attempt gets its own water unless the world pins a seed
    this.currentField = new CurrentField(world.current || { x: 0, z: 0 }, {
      seed: world.seed ?? ((Math.random() * 1e9) | 0),
      turbulence: world.turbulence ?? 0,
    });
    this.currentNow = { x: 0, z: 0 };
    this.pos = { x: 0, y: -1, z: 0 };
    this.vel = { x: 0, y: 0, z: 0 };
    this.heading = 0;       // deg
    this.pitch = 0;         // deg, + = nose up
    this.roll = 0;          // deg, cosmetic
    this.yawRate = 0;       // deg/s
    // commanded thruster levels, -1..1
    this.cmd = { surge: 0, sway: 0, heave: 0, yaw: 0 };
    this.actual = { surge: 0, sway: 0, heave: 0, yaw: 0 };
    this.armed = true;
    this.time = 0;
    this.collided = false;
    this.collisionWith = null;
    this.history = [];
    // controller targets (set by block API)
    this.hold = { depth: null, altitude: null, heading: null, station: null };
  }

  reset(pose = {}) {
    this.pos = { x: pose.x ?? 0, y: pose.y ?? -1, z: pose.z ?? 0 };
    this.vel = { x: 0, y: 0, z: 0 };
    this.heading = pose.heading ?? 0;
    this.pitch = 0; this.roll = 0; this.yawRate = 0;
    this.cmd = { surge: 0, sway: 0, heave: 0, yaw: 0 };
    this.actual = { surge: 0, sway: 0, heave: 0, yaw: 0 };
    this.time = 0;
    this.collided = false;
    this.collisionWith = null;
    this.history = [];
    this.hold = { depth: null, altitude: null, heading: null, station: null };
  }

  get depth() { return -this.pos.y; }
  get altitude() { return this.pos.y - this.world.terrain(this.pos.x, this.pos.z); }

  // current at the ROV right now (m/s, compass frame: x = east, z = north)
  get currentSpeed() { return Math.hypot(this.currentNow.x, this.currentNow.z); }
  get currentDir() { return this.currentSpeed < 0.02 ? 0 : deg(Math.atan2(this.currentNow.x, this.currentNow.z)); }

  // ---- sensors -------------------------------------------------------
  get sensors() {
    return {
      depth: this.depth,
      altitude: this.altitude,
      heading: this.heading,
      pitch: this.pitch,
      sonar: this.sonar(),
      vertical: this.vel.y,
      speed: Math.hypot(this.vel.x, this.vel.z),
      currentX: this.currentNow.x,
      currentZ: this.currentNow.z,
      currentSpeed: this.currentSpeed,
      currentDir: this.currentDir,
    };
  }

  forwardVec() {
    const h = rad(this.heading);
    return { x: Math.sin(h), z: Math.cos(h) };
  }
  rightVec() {
    const h = rad(this.heading);
    return { x: Math.cos(h), z: -Math.sin(h) };
  }

  // distance along the look direction to the nearest hard object (metres, max 30)
  sonar(maxRange = 30) {
    const f = this.forwardVec();
    const origin = { x: this.pos.x, y: this.pos.y, z: this.pos.z };
    let best = maxRange;
    for (const o of this.world.obstacles) {
      const t = this._rayHit(origin, f, o, maxRange);
      if (t !== null && t < best) best = t;
    }
    const ground = this._rayGround(origin, f, maxRange);
    if (ground !== null && ground < best) best = ground;
    return best;
  }

  _rayGround(o, f, maxRange) {
    // march the seabed: enough for teaching-grade sonar
    let prev = o.y - this.world.terrain(o.x, o.z);
    for (let t = 0.5; t <= maxRange; t += 0.5) {
      const p = { x: o.x + f.x * t, z: o.z + f.z * t };
      const h = this.world.terrain(p.x, p.z);
      const y = o.y + f.y * t;
      if (y <= h) {
        // bisect between t-0.5 and t
        let lo = t - 0.5, hi = t;
        for (let i = 0; i < 12; i++) {
          const mid = (lo + hi) / 2;
          const yy = o.y + f.y * mid;
          const hh = this.world.terrain(o.x + f.x * mid, o.z + f.z * mid);
          if (yy <= hh) hi = mid; else lo = mid;
        }
        return hi;
      }
      prev = y - h;
    }
    return null;
  }

  _rayHit(o, f, ob, maxRange) {
    if (ob.type === 'sphere') {
      const ox = o.x - ob.cx, oy = o.y - ob.cy, oz = o.z - ob.cz;
      const b = ox * f.x + oy * f.y + oz * f.z;
      const c = ox * ox + oy * oy + oz * oz - ob.r * ob.r;
      const disc = b * b - c;
      if (disc < 0) return null;
      const t = -b - Math.sqrt(disc);
      return t >= 0 && t <= maxRange ? t : null;
    }
    // axis-aligned box slab test (obstacles are axis aligned in every level)
    const min = { x: ob.cx - ob.hx, y: ob.cy - ob.hy, z: ob.cz - ob.hz };
    const max = { x: ob.cx + ob.hx, y: ob.cy + ob.hy, z: ob.cz + ob.hz };
    let tmin = 0, tmax = maxRange;
    for (const ax of ['x', 'y', 'z']) {
      const d = f[ax], o0 = o[ax];
      if (Math.abs(d) < 1e-9) {
        if (o0 < min[ax] || o0 > max[ax]) return null;
      } else {
        let t1 = (min[ax] - o0) / d, t2 = (max[ax] - o0) / d;
        if (t1 > t2) { const s = t1; t1 = t2; t2 = s; }
        tmin = Math.max(tmin, t1); tmax = Math.min(tmax, t2);
        if (tmin > tmax) return null;
      }
    }
    return tmin;
  }

  // ---- control -------------------------------------------------------
  setThrust(surge, sway, heave, yaw) {
    this.cmd.surge = clamp(surge, -1, 1);
    this.cmd.sway = clamp(sway, -1, 1);
    this.cmd.heave = clamp(heave, -1, 1);
    this.cmd.yaw = clamp(yaw, -1, 1);
  }
  stop() { this.setThrust(0, 0, 0, 0); this.clearHolds(); }

  clearHolds() { this.hold = { depth: null, altitude: null, heading: null, station: null }; }

  // ---- integration ---------------------------------------------------
  step(dt, opts = {}) {
    dt = Math.min(dt, 0.05);
    this.time += dt;
    // water moves: mean current + wandering turbulence, sampled where the ROV is
    this.currentNow = this.currentField.sample(this.time, this.pos.x, this.pos.z);

    // thruster lag (six thrusters, ~0.22 s time constant)
    this.actual.surge = lag(this.actual.surge, this.cmd.surge, dt, 0.22);
    this.actual.sway = lag(this.actual.sway, this.cmd.sway, dt, 0.22);
    this.actual.heave = lag(this.actual.heave, this.cmd.heave, dt, 0.22);
    this.actual.yaw = lag(this.actual.yaw, this.cmd.yaw, dt, 0.30);

    const f = this.forwardVec(), r = this.rightVec();

    // --- closed-loop holds (depth / altitude / heading) -----------------
    let heaveCmd = this.actual.heave;
    let yawCmd = this.actual.yaw;
    let surgeCmd = this.actual.surge;
    let swayCmd = this.actual.sway;

    if (this.hold.station) {
      const cur0 = this.currentNow;
      const kp = 0.55, maxV = 1.15;
      let dvx = clamp(kp * (this.hold.station.x - this.pos.x), -maxV, maxV) - cur0.x;
      let dvz = clamp(kp * (this.hold.station.z - this.pos.z), -maxV, maxV) - cur0.z;
      surgeCmd = clamp((f.x * dvx + f.z * dvz) / maxV, -1, 1);
      swayCmd = clamp((r.x * dvx + r.z * dvz) / maxV, -1, 1);
    }

    if (this.hold.depth !== null) {
      const err = this.hold.depth - this.depth;           // + = need deeper
      heaveCmd = clamp(-(err * 0.55 + this.vel.y * 1.15), -1, 1);
    } else if (this.hold.altitude !== null) {
      const err = this.hold.altitude - this.altitude;     // + = need higher
      heaveCmd = clamp(err * 0.55 - this.vel.y * 1.15, -1, 1);
    }
    if (this.hold.heading !== null) {
      let err = ((this.hold.heading - this.heading + 540) % 360) - 180;
      yawCmd = clamp(err * 0.045 - this.yawRate * 0.10, -1, 1);
    }

    // --- forces --------------------------------------------------------
    const drag = 0.85;                                   // linear drag per second
    const quad = 0.10;
    const thrustAcc = 1.35;                              // m/s^2 at full
    const buoyancy = 0.16;                               // net positive -> floats up

    let ax = (f.x * surgeCmd + r.x * swayCmd) * thrustAcc;
    let az = (f.z * surgeCmd + r.z * swayCmd) * thrustAcc;
    let ay = heaveCmd * thrustAcc;                       // +heave command = ascend in UI
    ay += buoyancy;

    // ocean current (steady mean + turbulence, sampled above)
    const cur = this.currentNow;

    const vx = this.vel.x - cur.x, vz = this.vel.z - cur.z;
    ax -= drag * vx + quad * vx * Math.abs(vx);
    az -= drag * vz + quad * vz * Math.abs(vz);
    ay -= drag * this.vel.y + quad * this.vel.y * Math.abs(this.vel.y);

    this.vel.x += ax * dt;
    this.vel.y += ay * dt;
    this.vel.z += az * dt;

    this.pos.x += this.vel.x * dt;
    this.pos.y += this.vel.y * dt;
    this.pos.z += this.vel.z * dt;

    // --- heading / attitude -------------------------------------------
    const yawAcc = 42 * yawCmd;                          // deg/s^2
    this.yawRate += yawAcc * dt;
    this.yawRate *= (1 - Math.min(0.9, 2.1 * dt));       // yaw damping
    this.heading = (this.heading + this.yawRate * dt + 360) % 360;

    // pitch follows vertical motion + nose-down when surging (keeps visuals honest)
    const pitchTarget = clamp(-this.vel.y * 12 - this.actual.surge * 6, -22, 22);
    this.pitch = lag(this.pitch, pitchTarget, dt, 0.45);
    this.roll = lag(this.roll, -this.actual.sway * 8, dt, 0.5);

    // --- seabed / surface contact --------------------------------------
    const ground = this.world.terrain(this.pos.x, this.pos.z);
    if (this.pos.y - 0.28 < ground) {
      this.pos.y = ground + 0.28;
      if (this.vel.y < 0) this.vel.y *= -0.15;
      this.vel.x *= 0.55; this.vel.z *= 0.55;
    }
    if (this.pos.y > 0) {                                // surfaced
      this.pos.y = 0;
      if (this.vel.y > 0) this.vel.y = 0;
    }

    // --- hard collisions ----------------------------------------------
    for (const o of this.world.obstacles) {
      const hit = o.type === 'sphere'
        ? this._insideSphere(o)
        : this._insideBox(o);
      if (hit) {
        this.collided = true;
        this.collisionWith = o.label || o.type;
        // push out along the shallowest axis
        if (o.type === 'sphere') {
          const dx = this.pos.x - o.cx, dy = this.pos.y - o.cy, dz = this.pos.z - o.cz;
          const d = Math.hypot(dx, dy, dz) || 1;
          const k = (o.r + 0.3) / d;
          this.pos.x = o.cx + dx * k; this.pos.y = o.cy + dy * k; this.pos.z = o.cz + dz * k;
        } else {
          const pen = {
            x: o.hx + 0.28 - Math.abs(this.pos.x - o.cx),
            y: o.hy + 0.28 - Math.abs(this.pos.y - o.cy),
            z: o.hz + 0.28 - Math.abs(this.pos.z - o.cz),
          };
          const ax = pen.x <= pen.y && pen.x <= pen.z ? 'x' : pen.y <= pen.z ? 'y' : 'z';
          const sign = Math.sign(this.pos[ax] - o[ax === 'x' ? 'cx' : ax === 'y' ? 'cy' : 'cz']) || 1;
          this.pos[ax] += sign * pen[ax];
        }
      }
    }

    this.history.push({ t: this.time, depth: this.depth, heading: this.heading, alt: this.altitude });
    if (this.history.length > 4000) this.history.shift();
  }

  _insideSphere(o) {
    const dx = this.pos.x - o.cx, dy = this.pos.y - o.cy, dz = this.pos.z - o.cz;
    return dx * dx + dy * dy + dz * dz < (o.r + 0.28) ** 2;
  }
  _insideBox(o) {
    return Math.abs(this.pos.x - o.cx) < o.hx + 0.28 &&
           Math.abs(this.pos.y - o.cy) < o.hy + 0.28 &&
           Math.abs(this.pos.z - o.cz) < o.hz + 0.28;
  }
}