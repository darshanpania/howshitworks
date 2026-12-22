import * as THREE from 'three';
import { trackOnce } from '../analytics.js';
import { reducedMotion } from './loop.js';
import { damp } from './motion.js';
import { studioEnvironment, gridFloor, contactShadow, onPalette } from './studio.js';
import { addLook } from './look.js';
import { framePlan } from './frame.js';
import { governPixels } from './quality.js';

export { addStudioLights } from './studio.js';

// Renderer, scene, camera, orbit controls and resize for one appliance canvas.
// pbr: true turns on linear colour, tone mapping, soft shadows and studio reflections.
export function createStage(canvas, {
  fov = 38, pbr = false,
  camera: view = {}, zoom = [5, 16], phiLimit = 0.2,
} = {}) {
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true });
  renderer.setPixelRatio(Math.min(globalThis.devicePixelRatio || 1, 2));
  const scene = new THREE.Scene();
  if (pbr) {
    renderer.outputEncoding = THREE.sRGBEncoding;
    renderer.toneMapping = THREE.CustomToneMapping; // PBR Neutral, see look.js
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    renderer.toneMappingExposure = 0.92;
    onPalette(p => { scene.environment = studioEnvironment(renderer, p); });
  }
  const camera = new THREE.PerspectiveCamera(fov, 1, 0.1, 100);
  const cam = {
    theta: view.theta ?? 0.6, phi: view.phi ?? 1.2, r: view.r ?? 11,
    target: new THREE.Vector3(...(view.target ?? [0, 0, 0])),
  };
  attachOrbit(canvas, cam, { zoom, phiLimit });

  // Intro: the camera swings in from further out while the parts come together.
  // Any touch or drag ends it at once, so it never fights the reader.
  // ?capture skips the intro and exposes the camera, for rendering the landing-page thumbnails.
  const capture = /[?&]capture\b/.test(globalThis.location?.search ?? '');
  if (capture) Object.assign(globalThis, { __hswCam: cam, __hswScene: scene });
  // Intro time is animation time: each frame adds at most 50 ms, so a long first frame
  // (shaders compiling on a slow phone) does not skip the swing.
  const intro = { t: reducedMotion || capture ? 1 : 0, last: 0 };
  canvas.addEventListener('pointerdown', () => { intro.t = 1; });
  const easeOut = t => 1 - (1 - t) ** 3;

  // flyTo(view): the camera glides to a step's view on a critically damped spring. It starts
  // gently, settles without a tail, and keeps its speed when the next step arrives mid-move.
  // view may give any of r, theta, phi and target; the rest stay the reader's. theta takes
  // the short way round. A drag, a pinch or the wheel ends the move at once, so it never
  // fights the reader. wait (seconds) holds the move back, for a page with its own intro.
  // Reduced motion and ?capture stills jump straight to the view.
  const AXES = ['r', 'theta', 'phi'], XYZ = ['x', 'y', 'z'];
  let fly = null;
  function flyTo(view, { rate = 5.5, snap = reducedMotion || capture, wait = 0 } = {}) {
    const goal = {};
    AXES.forEach(a => { if (view[a] !== undefined) goal[a] = view[a]; });
    if (view.target) { const t = view.target.isVector3 ? view.target.toArray() : view.target; XYZ.forEach((a, i) => { goal[a] = t[i]; }); }
    if (goal.theta !== undefined) cam.theta = goal.theta + THREE.MathUtils.euclideanModulo(cam.theta - goal.theta + Math.PI, 2 * Math.PI) - Math.PI;
    if (snap) { applyFly(goal); fly = null; return; }
    const speed = fly?.speed ?? {};
    fly = { goal, rate, wait, speed: Object.fromEntries(Object.keys(goal).map(a => [a, speed[a] ?? 0])) };
  }
  const holder = a => (XYZ.includes(a) ? cam.target : cam);
  function applyFly(values) { for (const a in values) holder(a)[a] = values[a]; }
  const s = { x: 0, v: 0 };
  function stepFly(dt) {
    if ((fly.wait -= dt) > 0) return;
    const { goal, speed, rate } = fly, span = Math.max(1e-6, goal.r ?? cam.r);
    let moving = false;
    for (const a in goal) {
      const turn = a === 'theta' || a === 'phi', tol = turn ? 0.0015 : span * 0.0015;
      s.x = holder(a)[a]; s.v = speed[a];
      damp(s, goal[a], dt, rate);
      if (Math.abs(s.x - goal[a]) < tol && Math.abs(s.v) < tol * rate) { s.x = goal[a]; s.v = 0; } else moving = true;
      speed[a] = s.v;
      holder(a)[a] = s.x;
    }
    if (!moving) fly = null;
  }
  const stopFly = () => { fly = null; };
  // A tap (to skip the intro, or on a part) is not a drag: only real movement ends the move.
  const held = new Map();
  canvas.addEventListener('pointerdown', e => { held.set(e.pointerId, [e.clientX, e.clientY]); if (held.size > 1) stopFly(); });
  canvas.addEventListener('pointermove', e => { const at = held.get(e.pointerId); if (at && Math.hypot(e.clientX - at[0], e.clientY - at[1]) > 4) stopFly(); });
  ['pointerup', 'pointercancel'].forEach(type => canvas.addEventListener(type, e => held.delete(e.pointerId)));
  canvas.addEventListener('wheel', stopFly, { passive: true });

  function resize() {
    const w = canvas.clientWidth, h = canvas.clientHeight, pr = renderer.getPixelRatio();
    // setSize() floors to whole pixels, so compare against the floored size.
    if (canvas.width !== Math.floor(w * pr) || canvas.height !== Math.floor(h * pr)) {
      renderer.setSize(w, h, false); camera.aspect = w / h; camera.updateProjectionMatrix();
    }
  }
  let look = null, plan = null;
  // Hooks: extra passes before the frame (contact shadows) and overlays after it (callouts).
  const before = [], after = [];
  function render() {
    const now = performance.now();
    const dt = intro.last ? Math.max(0, Math.min(0.05, (now - intro.last) / 1000)) : 0;
    if (intro.t < 1) intro.t = Math.min(1, intro.t + dt / 2.2);
    intro.last = now;
    if (fly) stepFly(dt);
    const away = 1 - easeOut(intro.t);
    const r = cam.r * (1 + 0.45 * away), theta = cam.theta - 1.1 * away, phi = cam.phi - 0.25 * away;
    camera.position.set(
      cam.target.x + r * Math.sin(phi) * Math.sin(theta),
      cam.target.y + r * Math.cos(phi),
      cam.target.z + r * Math.sin(phi) * Math.cos(theta));
    camera.lookAt(cam.target);
    scene.updateMatrixWorld();
    stage.plan = plan?.();
    before.forEach(fn => fn());
    renderer.render(scene, camera);
    look?.after();
    after.forEach(fn => fn());
  }
  const stage = {
    govern: capture ? null : governPixels(renderer),
    renderer, scene, camera, cam, zoom, resize, render, pbr, intro, capture,
    flyTo, get flying() { return !!fly; },
    beforeRender: fn => before.push(fn), afterRender: fn => after.push(fn),
  };
  if (pbr) {
    renderer.shadowMap.autoUpdate = false; // framePlan says when
    plan = framePlan(scene, camera, { always: capture });
    look = addLook(stage, { extent: cam.r }); onPalette(p => { look.glow.uCover.value = p.glowCover; look.glow.uAmount.value = p.glow; });
  }
  return stage;
}

// One-finger or mouse drag orbits; two-finger pinch or the wheel zooms.
export function attachOrbit(canvas, cam, { zoom: [minR, maxR] = [5, 16], phiLimit = 0.2 } = {}) {
  const pointers = new Map();
  let pinch = null;
  const clampR = r => Math.max(minR, Math.min(maxR, r));
  const spread = () => { const [a, b] = [...pointers.values()]; return Math.hypot(a.x - b.x, a.y - b.y); };
  canvas.style.touchAction = 'none';
  canvas.addEventListener('pointerdown', e => {
    pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    canvas.setPointerCapture(e.pointerId);
    pinch = pointers.size === 2 ? { d: spread(), r: cam.r } : null;
  });
  canvas.addEventListener('pointermove', e => {
    const last = pointers.get(e.pointerId);
    if (!last) return;
    const now = { x: e.clientX, y: e.clientY };
    pointers.set(e.pointerId, now);
    if (pinch && pointers.size === 2) { cam.r = clampR(pinch.r * pinch.d / Math.max(1, spread())); trackOnce('model_zoomed', { input: 'pinch' }); return; }
    trackOnce('model_orbited', { input: e.pointerType });
    cam.theta -= (now.x - last.x) * 0.006;
    cam.phi = Math.max(phiLimit, Math.min(Math.PI - phiLimit, cam.phi - (now.y - last.y) * 0.006));
  });
  const end = e => { pointers.delete(e.pointerId); if (pointers.size < 2) pinch = null; };
  canvas.addEventListener('pointerup', end);
  canvas.addEventListener('pointercancel', end);
  canvas.addEventListener('wheel', e => { e.preventDefault(); cam.r = clampR(cam.r + e.deltaY * 0.01); trackOnce('model_zoomed', { input: 'wheel' }); }, { passive: false });
}

// The studio floor: a grid that fades into the backdrop and a soft contact shadow.
// With shadow (on by default on PBR stages) a faint catcher also takes the key light's cast shadow.
// size is the grid's width, cell its spacing; center shifts both in x and z.
export function addFloor(stage, y, {
  size = 14, cell = 1, opacity = 0.18, center = [0, 0], shadow = stage.pbr,
  contact = true, shadowSize = size * 0.75, height = size * 0.5, blur = 3, darkness = 1.25,
} = {}) {
  const floor = new THREE.Group(); floor.position.y = y; stage.scene.add(floor);
  floor.add(gridFloor(size, { cell, opacity, center }));
  if (shadow) {
    const catcher = new THREE.Mesh(new THREE.PlaneGeometry(size, size), new THREE.ShadowMaterial({ opacity: 0.2 }));
    catcher.rotation.x = -Math.PI / 2; catcher.position.set(center[0], 0.001, center[1]); catcher.receiveShadow = true;
    catcher.userData.noContactShadow = true;
    floor.add(catcher);
  }
  if (contact) contactShadow(stage, floor, { size: shadowSize, height, blur, darkness, center });
  return floor;
}
