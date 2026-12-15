import * as THREE from 'three';
import { createStage, addFloor, addStudioLights } from '../../src/engine/stage.js';
import { createParts } from '../../src/engine/parts.js';
import { createCallouts } from '../../src/engine/callouts.js';
import { createStoryUI, bindRange, showRange } from '../../src/engine/story-ui.js';
import { onPalette } from '../../src/engine/studio.js';
import { sound } from '../../src/engine/sound.js';
import { startLoop, reducedMotion as reduced } from '../../src/engine/loop.js';
import { ease, life, smooth } from '../../src/engine/motion.js';
import { box, roundedRect, extrudeUp } from '../../src/kit/shapes.js';
import { createMaterials } from '../../src/kit/materials.js';
import { softDot, createParticles, heatColor } from '../../src/kit/effects.js';
import { ELEVATOR_STORY } from './story.js';
import { LIFT, people, ride, tripTime, motorKw, felt, runaway, runawayStop, tripSpeed, speedText, powerText } from './physics.js';

// ---------- Layout ----------
// Scale: 1 unit = 1 m for the machines and the car. The shaft is 300 m tall in the story and
// only 16 m here, so the car's travel is drawn far shorter than it is. The pit floor is y = 0.
// The car is at x = 0 and the counterweight beside it at x = 1.75. The reader looks in from +z.
const v3 = (x, y, z) => new THREE.Vector3(x, y, z);
const zero = v3(0, 0, 0);
const clamp01 = v => Math.max(0, Math.min(1, v));
const mod1 = v => THREE.MathUtils.euclideanModulo(v, 1);

const SLAB = 16;                               // machine room floor
const WALL_Z = -1.3;                           // back wall of the shaft
const CAR = { w: 2.0, d: 1.8, h: 2.5 };        // the cabin; the car's origin is the middle of its floor
const LOW = 2.4, TRAVEL = 9.4;                 // the car floor goes from LOW to LOW + TRAVEL
const MID = LOW + TRAVEL / 2;
const HITCH = 3.2, TAIL = -0.75;               // where the ropes leave the car, above and below its floor
const CW = { x: 1.75, h: 2.4, top: 13.6 };     // counterweight; top is its centre when the car is at LOW
const RAIL_X = 1.22, RAIL_TOP = 15.7;
const S = { x: 0.45, y: 17.2, r: 0.45 };       // traction sheave: its left side is over the car
const D = { x: 1.47, y: 16.55, r: 0.28 };      // deflector sheave: its right side is over the counterweight
const PIT = { y: 0.6, r: 0.3 };                // the two sheaves that turn the compensating ropes
const GOV = { x: -1.13, y: 16.75, z: 0.65, r: 0.2 };
const FALL = { top: 11.6, drop: 2.6, hold: 3, reset: 2 }; // the runaway in the last step

const VIEWS = {
  whole: { r: 42, theta: 0.5, phi: 1.42, target: [-1.2, 9.8, 0.9] },
  counter: { r: 34, theta: 0.8, phi: 1.45, target: [0.8, 9, 0] },
  machine: { r: 9, theta: 0.72, phi: 1.12, target: [0.5, 16.95, 0] },
  drive: { r: 12.5, theta: -0.42, phi: 1.2, target: [0, 16.6, 0] },
  rails: { r: 13.5, theta: -0.5, phi: 1.36, target: [-0.3, 8.3, 0] },
  air: { r: 15.5, theta: 0.5, phi: 1.4, target: [0, 8.3, 0] },
  brake: { r: 7.5, theta: 0.8, phi: 1.05, target: [0.5, 17.05, 0.6] },
  safety: { r: 21, theta: -0.55, phi: 1.45, target: [-1.6, 12.7, -0.8] },
};

// ---------- Stage and light ----------
const stage = createStage(document.getElementById('c'), {
  fov: 36, pbr: true, camera: VIEWS.whole, zoom: [5, 62], phiLimit: 0.2,
});
const { scene, cam } = stage;
stage.camera.far = 260; stage.camera.updateProjectionMatrix();
// The key light comes from the front left and aims at the middle of the shaft.
const lights = addStudioLights(stage, { key: [-10, 30, 15], extent: 13, far: 70, scale: 2, shadowMap: 2048 });
lights.key.target.position.set(0, 9, 0); scene.add(lights.key.target);
addFloor(stage, 0, { size: 44, cell: 1, opacity: 0.14, center: [0.3, 0], height: 6, shadowSize: 12 });

// ---------- Materials ----------
const M = createMaterials({
  steel: 'steel', brushed: 'brushed', iron: 'iron', dark: 'dark', rubber: 'rubber', copper: 'copper', brass: 'brass',
  cabin: { color: 0xcfd5db, metalness: 0.55, roughness: 0.38 },
  door: { color: 0xaeb6bf, metalness: 0.75, roughness: 0.3 },
  shroud: { color: 0xe4e7ea, roughness: 0.36, envMapIntensity: 0.7 },
  paint: { color: 0x2f5f86, metalness: 0.3, roughness: 0.45 },        // machine blue
  cabinet: { color: 0xbfc6cc, metalness: 0.3, roughness: 0.5 },
  yellow: { color: 0xe0ac1c, metalness: 0.2, roughness: 0.5 },
  red: { color: 0xc23b32, metalness: 0.2, roughness: 0.5 },
  weight: { color: 0x596069, metalness: 0.4, roughness: 0.7 },
  rope: { color: 0x7a8088, metalness: 0.7, roughness: 0.45 },
  wall: { color: 0x5d6b79, roughness: 0.95, side: THREE.FrontSide },
  concrete: { color: 0x7d868f, roughness: 0.9 },
}, { pbr: true });

// ---------- Shapes ----------
// A cylinder along z: wheels, discs, the motor.
function wheel(r, len, mat, pos, segments = 40) {
  const mesh = new THREE.Mesh(new THREE.CylinderGeometry(r, r, len, segments), mat);
  mesh.rotation.x = Math.PI / 2; mesh.position.copy(pos); return mesh;
}
// A straight rod from a to b.
const UP = v3(0, 1, 0);
function rod(a, b, radius, mat) {
  const d = b.clone().sub(a), mesh = new THREE.Mesh(new THREE.CylinderGeometry(radius, radius, d.length(), 8), mat);
  mesh.position.copy(a).addScaledVector(d, 0.5); mesh.quaternion.setFromUnitVectors(UP, d.normalize()); return mesh;
}
// A vertical rope whose ends move: a unit cylinder that span() stretches from y0 to y1.
const ropeGeo = new THREE.CylinderGeometry(1, 1, 1, 8);
function strand(x, z, radius, mat) {
  const mesh = new THREE.Mesh(ropeGeo, mat); mesh.position.set(x, 0, z); mesh.scale.set(radius, 1, radius); mesh.userData.noShadow = true; return mesh;
}
function span(mesh, y0, y1) { mesh.position.y = (y0 + y1) / 2; mesh.scale.y = Math.max(0.01, y1 - y0); }
// Rope round a wheel in the xy plane, from angle `from` to angle `to`.
function arc(cx, cy, z, r, from, to, tube, mat) {
  const mesh = new THREE.Mesh(new THREE.TorusGeometry(r, tube, 6, 24, to - from), mat);
  mesh.position.set(cx, cy, z); mesh.rotation.z = from; mesh.userData.noShadow = true; return mesh;
}

// ---------- Parts ----------
const root = new THREE.Group(); scene.add(root);
const { parts, add, update } = createParts(root, { shadows: true, lively: true });
const spin = { sheave: [], deflector: null, pit: [], rollers: [], governor: [] };

// Shaft: the back wall with a line at each landing, the pit floor and the machine room floor.
{
  const shaft = new THREE.Group();
  const wall = new THREE.Mesh(new THREE.PlaneGeometry(4.2, 18.6), M.wall); wall.position.set(0.3, 9.3, WALL_Z); shaft.add(wall);
  for (let i = 0; i < 9; i++) shaft.add(box([4.2, 0.05, 0.04], M.concrete, v3(0.3, 1.6 + i * 1.72, WALL_Z + 0.03), 0));
  shaft.add(box([4.2, 0.08, 2.7], M.concrete, v3(0.3, 0.04, 0), 0.02));
  const slab = roundedRect(4.2, 2.7, 0.05, 0.3, 0);
  slab.holes.push(roundedRect(0.24, 0.5, 0.05, 0, 0, new THREE.Path()));
  slab.holes.push(roundedRect(0.24, 0.5, 0.05, CW.x, 0, new THREE.Path()));
  slab.holes.push(roundedRect(0.14, 0.62, 0.05, GOV.x, -GOV.z, new THREE.Path()));
  shaft.add(extrudeUp(slab, 0.3, M.concrete, SLAB - 0.3));
  add('shaft', shaft, zero, zero);
}

// Guide rails: a T section for the car on each side, two lighter ones for the counterweight,
// and brackets back to the wall.
{
  const rails = new THREE.Group(), h = RAIL_TOP - 0.1, y = 0.1 + h / 2;
  [-1, 1].forEach(side => {
    rails.add(box([0.12, h, 0.04], M.steel, v3(side * RAIL_X, y, 0), 0.008));
    rails.add(box([0.03, h, 0.2], M.steel, v3(side * (RAIL_X + 0.075), y, 0), 0.008));
    for (let by = 1.2; by < RAIL_TOP; by += 2.4) rails.add(box([0.06, 0.08, -WALL_Z - 0.1], M.iron, v3(side * (RAIL_X + 0.12), by, (WALL_Z + 0.1) / 2 - 0.05), 0.01));
  });
  [-0.82, 0.82].forEach(z => rails.add(box([0.1, h, 0.03], M.steel, v3(CW.x, y, z), 0.006)));
  rails.userData.anchor = [-RAIL_X, 9.6, 0];
  add('rails', rails, zero, zero);
}

// Car: the cabin with its doors, hung in a steel frame (two uprights, a crosshead, a plank).
{
  const car = new THREE.Group();
  car.add(box([CAR.w, CAR.h, CAR.d], M.cabin, v3(0, CAR.h / 2, 0), 0.04));
  [-0.36, 0.36].forEach(x => car.add(box([0.7, 2.1, 0.03], M.door, v3(x, 1.07, CAR.d / 2 + 0.01), 0.01)));
  car.add(box([1.56, 0.1, 0.05], M.dark, v3(0, 2.2, CAR.d / 2 + 0.01), 0.01));
  car.add(box([0.012, 2.1, 0.035], M.dark, v3(0, 1.07, CAR.d / 2 + 0.012), 0));
  const lamp = new THREE.Mesh(new THREE.PlaneGeometry(0.3, 0.07), new THREE.MeshBasicMaterial({ color: 0xffb347 }));
  lamp.position.set(0, 2.33, CAR.d / 2 + 0.022); car.add(lamp);
  [-1, 1].forEach(side => car.add(box([0.08, 3.9, 0.14], M.iron, v3(side * 1.04, 1.05, 0), 0.01)));
  car.add(box([2.16, 0.14, 0.16], M.iron, v3(0, 2.72, 0), 0.02));
  car.add(box([2.16, 0.14, 0.16], M.iron, v3(0, -0.3, 0), 0.02));
  car.add(box([0.3, 0.5, 0.5], M.iron, v3(0, HITCH - 0.25, 0), 0.03)); // rope hitch
  add('car', car, zero, zero);
}

// Shrouds: a curved cap above and below the cabin that parts the air.
{
  const shrouds = new THREE.Group();
  const s = new THREE.Shape(), w = CAR.w / 2;
  s.moveTo(-w, 0); s.quadraticCurveTo(-w * 0.92, 0.5, -0.42, 0.64); s.quadraticCurveTo(0, 0.74, 0.42, 0.64);
  s.quadraticCurveTo(w * 0.92, 0.5, w, 0); s.lineTo(-w, 0);
  const geo = new THREE.ExtrudeGeometry(s, { depth: CAR.d - 0.08, bevelEnabled: true, bevelSize: 0.04, bevelThickness: 0.04, bevelSegments: 3, curveSegments: 20 });
  geo.translate(0, 0, -(CAR.d - 0.08) / 2);
  const top = new THREE.Mesh(geo, M.shroud); top.position.y = CAR.h + 0.02; shrouds.add(top);
  const bottom = new THREE.Mesh(geo, M.shroud); bottom.rotation.z = Math.PI; bottom.position.y = -0.02; shrouds.add(bottom);
  shrouds.userData.anchor = [-0.5, CAR.h + 0.55, CAR.d / 2];
  add('shrouds', shrouds, zero, v3(0, 0, 1.9));
}

// Roller guides: three sprung rubber rollers round each rail, at the four corners of the frame.
{
  const guides = new THREE.Group();
  const tyre = new THREE.CylinderGeometry(0.08, 0.08, 0.05, 24), hub = new THREE.CylinderGeometry(0.035, 0.035, 0.06, 12);
  const roller = (x, y, z, axis) => {
    const g = new THREE.Group(); g.position.set(x, y, z);
    const turn = new THREE.Group(); g.add(turn);
    const t = new THREE.Mesh(tyre, M.rubber), h = new THREE.Mesh(hub, M.brass); turn.add(t, h);
    h.add(box([0.1, 0.064, 0.02], M.brass, zero, 0)); // a bar across the hub, so the turning shows
    if (axis === 'z') g.rotation.x = Math.PI / 2; else g.rotation.z = Math.PI / 2;
    spin.rollers.push(turn); guides.add(g);
  };
  [-1, 1].forEach(side => [2.98, -0.86].forEach(y => {
    roller(side * (RAIL_X - 0.14), y, 0, 'z');
    [-0.1, 0.1].forEach(z => roller(side * RAIL_X, y, z, 'x'));
    guides.add(box([0.34, 0.04, 0.34], M.iron, v3(side * (RAIL_X - 0.1), y + (y > 0 ? -0.11 : 0.11), 0), 0.01));
  }));
  guides.userData.anchor = [-RAIL_X + 0.1, 2.98, 0.1];
  add('guides', guides, zero, v3(0, 0, 1.1));
}

// Safety gear: a jaw round each rail under the car, with a pair of wedges, and the lever and
// rod that the governor rope pulls.
const wedges = [], lever = new THREE.Group(), pullRod = box([0.03, 3.2, 0.03], M.steel, v3(-1.1, 1.15, 0.2), 0);
{
  const safety = new THREE.Group();
  [-1, 1].forEach(side => {
    [-1, 1].forEach(face => {
      safety.add(box([0.28, 0.36, 0.1], M.red, v3(side * RAIL_X, -0.48, face * 0.15), 0.015));
      const wedge = box([0.2, 0.22, 0.07], M.brass, v3(side * RAIL_X, -0.48, face * 0.062), 0.008);
      wedge.userData.hot = true; wedges.push(wedge); safety.add(wedge);
    });
    safety.add(box([0.28, 0.05, 0.4], M.red, v3(side * (RAIL_X - 0.02), -0.28, 0), 0.01));
  });
  lever.position.set(-1.04, 2.78, GOV.z - GOV.r);
  lever.add(box([0.22, 0.05, 0.05], M.red, v3(-0.07, 0, 0), 0.01));
  safety.add(lever, pullRod);
  safety.add(box([0.03, 0.03, GOV.z - GOV.r - 0.2], M.steel, v3(-1.1, 2.74, (GOV.z - GOV.r + 0.2) / 2), 0));
  safety.userData.anchor = [-RAIL_X, -0.48, 0.2];
  add('safety', safety, zero, zero);
}

// Counterweight: a yellow frame filled with iron plates.
{
  const cw = new THREE.Group(), h = CW.h;
  [-0.74, 0.74].forEach(z => cw.add(box([0.14, h, 0.08], M.yellow, v3(0, 0, z), 0.01)));
  [-1, 1].forEach(end => cw.add(box([0.2, 0.14, 1.56], M.yellow, v3(0, end * (h / 2 - 0.07), 0), 0.015)));
  for (let i = 0; i < 10; i++) cw.add(box([0.42, 0.19, 1.36], M.weight, v3(0, -h / 2 + 0.25 + i * 0.205, 0), 0.02));
  add('counterweight', cw, v3(CW.x, 0, 0), zero);
}

// Hoist ropes: from the car up over the traction sheave, across to the deflector sheave and
// down to the counterweight. The deflector moves the ropes out over the counterweight.
const ROPE_Z = [-0.14, -0.07, 0, 0.07, 0.14];
const hoist = { car: [], cw: [] };
{
  const ropes = new THREE.Group(), tube = 0.016;
  // The straight run between the two wheels touches both: its normal is at angle `lean`.
  const dx = D.x - S.x, dy = D.y - S.y, lean = Math.atan2(dy, dx) + Math.acos((S.r - D.r) / Math.hypot(dx, dy));
  const nx = Math.cos(lean), ny = Math.sin(lean);
  ROPE_Z.forEach(z => {
    const a = strand(0, z, tube, M.rope), b = strand(CW.x, z, tube, M.rope);
    hoist.car.push(a); hoist.cw.push(b); ropes.add(a, b);
    ropes.add(arc(S.x, S.y, z, S.r, lean, Math.PI, tube, M.rope));
    ropes.add(arc(D.x, D.y, z, D.r, 0, lean, tube, M.rope));
    const run = rod(v3(S.x + S.r * nx, S.y + S.r * ny, z), v3(D.x + D.r * nx, D.y + D.r * ny, z), tube, M.rope);
    run.userData.noShadow = true; ropes.add(run);
  });
  const deflector = new THREE.Group(); deflector.position.set(D.x, D.y, 0);
  deflector.add(wheel(D.r - 0.02, 0.4, M.steel, zero));
  [-0.2, 0.2].forEach(z => deflector.add(wheel(D.r + 0.03, 0.02, M.steel, v3(0, 0, z))));
  for (let i = 0; i < 4; i++) deflector.add(wheel(0.05, 0.42, M.dark, v3(Math.cos(i * Math.PI / 2) * 0.15, Math.sin(i * Math.PI / 2) * 0.15, 0), 12));
  spin.deflector = deflector; ropes.add(deflector);
  [-0.26, 0.26].forEach(z => ropes.add(box([0.5, D.y - SLAB + 0.1, 0.05], M.iron, v3(D.x, (D.y + SLAB + 0.1) / 2 - 0.05, z), 0.01)));
  ropes.userData.anchor = [0, 15.2, 0.14];
  add('ropes', ropes, zero, zero);
}

// Traction sheave: a grooved wheel. Dark holes in its web show it turning.
{
  const sheave = new THREE.Group(), turn = new THREE.Group();
  turn.add(wheel(S.r - 0.02, 0.4, M.steel, zero, 56));
  for (let i = 0; i <= ROPE_Z.length; i++) turn.add(wheel(S.r + 0.03, 0.016, M.steel, v3(0, 0, -0.175 + i * 0.07), 56));
  for (let i = 0; i < 6; i++) turn.add(wheel(0.07, 0.42, M.dark, v3(Math.cos(i * Math.PI / 3) * 0.27, Math.sin(i * Math.PI / 3) * 0.27, 0), 16));
  turn.add(wheel(0.09, 1.5, M.steel, v3(0, 0, 0.05), 20)); // the shaft, from the motor to the far bearing
  spin.sheave.push(turn); sheave.add(turn);
  sheave.userData.anchor = [S.r * 0.6, S.r * 0.7, 0.2];
  add('sheave', sheave, v3(S.x, S.y, 0), zero);
}

// Motor: a wide, short permanent magnet motor on the sheave's shaft, on its own plinth.
{
  const motor = new THREE.Group(), z = -0.66;
  motor.add(wheel(0.55, 0.72, M.paint, v3(0, 0, z), 48));
  for (let i = 0; i < 7; i++) motor.add(wheel(0.585, 0.03, M.paint, v3(0, 0, z - 0.27 + i * 0.09), 48));
  motor.add(wheel(0.3, 0.06, M.dark, v3(0, 0, z - 0.39), 32));
  motor.add(wheel(0.12, 0.12, M.brushed, v3(0, 0, z - 0.45), 24)); // encoder
  motor.add(box([0.36, 0.16, 0.3], M.cabinet, v3(0, 0.62, z), 0.02)); // terminal box
  motor.add(box([1.0, S.y - SLAB - 0.4, 0.78], M.iron, v3(0, -(S.y - SLAB + 0.4) / 2, z), 0.03));
  motor.userData.anchor = [0.3, 0.45, z + 0.2];
  add('motor', motor, v3(S.x, S.y, 0), v3(0, 0, -1.5));
}

// Brake: a disc on the shaft and two calipers. Each caliper has a pair of pads, a spring
// housing and a copper magnet coil. The pedestal carries the far bearing.
const pads = [];
{
  const brake = new THREE.Group(), z = 0.42, turn = new THREE.Group();
  turn.add(wheel(0.58, 0.04, M.steel, v3(0, 0, z), 56));
  turn.add(wheel(0.16, 0.1, M.iron, v3(0, 0, z), 24));
  for (let i = 0; i < 8; i++) turn.add(wheel(0.045, 0.045, M.dark, v3(Math.cos(i * Math.PI / 4) * 0.36, Math.sin(i * Math.PI / 4) * 0.36, z), 12));
  spin.sheave.push(turn); brake.add(turn);
  [0.62, Math.PI - 0.62].forEach(angle => {
    const caliper = new THREE.Group(); caliper.position.set(Math.cos(angle) * 0.5, Math.sin(angle) * 0.5, z); caliper.rotation.z = angle;
    caliper.add(box([0.14, 0.3, 0.34], M.paint, v3(0.19, 0, 0), 0.02)); // the bridge over the disc's rim
    [-1, 1].forEach(face => {
      caliper.add(box([0.3, 0.28, 0.08], M.paint, v3(0, 0, face * 0.13), 0.02));
      const pad = box([0.2, 0.22, 0.035], M.dark, v3(-0.02, 0, face * 0.075), 0.005); pad.userData.face = face; pads.push(pad); caliper.add(pad);
    });
    const coil = wheel(0.1, 0.12, M.copper, v3(0, 0, 0.23), 24); caliper.add(coil);
    caliper.add(wheel(0.07, 0.06, M.brushed, v3(0, 0, 0.31), 20));
    brake.add(caliper);
  });
  brake.add(box([0.28, S.y - SLAB + 0.12, 0.14], M.iron, v3(0, -(S.y - SLAB) / 2 + 0.06, z + 0.36), 0.02)); // pedestal
  brake.userData.anchor = [Math.cos(0.62) * 0.55, Math.sin(0.62) * 0.55, z + 0.2];
  add('brake', brake, v3(S.x, S.y, 0), v3(0, 0, 1.3));
}

// Drive: the cabinet that feeds the motor, with a cable tray across the floor.
const driveLamp = new THREE.Mesh(new THREE.PlaneGeometry(0.16, 0.06), new THREE.MeshBasicMaterial({ color: 0x46d17a }));
{
  const drive = new THREE.Group();
  drive.add(box([0.8, 1.8, 0.5], M.cabinet, v3(0, 0.9, 0), 0.03));
  drive.add(box([0.012, 1.6, 0.02], M.dark, v3(0, 0.9, 0.255), 0));
  [-0.2, 0.2].forEach(x => { for (let i = 0; i < 5; i++) drive.add(box([0.26, 0.02, 0.02], M.dark, v3(x, 0.25 + i * 0.06, 0.255), 0)); });
  drive.add(box([0.26, 0.16, 0.02], M.dark, v3(-0.2, 1.45, 0.255), 0.004));
  driveLamp.position.set(-0.2, 1.45, 0.268); drive.add(driveLamp);
  drive.add(box([0.05, 0.2, 0.04], M.red, v3(0.22, 1.42, 0.27), 0.01)); // main switch
  add('drive', drive, v3(-1.2, SLAB, -0.95), v3(-1.1, 0, 0));
  const cable = new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3([
    v3(-0.8, SLAB + 0.3, -0.95), v3(-0.55, SLAB + 0.06, -0.95), v3(-0.3, SLAB + 0.06, -0.8), v3(-0.08, SLAB + 0.2, -0.7),
  ]), 24, 0.04, 8), M.dark);
  parts.shaft.group.children[0].add(cable);
}

// Governor: a rope loop from the car's lever, over a wheel with two flyweights in the machine
// room and round a weighted wheel in the pit. A jaw beside the wheel grips the rope.
const flyweights = [], jaw = box([0.12, 0.16, 0.07], M.red, v3(GOV.x, GOV.y - 0.36, GOV.z + GOV.r + 0.09), 0.01);
{
  const governor = new THREE.Group(), tube = 0.012, low = 0.7;
  const side = new THREE.Group(); side.rotation.y = -Math.PI / 2; governor.add(side); // the loop lies in the yz plane
  // In side's frame x runs along world z and z along world -x.
  const at = (z, y) => v3(z, y, -GOV.x);
  const top = new THREE.Group(); top.position.copy(at(GOV.z, GOV.y)); side.add(top);
  top.add(wheel(GOV.r - 0.012, 0.05, M.brushed, zero, 32));
  [0, 1].forEach(i => {
    const arm = new THREE.Group(); arm.rotation.z = i * Math.PI;
    const weight = box([0.07, 0.06, 0.07], M.brass, v3(0.09, 0, 0.05), 0.008); arm.add(weight); flyweights.push(weight); top.add(arm);
  });
  top.add(wheel(0.035, 0.12, M.dark, zero, 12));
  spin.governor.push(top);
  const pulley = new THREE.Group(); pulley.position.copy(at(GOV.z, low)); side.add(pulley);
  pulley.add(wheel(GOV.r - 0.012, 0.05, M.brushed, zero, 32));
  pulley.add(box([0.05, 0.06, 0.07], M.dark, v3(0.11, 0, 0), 0));
  spin.governor.push(pulley);
  side.add(arc(GOV.z, GOV.y, -GOV.x, GOV.r, 0, Math.PI, tube, M.rope));
  side.add(arc(GOV.z, low, -GOV.x, GOV.r, Math.PI, 2 * Math.PI, tube, M.rope));
  [-1, 1].forEach(s => side.add(rod(at(GOV.z + s * GOV.r, low), at(GOV.z + s * GOV.r, GOV.y), tube, M.rope)));
  governor.add(box([0.1, GOV.y - SLAB + 0.1, 0.12], M.iron, v3(GOV.x + 0.08, (GOV.y + SLAB) / 2 - 0.05, GOV.z), 0.01));
  governor.add(box([0.14, 0.3, 0.2], M.weight, v3(GOV.x, low - 0.42, GOV.z), 0.02)); // tension weight
  governor.add(box([0.02, 0.3, 0.02], M.iron, v3(GOV.x, low - 0.15, GOV.z), 0));
  governor.add(jaw);
  governor.userData.anchor = [GOV.x, GOV.y + 0.1, GOV.z];
  add('governor', governor, zero, zero);
}

// Compensating ropes: from under the car, round two wheels in the pit, up to the counterweight.
const COMP_Z = [-0.105, -0.035, 0.035, 0.105];
const comp = { car: [], cw: [] };
{
  const group = new THREE.Group(), tube = 0.016, ax = PIT.r, bx = CW.x - PIT.r;
  COMP_Z.forEach(z => {
    const a = strand(0, z, tube, M.rope), b = strand(CW.x, z, tube, M.rope);
    comp.car.push(a); comp.cw.push(b); group.add(a, b);
    group.add(arc(ax, PIT.y, z, PIT.r, Math.PI, 1.5 * Math.PI, tube, M.rope));
    group.add(arc(bx, PIT.y, z, PIT.r, 1.5 * Math.PI, 2 * Math.PI, tube, M.rope));
    group.add(rod(v3(ax, PIT.y - PIT.r, z), v3(bx, PIT.y - PIT.r, z), tube, M.rope));
  });
  [ax, bx].forEach(x => {
    const turn = new THREE.Group(); turn.position.set(x, PIT.y, 0);
    turn.add(wheel(PIT.r - 0.02, 0.32, M.steel, zero));
    [-0.16, 0.16].forEach(z => turn.add(wheel(PIT.r + 0.03, 0.02, M.steel, v3(0, 0, z))));
    for (let i = 0; i < 4; i++) turn.add(wheel(0.05, 0.34, M.dark, v3(Math.cos(i * Math.PI / 2) * 0.16, Math.sin(i * Math.PI / 2) * 0.16, 0), 12));
    spin.pit.push(turn); group.add(turn);
    [-0.22, 0.22].forEach(z => group.add(box([0.12, PIT.y + 0.5, 0.04], M.yellow, v3(x, (PIT.y + 0.5) / 2 + 0.08, z), 0.008)));
  });
  group.userData.anchor = [(ax + bx) / 2, PIT.y - PIT.r, 0.11];
  add('compensation', group, zero, zero);
}

// Oil buffers in the pit, under the car and under the counterweight.
{
  const buffers = new THREE.Group();
  [[-0.62, 0.5], [-0.62, -0.5], [CW.x, 0.5], [CW.x, -0.5]].forEach(([x, z]) => {
    const body = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.13, 0.7, 20), M.yellow); body.position.set(x, 0.43, z);
    const plunger = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.06, 0.5, 16), M.steel); plunger.position.set(x, 0.95, z);
    const cap = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.12, 0.05, 20), M.rubber); cap.position.set(x, 1.22, z);
    buffers.add(body, plunger, cap);
  });
  add('buffers', buffers, zero, zero);
}

// Air streaming past the car (the shroud step).
const AIR = { above: 4.7, span: 6.9 }; // a particle's trip, from above the upper shroud to below the lower one
const air = createParticles(scene, 150, {
  size: 0.25, map: softDot(),
  seed: () => {
    // A point on the cabin's outline, seen from above. The front and the sides get the most.
    const k = Math.random(), hw = CAR.w / 2 + 0.1, hd = CAR.d / 2 + 0.12;
    const [x, z] = k < 0.5 ? [(Math.random() * 2 - 1) * hw, hd] : k < 0.7 ? [(Math.random() * 2 - 1) * hw, -hd] : [k < 0.85 ? hw : -hw, (Math.random() * 2 - 1) * hd];
    return { x, z, u: Math.random(), s: 0.8 + Math.random() * 0.4 };
  },
});
air.points.frustumCulled = false;
onPalette(p => air.material.color.set(p.ghost).convertSRGBToLinear());
// How far the air is pushed in toward the middle at this height (measured from the car floor):
// 1 beside the cabin, less over the curve of a shroud and beyond its tip.
function squeeze(y) {
  const t = y > CAR.h ? (y - CAR.h) / 0.7 : y < 0 ? -y / 0.7 : 0;
  return 1 - 0.68 * smooth(t / 1.8);
}

// ---------- State and UI ----------
const snap = reduced || stage.capture; // stills and reduced motion skip every ease
const state = {
  step: 0, explode: 0, targetExplode: 0, playing: true, focus: [], cut: false,
  mode: 'trip', air: false, people: people(),
  simT: snap ? 15 : 0, dir: 1, dwell: snap ? 0 : 1.2,   // the trip: seconds since the start, direction, time left at the floor
  fallT: snap ? runawayStop() + 1 : 0,        // the runaway's own clock
};
const RATE = 3;                               // the trip is shown three times as fast as it is
const DWELL = 2.4;
const shown = { car: MID, base: LOW, span: TRAVEL, brake: 1, grip: 0, heat: 0, fly: 0, first: true, text: '' };

// The views are framed for a desktop stage. A narrow stage pulls the camera back. On a phone the
// title and the readout cover the top left and the buttons the bottom, so the model moves to the
// right and up a little.
function fit() {
  const c = stage.renderer.domElement, a = c.clientWidth / Math.max(1, c.clientHeight);
  const small = globalThis.matchMedia?.('(max-width: 800px)').matches;
  return { zoom: Math.min(1.5, Math.max(1, 1.05 / a)), lift: small ? -0.03 : 0, side: small ? 0.13 : 0 };
}
const peopleInput = document.getElementById('people');
function setPeople(n) {
  state.people = Math.max(0, Math.min(people(), Math.round(n)));
  peopleInput.value = String(state.people);
  showRange(peopleInput, state.people === 0 ? 'Empty' : `${state.people}`);
}
const story = createStoryUI({
  story: ELEVATOR_STORY, state,
  onStep: s => {
    state.focus = s.focus; state.cut = s.cut; state.air = s.focus.includes('shrouds');
    if (s.mode === 'fall' && state.mode !== 'fall' && !snap) state.fallT = 0;
    state.mode = s.mode;
    setPeople(s.people);
    const v = VIEWS[s.view], f = fit(), r = v.r * f.zoom;
    const shift = v3(-Math.cos(v.theta) * r * f.side, r * f.lift, Math.sin(v.theta) * r * f.side);
    stage.flyTo({ ...v, r, target: v3(...v.target).add(shift) });
  },
});
bindRange('people', setPeople);
createCallouts(stage, { parts, state, story: ELEVATOR_STORY });

const heat = new THREE.Color(), black = new THREE.Color(0x000000);
const focusStyle = {
  highlight: 0.16,
  opacity(name, mesh, hot) {
    if (hot || !state.focus.length) return 1;
    if (state.cut) return name === 'shaft' ? 0.12 : 0.24;
    if (state.explode > 0.12) return name === 'shaft' ? 0.5 : 0.3;
    return 1;
  },
  decorate(material, { mesh }) {
    if (!material.emissive) return;
    if (mesh.userData.hot && shown.heat > 0.02) { material.emissive.copy(heatColor(shown.heat, heat)); material.emissiveIntensity = 1.4; return; }
    const glow = mesh.userData.glow ?? 0;
    material.emissive.copy(glow > 0.001 ? material.color : black); material.emissiveIntensity = glow;
  },
};

// The slider counts people; a full car is the rated load.
const loadKg = () => LIFT.load * state.people / people();

// ---------- Readout ----------
const $ = id => document.getElementById(id);
const OUT = { box: $('readout'), speed: $('r-speed'), height: $('r-height'), motor: $('r-motor'), felt: $('r-felt') };
function showReadout(now) {
  const kw = state.mode === 'fall' ? 0 : motorKw(loadKg(), now.v);
  const arrow = Math.abs(now.v) < 0.05 ? '' : now.v > 0 ? '↑ ' : '↓ ';
  const text = [arrow + speedText(now.v), `${Math.round(now.h)} m`, state.mode === 'fall' ? 'Off' : powerText(kw), `${Math.round(felt(now.a) * 100)}%`];
  if (text.join() === shown.text) return;
  shown.text = text.join();
  [OUT.speed.textContent, OUT.height.textContent, OUT.motor.textContent, OUT.felt.textContent] = text;
  OUT.box.classList.toggle('regen', kw <= -0.5);
  OUT.box.classList.toggle('alarm', now.tripped);
}

// ---------- Sound ----------
// The motor's hum rises with the speed, the wind grows with its square, the brake knocks shut at
// each floor and clicks open, and a bell rings on arrival. In the runaway the governor clicks
// and the wedges screech on the rails.
const hum = sound.loop({ type: 'tone', wave: 'sawtooth', freq: 50 });
const wind = sound.loop({ type: 'noise', filter: 'lowpass', freq: 400 });
const screech = sound.loop({ type: 'noise', filter: 'bandpass', freq: 2600, q: 5 });
const was = { braked: true, tripped: false, stopped: false };
function playSounds(now, braked) {
  const share = Math.min(1.2, Math.abs(now.v) / LIFT.speed), on = state.playing ? 1 : 0;
  hum.set(state.mode === 'fall' ? 0 : 0.014 * share * on, 45 + share * 110);
  wind.set(0.07 * share * share * on, 250 + share * 500);
  screech.set(now.tripped && !now.stopped ? 0.1 * on : 0);
  if (braked && !was.braked) { sound.thunk(0.3); sound.tone({ freq: 1320, gain: 0.08, release: 0.7 }); }
  if (!braked && was.braked) sound.click(0.3);
  if (now.tripped && !was.tripped) sound.click(0.5);
  if (now.stopped && !was.stopped) sound.thunk(0.55);
  Object.assign(was, { braked, tripped: now.tripped, stopped: now.stopped });
}

// ---------- Frame ----------
const T = tripTime(), STOP = runawayStop(), FALL_LOOP = STOP + FALL.hold + FALL.reset;
const fallen = runaway(STOP).d; // how far the runaway goes before it stops, in metres
let readoutTimer = 0;

// Where the car is and what it is doing: h (m), v (m/s, up is positive), a (m/s²).
function simulate(dt) {
  if (state.mode === 'fall') {
    if (state.playing && !snap) state.fallT = (state.fallT + dt * 1.5) % FALL_LOOP;
    const t = state.fallT, f = runaway(Math.min(t, STOP));
    const back = smooth((t - STOP - FALL.hold) / FALL.reset); // the last part of the loop lifts the car back up
    const d = f.d * (1 - back);
    return { h: 250 - d, v: -f.v, a: f.a, tripped: f.tripped && back === 0, stopped: f.stopped && back === 0, y: FALL.top - FALL.drop * d / fallen, braked: false };
  }
  if (state.playing && !snap) {
    if (state.dwell > 0) { state.dwell -= dt; if (state.dwell <= 0 && state.simT >= T) { state.simT = 0; state.dir = -state.dir; } }
    else { state.simT += dt * RATE; if (state.simT >= T) { state.simT = T; state.dwell = DWELL; } }
  }
  const r = ride(state.simT), up = state.dir > 0;
  const h = up ? r.h : LIFT.rise - r.h;
  return { h, v: up ? r.v : -r.v, a: up ? r.a : -r.a, tripped: false, stopped: false, y: null, braked: state.dwell > 0 || state.simT >= T || !state.playing };
}

startLoop(stage, dt => {
  dt = Math.max(0, dt);
  update(state, focusStyle, snap ? 1 : 0.09, dt);
  const now = simulate(dt);
  const k = snap || shown.first ? 1 : ease(dt, 4);

  // The close views keep the same ride inside a short stretch of the shaft.
  const short = state.mode === 'short';
  shown.base += ((short ? MID - 1.3 : LOW) - shown.base) * k;
  shown.span += ((short ? 2.6 : TRAVEL) - shown.span) * k;
  const goal = now.y ?? shown.base + shown.span * now.h / LIFT.rise;
  shown.car += (goal - shown.car) * (snap || shown.first ? 1 : ease(dt, 12));
  shown.first = false;
  const carY = shown.car, cwY = CW.top - (carY - LOW);

  ['car', 'shrouds', 'guides', 'safety'].forEach(name => { parts[name].group.position.y += carY; });
  parts.counterweight.group.position.y += cwY;
  hoist.car.forEach(m => span(m, carY + HITCH, S.y));
  hoist.cw.forEach(m => span(m, cwY + CW.h / 2, D.y));
  comp.car.forEach(m => span(m, PIT.y, carY + TAIL));
  comp.cw.forEach(m => span(m, PIT.y, cwY - CW.h / 2));

  // Every wheel turns with the rope that runs over it.
  spin.sheave.forEach(g => { g.rotation.z = -carY / S.r; });
  spin.deflector.rotation.z = -carY / D.r;
  spin.pit.forEach(g => { g.rotation.z = carY / PIT.r; });
  spin.rollers.forEach(g => { g.rotation.y = carY / 0.08; });

  // Brake: the pads sit on the disc while the car waits at a floor.
  shown.brake += ((now.braked ? 1 : 0) - shown.brake) * (snap ? 1 : ease(dt, 14));
  pads.forEach(pad => { pad.position.z = pad.userData.face * (0.075 - 0.035 * shown.brake); });

  // Governor: the flyweights swing out with the square of the speed. When it trips, the jaw
  // grips the rope, the rope stops, and the car's lever and wedges are pulled up.
  const fly = Math.min(1, (now.v / tripSpeed()) ** 2);
  shown.fly += ((now.tripped ? 1 : fly) - shown.fly) * (snap ? 1 : ease(dt, 8));
  flyweights.forEach(w => { w.position.x = 0.07 + 0.09 * shown.fly; });
  shown.grip += ((now.tripped ? 1 : 0) - shown.grip) * (snap ? 1 : ease(dt, now.tripped ? 16 : 3));
  jaw.position.z = GOV.z + GOV.r + 0.09 - 0.05 * shown.grip;
  // The governor's wheels turn with the car until the jaw holds the rope.
  if (!now.tripped) shown.govAt = carY;
  spin.governor.forEach(g => { g.rotation.z = (shown.govAt ?? carY) / GOV.r; });
  lever.rotation.z = 0.28 - 0.62 * shown.grip;
  pullRod.position.y = 1.15 + 0.1 * shown.grip;
  wedges.forEach(w => { w.position.y = -0.62 + 0.14 * shown.grip; });
  shown.heat += ((now.tripped && !now.stopped ? 1 : 0) - shown.heat) * (snap ? 1 : ease(dt, now.tripped && !now.stopped ? 6 : 1.2));

  // Lamps: the drive's turns blue while the motor generates, the car's dims at a floor.
  const kw = motorKw(loadKg(), now.v);
  driveLamp.material.color.setHex(state.mode === 'fall' ? 0xff5a4a : kw < -0.5 ? 0x5ab4ff : 0x46d17a);

  // Air past the car.
  const speed = clamp01(Math.abs(now.v) / LIFT.speed);
  const calm = clamp01(1 - state.explode * 6) * (stage.intro.t >= 1 ? 1 : 0);
  if (air.fade(state.air && !reduced ? 0.85 * speed * calm : 0, snap ? 1 : ease(dt, 4))) {
    air.points.visible = true; air.material.size = Math.max(0.16, cam.r / 62);
    air.seeds.forEach((p, i) => {
      if (state.playing) p.u = mod1(p.u + dt * p.s * 0.5 * now.v / LIFT.speed);
      const y = AIR.above - p.u * AIR.span;
      air.place(i, p.x * squeeze(y), carY + y, p.z, life(p.u, 0.14, 0.14));
    });
    air.commit();
  } else air.points.visible = false;

  playSounds(now, now.braked && state.mode !== 'fall');
  readoutTimer -= dt;
  if (readoutTimer <= 0) { showReadout(now); readoutTimer = 0.1; }
});
story.setStep(0, false);
