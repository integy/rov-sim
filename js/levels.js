// Mission definitions — pure data + objective evaluation, no three.js.
import { clamp } from './rov.js';

const flat = (y) => () => y;

// gentle sand ridges, deterministic
const ridged = (base, amp = 0.6) => (x, z) =>
  base + amp * Math.sin(x * 0.22) * Math.cos(z * 0.17) + amp * 0.5 * Math.sin(z * 0.41 + 1.3);

const gate = (z, halfWidth = 3, height = 6, label = 'gate') => ([
  { type: 'box', cx: -halfWidth - 0.4, cy: -12 + height / 2, cz: z, hx: 0.4, hy: height / 2, hz: 0.4, label },
  { type: 'box', cx: halfWidth + 0.4, cy: -12 + height / 2, cz: z, hx: 0.4, hy: height / 2, hz: 0.4, label },
  { type: 'box', cx: 0, cy: -12 + height, cz: z, hx: halfWidth + 0.4, hy: 0.35, hz: 0.4, label },
]);

export const LEVELS = [
  {
    id: 1,
    name: '定深懸停',
    tag: '入門',
    brief: 'ROV 正浮，唔畀指令會慢慢升上水面。下潛到 5 m，並穩定停留 4 秒。',
    hint: '用「下潛至 5 m」再「保持深度 5 m」，最後「等待 4 秒」。',
    concept: 'depth hold（深度閉環）',
    par: 22,
    start: { x: 0, y: -1, z: 0, heading: 0 },
    world: () => ({ terrain: flat(-14), obstacles: [], current: { x: 0, z: 0 }, turbulence: 0.12, fog: 0.06, ambient: 0.5 }),
    objectives: [
      { kind: 'depth', value: 5, tol: 0.5, hold: 4, label: '深度 5.0 m ±0.5 維持 4 秒' },
    ],
    maxRange: 25,
  },
  {
    id: 2,
    name: '穿越閘門',
    tag: '入門',
    brief: '保持 5 m 深度，向前穿過 18 m 外、闊 6 m 的閘門。閘柱撞到就任務失敗。',
    hint: '「保持深度 5 m」＋「保持航向 0°」＋「前進」直到過閘。聲納可以話你知距離。',
    concept: 'heading hold + 前向聲納',
    par: 35,
    start: { x: 0, y: -3, z: 0, heading: 0 },
    world: () => ({ terrain: flat(-12), obstacles: gate(18, 3, 6), current: { x: 0, z: 0 }, turbulence: 0.15, fog: 0.06, ambient: 0.5 }),
    objectives: [
      { kind: 'depth', value: 5, tol: 0.8, hold: 2, label: '先穩定在 5 m 深度' },
      { kind: 'reach', x: 0, z: 18, r: 3.0, label: '穿過 z = 18 m 的閘門' },
    ],
    failOnCollision: true,
    maxRange: 40,
  },
  {
    id: 3,
    name: '貼底巡航',
    tag: '初級',
    brief: '沿海底 1.5 m 高度飛越 3 道閘（z = 15 / 30 / 45）。海底有礁石，靠聲納避開。',
    hint: '用「保持離底高度 1.5 m」，唔好用固定深度 —— 海底有起伏。',
    concept: 'altitude hold（離底高度）',
    par: 75,
    start: { x: 0, y: -4, z: 0, heading: 0 },
    world: () => ({
      terrain: ridged(-12, 0.9),
      obstacles: [
        ...gate(15, 4, 7), ...gate(30, 4, 7), ...gate(45, 4, 7),
        { type: 'sphere', cx: 4.8, cy: -10.4, cz: 8, r: 1.5, label: 'rock' },
        { type: 'sphere', cx: -4.6, cy: -9.9, cz: 24, r: 1.9, label: 'rock' },
        { type: 'sphere', cx: 4.4, cy: -10.2, cz: 38, r: 1.4, label: 'rock' },
      ],
      current: { x: 0, z: 0 }, turbulence: 0.2, fog: 0.075, ambient: 0.45,
    }),
    objectives: [
      { kind: 'reach', x: 0, z: 15, r: 4.0, altitude: { value: 1.5, tol: 0.7 }, label: '1.5 m 高度通過第一道閘 (z=15)' },
      { kind: 'reach', x: 0, z: 30, r: 4.0, altitude: { value: 1.5, tol: 0.7 }, label: '通過第二道閘 (z=30)' },
      { kind: 'reach', x: 0, z: 45, r: 4.0, altitude: { value: 1.5, tol: 0.7 }, label: '通過第三道閘 (z=45)' },
    ],
    failOnCollision: true,
    maxRange: 70,
  },
  {
    id: 4,
    name: '聲納定位',
    tag: '中級',
    brief: '水濁到睇唔到景物。靠深度、航向同聲納，依次到 3 個座標點。',
    hint: '用「轉至航向」＋「前進」＋「到達 x/z」；深度用「下潛至」。',
    concept: 'dead reckoning / 目標導航',
    par: 95,
    start: { x: 0, y: -3, z: 0, heading: 0 },
    world: () => ({
      terrain: flat(-16),
      obstacles: [
        { type: 'sphere', cx: 6, cy: -10, cz: 12, r: 2.2, label: 'rock' },
        { type: 'sphere', cx: -5, cy: -9, cz: 26, r: 2.4, label: 'rock' },
      ],
      current: { x: 0, z: 0 }, turbulence: 0.22, fog: 0.16, ambient: 0.18,
    }),
    waypoints: [
      { x: 12, z: 20, depth: 6 },
      { x: -8, z: 34, depth: 8 },
      { x: 0, z: 48, depth: 5 },
    ],
    objectives: [
      { kind: 'reach', x: 12, z: 20, r: 2.5, depth: { value: 6, tol: 1.2 }, label: '到達 WP1 (12, 20)，深度 6 m' },
      { kind: 'reach', x: -8, z: 34, r: 2.5, depth: { value: 8, tol: 1.2 }, label: '到達 WP2 (-8, 34)，深度 8 m' },
      { kind: 'reach', x: 0, z: 48, r: 2.5, depth: { value: 5, tol: 1.2 }, label: '到達 WP3 (0, 48)，深度 5 m' },
    ],
    failOnCollision: true,
    maxRange: 80,
  },
  {
    id: 5,
    name: '管道檢查',
    tag: '中級',
    brief: '沿 60 m 輸油管道飛 2 m 高，通過 3 個檢查點。撞到管道即失敗。',
    hint: '管道由 z=10 到 z=70。「保持離底高度 2 m」＋「保持航向 0°」；到尾記住停。',
    concept: '長距離定高、直線保持',
    par: 105,
    start: { x: 0, y: -4, z: 0, heading: 0 },
    world: () => ({
      terrain: (x, z) => -12 + 0.35 * Math.sin(z * 0.09),
      obstacles: [
        { type: 'box', cx: 0, cy: -11.35, cz: 40, hx: 0.45, hy: 0.45, hz: 30, label: 'pipeline' },
        { type: 'sphere', cx: 4.2, cy: -10.8, cz: 22, r: 1.3, label: 'rock' },
        { type: 'sphere', cx: -4.4, cy: -10.6, cz: 52, r: 1.5, label: 'rock' },
      ],
      current: { x: 0.12, z: 0 }, turbulence: 0.25, fog: 0.085, ambient: 0.4,
    }),
    objectives: [
      { kind: 'reach', x: 0, z: 20, r: 3.0, altitude: { value: 2, tol: 0.8 }, label: '檢查點 1 (z=20)，離底 2 m' },
      { kind: 'reach', x: 0, z: 45, r: 3.0, altitude: { value: 2, tol: 0.8 }, label: '檢查點 2 (z=45)' },
      { kind: 'reach', x: 0, z: 70, r: 3.0, altitude: { value: 2, tol: 0.8 }, label: '檢查點 3 (z=70)' },
    ],
    failOnCollision: true,
    maxRange: 95,
  },
  {
    id: 6,
    name: '海流定點',
    tag: '高級',
    brief: '0.55 m/s 東向海流，仲有隨機陣風。停喺 (0, 25) 半徑 1.5 m 內，深度 6 m ±0.6，維持 8 秒。',
    hint: '「保持定點 0 25」會自動頂流；配合「保持深度 6 m」。開環前進一定被吹走。',
    concept: 'station keeping（抗流閉環）',
    par: 45,
    start: { x: -3, y: -3, z: 22, heading: 0 },
    world: () => ({
      terrain: flat(-14),
      obstacles: [{ type: 'sphere', cx: 5, cy: -9, cz: 30, r: 1.8, label: 'rock' }],
      current: { x: 0.55, z: 0 }, turbulence: 0.3, fog: 0.1, ambient: 0.35,
    }),
    objectives: [
      { kind: 'stay', x: 0, z: 25, r: 1.5, depth: { value: 6, tol: 0.6 }, hold: 8, label: '在 (0, 25)、6 m 深、1.5 m 內停留 8 秒' },
    ],
    maxRange: 40,
  },
];

// ---------------------------------------------------------------------
// Objective evaluator: sequential, with hold timers.
export class Mission {
  constructor(level) {
    this.level = level;
    this.world = level.world();
    this.index = 0;
    this.holdT = 0;
    this.done = false;
    this.failed = false;
    this.reason = '';
    this.elapsed = 0;
  }

  get current() { return this.level.objectives[this.index] || null; }

  check(state, dt) {
    if (this.done || this.failed) return this;
    this.elapsed += dt;

    if (this.level.failOnCollision && state.collided) {
      this.fail(`撞到 ${state.collisionWith || '障礙物'}`);
      return this;
    }
    const dist0 = Math.hypot(state.pos.x - this.level.start.x, state.pos.z - this.level.start.z);
    if (this.level.maxRange && dist0 > this.level.maxRange) {
      this.fail('超出纜線長度（離開起點太遠）');
      return this;
    }

    const o = this.current;
    if (!o) { this.done = true; return this; }

    const ok = this._satisfied(o, state);
    if (ok && (o.hold || 0) > 0) {
      this.holdT += dt;
      if (this.holdT >= o.hold) {
        this.index++; this.holdT = 0;
        if (this.index >= this.level.objectives.length) this.done = true;
      }
    } else if (ok) {
      this.index++; this.holdT = 0;
      if (this.index >= this.level.objectives.length) this.done = true;
    } else {
      this.holdT = 0;
    }
    return this;
  }

  _satisfied(o, s) {
    const near = (dx, dz, r) => Math.hypot(s.pos.x - dx, s.pos.z - dz) <= r;
    const depthOk = (spec) => !spec || Math.abs(s.depth - spec.value) <= spec.tol;
    const altOk = (spec) => !spec || Math.abs(s.altitude - spec.value) <= spec.tol;

    switch (o.kind) {
      case 'depth':
        return Math.abs(s.depth - o.value) <= o.tol;
      case 'altitude':
        return Math.abs(s.altitude - o.value) <= o.tol;
      case 'heading':
        return Math.abs(((s.heading - o.value + 540) % 360) - 180) <= o.tol;
      case 'reach':
        return near(o.x, o.z, o.r) && depthOk(o.depth) && altOk(o.altitude);
      case 'stay':
        return near(o.x, o.z, o.r) && depthOk(o.depth) && altOk(o.altitude);
      case 'surface':
        return s.depth <= 0.4;
      default:
        return false;
    }
  }

  fail(reason) { this.failed = true; this.reason = reason; }

  get progress() {
    const n = this.level.objectives.length;
    const o = this.current;
    const fraction = o && o.hold ? clamp(this.holdT / o.hold, 0, 1) : 0;
    return clamp((this.index + fraction) / n, 0, 1);
  }
}