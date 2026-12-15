import * as THREE from 'three';
import { BufferGeometryUtils } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { createStage, addFloor, addStudioLights } from '../../src/engine/stage.js';
import { createParts } from '../../src/engine/parts.js';
import { createCallouts } from '../../src/engine/callouts.js';
import { createStoryUI, bindRange, showRange } from '../../src/engine/story-ui.js';
import { sound } from '../../src/engine/sound.js';
import { startLoop, reducedMotion as reduced } from '../../src/engine/loop.js';
import { smooth, ease } from '../../src/engine/motion.js';
import { box, cylinder, coilGeometry } from '../../src/kit/shapes.js';
import { createMaterials, linear } from '../../src/kit/materials.js';
import { ESCALATOR_STORY } from './story.js';
import {
  RIDE, STEP, SPROCKET, TRACK, DRIVE, LOAD, BRAKE, PLACE, CHAIN, LOOP, COUNT, PITCH, MARK, RAILS,
  loopTable, stepAt, trailerOf, passY, noseY, shaftRpm, motorPower, stepsPerSecond, speedText, rpmText, ridersText, kw,
} from './track.js';

// ---------- Layout ----------
// Scale: 1 unit = 1 m. x runs from the lower landing to the upper one, y is up, and y = 0 is
// the top of a tread on the lower landing. The bench floor is 1.2 m lower, under the truss.
// z runs across the steps; the model is the same on both sides.
const v3 = (x, y, z) => new THREE.Vector3(x, y, z);
const zero = v3(0, 0, 0);
const TAU = Math.PI * 2;
const R = SPROCKET.radius, H = RIDE.rise;
const [XL, YL] = PLACE.lower, [XU, YU] = PLACE.upper; // centres of the bottom and top chain wheels
const FLOOR = -1.2;
const LEVEL = 0.045;                                  // the floor plates sit this far above the treads
// Across the steps, from the middle out: the step's side plates, the trailer wheels and their
// rail, the chain, the glass and the handrail, the drive chains, the truss and the cladding.
const Z = { yoke: 0.47, wheel: 0.535, chain: 0.6, glass: 0.68, drive: 0.735, truss: 0.8, clad: 0.85 };
const ENDS = { lower: XL - 0.78, upper: XU + 1.95 };  // the two ends of the truss
const NEWEL = { lower: XL - 0.15, upper: XU + 0.15, r: 0.4, y: 0.6 };
const MOTOR = { x: XU + 1.2, y: H - 0.62 };
const RAIL_DRIVE = { x: XU - 0.95, r: 0.105 };
const RETURN = 0.25;                                  // the handrail's way back runs this far below the chain

const VIEWS = {
  whole: { r: 22.5, theta: 0.55, phi: 1.22, target: [0.6, 1.5, 0] },
  truss: { r: 24, theta: 0.3, phi: 1.34, target: [0.6, 1.3, 0] },
  drive: { r: 5.2, theta: -0.75, phi: 1.15, target: [XU + 0.6, H - 0.55, 0.2] },
  chain: { r: 4.4, theta: 0.42, phi: 1.3, target: [0.4, passY(0.4) - 0.1, 0.2] },
  rails: { r: 5.4, theta: 0.2, phi: 1.42, target: [PLACE.kneeLower + 0.2, 0, 0.2] },
  return: { r: 5.2, theta: 0.3, phi: 1.36, target: [XL + 0.7, -0.35, 0] },
  handrail: { r: 6.8, theta: 0.66, phi: 1.24, target: [XU - 1.2, H + 0.1, 0] },
  safety: { r: 4.6, theta: -0.7, phi: 0.95, target: [XU + 0.2, H - 0.2, 0] },
};

// ---------- Stage and light ----------
const stage = createStage(document.getElementById('c'), {
  fov: 36, pbr: true, camera: VIEWS.whole, zoom: [2.2, 44], phiLimit: 0.15,
});
const { scene } = stage;
stage.camera.near = 0.2; stage.camera.far = 220; stage.camera.updateProjectionMatrix();
addStudioLights(stage, { key: [-7, 13, 10], extent: 9.5, far: 46, scale: 1.4, shadowMap: 2048 });
addFloor(stage, FLOOR, { size: 44, cell: 1, opacity: 0.13, center: [0, 0], height: 7, blur: 3, shadowSize: 20, darkness: 1.3 }); // 1 m grid

// ---------- Materials ----------
const M = createMaterials({
  step: { color: 0x8e959c, metalness: 0.75, roughness: 0.42 },            // die-cast aluminium
  yellow: { color: 0xf0c02a, roughness: 0.55 },
  roller: { color: 0x23272c, roughness: 0.6 },
  wheel: { color: 0xe07a2f, roughness: 0.5 },                             // polyurethane trailer wheels
  link: 'steel', shaft: 'steel', spring: 'steel',
  railChain: 'brushed',
  railTrailer: { look: 'brass' },
  truss: { color: 0x596572, metalness: 0.5, roughness: 0.55 },
  clad: { color: 0xc9ced3, metalness: 0.8, roughness: 0.32 },
  deck: { color: 0xbfc5cb, metalness: 0.8, roughness: 0.3 },
  glass: { color: 0xbfe3ee, roughness: 0.06, metalness: 0.1, side: THREE.DoubleSide },
  rubber: 'rubber',
  mark: { color: 0xe3e1d8, roughness: 0.6 },
  concrete: { color: 0xb5b1a8, roughness: 0.92 },
  plate: { color: 0x9fa5ab, metalness: 0.7, roughness: 0.48 },
  motor: { color: 0x2f5f8f, metalness: 0.35, roughness: 0.5 },
  gearbox: { color: 0x3d4a57, metalness: 0.5, roughness: 0.5 },
  sprocket: { color: 0x6c7680, metalness: 0.7, roughness: 0.4 },
  lining: { color: 0xb5392b, roughness: 0.7 },
  dark: 'dark',
  rider: { color: 0xffffff, roughness: 0.8 },
}, { pbr: true });

// ---------- Helpers ----------
const merge = geos => BufferGeometryUtils.mergeBufferGeometries(geos.map(g => (g.index ? g.toNonIndexed() : g)));
const cutaway = o => { o.traverse(m => { if (m.isMesh) m.userData.cutaway = true; }); return o; };
// A disc or shaft across the steps (its axis along z).
const across = (r, length, mat, pos, segments = 28) => { const m = cylinder(r, r, length, mat, pos, { segments }); m.rotation.x = Math.PI / 2; return m; };
const acrossGeo = (r, length, segments = 20) => new THREE.CylinderGeometry(r, r, length, segments).rotateX(Math.PI / 2);
// A bar from p to q in the side view, at depth z.
function beam(p, q, size, mat, z, depth = size) {
  const m = box([Math.hypot(q[0] - p[0], q[1] - p[1]), size, depth], mat, [(p[0] + q[0]) / 2, (p[1] + q[1]) / 2, z], 0);
  m.rotation.z = Math.atan2(q[1] - p[1], q[0] - p[0]);
  return m;
}
// Keeps the points of a path that are at least `gap` apart, and its last point.
function thin(points, gap = 0.06) {
  const out = [points[0]];
  for (const p of points) { const l = out[out.length - 1]; if (Math.hypot(p[0] - l[0], p[1] - l[1]) >= gap) out.push(p); }
  const last = points[points.length - 1]; if (out[out.length - 1] !== last) out.push(last);
  return out;
}
// A path moved sideways by d: to the left of its direction for d > 0.
function offset(points, d, closed = false) {
  const n = points.length;
  return points.map((p, i) => {
    const a = points[closed ? (i - 1 + n) % n : Math.max(0, i - 1)], b = points[closed ? (i + 1) % n : Math.min(n - 1, i + 1)];
    const l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
    return [p[0] - (b[1] - a[1]) / l * d, p[1] + (b[0] - a[0]) / l * d];
  });
}
// A flat bar that follows a path in the side view: `width` across z, `thick` to the right of
// the path's direction.
function strip(points, mat, { z = 0, width = 0.05, thick = 0.02, closed = false } = {}) {
  const low = offset(points, -thick, closed), pos = [], n = points.length, z0 = z - width / 2, z1 = z + width / 2;
  const quad = (a, b, c, d) => pos.push(...a, ...b, ...c, ...a, ...c, ...d);
  for (let i = 0; i < (closed ? n : n - 1); i++) {
    const j = (i + 1) % n, [ax, ay] = points[i], [bx, by] = points[j], [cx, cy] = low[i], [dx, dy] = low[j];
    quad([ax, ay, z1], [bx, by, z1], [bx, by, z0], [ax, ay, z0]); // top
    quad([cx, cy, z0], [dx, dy, z0], [dx, dy, z1], [cx, cy, z1]); // underside
    quad([cx, cy, z1], [dx, dy, z1], [bx, by, z1], [ax, ay, z1]); // toward the reader
    quad([ax, ay, z0], [bx, by, z0], [dx, dy, z0], [cx, cy, z0]); // far side
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.computeVertexNormals();
  return new THREE.Mesh(geo, mat);
}
// A flat sheet with the outline `points` in the side view, `depth` thick, centred on z.
function sheetGeo(points, depth, holes = []) {
  const shape = new THREE.Shape(points.map(([x, y]) => new THREE.Vector2(x, y)));
  holes.forEach(h => shape.holes.push(new THREE.Path(h.map(([x, y]) => new THREE.Vector2(x, y)))));
  return new THREE.ExtrudeGeometry(shape, { depth, bevelEnabled: false, curveSegments: 8 }).translate(0, 0, -depth / 2);
}
const sheet = (points, depth, mat, z = 0) => { const m = new THREE.Mesh(sheetGeo(points, depth), mat); m.position.z = z; return m; };
const ring = (cx, cy, r, a0, a1, n = 24) => Array.from({ length: n + 1 }, (_, i) => { const a = a0 + (a1 - a0) * i / n; return [cx + r * Math.cos(a), cy + r * Math.sin(a)]; });
const range = (from, to, gap) => { const n = Math.max(1, Math.round(Math.abs(to - from) / gap)); return Array.from({ length: n + 1 }, (_, i) => from + (to - from) * i / n); };

// A chain wheel: teeth round the rim, with the gaps between them where the chain's rollers
// sit, and round holes in the plate. One gap points straight up.
function sprocketGeo(r, teeth, { thick = 0.02, holes = 5, root = 0.04, tip = 0.012 } = {}) {
  const pts = [], a = TAU / teeth;
  for (let i = 0; i < teeth; i++) {
    const at = Math.PI / 2 + i * a;
    [[-0.25, r - root], [0.25, r - root], [0.38, r + tip], [0.62, r + tip]].forEach(([u, rad]) => pts.push([rad * Math.cos(at + u * a), rad * Math.sin(at + u * a)]));
  }
  const hole = holes ? Array.from({ length: holes }, (_, i) => ring(0.56 * r * Math.cos(i * TAU / holes), 0.56 * r * Math.sin(i * TAU / holes), 0.2 * r, TAU, 0, 16)) : [];
  return sheetGeo(pts, thick, hole);
}
const sprocket = (r, teeth, mat, z, opts) => { const m = new THREE.Mesh(sprocketGeo(r, teeth, opts), mat); m.position.z = z; return m; };
// The path of a chain round two wheels (c1, r1) and (c2, r2), as a closed loop.
function beltLoop(c1, r1, c2, r2) {
  const base = Math.atan2(c2[1] - c1[1], c2[0] - c1[0]), d = Math.hypot(c2[0] - c1[0], c2[1] - c1[1]), lean = Math.acos((r1 - r2) / d);
  return [...ring(c1[0], c1[1], r1, base + lean, base + TAU - lean, 28), ...ring(c2[0], c2[1], r2, base - lean, base + lean, 14), [c1[0] + r1 * Math.cos(base + lean), c1[1] + r1 * Math.sin(base + lean)]];
}

// Many copies of one shape, placed again every frame.
const dummy = new THREE.Object3D();
function copies(geo, mat, count) {
  const m = new THREE.InstancedMesh(geo, mat, count);
  m.instanceMatrix.setUsage(THREE.DynamicDrawUsage); m.frustumCulled = false;
  return m;
}
function put(mesh, i, x, y, z, turn = 0, scale = 1) {
  dummy.position.set(x, y, z); dummy.rotation.z = turn; dummy.scale.setScalar(scale); dummy.updateMatrix();
  mesh.setMatrixAt(i, dummy.matrix);
}
// The links of a roller chain along a closed path: side plates that move with the chain.
function linkChain(table, pitch, mat, z, gap = 0.05, height = 0.034) {
  const count = Math.round(table.length / pitch), step = table.length / count;
  const plate = () => new THREE.BoxGeometry(step * 0.94, height, 0.006);
  const mesh = copies(merge([plate().translate(0, 0, -gap / 2), plate().translate(0, 0, gap / 2)]), mat, count * z.length);
  const a = {}, b = {};
  return {
    mesh, step,
    move(travel) {
      for (let i = 0; i < count; i++) {
        table.at(travel + i * step, a); table.at(travel + (i + 1) * step, b);
        z.forEach((zz, k) => put(mesh, i * z.length + k, (a.x + b.x) / 2, (a.y + b.y) / 2, zz, Math.atan2(b.y - a.y, b.x - a.x)));
      }
      mesh.instanceMatrix.needsUpdate = true;
    },
  };
}

// ---------- Parts ----------
const root = new THREE.Group(); scene.add(root);
const { parts, add, update } = createParts(root, { shadows: true, lively: true });

// The building: a block for the lower floor and a slab on a wall for the upper one.
{
  const g = new THREE.Group();
  g.add(box([1.7, LEVEL - FLOOR, 3], M.concrete, [ENDS.lower - 0.87, (LEVEL + FLOOR) / 2, 0], 0.015));
  g.add(box([1.7, 0.3, 3], M.concrete, [ENDS.upper + 0.87, H + LEVEL - 0.15, 0], 0.015));
  g.add(box([0.35, H - 0.3 + LEVEL - FLOOR, 3], M.concrete, [ENDS.upper + 1.3, (H - 0.3 + LEVEL + FLOOR) / 2, 0], 0.015));
  add('floors', g, zero, zero);
}

// Truss: two side frames of steel bars with ties across the bottom. The top bar runs just
// under the floor level of each landing and under the skirt on the slope.
const slopeAt = x0 => { const t = Math.tan(RIDE.slope), y0 = passY(0) + STEP.top - 0.03; return [x0, y0 + t * x0]; };
const TOP = (() => {
  const t = Math.tan(RIDE.slope), y0 = slopeAt(0)[1], ya = -0.03, yb = H - 0.03;
  return [[ENDS.lower, ya], [(ya - y0) / t, ya], [(yb - y0) / t, yb], [ENDS.upper, yb]];
})();
const DEPTH = 1.12;
const under = p => [p[0], p[1] - DEPTH];
{
  const g = new THREE.Group(), posts = [];
  for (let i = 0; i < 3; i++) {
    const [a, b] = [TOP[i], TOP[i + 1]], n = Math.max(1, Math.round(Math.hypot(b[0] - a[0], b[1] - a[1]) / 1.05));
    for (let k = i ? 1 : 0; k <= n; k++) posts.push([a[0] + (b[0] - a[0]) * k / n, a[1] + (b[1] - a[1]) * k / n]);
  }
  [-Z.truss, Z.truss].forEach(z => {
    for (let i = 0; i < 3; i++) { g.add(beam(TOP[i], TOP[i + 1], 0.08, M.truss, z, 0.06), beam(under(TOP[i]), under(TOP[i + 1]), 0.08, M.truss, z, 0.06)); }
    posts.forEach((p, i) => {
      g.add(beam(under(p), p, 0.05, M.truss, z));
      if (i) g.add(beam(i % 2 ? under(posts[i - 1]) : posts[i - 1], i % 2 ? p : under(p), 0.04, M.truss, z));
    });
  });
  posts.forEach(p => g.add(box([0.05, 0.05, Z.truss * 2], M.truss, [p[0], p[1] - DEPTH, 0], 0)));
  g.userData.anchor = [0.6, slopeAt(0.6)[1] - DEPTH, Z.truss];
  add('truss', g, zero, zero);
}
// Cladding: the stainless sheets on the outside of the truss.
{
  const g = new THREE.Group();
  const outline = [...TOP.map(p => [p[0], p[1] + 0.06]), ...TOP.map(p => [p[0], p[1] - DEPTH - 0.06]).reverse()];
  [-Z.clad, Z.clad].forEach(z => g.add(sheet(outline, 0.008, M.clad, z)));
  add('cladding', cutaway(g), zero, v3(0, -0.9, 0));
}

// Rails: an outer one for the chain's rollers and an inner one for the trailer wheels, on
// both sides, there and back. Curved guides carry the trailer wheels round the two ends.
{
  const g = new THREE.Group();
  const pass = thin(RAILS.pass), back = pass.map(([x, y]) => [x, y - 2 * R]);
  const [bx, by] = STEP.trailer, guide = RAILS.guide;
  const trailerPass = [[guide.lower[0], pass[0][1] + by], ...pass.map(([x, y]) => [x + bx, y + by]), [guide.upper[0], H - STEP.top + by]];
  const trailerBack = [[guide.lower[0], back[0][1] - by], ...back.map(([x, y]) => [x - bx, y - by]), [guide.upper[0], back[back.length - 1][1] - by]];
  [-1, 1].forEach(side => {
    g.add(strip(offset(pass, -STEP.roller), M.railChain, { z: side * Z.chain, width: 0.05, thick: 0.016 }));
    g.add(strip(offset(back, -STEP.roller), M.railChain, { z: side * Z.chain, width: 0.05, thick: 0.016 }));
    g.add(strip(offset(trailerPass, -STEP.wheel), M.railTrailer, { z: side * Z.wheel, width: 0.04, thick: 0.014 }));
    g.add(strip(offset(trailerBack, -STEP.wheel), M.railTrailer, { z: side * Z.wheel, width: 0.04, thick: 0.014 }));
    g.add(strip(ring(guide.upper[0], guide.upper[1], guide.r + STEP.wheel + 0.014, Math.PI / 2, -Math.PI / 2, 20), M.railTrailer, { z: side * Z.wheel, width: 0.04, thick: 0.014 }));
    g.add(strip(ring(guide.lower[0], guide.lower[1], guide.r + STEP.wheel + 0.014, 1.5 * Math.PI, Math.PI / 2, 20), M.railTrailer, { z: side * Z.wheel, width: 0.04, thick: 0.014 }));
  });
  g.userData.anchor = [PLACE.kneeLower + 0.9, passY(PLACE.kneeLower + 0.9) + STEP.trailer[1] - STEP.wheel, Z.wheel];
  add('tracks', g, zero, zero);
}

// Steps: the grooved tread, the curved riser, two side plates and the axles, cast in one
// piece, with yellow edges. The trailer wheels turn on the lower axle. The step's own frame
// has its origin at the chain axle.
const stepsBody = (() => {
  const { depth, top, back } = STEP, mid = back - depth / 2, geos = [];
  geos.push(new THREE.BoxGeometry(depth, 0.022, STEP.width).translate(mid, top - 0.019, 0));
  for (let i = 0; i < 28; i++) geos.push(new THREE.BoxGeometry(depth, 0.008, 0.016).translate(mid, top - 0.004, -0.486 + i * 0.036)); // the cleats
  // The riser is part of a cylinder around the back edge of this step's tread, so the tread of
  // the step below stays close to it while the two slide past each other.
  const curve = [...ring(back, top, depth, Math.PI, Math.PI * 1.215, 10), ...ring(back, top, depth - 0.014, Math.PI * 1.215, Math.PI, 10)];
  geos.push(sheetGeo(curve, STEP.width - 0.02));
  const [bx, by] = STEP.trailer;
  const side = [[back - 0.02, top - 0.02], [back - depth + 0.03, top - 0.02], [bx - 0.05, by + 0.01], [bx, by - 0.035], [bx + 0.05, by - 0.01], [0.02, -0.03]];
  [-Z.yoke, Z.yoke].forEach(z => geos.push(sheetGeo(side, 0.014).translate(0, 0, z)));
  geos.push(acrossGeo(0.014, Z.chain * 2 + 0.05, 10), acrossGeo(0.012, Z.wheel * 2 + 0.03, 10).translate(bx, by, 0));
  return copies(merge(geos), M.step, COUNT);
})();
const stepsEdge = (() => {
  const { depth, top, back } = STEP, mid = back - depth / 2;
  const geos = [-0.484, 0.484].map(z => new THREE.BoxGeometry(depth, 0.004, 0.032).translate(mid, top + 0.001, z));
  geos.push(new THREE.BoxGeometry(0.03, 0.004, STEP.width).translate(back - depth + 0.015, top + 0.001, 0));
  return copies(merge(geos), M.yellow, COUNT);
})();
const trailerWheels = copies(acrossGeo(STEP.wheel, 0.03, 20), M.wheel, COUNT * 2);
{
  const g = new THREE.Group(); g.add(stepsBody, stepsEdge, trailerWheels);
  g.userData.anchor = [-0.9, noseY(-0.9) + 0.02, 0.2];
  add('steps', g, zero, v3(0, 0.55, 0));
}

// Step chain: one on each side. Every third joint is a step's axle with a large roller.
const stepRollers = copies(acrossGeo(STEP.roller, 0.03, 22), M.roller, COUNT * 2);
const smallRollers = copies(acrossGeo(0.03, 0.03, 14), M.roller, COUNT * 4);
const stepChain = linkChain(CHAIN, PITCH / STEP.links, M.link, [-Z.chain, Z.chain]);
{
  const g = new THREE.Group(); g.add(stepRollers, smallRollers, stepChain.mesh);
  g.userData.anchor = [0.9, passY(0.9), Z.chain + 0.03];
  add('chain', g, zero, zero);
}

// Main shaft: the two chain wheels for the steps, the wheel the motor pulls on, and the wheel
// that drives the handrail. It turns in bearings on the truss.
const mainSpin = new THREE.Group(); mainSpin.position.set(XU, YU, 0);
{
  const g = new THREE.Group(); g.add(mainSpin);
  mainSpin.add(across(0.045, Z.truss * 2 - 0.04, M.shaft, [0, 0, 0]));
  [-Z.chain, Z.chain].forEach(z => mainSpin.add(sprocket(R, SPROCKET.teeth, M.sprocket, z), across(0.08, 0.07, M.shaft, [0, 0, z])));
  mainSpin.add(sprocket(DRIVE.bigWheel, 26, M.sprocket, Z.drive, { thick: 0.014, root: 0.014, tip: 0.008 }));
  mainSpin.add(sprocket(0.18, 24, M.sprocket, -Z.drive, { thick: 0.014, root: 0.014, tip: 0.008 }));
  [-1, 1].forEach(s => g.add(box([0.16, 0.16, 0.05], M.gearbox, [XU, YU, s * (Z.truss - 0.045)], 0.02)));
  g.userData.anchor = [XU + 0.2, YU + 0.2, Z.chain];
  add('driveShaft', g, zero, zero);
}

// Motor and gearbox, on a base in the machine room. The gearbox's small chain wheel is in
// line with the large one on the main shaft.
const motorSpin = new THREE.Group(), gearSpin = new THREE.Group();
{
  const g = new THREE.Group(), { x, y } = MOTOR;
  g.add(box([1.0, 0.05, 1.3], M.gearbox, [x, H - DEPTH + 0.06, 0.05], 0.01));
  [-0.25, 0.3].forEach(z => g.add(box([0.36, y - 0.17 - (H - DEPTH + 0.085), 0.08], M.gearbox, [x, (y - 0.17 + H - DEPTH + 0.085) / 2, z], 0.01)));
  g.add(across(0.17, 0.56, M.motor, [x, y, 0.07], 36));
  for (let i = 0; i < 7; i++) g.add(across(0.185, 0.018, M.motor, [x, y, -0.14 + i * 0.07], 36)); // cooling fins
  g.add(box([0.16, 0.09, 0.16], M.motor, [x, y + 0.2, 0.1], 0.015));                                 // terminal box
  g.add(box([0.38, 0.46, 0.3], M.gearbox, [x, y, 0.5], 0.03));
  g.add(box([0.3, 0.05, 0.22], M.gearbox, [x, y - 0.25, 0.5], 0.01));
  gearSpin.position.set(x, y, 0);
  gearSpin.add(across(0.03, 0.14, M.shaft, [0, 0, 0.7]), sprocket(DRIVE.smallWheel, 11, M.sprocket, Z.drive, { thick: 0.014, holes: 0, root: 0.014, tip: 0.008 }));
  g.add(gearSpin);
  g.userData.anchor = [x, y + 0.17, 0.05];
  add('motor', g, zero, v3(0, 0, 0));
}
// Brake: a drum on the motor's shaft, two shoes with red linings, and the springs that close them.
const shoes = [];
{
  const g = new THREE.Group(), { x, y } = MOTOR, z = -0.29;
  motorSpin.position.set(x, y, z);
  motorSpin.add(across(0.13, 0.09, M.shaft, [0, 0, 0], 36), across(0.035, 0.16, M.shaft, [0, 0, 0.06]));
  motorSpin.add(box([0.03, 0.2, 0.094], M.dark, [0, 0, 0], 0));     // a mark, so the turning shows
  g.add(motorSpin);
  [-1, 1].forEach(s => {
    const shoe = new THREE.Group();
    shoe.add(box([0.05, 0.3, 0.08], M.gearbox, [s * 0.185, 0, 0], 0.01), box([0.018, 0.2, 0.08], M.lining, [s * 0.15, 0, 0], 0));
    shoe.position.set(x, y, z); shoe.userData.side = s; shoes.push(shoe); g.add(shoe);
  });
  const spring = new THREE.Mesh(coilGeometry({ length: 0.3, turns: 9, radius: 0.028, wire: 0.007, axis: 'x' }), M.spring);
  spring.position.set(x, y + 0.2, z); g.add(spring);
  g.add(box([0.12, 0.09, 0.09], M.motor, [x, y - 0.21, z], 0.012)); // the electromagnet
  g.userData.anchor = [x - 0.19, y + 0.1, z];
  add('brake', g, zero, zero);
}
// Drive chain: from the gearbox to the main shaft.
const driveChain = linkChain(loopTable(beltLoop([XU, YU], DRIVE.bigWheel, [MOTOR.x, MOTOR.y], DRIVE.smallWheel)), 0.038, M.link, [Z.drive], 0.022, 0.02);
{
  const g = new THREE.Group(); g.add(driveChain.mesh);
  g.userData.anchor = [(XU + MOTOR.x) / 2, (YU + MOTOR.y) / 2 + 0.16, Z.drive];
  add('driveChain', g, zero, zero);
}

// Tension carriage: the idle chain wheels at the bottom, on a carriage that springs push
// away from the top.
const idleSpin = new THREE.Group(); idleSpin.position.set(XL, YL, 0);
{
  const g = new THREE.Group(); g.add(idleSpin);
  idleSpin.add(across(0.04, Z.glass * 2 + 0.1, M.shaft, [0, 0, 0]));
  [-Z.chain, Z.chain].forEach(z => idleSpin.add(sprocket(R, SPROCKET.teeth, M.sprocket, z), across(0.07, 0.07, M.shaft, [0, 0, z])));
  [-1, 1].forEach(s => {
    const z = s * (Z.glass + 0.035);
    g.add(box([0.62, 0.2, 0.02], M.gearbox, [XL + 0.16, YL, z], 0.004));
    const spring = new THREE.Mesh(coilGeometry({ length: 0.34, turns: 9, radius: 0.038, wire: 0.009, axis: 'x' }), M.spring);
    spring.position.set(XL + 0.66, YL, z); g.add(spring);
    const rod = cylinder(0.012, 0.012, 0.46, M.shaft, [XL + 0.66, YL, z], { segments: 10 }); rod.rotation.z = Math.PI / 2; g.add(rod);
    g.add(box([0.05, 0.2, 0.09], M.truss, [XL + 0.47, YL, z], 0.004), box([0.05, 0.2, 0.2], M.truss, [XL + 0.86, YL, s * (Z.truss - 0.08)], 0.004));
  });
  g.userData.anchor = [XL - 0.1, YL - 0.1, Z.chain];
  add('tension', g, zero, zero);
}

// Balustrade: on each side a skirt beside the steps, a deck, a glass panel and the two newel
// bases where the handrail goes in and out.
{
  const g = new THREE.Group(), xs = range(NEWEL.lower - 0.32, NEWEL.upper + 0.32, 0.1);
  const skirt = [...xs.map(x => [x, passY(x) + STEP.top - 0.035]), ...xs.map(x => [x, noseY(x) + 0.14]).reverse()];
  const deck = xs.map(x => [x, noseY(x) + 0.14]);
  const rise = 0.975, r = NEWEL.r - 0.025;
  const glass = [
    ...range(NEWEL.lower, NEWEL.upper, 0.1).map(x => [x, noseY(x) + 0.14]),
    ...ring(NEWEL.upper, H + NEWEL.y, r, -1.15, Math.PI / 2, 14),
    ...range(NEWEL.upper, NEWEL.lower, 0.1).slice(1, -1).map(x => [x, noseY(x) + rise]),
    ...ring(NEWEL.lower, NEWEL.y, r, Math.PI / 2, Math.PI + 1.15, 14),
  ];
  [-1, 1].forEach(s => {
    g.add(sheet(skirt, 0.01, M.clad, s * 0.515));
    g.add(strip(deck, M.deck, { z: s * 0.68, width: 0.35, thick: 0.02 }));
    const pane = sheet(glass, 0.012, M.glass, s * Z.glass); pane.userData.glass = true; pane.userData.noGhost = true; pane.userData.noShadow = true; g.add(pane);
    g.add(box([1.0, 0.2, 0.13], M.deck, [NEWEL.upper - 0.2, H + 0.24, s * Z.glass], 0.03), box([1.0, 0.2, 0.13], M.deck, [NEWEL.lower + 0.2, 0.24, s * Z.glass], 0.03));
  });
  add('balustrade', cutaway(g), zero, v3(0, 1.0, 0));
}

// Handrail: a closed loop on each side. It runs along the top of the glass, round the newel,
// down into the truss and back along the inside. Pale marks on it show that it moves.
const HANDRAIL = (() => {
  const back = x => passY(x) - RETURN, dip = 0.85, pts = [];
  range(NEWEL.lower, NEWEL.upper, 0.1).forEach(x => pts.push([x, noseY(x) + 1]));
  pts.push(...ring(NEWEL.upper, H + NEWEL.y, NEWEL.r, Math.PI / 2, -Math.PI / 2, 18).slice(1));
  range(0, 1, 0.1).slice(1).forEach(u => pts.push([NEWEL.upper - dip * u, H + NEWEL.y - NEWEL.r + (back(NEWEL.upper - dip) - (H + NEWEL.y - NEWEL.r)) * smooth(u)]));
  range(NEWEL.upper - dip, NEWEL.lower + dip, 0.1).slice(1, -1).forEach(x => pts.push([x, back(x)]));
  range(1, 0, 0.1).slice(0, -1).forEach(u => pts.push([NEWEL.lower + dip * u, NEWEL.y - NEWEL.r + (back(NEWEL.lower + dip) - (NEWEL.y - NEWEL.r)) * smooth(u)]));
  pts.push(...ring(NEWEL.lower, NEWEL.y, NEWEL.r, 1.5 * Math.PI, Math.PI / 2, 18).slice(1, -1));
  return pts;
})();
const railTable = loopTable([...HANDRAIL, HANDRAIL[0]]);
const railMarks = copies(new THREE.BoxGeometry(0.07, 0.004, 0.03), M.mark, Math.round(railTable.length / 0.7) * 2);
{
  const g = new THREE.Group();
  [-1, 1].forEach(s => g.add(strip(offset(HANDRAIL, 0.015, true), M.rubber, { z: s * Z.glass, width: 0.08, thick: 0.03, closed: true })));
  g.add(railMarks);
  g.userData.anchor = [1.4, noseY(1.4) + 1.02, Z.glass];
  add('handrail', g, zero, v3(0, 1.7, 0));
}
// Handrail drive: a chain from the main shaft turns a cross shaft with a friction wheel under
// each handrail. Small rollers press the belt onto the wheel.
const railSpin = new THREE.Group();
const RAIL_WHEEL = [RAIL_DRIVE.x, passY(RAIL_DRIVE.x) - RETURN - 0.015 - RAIL_DRIVE.r];
const railChain = linkChain(loopTable(beltLoop([XU, YU], 0.18, RAIL_WHEEL, 0.05)), 0.038, M.link, [-Z.drive], 0.022, 0.02);
{
  const g = new THREE.Group(), [x, y] = RAIL_WHEEL;
  railSpin.position.set(x, y, 0);
  railSpin.add(across(0.016, Z.truss * 2 - 0.1, M.shaft, [0, 0, 0], 12), sprocket(0.05, 8, M.sprocket, -Z.drive, { thick: 0.014, holes: 0, root: 0.012, tip: 0.008 }));
  [-Z.glass, Z.glass].forEach(z => {
    railSpin.add(across(RAIL_DRIVE.r, 0.08, M.roller, [0, 0, z], 30), sprocket(RAIL_DRIVE.r * 0.8, 6, M.sprocket, z + Math.sign(z) * 0.045, { thick: 0.008, holes: 3, root: 0, tip: 0 }));
    [-0.11, 0, 0.11].forEach(dx => g.add(across(0.03, 0.08, M.shaft, [x + dx, y + RAIL_DRIVE.r + 0.03 + 0.03, z], 14)));
    g.add(box([0.32, 0.03, 0.02], M.gearbox, [x, y + RAIL_DRIVE.r + 0.06, z + Math.sign(z) * 0.05], 0.004));
  });
  g.add(railSpin, railChain.mesh);
  g.userData.anchor = [x, y - 0.02, Z.glass + 0.04];
  add('handrailDrive', g, zero, zero);
}

// Floor plates over the two ends of the truss, and the comb plates where the steps go under them.
{
  const g = new THREE.Group();
  g.add(box([PLACE.combLower - 0.02 - ENDS.lower, 0.02, Z.clad * 2], M.plate, [(PLACE.combLower - 0.02 + ENDS.lower) / 2, LEVEL - 0.01, 0], 0.004));
  g.add(box([ENDS.upper - PLACE.combUpper - 0.02, 0.02, Z.clad * 2], M.plate, [(ENDS.upper + PLACE.combUpper + 0.02) / 2, H + LEVEL - 0.01, 0], 0.004));
  add('floorPlate', cutaway(g), zero, v3(0, 0.8, 0));
}
{
  const g = new THREE.Group();
  // dir: the way the teeth point, toward the steps.
  const comb = (x, y, dir) => {
    const c = new THREE.Group(); c.position.set(x, y, 0); c.rotation.z = -dir * 0.2;
    const geos = [new THREE.BoxGeometry(0.11, 0.014, STEP.width).translate(dir * 0.035, 0, 0)];
    for (let i = 0; i < 27; i++) geos.push(new THREE.BoxGeometry(0.07, 0.01, 0.014).translate(dir * 0.12, -0.002, -0.468 + i * 0.036)); // teeth between the cleats
    c.add(new THREE.Mesh(merge(geos), M.yellow));
    return c;
  };
  g.add(comb(PLACE.combLower - 0.02, LEVEL - 0.012, 1), comb(PLACE.combUpper + 0.02, H + LEVEL - 0.012, -1));
  g.userData.anchor = [PLACE.combUpper - 0.06, H + 0.03, 0.2];
  add('combs', g, zero, v3(0, 0.4, 0));
}

// Riders: plain figures, up to two on a step. They are not parts of the machine, so they keep
// out of the focus styling.
const SPOTS = [-0.23, 0.23];
const riders = (() => {
  const body = new THREE.LatheGeometry([[0.001, 0], [0.13, 0], [0.15, 0.5], [0.17, 1.05], [0.15, 1.3], [0.06, 1.38], [0.001, 1.38]].map(([r, y]) => new THREE.Vector2(r, y)), 16);
  const head = new THREE.SphereGeometry(0.11, 16, 12).translate(0, 1.52, 0);
  const m = copies(merge([body, head]), M.rider, COUNT * SPOTS.length);
  m.castShadow = true; m.userData.noContactShadow = true;
  const tones = [0x8fa3b8, 0xc9a27e, 0x9bb09a, 0xb58f8f, 0xa9a5c4].map(linear);
  for (let i = 0; i < m.count; i++) m.setColorAt(i, tones[(i * 7 + (i >> 2)) % tones.length]);
  root.add(m);
  return m;
})();
// Whether a rider stands on spot `slot` of step k on its lap: a fixed pattern, so the same
// share of spots is taken at any moment.
const chance = (k, lap, slot) => { const h = Math.sin(k * 12.9898 + lap * 78.233 + slot * 37.719) * 43758.5453; return h - Math.floor(h); };

// ---------- State and UI ----------
const state = { step: 0, explode: 0, targetExplode: 0, playing: true, focus: [], cut: false, t: 0, load: 3000, riders: true, stop: false, hide: [], solid: [] };
const shown = { speed: RIDE.speed, travel: 0, riders: 1, brake: 0, text: '' };
// The views are framed for a desktop stage (about 1.15 wide to 1 high). A narrower stage pulls
// the camera back; on phones the title and buttons cover the top and bottom, so the model sits lower.
function fit() {
  const c = stage.renderer.domElement, a = c.clientWidth / Math.max(1, c.clientHeight);
  const small = globalThis.matchMedia?.('(max-width: 800px)').matches;
  return { zoom: Math.min(1.9, Math.max(1, 1.15 / a)) * (small ? 1.15 : 1), lift: small ? 0.05 : 0 };
}
const loadInput = document.getElementById('load');
function setLoad(v) {
  state.load = v; loadInput.value = String(v);
  showRange(loadInput, ridersText(v));
}
const story = createStoryUI({
  story: ESCALATOR_STORY, state,
  onStep: s => {
    state.focus = s.focus; state.cut = s.cut; state.t = 0;
    state.riders = !!s.riders; state.stop = !!s.stop; state.hide = s.hide ?? []; state.solid = s.solid ?? [];
    setLoad(s.load);
    const v = VIEWS[s.view], f = fit(), r = v.r * f.zoom;
    stage.flyTo({ ...v, r, target: new THREE.Vector3(...v.target).add(v3(0, r * f.lift, 0)) });
  },
});
bindRange('load', setLoad);
createCallouts(stage, { parts, state, story: ESCALATOR_STORY });

const focusStyle = {
  highlight: 0.16,
  opacity(name, mesh, hot) {
    if (name === 'floors') return 1;
    if (state.cut && state.hide.includes(name)) return 0;
    let alpha = mesh.userData.glass ? 0.24 : 1;
    if (mesh.userData.cutaway && state.cut && !hot) alpha = Math.min(alpha, 0.1);
    if (state.cut && state.focus.length && !hot && !state.solid.includes(name)) alpha = Math.min(alpha, 0.26);
    return alpha;
  },
};

// ---------- Readout ----------
const $ = id => document.getElementById(id);
const OUT = { box: $('readout'), speed: $('r-speed'), shaft: $('r-shaft'), riders: $('r-riders'), motor: $('r-motor') };
function showReadout(speed, braking) {
  const text = [speedText(speed), rpmText(shaftRpm(speed)), ridersText(state.load), braking ? 'Off' : kw(motorPower(state.load, speed))];
  if (text.join() === shown.text) return;
  shown.text = text.join();
  [OUT.speed.textContent, OUT.shaft.textContent, OUT.riders.textContent, OUT.motor.textContent] = text;
  OUT.box.classList.toggle('braking', braking);
}

// ---------- Sound ----------
// A low rumble from the chains that follows the speed, a tick as each step passes the comb,
// and a knock when the brake closes.
const rumble = sound.loop({ type: 'noise', filter: 'lowpass', freq: 160, q: 0.8 });
let wasBraking = false, ticks = 0;
function playSounds(speed, braking) {
  const share = speed / RIDE.speed;
  rumble.set(state.playing ? 0.22 * share : 0, 90 + 90 * share);
  const passed = Math.floor(shown.travel / PITCH);
  if (passed !== ticks) { ticks = passed; if (state.playing) sound.click(0.05); }
  if (braking && !wasBraking) sound.thunk(0.3);
  wasBraking = braking;
}

// ---------- Frame ----------
const snap = reduced || stage.capture; // ?capture renders stills, so it skips every ease
const a = {}, b = {};
// In the last step the brake closes every 10 s: the steps slow down at a fixed rate, stand
// still for a moment, and the motor brings them back up to speed.
const braking = t => state.stop && !snap && t % 10 > 4 && t % 10 < 7.6;
const SPOT_IN = TRACK.comb + STEP.depth + 0.05, SPOT_OUT = MARK.top - TRACK.comb - 0.05; // where a tread is clear of both combs

function place(travel) {
  const pitch = PITCH / STEP.links;
  for (let k = 0; k < COUNT; k++) {
    const s = travel + k * PITCH;
    stepAt(s, a); trailerOf(a, b);
    put(stepsBody, k, a.x, a.y, 0, a.tilt); put(stepsEdge, k, a.x, a.y, 0, a.tilt);
    for (let side = 0; side < 2; side++) {
      const z = side ? 1 : -1;
      put(trailerWheels, k * 2 + side, b.x, b.y, z * Z.wheel);
      put(stepRollers, k * 2 + side, a.x, a.y, z * Z.chain);
      for (let j = 1; j < STEP.links; j++) { CHAIN.at(s + j * pitch, b); put(smallRollers, (k * 2 + side) * 2 + j - 1, b.x, b.y, z * Z.chain); }
    }
    // Riders stand in the middle of the tread while it is between the combs.
    const along = THREE.MathUtils.euclideanModulo(s, LOOP), lap = Math.floor(s / LOOP);
    const on = shown.riders * smooth((along - SPOT_IN) / 0.3) * smooth((SPOT_OUT - along) / 0.3);
    SPOTS.forEach((z, slot) => {
      const taken = on > 0 && chance(k, lap, slot) < state.load / (stepsPerSecond() * 3600 * SPOTS.length);
      put(riders, k * SPOTS.length + slot, a.x + STEP.back - STEP.depth / 2, a.y + STEP.top, z, 0, taken ? Math.max(on, 1e-4) : 1e-4);
    });
  }
  [stepsBody, stepsEdge, trailerWheels, stepRollers, smallRollers, riders].forEach(m => { m.instanceMatrix.needsUpdate = true; });
  stepChain.move(travel);
  // Everything else turns with the chain: the two pairs of chain wheels, the motor (77 times
  // faster, on the far side of the gearbox), the two drive chains and the handrail.
  const turn = -travel / R;
  mainSpin.rotation.z = idleSpin.rotation.z = turn;
  gearSpin.rotation.z = turn * DRIVE.bigWheel / DRIVE.smallWheel;
  motorSpin.rotation.z = turn * DRIVE.rpm / shaftRpm();
  railSpin.rotation.z = -travel / RAIL_DRIVE.r;
  driveChain.move(-travel * DRIVE.bigWheel / R);
  railChain.move(-travel * 0.18 / R);
  const n = railMarks.count / 2, gap = railTable.length / n;
  for (let i = 0; i < n; i++) {
    railTable.at(travel + i * gap, a);
    const nx = -Math.sin(a.angle) * 0.017, ny = Math.cos(a.angle) * 0.017;
    put(railMarks, i * 2, a.x + nx, a.y + ny, -Z.glass, a.angle); put(railMarks, i * 2 + 1, a.x + nx, a.y + ny, Z.glass, a.angle);
  }
  railMarks.instanceMatrix.needsUpdate = true;
}

let readoutTimer = 0;
startLoop(stage, dt => {
  dt = Math.max(0, dt); // the first frame can come with a time before the loop started
  update(state, focusStyle, snap ? 1 : 0.09, dt);
  if (state.playing) state.t += dt;
  const stopped = braking(state.t);
  if (state.playing && !snap) {
    const goal = stopped ? 0 : RIDE.speed, change = BRAKE.decel * dt;
    shown.speed += Math.max(-change, Math.min(change, goal - shown.speed));
    shown.travel += shown.speed * dt;
  }
  if (!state.stop || snap) shown.speed = snap ? RIDE.speed : Math.max(shown.speed, Math.min(RIDE.speed, shown.speed + dt));
  // The shoes close on the drum while the brake is on.
  shown.brake += ((stopped ? 1 : 0) - shown.brake) * (snap ? 1 : ease(dt, 14));
  shoes.forEach(s => { s.position.x = MOTOR.x - s.userData.side * 0.011 * shown.brake; });
  // Riders leave for the views that look inside, and while the parts are pulled apart.
  const people = state.riders && state.explode < 0.05 && (snap || stage.intro.t >= 1) ? 1 : 0;
  shown.riders += (people - shown.riders) * (snap ? 1 : ease(dt, 5));
  riders.visible = shown.riders > 0.01;
  place(shown.travel);

  playSounds(shown.speed, stopped);
  readoutTimer -= dt;
  if (readoutTimer <= 0) { showReadout(shown.speed, stopped); readoutTimer = 0.15; }
});
story.setStep(0, false);
