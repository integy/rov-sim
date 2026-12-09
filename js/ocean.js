// Three.js scene: seabed, water, gates, pipeline, rocks, bubbles, ROV model.
import * as THREE from 'three';

const WATER = 0x0a3344;

function sandColor(y, shallow) {
  const c = new THREE.Color();
  const t = THREE.MathUtils.clamp((y + 14) / 10, 0, 1);
  c.setHSL(0.09, 0.22 + 0.05 * t, 0.28 + 0.12 * t);
  return c;
}

export function buildScene(canvas) {
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
  renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.15;

  const scene = new THREE.Scene();
  scene.background = new THREE.Color(WATER);

  const camera = new THREE.PerspectiveCamera(55, 1, 0.1, 400);
  camera.position.set(9, -6, -10);

  // ---- camera rig ----------------------------------------------------
  // Right-drag orbits around the ROV, wheel zooms, double-click resets.
  // The rig works in every mode: chase keeps the offset relative to the
  // ROV's heading, orbit keeps an absolute azimuth, top starts overhead.
  const view = { yaw: 0, pitch: null, zoom: 1 };
  const PITCH_MIN = 0.04, PITCH_MAX = 1.48;
  const BASE = {
    chase: { pitch: 0.30, radius: 4.6 },
    orbit: { pitch: 0.42, radius: 9.0 },
    top: { pitch: 1.42, radius: 16.0 },
  };
  let camMode = 'chase';
  let orbitAz = 0;              // absolute azimuth captured when orbit starts
  let dragging = false;
  let lastPx = 0, lastPy = 0;
  const camTarget = new THREE.Vector3();
  const worldNow = { terrain: () => -14 };

  const dom = renderer.domElement;
  dom.addEventListener('contextmenu', (e) => e.preventDefault());
  dom.addEventListener('pointerdown', (e) => {
    if (e.pointerType === 'mouse' && e.button !== 2) return;   // right button on desktop
    dragging = true;
    lastPx = e.clientX; lastPy = e.clientY;
    try { dom.setPointerCapture(e.pointerId); } catch {}
    dom.classList.add('orbiting');
  });
  dom.addEventListener('pointermove', (e) => {
    if (!dragging) return;
    const dx = e.clientX - lastPx, dy = e.clientY - lastPy;
    lastPx = e.clientX; lastPy = e.clientY;
    view.yaw -= dx * 0.006;
    view.pitch = THREE.MathUtils.clamp(
      (view.pitch ?? BASE[camMode].pitch) - dy * 0.005, PITCH_MIN, PITCH_MAX);
  });
  const endDrag = (e) => {
    dragging = false;
    try { dom.releasePointerCapture?.(e.pointerId); } catch {}
    dom.classList.remove('orbiting');
  };
  dom.addEventListener('pointerup', endDrag);
  dom.addEventListener('pointercancel', endDrag);
  dom.addEventListener('wheel', (e) => {
    e.preventDefault();
    view.zoom = THREE.MathUtils.clamp(view.zoom * Math.exp(e.deltaY * 0.0012), 0.35, 3.5);
  }, { passive: false });
  dom.addEventListener('dblclick', () => { view.yaw = 0; view.pitch = null; view.zoom = 1; });

  // ---- lighting ------------------------------------------------------
  const hemi = new THREE.HemisphereLight(0x8fd8ff, 0x06222c, 0.85);
  scene.add(hemi);

  const sun = new THREE.DirectionalLight(0xbfe9ff, 0.75);
  sun.position.set(18, 40, 12);
  scene.add(sun);

  const ambient = new THREE.AmbientLight(0x2f6f88, 0.55);
  scene.add(ambient);

  // ---- water volume + surface ---------------------------------------
  const fog = new THREE.FogExp2(WATER, 0.06);
  scene.fog = fog;

  const surfaceGeo = new THREE.PlaneGeometry(260, 260, 24, 24);
  const surfaceMat = new THREE.MeshBasicMaterial({
    color: 0x7fd6f0, transparent: true, opacity: 0.16, side: THREE.DoubleSide, depthWrite: false,
  });
  const surface = new THREE.Mesh(surfaceGeo, surfaceMat);
  surface.rotation.x = -Math.PI / 2;
  surface.position.y = 0.2;
  scene.add(surface);

  // ---- group containers (rebuilt per level) --------------------------
  const worldGroup = new THREE.Group();
  scene.add(worldGroup);
  const rovGroup = new THREE.Group();
  scene.add(rovGroup);

  let terrain = null;
  let bubbles = null;
  let tether = null;
  let gateMats = [];
  let props = [];
  let flowGroup = null;
  const flowArrows = [];

  // ---- ROV model -----------------------------------------------------
  const rovModel = new THREE.Group();
  {
    const bodyMat = new THREE.MeshStandardMaterial({ color: 0xf2c14e, metalness: 0.35, roughness: 0.45 });
    const frameMat = new THREE.MeshStandardMaterial({ color: 0x2b3138, metalness: 0.6, roughness: 0.5 });
    const trimMat = new THREE.MeshStandardMaterial({ color: 0x1b2026, metalness: 0.4, roughness: 0.6 });

    // buoyancy block on top
    const hull = new THREE.Mesh(new THREE.BoxGeometry(0.86, 0.30, 0.62), bodyMat);
    hull.position.set(0, 0.06, 0);
    rovModel.add(hull);

    const hull2 = new THREE.Mesh(new THREE.BoxGeometry(0.52, 0.20, 0.72), bodyMat);
    hull2.position.set(0, 0.02, 0);
    rovModel.add(hull2);

    // open frame
    const frameGeo = new THREE.BoxGeometry(0.95, 0.46, 0.78);
    const frame = new THREE.Mesh(frameGeo, frameMat);
    frame.material.wireframe = false;
    frame.material.transparent = true;
    frame.material.opacity = 0.06;
    frame.position.y = -0.02;
    rovModel.add(frame);

    const bar = (w, h, d, x, y, z) => {
      const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), frameMat);
      m.position.set(x, y, z); rovModel.add(m); return m;
    };
    bar(0.95, 0.05, 0.05, 0, -0.23, 0.38);
    bar(0.95, 0.05, 0.05, 0, -0.23, -0.38);
    bar(0.05, 0.05, 0.78, 0.46, -0.23, 0);
    bar(0.05, 0.05, 0.78, -0.46, -0.23, 0);
    bar(0.05, 0.42, 0.05, 0.46, 0.0, 0.38);
    bar(0.05, 0.42, 0.05, -0.46, 0.0, 0.38);
    bar(0.05, 0.42, 0.05, 0.46, 0.0, -0.38);
    bar(0.05, 0.42, 0.05, -0.46, 0.0, -0.38);

    // camera dome + lights
    const dome = new THREE.Mesh(new THREE.SphereGeometry(0.13, 18, 14), new THREE.MeshStandardMaterial({
      color: 0x0d1116, metalness: 0.2, roughness: 0.15, emissive: 0x0a0f14,
    }));
    dome.position.set(0, -0.06, 0.36);
    rovModel.add(dome);

    const lampMat = new THREE.MeshStandardMaterial({ color: 0xfff3c4, emissive: 0xffe9a3, emissiveIntensity: 2.2 });
    for (const sx of [-0.28, 0.28]) {
      const lamp = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.07, 0.10, 14), lampMat);
      lamp.rotation.x = Math.PI / 2;
      lamp.position.set(sx, -0.05, 0.40);
      rovModel.add(lamp);
    }

    // thruster pods (4 horizontal + 2 vertical)
    const podGeo = new THREE.CylinderGeometry(0.085, 0.085, 0.14, 14);
    const addPod = (x, y, z, axis) => {
      const pod = new THREE.Mesh(podGeo, trimMat);
      pod.position.set(x, y, z);
      if (axis === 'x') pod.rotation.z = Math.PI / 2;
      if (axis === 'y') pod.rotation.x = 0;
      if (axis === 'z') pod.rotation.x = Math.PI / 2;
      rovModel.add(pod);
      const prop = new THREE.Mesh(
        new THREE.BoxGeometry(0.005, 0.15, 0.15),
        new THREE.MeshStandardMaterial({ color: 0x9aa7b2, metalness: 0.7, roughness: 0.3, transparent: true, opacity: 0.9 })
      );
      prop.position.copy(pod.position);
      if (axis === 'y') prop.rotation.set(Math.PI / 2, 0, 0);
      if (axis === 'x') prop.rotation.set(0, 0, Math.PI / 2);
      if (axis === 'z') prop.rotation.set(Math.PI / 2, 0, 0);
      prop.userData.axis = axis;
      rovModel.add(prop);
      props.push(prop);
    };
    addPod(-0.44, -0.12, 0.33, 'z');
    addPod(0.44, -0.12, 0.33, 'z');
    addPod(-0.44, -0.12, -0.33, 'z');
    addPod(0.44, -0.12, -0.33, 'z');
    addPod(0, 0.20, 0.0, 'y');
    addPod(0, -0.20, -0.20, 'y');

    // manipulator sketch
    const arm = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.06, 0.22), frameMat);
    arm.position.set(0, -0.26, 0.30);
    rovModel.add(arm);
  }
  rovGroup.add(rovModel);

  // headlight cone (helps read direction underwater)
  const lightTargetObj = new THREE.Object3D();
  lightTargetObj.position.set(0, -0.3, 6);
  rovGroup.add(lightTargetObj);
  const headlight = new THREE.SpotLight(0xfff0c0, 26, 22, Math.PI / 7, 0.45, 1.4);
  headlight.position.set(0, -0.02, 0.5);
  headlight.target = lightTargetObj;
  rovGroup.add(headlight);

  // ---- helpers -------------------------------------------------------
  function buildTerrain(world) {
    if (terrain) { worldGroup.remove(terrain); terrain.geometry.dispose(); terrain.material.dispose(); }
    const size = 150, seg = 150;
    const geo = new THREE.PlaneGeometry(size, size, seg, seg);
    geo.rotateX(-Math.PI / 2);
    const pos = geo.attributes.position;
    const colors = [];
    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i), z = pos.getZ(i);
      // fade ridges beyond the play area so the horizon stays flat
      const d = Math.hypot(x, z);
      const blend = d < 45 ? 1 : Math.max(0, 1 - (d - 45) / 30);
      const h = world.terrain(x, z);
      const flatH = world.terrain(0, 0);
      const y = flatH + (h - flatH) * blend;
      pos.setY(i, y);
      const c = sandColor(y);
      colors.push(c.r, c.g, c.b);
    }
    geo.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
    geo.computeVertexNormals();
    const mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.96, metalness: 0.02 });
    terrain = new THREE.Mesh(geo, mat);
    terrain.receiveShadow = true;
    worldGroup.add(terrain);
    return terrain;
  }

  function clearWorld() {
    while (worldGroup.children.length) {
      const c = worldGroup.children.pop();
      c.traverse?.((o) => {
        if (o.geometry) o.geometry.dispose();
        if (o.material) {
          if (Array.isArray(o.material)) o.material.forEach((m) => m.dispose());
          else o.material.dispose();
        }
      });
    }
    gateMats = [];
    if (bubbles) { scene.remove(bubbles); bubbles.geometry.dispose(); bubbles.material.dispose(); bubbles = null; }
    if (tether) { scene.remove(tether); tether.geometry.dispose(); tether.material.dispose(); tether = null; }
    if (flowGroup) {
      flowGroup.traverse((o) => {
        if (o.geometry) o.geometry.dispose();
        if (o.material) o.material.dispose?.();
      });
      scene.remove(flowGroup);
      flowGroup = null;
    }
    flowArrows.length = 0;
  }

  function buildObstacles(world) {
    const gateMat = new THREE.MeshStandardMaterial({ color: 0xff7a29, metalness: 0.25, roughness: 0.6, emissive: 0x3a1400 });
    const pipeMat = new THREE.MeshStandardMaterial({ color: 0x9fb3bd, metalness: 0.75, roughness: 0.35 });
    const rockMat = new THREE.MeshStandardMaterial({ color: 0x4a5560, roughness: 0.95, metalness: 0.02 });

    for (const o of world.obstacles) {
      let mesh;
      if (o.type === 'box') {
        mesh = new THREE.Mesh(new THREE.BoxGeometry(o.hx * 2, o.hy * 2, o.hz * 2), o.label === 'pipeline' ? pipeMat : gateMat);
        mesh.position.set(o.cx, o.cy, o.cz);
        if (o.label !== 'pipeline') { gateMats.push(mesh.material); }
      } else {
        mesh = new THREE.Mesh(new THREE.IcosahedronGeometry(o.r, 1), rockMat);
        mesh.position.set(o.cx, o.cy, o.cz);
        mesh.scale.set(1, 0.8, 1);
        // jitter vertices for a natural silhouette
        const p = mesh.geometry.attributes.position;
        for (let i = 0; i < p.count; i++) {
          const k = 0.78 + 0.35 * Math.abs(Math.sin(i * 12.9898 + o.cx));
          p.setXYZ(i, p.getX(i) * k, p.getY(i) * k, p.getZ(i) * k);
        }
        mesh.geometry.computeVertexNormals();
      }
      worldGroup.add(mesh);
    }

    // waypoint markers (level 4): translucent rings at depth
    return world;
  }

  function buildWaypoints(level) {
    if (!level.waypoints) return;
    const mat = new THREE.MeshBasicMaterial({ color: 0x51f0c8, transparent: true, opacity: 0.55 });
    for (const wp of level.waypoints) {
      const ring = new THREE.Mesh(new THREE.TorusGeometry(1.1, 0.06, 8, 28), mat);
      ring.rotation.x = Math.PI / 2;
      ring.position.set(wp.x, -wp.depth, wp.z);
      worldGroup.add(ring);
      const beam = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.03, 6, 6), mat);
      beam.position.set(wp.x, -wp.depth + 3, wp.z);
      worldGroup.add(beam);
    }
  }

  function buildBubbles(seed = 1) {
    const n = 320;
    const geo = new THREE.BufferGeometry();
    const arr = new Float32Array(n * 3);
    const speeds = new Float32Array(n);
    let s = seed;
    const rnd = () => { s = (s * 16807) % 2147483647; return s / 2147483647; };
    for (let i = 0; i < n; i++) {
      arr[i * 3] = (rnd() - 0.5) * 70;
      arr[i * 3 + 1] = -rnd() * 14;
      arr[i * 3 + 2] = (rnd() - 0.5) * 90;
      speeds[i] = 0.25 + rnd() * 0.55;
    }
    geo.setAttribute('position', new THREE.BufferAttribute(arr, 3));
    geo.userData.speeds = speeds;
    const mat = new THREE.PointsMaterial({ color: 0xcdeff8, size: 0.09, transparent: true, opacity: 0.5, depthWrite: false });
    bubbles = new THREE.Points(geo, mat);
    scene.add(bubbles);
  }

  function buildTether() {
    const geo = new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(), new THREE.Vector3()]);
    const mat = new THREE.LineBasicMaterial({ color: 0x8fa6b2, transparent: true, opacity: 0.5 });
    tether = new THREE.Line(geo, mat);
    scene.add(tether);
  }

  // ---- current arrows -------------------------------------------------
  // A drifting cloud of arrows that shows where the water is going and how
  // fast — direction and colour come from the same CurrentField the ROV feels.
  const FLOW_N = 56;
  const CALM = new THREE.Color(0x49e0d0);
  const FAST = new THREE.Color(0xffa45c);
  const flowTmpColor = new THREE.Color();

  function flowColor(speed) {
    return flowTmpColor.copy(CALM).lerp(FAST, THREE.MathUtils.clamp((speed - 0.12) / 0.85, 0, 1));
  }

  function buildFlowArrows(level) {
    flowGroup = new THREE.Group();
    flowGroup.renderOrder = 2;
    scene.add(flowGroup);
    let seed = 7919 + level.id * 131;
    const rnd = () => {
      seed = (seed * 16807) % 2147483647;
      return seed / 2147483647;
    };
    for (let i = 0; i < FLOW_N; i++) {
      const arrow = new THREE.ArrowHelper(
        new THREE.Vector3(1, 0, 0), new THREE.Vector3(), 1, 0x49e0d0, 0.36, 0.22);
      arrow.line.material.transparent = true;
      arrow.line.material.opacity = 0.5;
      arrow.line.material.depthWrite = false;
      arrow.cone.material.transparent = true;
      arrow.cone.material.opacity = 0.72;
      arrow.cone.material.depthWrite = false;
      arrow.position.set((rnd() - 0.5) * 56, -1.6 - rnd() * 9.4, -4 + rnd() * 78);
      arrow.userData.phase = rnd() * Math.PI * 2;
      flowGroup.add(arrow);
      flowArrows.push(arrow);
    }
  }

  let flowClock = 0;

  function updateFlow(dt, rov, t) {
    if (!flowGroup || !flowGroup.visible || !flowArrows.length) return;
    flowClock += dt;
    if (flowClock < 0.07) return;          // ~14 Hz is plenty for visuals
    flowClock = 0;
    const field = rov.currentField;
    const dir = new THREE.Vector3();
    for (const a of flowArrows) {
      const p = a.position;
      const c = field.sample(t + p.x * 0.01, p.x, p.z);
      const sp = Math.hypot(c.x, c.z);
      dir.set(c.x, 0, c.z);
      if (sp > 1e-4) dir.normalize(); else dir.set(0, 0, 1);
      a.setDirection(dir);
      a.setLength(0.55 + sp * 2.3, 0.3 + sp * 0.2, 0.2 + sp * 0.12);
      a.setColor(flowColor(sp));
      a.userData.dx = c.x; a.userData.dz = c.z; a.userData.sp = sp;
      // drift with the water so the field looks alive
      p.x += c.x * dt * 1.6;
      p.z += c.z * dt * 1.6;
      p.y += Math.sin(t * 0.7 + a.userData.phase) * 0.02;
      if (p.x > 28) p.x -= 56; else if (p.x < -28) p.x += 56;
      if (p.z > 74) p.z -= 78; else if (p.z < -4) p.z += 78;
    }
  }

  function setFlowVisible(on) {
    if (flowGroup) flowGroup.visible = !!on;
  }

  function flowStats() {
    const n = flowArrows.length;
    if (!n) return { count: 0, visible: false };
    let sx = 0, sz = 0, sp = 0;
    for (const a of flowArrows) {
      sx += a.userData.dx || 0; sz += a.userData.dz || 0; sp += a.userData.sp || 0;
    }
    const dir = (Math.atan2(sx / n, sz / n) * 180) / Math.PI;
    const first = flowArrows[0];
    return {
      count: n,
      visible: !!flowGroup?.visible,
      avgSpeed: +(sp / n).toFixed(3),
      avgDir: +(((dir % 360) + 360) % 360).toFixed(1),
      first: [+first.position.x.toFixed(2), +first.position.y.toFixed(2), +first.position.z.toFixed(2)],
      firstSpeed: +(first.userData.sp || 0).toFixed(3),
    };
  }

  // ---- per-level setup ----------------------------------------------
  function loadWorld(level, rov) {
    clearWorld();
    worldNow.terrain = level._world.terrain;
    view.yaw = 0; view.pitch = null; view.zoom = 1;
    buildTerrain(level._world);
    buildObstacles(level._world);
    buildWaypoints(level);
    buildBubbles(level.id * 977 + 13);
    buildFlowArrows(level);
    buildTether();
    fog.density = level._world.fog ?? 0.06;
    hemi.intensity = 0.35 + (level._world.ambient ?? 0.5) * 0.9;
    ambient.intensity = 0.25 + (level._world.ambient ?? 0.5) * 0.5;
    placeRov(rov);
  }

  function placeRov(rov) {
    rovGroup.position.set(rov.pos.x, rov.pos.y, rov.pos.z);
    rovGroup.rotation.set(0, THREE.MathUtils.degToRad(-rov.heading), 0);
  }

  // ---- frame update --------------------------------------------------
  let bubbleClock = 0;

  function update(dt, rov, opts = {}) {
    rovGroup.position.set(rov.pos.x, rov.pos.y, rov.pos.z);
    rovGroup.rotation.set(
      THREE.MathUtils.degToRad(rov.pitch) * 0.35,
      THREE.MathUtils.degToRad(-rov.heading),
      THREE.MathUtils.degToRad(rov.roll)
    );

    // props: spin with commanded thrust, small idle wobble
    const cmds = { y: Math.abs(rov.actual.heave) + 0.06, z: Math.abs(rov.actual.surge) + 0.06, x: Math.abs(rov.actual.sway) + 0.06 };
    for (const prop of props) {
      const a = prop.userData.axis;
      const spin = (cmds[a] || 0.06) * (rov.actual.surge + rov.actual.sway + rov.actual.heave >= 0 ? 1 : -1) * 26 * dt;
      prop.rotation.y += spin;
    }

    // bubbles rise and drift with the current
    if (bubbles) {
      bubbleClock += dt;
      const p = bubbles.geometry.attributes.position;
      const sp = bubbles.geometry.userData.speeds;
      const cur = rov.currentNow || { x: 0, z: 0 };
      for (let i = 0; i < p.count; i++) {
        const sway = Math.sin(bubbleClock * 0.6 + i) * 0.06;
        let x = p.getX(i) + (sway + cur.x * 2.5) * dt;
        let z = p.getZ(i) + cur.z * 2.5 * dt;
        let y = p.getY(i) + sp[i] * dt;
        if (y > 0) { y = -14 - Math.random() * 2; x = (Math.random() - 0.5) * 70; z = (Math.random() - 0.5) * 90; }
        if (x > 35) x -= 70; else if (x < -35) x += 70;
        if (z > 45) z -= 90; else if (z < -45) z += 90;
        p.setXYZ(i, x, y, z);
      }
      p.needsUpdate = true;
    }

    // tether: catenary from the surface origin to the ROV
    if (tether) {
      const pts = [];
      const a = new THREE.Vector3(0, 0, 0);
      const b = new THREE.Vector3(rov.pos.x, rov.pos.y, rov.pos.z);
      const sag = Math.min(2.5, a.distanceTo(b) * 0.12);
      for (let i = 0; i <= 20; i++) {
        const t = i / 20;
        const p = a.clone().lerp(b, t);
        p.y -= Math.sin(t * Math.PI) * sag;
        pts.push(p);
      }
      tether.geometry.setFromPoints(pts);
    }

    // waypoint rings pulse
    for (const c of worldGroup.children) {
      if (c.geometry && c.geometry.type === 'TorusGeometry') {
        const s = 1 + Math.sin(bubbleClock * 2.2) * 0.06;
        c.scale.set(s, s, s);
      }
    }

    updateFlow(dt, rov, bubbleClock);

    // ---- camera --------------------------------------------------------
    const b = camMode === 'top' ? { az: 0, ...BASE.top }
      : camMode === 'orbit' ? { az: orbitAz, ...BASE.orbit }
      : { az: THREE.MathUtils.degToRad(rov.heading) + Math.PI, ...BASE.chase };
    const az = b.az + view.yaw;
    const pitch = view.pitch ?? b.pitch;
    const radius = b.radius * view.zoom;
    camTarget.set(rov.pos.x, rov.pos.y + 0.15, rov.pos.z);
    const wantX = camTarget.x + Math.sin(az) * Math.cos(pitch) * radius;
    const wantY = camTarget.y + Math.sin(pitch) * radius;
    const wantZ = camTarget.z + Math.cos(az) * Math.cos(pitch) * radius;
    const smooth = dragging ? 14 : camMode === 'orbit' ? 5 : 3.2;
    camera.position.x += (wantX - camera.position.x) * Math.min(1, dt * smooth);
    camera.position.y += (wantY - camera.position.y) * Math.min(1, dt * smooth);
    camera.position.z += (wantZ - camera.position.z) * Math.min(1, dt * smooth);
    // never clip through the seabed
    const floor = worldNow.terrain(camera.position.x, camera.position.z) + 0.45;
    if (camera.position.y < floor) camera.position.y = floor;
    camera.lookAt(camTarget);

    surface.position.y = 0.2;
    renderer.render(scene, camera);
  }

  function resize(w, h) {
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
  }

  function setCameraMode(next, rov) {
    if (!BASE[next]) return;
    camMode = next;
    // a mode switch starts from that mode's canonical view
    view.yaw = 0; view.pitch = null; view.zoom = 1;
    // entering orbit: keep the current azimuth, but use the mode's 3/4 framing
    if (next === 'orbit' && rov) {
      const dx = camera.position.x - rov.pos.x;
      const dz = camera.position.z - rov.pos.z;
      if (Math.hypot(dx, dz) > 0.5) orbitAz = Math.atan2(dx, dz);
    }
  }

  function getView() {
    return {
      mode: camMode,
      yaw: +view.yaw.toFixed(3),
      pitch: +(view.pitch ?? BASE[camMode].pitch).toFixed(3),
      zoom: +view.zoom.toFixed(3),
      dragging,
      camera: [+camera.position.x.toFixed(2), +camera.position.y.toFixed(2), +camera.position.z.toFixed(2)],
      azimuth: +THREE.MathUtils.radToDeg(Math.atan2(
        camera.position.x - camTarget.x, camera.position.z - camTarget.z)).toFixed(1),
    };
  }

  return {
    scene, camera, renderer,
    loadWorld, update, resize, setCameraMode, placeRov, getView,
    setFlowVisible, flowStats,
    get terrainMesh() { return terrain; },
  };
}