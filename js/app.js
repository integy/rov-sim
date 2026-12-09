// ROV-SIM app: wiring, run loop, HUD, verification hook.
import { Rov } from './rov.js';
import { LEVELS, Mission } from './levels.js';
import { makeApi } from './api.js';
import { buildScene } from './ocean.js';
import { defineBlocks, TOOLBOX, generate, variableDecls } from './blocks.js';

const $ = (id) => document.getElementById(id);
const B = window.Blockly;

// ---------------------------------------------------------------- state
const state = {
  levelIndex: 0,
  rov: null,
  mission: null,
  running: false,
  speed: 2,
  camera: 'chase',
  frameWaiters: [],
  token: null,
  logs: [],
  done: loadProgress(),
};

function loadProgress() {
  try { return JSON.parse(localStorage.getItem('rovsim-progress') || '{}'); } catch { return {}; }
}
function saveProgress() {
  try { localStorage.setItem('rovsim-progress', JSON.stringify(state.done)); } catch {}
}

// ---------------------------------------------------------------- scene
const scene = buildScene($('scene'));
const stage = $('scene').parentElement;

function fit() {
  const r = stage.getBoundingClientRect();
  scene.resize(Math.max(1, Math.floor(r.width)), Math.max(1, Math.floor(r.height)));
}
new ResizeObserver(fit).observe(stage);
window.addEventListener('resize', fit);

// ---------------------------------------------------------------- blockly
defineBlocks();

const workspace = B.inject('blocklyDiv', {
  toolbox: TOOLBOX,
  renderer: 'zelos',
  grid: { spacing: 24, length: 3, colour: '#123a48', snap: true },
  zoom: { controls: true, wheel: true, startScale: 0.82, maxScale: 1.6, minScale: 0.45 },
  move: { scrollbars: true, drag: true, wheel: true },
  trashcan: true,
  media: './vendor/blockly/media/',
  theme: makeTheme(),
});

function makeTheme() {
  const base = B.Themes?.Zelos || B.Themes?.Classic;
  if (!base) return undefined;
  try {
    return B.Theme.defineTheme('rovsim', {
      name: 'rovsim',
      base,
      componentStyles: {
        workspaceBackgroundColour: '#061820',
        toolboxBackgroundColour: '#071c25',
        toolboxForegroundColour: '#cfe8f2',
        flyoutBackgroundColour: '#08202a',
        flyoutForegroundColour: '#cfe8f2',
        flyoutOpacity: 0.98,
        scrollbarColour: '#1d4a5e',
        insertionMarkerColour: '#35d6c0',
        insertionMarkerOpacity: 0.4,
      },
      fontStyle: { family: 'system-ui, sans-serif', size: 11 },
    });
  } catch { return base; }
}

setTimeout(() => {
  try { workspace.getToolbox()?.selectItemByPosition(0); } catch {}
}, 350);

new ResizeObserver(() => B.svgResize(workspace)).observe($('blocklyDiv'));

// ---------------------------------------------------------------- level UI
function renderPills() {
  const nav = $('levelPills');
  nav.innerHTML = '';
  LEVELS.forEach((lv, i) => {
    const b = document.createElement('button');
    b.className = 'lv' + (i === state.levelIndex ? ' active' : '') + (state.done[lv.id] ? ' done' : '');
    b.textContent = `${lv.id}. ${lv.name}`;
    b.onclick = () => loadLevel(i);
    nav.appendChild(b);
  });
}

function renderMission() {
  const lv = LEVELS[state.levelIndex];
  $('missionTag').textContent = lv.tag;
  $('missionName').textContent = lv.name;
  $('missionBrief').textContent = lv.brief;
  $('missionConcept').textContent = lv.concept;
  $('missionHint').textContent = lv.hint;
  const ol = $('objectiveList');
  ol.innerHTML = '';
  lv.objectives.forEach((o, i) => {
    const li = document.createElement('li');
    li.textContent = o.label;
    li.dataset.i = i;
    ol.appendChild(li);
  });
  updateObjectives();
}

function updateObjectives() {
  const m = state.mission;
  if (!m) return;
  const items = $('objectiveList').children;
  for (let i = 0; i < items.length; i++) {
    const li = items[i];
    li.className = i < m.index ? 'done' : i === m.index ? 'active' : '';
  }
  $('progressPill').textContent = `${Math.round(m.progress * 100)}%`;
}

// ---------------------------------------------------------------- load
function loadLevel(i, keepProgress = true) {
  stopRun(true);
  state.levelIndex = i;
  const lv = LEVELS[i];
  state.mission = new Mission(lv);
  lv._world = state.mission.world;
  state.rov = new Rov(lv._world);
  state.rov.reset(lv.start);

  scene.loadWorld(lv, state.rov);
  scene.setFlowVisible($('flowBtn').classList.contains('on'));
  renderPills();
  renderMission();
  setStatus('待命', '');
  fit();
  clearConsole();
  log(`載入 L${lv.id}「${lv.name}」`, 'sys');
  if (keepProgress && state.done[lv.id]) log('你之前已完成此任務 ✓', 'ok');
}

// ---------------------------------------------------------------- run loop
function setStatus(text, cls) {
  const p = $('statusPill');
  p.textContent = text;
  p.className = 'pill' + (cls ? ' ' + cls : '');
}

function log(msg, cls = '') {
  state.logs.push({ msg, cls });
  const el = $('console');
  const d = document.createElement('div');
  if (cls) d.className = cls;
  d.textContent = `› ${msg}`;
  el.appendChild(d);
  el.scrollTop = el.scrollHeight;
}
function clearConsole() { $('console').innerHTML = ''; state.logs = []; }

function resetRunState() {
  const lv = LEVELS[state.levelIndex];
  state.mission = new Mission(lv);
  lv._world = state.mission.world;
  state.rov = new Rov(lv._world);
  state.rov.reset(lv.start);
  scene.loadWorld(lv, state.rov);
  state.frameWaiters = [];
  renderMission();
}

function stopRun(silent = false) {
  if (state.token) state.token.stopped = true;
  state.token = null;
  state.running = false;
  const waiters = state.frameWaiters.splice(0);
  for (const w of waiters) w.reject(new Error('__STOP__'));
  $('runBtn').disabled = false;
  $('stopBtn').disabled = true;
  if (!silent) { setStatus('已停止', ''); log('已停止', 'sys'); }
}

// `new Function` bodies are sync — block programs are async, so use the
// async function constructor (await at top level of the body).
const AsyncFunction = Object.getPrototypeOf(async function () {}).constructor;

async function run() {
  if (state.running) return;
  resetRunState();
  clearConsole();
  state.running = true;
  state.token = { stopped: false };
  $('runBtn').disabled = true;
  $('stopBtn').disabled = false;
  setStatus('執行中', 'run');
  log('開始執行', 'sys');

  const token = state.token;
  const yieldFrame = () => new Promise((resolve, reject) => {
    if (token.stopped) return reject(new Error('__STOP__'));
    state.frameWaiters.push({ resolve, reject });
  });

  const api = makeApi(state.rov, { yieldFrame, log: (m) => log(m) });

  let code = '';
  try {
    code = `${variableDecls(workspace)}\n${generate(workspace)}`;
    $('codeView').textContent = code || '// （工作區未有積木）';
    const fn = new AsyncFunction('rov', `"use strict";\n${code}\n`);
    await fn(api);
    if (!token.stopped) finishRun(true);
  } catch (err) {
    if (err && err.message === '__STOP__') return;
    log(`錯誤：${err.message}`, 'err');
    setStatus('程式錯誤', 'fail');
    state.running = false;
    state.token = null;
    $('runBtn').disabled = false;
    $('stopBtn').disabled = true;
  }
}

function finishRun(programEnded) {
  state.running = false;
  state.token = null;
  const waiters = state.frameWaiters.splice(0);
  for (const w of waiters) w.resolve();
  $('runBtn').disabled = false;
  $('stopBtn').disabled = true;

  if (state.mission.done) {
    setStatus('任務完成', 'ok');
    log(`任務完成！用時 ${state.rov.time.toFixed(1)} s（標準 ${LEVELS[state.levelIndex].par} s）`, 'ok');
    toast(`✓ L${LEVELS[state.levelIndex].id}「${LEVELS[state.levelIndex].name}」完成`);
    state.done[LEVELS[state.levelIndex].id] = true;
    saveProgress();
    renderPills();
  } else if (state.mission.failed) {
    setStatus('任務失敗', 'fail');
    log(`失敗：${state.mission.reason}`, 'err');
    toast(`任務失敗 — ${state.mission.reason}`, true);
  } else {
    setStatus('程式結束', 'fail');
    log(`程式已結束，但任務未完成（${state.mission.index}/${LEVELS[state.levelIndex].objectives.length} 個目標）`, 'err');
  }
}

function toast(msg, bad = false) {
  const t = $('toast');
  t.textContent = msg;
  t.className = 'toast show' + (bad ? ' bad' : '');
  clearTimeout(toast._t);
  toast._t = setTimeout(() => { t.className = 'toast' + (bad ? ' bad' : ''); }, 3600);
}

// ---------------------------------------------------------------- physics frame
const FIXED = 1 / 120;
let last = performance.now();
let acc = 0;
let hudClock = 0;

function frame(now) {
  const dt = Math.min(0.1, (now - last) / 1000);
  last = now;

  if (state.running) {
    acc += dt * state.speed;
    let steps = 0;
    while (acc >= FIXED && steps < 60) {
      state.rov.step(FIXED);
      if (state.mission) {
        state.mission.check({
          ...state.rov.sensors,
          pos: state.rov.pos,
          collided: state.rov.collided,
          collisionWith: state.rov.collisionWith,
        }, FIXED);
        if (state.mission.done || state.mission.failed) { finishRun(false); break; }
      }
      acc -= FIXED;
      steps++;
    }
    // release one frame to the running program
    const waiters = state.frameWaiters.splice(0);
    for (const w of waiters) w.resolve();

    hudClock += dt;
    if (hudClock > 0.08) { hudClock = 0; updateHUD(); }
  } else {
    acc = 0;
  }

  scene.update(dt, state.rov, { camera: state.camera });
  requestAnimationFrame(frame);
}

function updateHUD() {
  const r = state.rov;
  $('tDepth').textContent = r.depth.toFixed(1);
  $('tAlt').textContent = r.altitude.toFixed(1);
  $('tHeading').textContent = Math.round(r.heading);
  const s = r.sonar();
  $('tSonar').textContent = s >= 29.9 ? '—' : s.toFixed(1);
  $('tSpeed').textContent = Math.hypot(r.vel.x, r.vel.z).toFixed(1);
  $('tCurrent').textContent = r.currentSpeed.toFixed(2);
  $('tCurrentDir').textContent = Math.round(r.currentDir);
  $('tTime').textContent = r.time.toFixed(1);

  // depth bar: surface -> 18 m
  const maxD = 18;
  const pct = Math.min(1, Math.max(0, r.depth / maxD));
  $('depthDot').style.top = `${4 + pct * 82}%`;

  const arc = $('sonarArc');
  const near = Math.min(1, Math.max(0, 1 - s / 20));
  arc.style.borderColor = `rgba(${Math.round(53 + near * 200)}, ${Math.round(214 - near * 150)}, ${Math.round(192 - near * 120)}, ${0.25 + near * 0.5})`;

  if (state.mission) updateObjectives();
}

// ---------------------------------------------------------------- demo solutions
const DEMOS = {
  1: async (a) => {
    await a.diveTo(5);
    await a.wait(4.5);
  },
  2: async (a) => {
    await a.diveTo(5);
    await a.holdHeading(0);
    await a.reach(0, 18, 2.0);
    await a.stop();
  },
  3: async (a) => {
    await a.ascendToAlt(1.5);
    await a.holdHeading(0);
    await a.reach(0, 15, 3.2);
    await a.reach(0, 30, 3.2);
    await a.reach(0, 45, 3.2);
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
    await a.ascendToAlt(2);
    await a.holdHeading(0);
    await a.reach(0, 20, 2.0);
    await a.reach(0, 45, 2.0);
    await a.reach(0, 70, 2.0);
    await a.stop();
  },
  6: async (a) => {
    await a.station(0, 25);
    await a.diveTo(6, 0.4);
    await a.wait(16);
  },
};

async function runDemo() {
  if (state.running) return;
  resetRunState();
  clearConsole();
  state.running = true;
  state.token = { stopped: false };
  $('runBtn').disabled = true;
  $('stopBtn').disabled = false;
  setStatus('示範執行', 'run');
  log('示範解法執行中（唔會改你嘅積木）', 'sys');

  const token = state.token;
  const yieldFrame = () => new Promise((resolve, reject) => {
    if (token.stopped) return reject(new Error('__STOP__'));
    state.frameWaiters.push({ resolve, reject });
  });
  const api = makeApi(state.rov, { yieldFrame, log: (m) => log(m) });
  try {
    await DEMOS[LEVELS[state.levelIndex].id](api);
    if (!token.stopped) finishRun(true);
  } catch (e) {
    if (e.message !== '__STOP__') { log(`示範錯誤：${e.message}`, 'err'); stopRun(true); }
  }
}

// ---------------------------------------------------------------- controls
$('runBtn').onclick = run;
$('stopBtn').onclick = () => stopRun();
$('demoBtn').onclick = runDemo;
$('clearBtn').onclick = () => {
  workspace.clear();
  $('codeView').textContent = '// （工作區未有積木）';
};
$('speedSel').onchange = (e) => { state.speed = Number(e.target.value); };

$('flowBtn').onclick = () => {
  const on = !$('flowBtn').classList.contains('on');
  $('flowBtn').classList.toggle('on', on);
  scene.setFlowVisible(on);
};

document.querySelectorAll('.cam').forEach((b) => {
  b.onclick = () => {
    document.querySelectorAll('.cam').forEach((x) => x.classList.remove('on'));
    b.classList.add('on');
    state.camera = b.dataset.cam;
    scene.setCameraMode(state.camera, state.rov);
  };
});
document.querySelector('.cam[data-cam="chase"]').classList.add('on');

document.querySelectorAll('.tab').forEach((t) => {
  t.onclick = () => {
    document.querySelectorAll('.tab').forEach((x) => x.classList.remove('active'));
    t.classList.add('active');
    const blocks = t.dataset.tab === 'blocks';
    $('blocklyDiv').classList.toggle('hidden', !blocks);
    $('codeView').classList.toggle('hidden', blocks);
    if (blocks) { B.svgResize(workspace); } else {
      $('codeView').textContent = `${variableDecls(workspace)}\n${generate(workspace)}` || '// 未有積木';
    }
  };
});

// ---------------------------------------------------------------- boot
loadLevel(0);
fit();
requestAnimationFrame(frame);

// ---------------------------------------------------------------- test hook
window.__sim = {
  loadLevel,
  run,
  demo: runDemo,
  stop: () => stopRun(true),
  setSpeed: (n) => { state.speed = n; },
  state: () => ({
    level: LEVELS[state.levelIndex].id,
    running: state.running,
    time: +state.rov.time.toFixed(2),
    depth: +state.rov.depth.toFixed(2),
    alt: +state.rov.altitude.toFixed(2),
    heading: +state.rov.heading.toFixed(1),
    sonar: +state.rov.sonar().toFixed(2),
    current: [+state.rov.currentNow.x.toFixed(2), +state.rov.currentNow.z.toFixed(2)],
    currentSpeed: +state.rov.currentSpeed.toFixed(2),
    currentDir: +state.rov.currentDir.toFixed(0),
    pos: [+state.rov.pos.x.toFixed(2), +state.rov.pos.y.toFixed(2), +state.rov.pos.z.toFixed(2)],
    objectives: state.mission ? `${state.mission.index}/${LEVELS[state.levelIndex].objectives.length}` : '—',
    done: state.mission?.done || false,
    failed: state.mission?.failed || false,
    reason: state.mission?.reason || '',
    logs: state.logs.slice(-6).map((l) => l.msg),
    code: $('codeView').textContent.slice(0, 400),
  }),
  shot: () => {
    scene.renderer.render(scene.scene, scene.camera);
    return scene.renderer.domElement.toDataURL('image/png');
  },
  info: () => ({
    blocks: workspace.getAllBlocks(false).length,
    top: workspace.getTopBlocks(false).length,
    categories: document.querySelectorAll('.blocklyToolboxCategory').length,
    canvas: [scene.renderer.domElement.width, scene.renderer.domElement.height],
  }),
  view: () => scene.getView(),
  flow: () => scene.flowStats(),
  setFlow: (on) => {
    scene.setFlowVisible(on);
    $('flowBtn').classList.toggle('on', !!on);
  },
  teleport: (x, y, z, h = 0) => {
    state.rov.pos.x = x; state.rov.pos.y = y; state.rov.pos.z = z;
    state.rov.vel.x = state.rov.vel.y = state.rov.vel.z = 0;
    state.rov.heading = h;
    scene.placeRov(state.rov);
  },
};