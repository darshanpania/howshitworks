import * as THREE from 'three';
import { createStage, addFloor, addStudioLights } from '../../src/engine/stage.js';
import { createParts } from '../../src/engine/parts.js';
import { createCallouts } from '../../src/engine/callouts.js';
import { createStoryUI, bindRange, showRange } from '../../src/engine/story-ui.js';
import { onPalette } from '../../src/engine/studio.js';
import { sound } from '../../src/engine/sound.js';
import { onThemeChange } from '../../src/site.js';
import { startLoop, reducedMotion as reduced } from '../../src/engine/loop.js';
import { life, ease, smooth } from '../../src/engine/motion.js';
import { box, cylinder, lathe } from '../../src/kit/shapes.js';
import { createMaterials, linear } from '../../src/kit/materials.js';
import { softDot, createParticles } from '../../src/kit/effects.js';
import { SMOKE_DETECTOR_STORY } from './story.js';
import { CHIP, HORN, percent, sliderIndex, threshold, newChip, tick, settle, hornOn, smokeText, currentText, checksText } from './smoke.js';

// ---------- Layout ----------
// Scale: 1 unit = 1 mm. The floor is y = 0 and the underside of the ceiling is y = CEIL. The
// alarm's own frame has its origin on the ceiling in the middle of the alarm, so everything in
// it hangs down -y. The camera looks up at it from below, the way the alarm is seen in a room.
const v3 = (x, y, z) => new THREE.Vector3(x, y, z);
const zero = v3(0, 0, 0);
const clamp01 = v => Math.max(0, Math.min(1, v));
const TAU = Math.PI * 2;

const CEIL = 170;
const B = -11.6;                               // underside of the circuit board
const CH = { x: -22, z: -10, r: 23, h: 16 };   // the chamber: centre, radius, height
const MID = B - CH.h / 2;                      // height of the beam
const PD_AT = Math.PI / 4;                     // the photodiode sits 45° off the beam
const HORN_AT = { x: 4, z: 32 };
const CELL_AT = { x: 31, z: -4 };
const BTN_AT = { x: 6, z: 6 };
const FACE = -37;                              // the cover's face
const SMOKE_FULL = 12;                         // %/m at which every smoke particle shows

const VIEWS = {
  whole: { r: 330, theta: 0.5, phi: 1.8, target: [0, CEIL - 24, 0] },
  room: { r: 560, theta: 0.42, phi: 1.6, target: [0, 92, 0] },
  chamber: { r: 200, theta: -0.3, phi: 2.25, target: [CH.x + 4, CEIL - 14, CH.z + 20] },
  beam: { r: 158, theta: 0.1, phi: 2.5, target: [CH.x, CEIL - 14, CH.z + 20] },
  chip: { r: 165, theta: 0.75, phi: 2.3, target: [6, CEIL - 14, -22] },
  horn: { r: 160, theta: 0.3, phi: 2.15, target: [HORN_AT.x - 2, CEIL - 20, HORN_AT.z + 30] },
  power: { r: 400, theta: 0.62, phi: 1.86, target: [6, CEIL - 62, 0] },
};

// ---------- Stage and light ----------
const stage = createStage(document.getElementById('c'), {
  fov: 36, pbr: true, camera: VIEWS.whole, zoom: [60, 760], phiLimit: 0.15,
});
const { scene, cam } = stage;
stage.camera.near = 2; stage.camera.far = 4000; stage.camera.updateProjectionMatrix();
addStudioLights(stage, { key: [-150, 260, 230], extent: 190, far: 900, scale: 8, shadowMap: 2048 });
// The alarm faces the floor, so a soft light from below shows its face and the parts on the board.
{
  const up = new THREE.DirectionalLight(0xfff4e6, 0.95);
  up.position.set(-70, CEIL - 220, 190); up.target.position.set(0, CEIL - 20, 0);
  scene.add(up, up.target);
}
addFloor(stage, 0, { size: 900, cell: 10, opacity: 0.12, height: 200, blur: 3, shadowSize: 420, darkness: 1.1 }); // 1 cm grid

// ---------- Materials ----------
const M = createMaterials({
  plaster: { color: 0xbfbbb3, roughness: 0.95 },
  shell: { color: 0xf1f0ec, roughness: 0.42, envMapIntensity: 0.6, side: THREE.DoubleSide },   // white plastic
  button: { color: 0xdcdad4, roughness: 0.5 },
  pipe: { color: 0xe9eef2, roughness: 0.15, metalness: 0.1 },
  pcb: { color: 0x1f5a45, roughness: 0.55 },
  black: { color: 0x17181b, roughness: 0.62 },                                                  // the chamber's plastic
  mesh: { color: 0xa9b0b8, metalness: 0.8, roughness: 0.35, side: THREE.DoubleSide },
  ledLens: { color: 0xcfe2f1, roughness: 0.08, metalness: 0.15 },
  pdLens: { color: 0x1c2036, roughness: 0.12, metalness: 0.2 },
  leg: 'steel', steel: 'steel', brushed: 'brushed', dark: 'dark', brass: 'brass',
  chip: { color: 0x17191c, metalness: 0.2, roughness: 0.4 },
  mark: { color: 0x6c737c, metalness: 0.4, roughness: 0.4 },
  part: { color: 0xc9b28a, roughness: 0.5 },
  cap: { color: 0x25407a, roughness: 0.4, metalness: 0.3 },
  hornCase: { color: 0x202327, roughness: 0.5, side: THREE.DoubleSide },
  ceramic: { color: 0xe6e3da, roughness: 0.5 },
  cell: { color: 0x2f3b4d, roughness: 0.38, metalness: 0.2 },
  label: { color: 0xc8842c, roughness: 0.45 },
  dish: { look: 'steel', side: THREE.DoubleSide },
  char: { color: 0x1d1a17, roughness: 0.95 },
}, { pbr: true });

// A fine wire mesh: the gaps are cut out of the material.
{
  const c = document.createElement('canvas'); c.width = c.height = 32;
  const g = c.getContext('2d'); g.strokeStyle = '#fff'; g.lineWidth = 5;
  g.strokeRect(0, 0, 32, 32);
  const t = new THREE.CanvasTexture(c); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(96, 12);
  M.mesh.alphaMap = t; M.mesh.alphaTest = 0.5;
}

// ---------- Helpers ----------
const cutaway = g => { g.traverse(o => { if (o.isMesh) o.userData.cutaway = true; }); return g; };
const glow = (geo, hex) => {
  const mesh = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ color: linear(hex), transparent: true, opacity: 0, depthWrite: false, side: THREE.DoubleSide }));
  mesh.userData.noContactShadow = true; mesh.visible = false;
  return mesh;
};
// A group at angle a round the chamber (0 is +x, a quarter turn is +z) whose own +x points at
// the middle of the chamber.
const facing = a => { const g = new THREE.Group(); g.rotation.y = Math.PI - a; return g; };
// A 5 mm LED or photodiode: a short barrel with a dome, 16 mm out, looking at the middle.
function lamp(mat) {
  const g = new THREE.Group();
  const barrel = cylinder(2.5, 2.5, 5, mat, [-15.5, 0, 0], { segments: 24 }); barrel.rotation.z = Math.PI / 2;
  const dome = new THREE.Mesh(new THREE.SphereGeometry(2.5, 24, 16), mat); dome.position.x = -13;
  const rim = cylinder(2.9, 2.9, 1, mat, [-18.4, 0, 0], { segments: 24 }); rim.rotation.z = Math.PI / 2;
  g.add(barrel, dome, rim);
  [-1.27, 1.27].forEach(z => g.add(box([0.5, 9, 0.5], M.leg, [-19.2, 4, z], 0)));
  return g;
}
// The tunnel a lamp looks through: two side walls and a roof.
function tunnel() {
  const g = new THREE.Group();
  [-3.6, 3.6].forEach(z => g.add(box([9, CH.h, 1.2], M.black, [-17, 0, z], 0.2)));
  g.add(box([9, 1.2, 8.4], M.black, [-17, -4.2, 0], 0.2));
  return g;
}

// ---------- Parts ----------
const root = new THREE.Group(); scene.add(root);
const { parts, add, update } = createParts(root, { shadows: true, lively: true });
const det = new THREE.Group(); det.position.set(0, CEIL, 0); root.add(det);
const chamberGroup = () => { const g = new THREE.Group(); g.position.set(CH.x, MID, CH.z); return g; };

// A piece of ceiling on a stand, and something smouldering in a dish on the floor.
{
  const g = new THREE.Group();
  const slab = box([250, 9, 250], M.plaster, [0, CEIL + 4.5, 0], 1.5); slab.userData.noShadow = true;
  g.add(slab);
  g.add(cylinder(4, 4, CEIL, M.brushed, [112, CEIL / 2, -112], { segments: 20 }));
  g.add(cylinder(34, 36, 3, M.dark, [112, 1.5, -112], { segments: 48 }));
  add('ceiling', g, zero, zero);
}
const ember = new THREE.Mesh(new THREE.TorusGeometry(7.5, 1.3, 8, 36), new THREE.MeshBasicMaterial({ toneMapped: false }));
{
  const g = new THREE.Group();
  g.add(lathe([[0.001, 1.2], [19, 1.2], [24, 5.5], [25, 5.5], [20, 0], [0.001, 0]], M.dish, { segments: 48 }));
  g.add(cylinder(8.5, 11, 5, M.char, [0, 3.6, 0], { segments: 24 }));
  g.userData.anchor = [0, 7, 9];
  add('source', g, zero, zero);
  ember.rotation.x = Math.PI / 2; ember.position.y = 5.8; g.add(ember); // lights itself, so it stays out of the focus styling
}

// The base screws to the ceiling. The board hangs under it with its parts facing down.
{
  const g = lathe([[0.001, 0], [55, 0], [55, -3], [61, -3], [61, -9], [58.6, -9], [58.6, -5.4], [0.001, -5.4]], M.shell, { segments: 72 });
  add('base', g, zero, zero, det);
}
{
  const g = new THREE.Group();
  g.add(cylinder(52, 52, 1.6, M.pcb, [0, B + 0.8, 0], { segments: 64 }));
  [[38, 30], [-40, 26], [-2, -46]].forEach(([x, z]) => g.add(cylinder(2.6, 2.6, 4.6, M.shell, [x, B + 3.9, z], { segments: 12 })));
  // Small parts: a capacitor, resistors, the test switch and the battery's clips.
  g.add(cylinder(3.2, 3.2, 7, M.cap, [-4, B - 3.5, -43], { segments: 20 }));
  [[30, -34, 0.4], [36, 26, 1.2], [-12, 30, 0.2], [-22, 34, 1.4], [16, -22, 0]].forEach(([x, z, turn]) => {
    const r = box([4.2, 1.4, 1.8], M.part, [x, B - 0.7, z], 0.3); r.rotation.y = turn; g.add(r);
  });
  g.add(box([6, 3, 6], M.chip, [BTN_AT.x, B - 1.5, BTN_AT.z], 0.4), cylinder(1.6, 1.6, 1.2, M.mark, [BTN_AT.x, B - 3.4, BTN_AT.z], { segments: 16 }));
  [-19.5, 19.5].forEach(dz => g.add(box([11, 12, 0.7], M.brass, [CELL_AT.x, B - 6, CELL_AT.z + dz], 0.2)));
  add('board', g, zero, zero, det);
}

// The chamber: a floor against the board, a ring of slanted fins, and the tunnels of the LED and
// the photodiode. A wall between the two tunnels stops any direct light.
{
  const g = chamberGroup();
  g.add(cylinder(CH.r, CH.r, 1, M.black, [0, CH.h / 2 - 0.5, 0], { segments: 48 }));
  const gap = a => Math.abs(Math.atan2(Math.sin(a), Math.cos(a)));
  for (let i = 0; i < 16; i++) {
    const a = i / 16 * TAU;
    if (gap(a) < 0.25 || gap(a - Math.PI) < 0.25 || gap(a - PD_AT) < 0.25) continue;
    const fin = box([8, CH.h, 1.1], M.black, [Math.cos(a) * 19.2, 0, Math.sin(a) * 19.2], 0.25);
    fin.rotation.y = -a + 0.85; g.add(fin);
  }
  const ledTunnel = facing(Math.PI); ledTunnel.add(tunnel()); g.add(ledTunnel);
  const pdTunnel = facing(PD_AT); pdTunnel.add(tunnel()); g.add(pdTunnel);
  const wall = box([8, CH.h, 1.1], M.black, [Math.cos(1.75) * 9.5, 0, Math.sin(1.75) * 9.5], 0.25); wall.rotation.y = -1.75; g.add(wall);
  g.userData.anchor = [CH.x - 14, MID - 6, CH.z + 14];
  const holder = new THREE.Group(); holder.add(g);
  add('chamber', holder, zero, v3(0, -8, 0), det);
}
// The light trap: a narrowing pocket that the beam goes into and does not come out of.
{
  const g = chamberGroup();
  [-1, 1].forEach(s => { const side = box([10, CH.h, 1.1], M.black, [17.5, 0, s * 3.1], 0.25); side.rotation.y = s * 0.42; g.add(side); });
  g.add(box([1.2, CH.h, 5], M.black, [22.2, 0, 0], 0.25));
  const holder = new THREE.Group(); holder.add(g); holder.userData.anchor = [CH.x + 18, MID - 8, CH.z];
  add('trap', holder, zero, v3(0, -8, 0), det);
}
const ledGlow = new THREE.Mesh(new THREE.SphereGeometry(2.7, 16, 12), new THREE.MeshBasicMaterial({ color: linear(0xff3b2f), transparent: true, opacity: 0, depthWrite: false, toneMapped: false }));
{
  const g = chamberGroup(); const turn = facing(Math.PI); turn.add(lamp(M.ledLens)); g.add(turn);
  const holder = new THREE.Group(); holder.add(g); holder.userData.anchor = [CH.x - 13, MID - 2.5, CH.z];
  add('led', holder, zero, v3(-10, -8, 0), det);
  ledGlow.position.set(CH.x - 13, MID, CH.z); ledGlow.userData.noContactShadow = true; holder.add(ledGlow);
}
{
  const g = chamberGroup(); const turn = facing(PD_AT); turn.add(lamp(M.pdLens)); g.add(turn);
  const holder = new THREE.Group(); holder.add(g);
  holder.userData.anchor = [CH.x + Math.cos(PD_AT) * 13, MID - 2.5, CH.z + Math.sin(PD_AT) * 13];
  add('photodiode', holder, zero, v3(7, -8, 7), det);
}
// The chamber's lid and the insect mesh round the fins.
{
  const g = chamberGroup();
  g.add(cylinder(CH.r + 0.8, CH.r + 0.8, 1.2, M.black, [0, -CH.h / 2 - 0.6, 0], { segments: 48 }));
  g.add(cylinder(CH.r + 0.5, CH.r + 0.5, CH.h, M.mesh, [0, 0, 0], { segments: 64, open: true }));
  const holder = cutaway(new THREE.Group().add(g)); holder.userData.anchor = [CH.x, MID - CH.h / 2 - 1.2, CH.z + 12];
  add('screen', holder, zero, v3(0, -30, 0), det);
}

// The chip, with its legs on the board.
{
  const g = new THREE.Group(); g.position.set(14, B, -35); g.rotation.y = 0.35;
  g.add(box([10, 1.7, 4], M.chip, [0, -1.05, 0], 0.15), box([0.9, 0.06, 0.9], M.mark, [-3.9, -1.92, -1.2], 0));
  for (let i = 0; i < 8; i++) [-2.6, 2.6].forEach(z => g.add(box([0.45, 0.5, 1.4], M.leg, [-4.45 + i * 1.27, -0.3, z], 0)));
  const holder = new THREE.Group(); holder.add(g); holder.userData.anchor = [14, B - 2, -35];
  add('chip', holder, zero, zero, det);
}

// The horn: a case with one hole, and the brass disc with its ceramic layer inside.
const disc = new THREE.Group();
{
  const g = new THREE.Group(); g.position.set(HORN_AT.x, B, HORN_AT.z);
  g.add(lathe([[14, 0], [14, -10.5], [4.2, -10.5], [4.2, -13.5], [3.2, -13.5], [3.2, -9.5], [13, -9.5], [13, 0]], M.hornCase, { segments: 48 }));
  const holder = cutaway(new THREE.Group().add(g)); holder.userData.anchor = [HORN_AT.x + 10, B - 10.5, HORN_AT.z + 8];
  add('horn', holder, zero, v3(0, -34, 0), det);
}
{
  disc.position.set(HORN_AT.x, B - 3.2, HORN_AT.z);
  disc.add(cylinder(13.5, 13.5, 0.4, M.brass, [0, 0, 0], { segments: 48 }), cylinder(9.5, 9.5, 0.3, M.ceramic, [0, 0.35, 0], { segments: 40 }));
  const holder = new THREE.Group(); holder.add(disc); holder.userData.anchor = [HORN_AT.x - 6, B - 3.5, HORN_AT.z + 8];
  add('piezo', holder, zero, v3(0, -17, 0), det);
}

// The battery: a lithium cell 17 mm wide and 34.5 mm long, lying in its clips.
{
  const g = new THREE.Group(); g.position.set(CELL_AT.x, B - 10, CELL_AT.z); g.rotation.x = Math.PI / 2;
  g.add(cylinder(8.5, 8.5, 33, M.cell, [0, 0, 0], { segments: 40 }), cylinder(8.56, 8.56, 12, M.label, [0, 3, 0], { segments: 40 }));
  g.add(cylinder(3, 3, 1.5, M.steel, [0, 17.25, 0], { segments: 20 }), cylinder(7.6, 7.6, 0.6, M.steel, [0, -16.8, 0], { segments: 32 }));
  const holder = new THREE.Group(); holder.add(g); holder.userData.anchor = [CELL_AT.x, B - 18.5, CELL_AT.z + 6];
  add('battery', holder, zero, v3(34, -26, 0), det);
}

// The cover: a rim, a ring of ribs with the vents between them, and the face. The test button
// has a clear stem that also carries the light of the red status LED to the outside.
const statusLed = new THREE.Mesh(new THREE.SphereGeometry(1.5, 12, 8), new THREE.MeshBasicMaterial({ toneMapped: false }));
{
  const g = new THREE.Group();
  g.add(lathe([[62, -8], [62, -11.5], [59.6, -11.5], [59.6, -8], [62, -8]], M.shell, { segments: 72 }));
  for (let i = 0; i < 40; i++) {
    const a = (i + 0.5) / 40 * TAU;
    const rib = box([2.4, 13.6, 2], M.shell, [Math.cos(a) * 60.8, -18.2, Math.sin(a) * 60.8], 0.4); rib.rotation.y = -a; g.add(rib);
  }
  g.add(lathe([[0.001, FACE], [40, FACE], [47, FACE + 0.6], [54, FACE + 2.5], [59, FACE + 5.5], [61.5, FACE + 9], [62, FACE + 12.2], [59.6, FACE + 12.2], [59.2, FACE + 9.4], [57, FACE + 6.6], [52.6, FACE + 4], [46.5, FACE + 2.3], [40, FACE + 1.8], [0.001, FACE + 1.8]], M.shell, { segments: 72 }));
  // The horn's outlet: a few slots in the face.
  [-6, -3, 0, 3, 6].forEach(dz => g.add(box([14 - Math.abs(dz) * 1.1, 0.5, 1.3], M.dark, [HORN_AT.x, FACE - 0.05, HORN_AT.z + dz], 0)));
  g.add(cylinder(10.4, 10.4, 0.5, M.dark, [BTN_AT.x, FACE + 0.1, BTN_AT.z], { segments: 40 }));
  cutaway(g); g.userData.anchor = [-34, FACE, 30];
  add('cover', g, zero, v3(0, -64, 0), det);
  statusLed.position.set(-20, FACE - 0.4, 28); g.add(statusLed); // lights itself
}
{
  const g = new THREE.Group();
  g.add(cylinder(9.4, 9, 2.6, M.button, [BTN_AT.x, FACE - 0.6, BTN_AT.z], { segments: 40 }));
  g.add(cylinder(2.2, 2.2, FACE + 1.2 - (B - 4.2), M.pipe, [BTN_AT.x, (FACE + 0.8 + B - 4.2) / 2, BTN_AT.z], { segments: 16 }));
  g.userData.anchor = [BTN_AT.x + 5, FACE - 1.9, BTN_AT.z + 5];
  add('button', g, zero, v3(0, -80, 0), det);
}

// ---------- Light in the chamber ----------
// The beam from the LED into the trap, the light the smoke scatters toward the photodiode, and
// the smoke particles that light up in the beam. Infrared is invisible: it is drawn in red.
const optics = chamberGroup(); det.add(optics);
const beam = glow(new THREE.CylinderGeometry(4.2, 1.4, 31, 24, 1, true), 0xff3b2f);
beam.rotation.z = -Math.PI / 2; beam.position.x = 3.5; optics.add(beam);
const scatter = glow(new THREE.CylinderGeometry(2.3, 3.6, 11, 20, 1, true), 0xff7a4a);
{
  const turn = new THREE.Group(); turn.rotation.y = -PD_AT; optics.add(turn);
  scatter.rotation.z = -Math.PI / 2; scatter.position.x = 7.5; turn.add(scatter);
}
const inBeam = (x, y, z) => x > -11 && x < 17 && Math.hypot(y, z) < 1.6 + (x + 11) * 0.1;

// ---------- Smoke ----------
// Two clouds: the plume that rises from the dish, flows round the cover and spreads under the
// ceiling, and the smoke that drifts through the chamber. The slider sets how many show.
let seedN = 7;
const rand = () => { seedN = (seedN * 16807) % 2147483647; return seedN / 2147483647; };
const dot = softDot();
const PLUME = 220, INSIDE = 44;
const plume = createParticles(root, PLUME, { size: 6, map: dot, seed: () => ({ u: rand(), a: rand() * TAU, w: rand() * TAU, h: rand(), sp: 0.75 + rand() * 0.5 }) });
const inside = createParticles(optics, INSIDE, { size: 2.2, map: dot, seed: () => ({ u: rand(), a: rand() * TAU, off: (rand() * 2 - 1) * 15, y: (rand() * 2 - 1) * 5.5, sp: 0.7 + rand() * 0.6 }) });
const glints = createParticles(optics, INSIDE, { color: linear(0xff5a3c).getHex(), size: 3, map: dot });
[plume, inside, glints].forEach(c => { c.points.frustumCulled = false; c.points.userData.noContactShadow = true; });
glints.material.depthTest = false; glints.points.renderOrder = 5; glints.material.toneMapped = false;
onThemeChange(theme => {
  const grey = linear(theme === 'dark' ? 0xcdd3da : 0x4a463f);
  plume.material.color.copy(grey); inside.material.color.copy(grey);
});
const TOP = CEIL + FACE - 8; // the plume turns outward just under the face
function plumeAt(s, out) {
  if (s.u < 0.5) {
    const k = s.u / 0.5, rad = 3 + 15 * k * k, sway = Math.sin(k * 9 + s.w) * 14 * k * (1 - k);
    return out.set(Math.cos(s.a) * rad + sway, 8 + (TOP - 8) * k, Math.sin(s.a) * rad + sway * 0.6);
  }
  const k = (s.u - 0.5) / 0.5, rho = 18 + 104 * k;
  const y = TOP + (CEIL - 3 - s.h * 7 - TOP) * smooth((rho - 52) / 34);
  return out.set(Math.cos(s.a) * rho, y, Math.sin(s.a) * rho);
}

// Sound rings that leave the horn's outlet with each beep.
const rings = [0, 1, 2].map(() => {
  const ring = glow(new THREE.RingGeometry(0.93, 1, 48), 0x2c5a8c);
  ring.rotation.x = Math.PI / 2; det.add(ring);
  return ring;
});
onPalette(p => rings.forEach(r => r.material.color.set(p.ghost).convertSRGBToLinear()));

// ---------- State and UI ----------
const state = { step: 0, explode: 0, targetExplode: 0, playing: true, focus: [], cut: false, t: 0, smoke: 0 };
const chip = newChip();
const shown = { flash: 0, alarmT: 0, beep: 0, text: '' };
// On this page's clock the chip checks every 2.4 s, not every 10 s, so the flashes can be followed.
const CLOCK = { standby: 2.4, afterOne: 1.3, afterTwo: 0.9 };
// The views are framed for a desktop stage (about 1.15 wide to 1 high). A narrower stage pulls
// the camera back; on phones the title covers the top, so the model sits lower (the camera looks
// up, so a higher target does that).
function fit() {
  const c = stage.renderer.domElement, a = c.clientWidth / Math.max(1, c.clientHeight);
  const small = globalThis.matchMedia?.('(max-width: 800px)').matches;
  return { zoom: Math.min(1.8, Math.max(1, 1.15 / a)) * (small ? 1.2 : 1), lift: small ? 0.06 : 0 };
}
const smokeInput = document.getElementById('smoke');
function setSmoke(index) {
  state.smoke = Math.max(0, Math.min(Number(smokeInput.max), Math.round(index)));
  smokeInput.value = String(state.smoke);
  showRange(smokeInput, smokeText(percent(state.smoke)));
}
const story = createStoryUI({
  story: SMOKE_DETECTOR_STORY, state,
  onStep: s => {
    state.focus = s.focus; state.cut = s.cut; state.t = 0;
    setSmoke(sliderIndex(s.smoke));
    Object.assign(chip, newChip()); shown.alarmT = 0; // each step starts from standby, so the count can be followed
    const v = VIEWS[s.view], f = fit(), r = v.r * f.zoom;
    stage.flyTo({ ...v, r, target: new THREE.Vector3(...v.target).add(v3(0, r * f.lift, 0)) });
  },
});
bindRange('smoke', setSmoke);
createCallouts(stage, { parts, state, story: SMOKE_DETECTOR_STORY });

const SOLID = ['ceiling', 'source', 'base', 'board', 'chamber']; // never in the way of a view from below
const focusStyle = {
  highlight: 0.16,
  opacity(name, mesh, hot) {
    if (SOLID.includes(name)) return 1;
    let alpha = 1;
    if (mesh.userData.cutaway && state.cut) alpha = hot ? 0.3 : 0.1;
    if (state.cut && state.focus.length && !hot) alpha = Math.min(alpha, 0.3);
    return alpha;
  },
};

// ---------- Readout ----------
const $ = id => document.getElementById(id);
const OUT = { box: $('readout'), smoke: $('r-smoke'), sensor: $('r-sensor'), checks: $('r-checks'), horn: $('r-horn') };
function showReadout(pct) {
  const text = [smokeText(pct), currentText(chip.reading), checksText(chip.count), chip.alarm ? `${HORN.db} dB` : 'Silent'];
  if (text.join() === shown.text) return;
  shown.text = text.join();
  [OUT.smoke.textContent, OUT.sensor.textContent, OUT.checks.textContent, OUT.horn.textContent] = text;
  OUT.box.classList.toggle('high', chip.count > 0);
  OUT.box.classList.toggle('alarm', chip.alarm);
}

// ---------- Sound ----------
// The horn at its real pitch and in its real pattern, but quiet. A soft tick marks each flash.
const horn = sound.loop({ type: 'tone', freq: HORN.hz, wave: 'sine' });

// ---------- Frame ----------
const snap = reduced || stage.capture; // ?capture renders stills, so it skips every ease
const tmp = new THREE.Vector3();
const RED = linear(0xff2a1f), EMBER = linear(0xff6a1a);
startLoop(stage, dt => {
  dt = Math.max(0, dt); // the first frame can come with a time before the loop started
  update(state, focusStyle, snap ? 1 : 0.09, dt);
  const run = state.playing && !snap;
  if (state.playing) state.t += dt;
  const pct = percent(state.smoke), level = clamp01(pct / SMOKE_FULL);
  // In an exploded view the parts are not where the light is, and during the intro the model
  // is still coming together.
  const ready = stage.intro.t >= 1;
  const calm = clamp01(1 - state.explode * 8) * (ready ? 1 : 0);

  // The chip: a flash, a reading and a count. A still shows where the routine ends up.
  if (snap) { settle(chip, pct); shown.flash = 1; }
  else if (run && ready) {
    if (tick(chip, dt, pct, CLOCK)) { shown.flash = 1; if (state.cut) sound.tone({ freq: 1800, gain: 0.03, release: 0.03 }); }
    else shown.flash = Math.max(0, shown.flash - dt / 0.45);
  }
  shown.alarmT = chip.alarm ? shown.alarmT + (run ? dt : 0) : 0;
  const beeping = chip.alarm && (snap || hornOn(shown.alarmT));
  shown.beep += ((beeping ? 1 : 0) - shown.beep) * (snap ? 1 : ease(dt, 30));

  // The beam, and the light that smoke in the beam sends to the photodiode.
  const flash = smooth(shown.flash) * calm, inside3d = state.cut ? 1 : 0;
  beam.material.opacity = 0.38 * flash * inside3d; beam.visible = beam.material.opacity > 0.01;
  scatter.material.opacity = 0.5 * flash * inside3d * clamp01(pct / 8); scatter.visible = scatter.material.opacity > 0.01;
  ledGlow.material.opacity = 0.9 * smooth(shown.flash) * (ready ? 1 : 0);

  // Smoke in the chamber drifts straight through; the particles in the beam light up.
  const size = Math.max(1.5, Math.min(5, cam.r / 55));
  if (inside.fade(pct > 0 && calm > 0.5 && state.cut ? 0.85 : 0, snap ? 1 : ease(dt, 4))) {
    inside.points.visible = glints.points.visible = true;
    inside.material.size = size; glints.material.size = size * 1.5; glints.material.opacity = flash;
    inside.seeds.forEach((s, i) => {
      if (run) s.u = THREE.MathUtils.euclideanModulo(s.u + dt * 0.09 * s.sp, 1);
      const d = (s.u * 2 - 1) * 30, x = Math.cos(s.a) * d - Math.sin(s.a) * s.off, z = Math.sin(s.a) * d + Math.cos(s.a) * s.off;
      const on = (i + 0.5) / INSIDE <= level ? life(s.u, 0.15, 0.15) : 0;
      inside.place(i, x, s.y, z, on);
      glints.place(i, x, s.y, z, inBeam(x, s.y, z) ? on : 0);
    });
    inside.commit(); glints.commit();
  } else inside.points.visible = glints.points.visible = false;

  // The plume. It thins out while the view is inside the alarm.
  if (plume.fade(pct > 0 && ready ? (state.cut ? 0.22 : 0.55) : 0, snap ? 1 : ease(dt, 3))) {
    plume.points.visible = true; plume.material.size = Math.max(7, Math.min(15, cam.r / 36));
    plume.seeds.forEach((s, i) => {
      if (run) s.u = THREE.MathUtils.euclideanModulo(s.u + dt * 0.085 * s.sp, 1);
      plumeAt(s, tmp); plume.place(i, tmp.x, tmp.y, tmp.z, (i + 0.5) / PLUME <= level ? life(s.u, 0.08, 0.3) : 0);
    });
    plume.commit();
  } else plume.points.visible = false;
  ember.material.color.copy(EMBER).multiplyScalar(0.12 + 0.88 * level * (0.82 + 0.18 * Math.sin(state.t * 5)));

  // The horn: the disc bends (drawn much larger than life) and rings leave the outlet.
  disc.position.y = B - 3.2 + (run ? 0.45 * shown.beep * Math.sin(state.t * 70) : 0);
  rings.forEach((ring, i) => {
    const p = (shown.alarmT * 1.6 + i / 3) % 1, alpha = shown.beep * (1 - p) * 0.8 * (reduced && !stage.capture ? 0 : 1);
    ring.visible = alpha > 0.01; ring.material.opacity = alpha;
    const offset = parts.cover.group.position.y; // the outlet moves with the cover
    ring.position.set(HORN_AT.x, FACE - 2 - 46 * p + offset, HORN_AT.z); ring.scale.setScalar(7 + 34 * p);
  });
  statusLed.material.color.copy(RED).multiplyScalar(beeping ? 1 : chip.count > 0 ? 0.25 + 0.75 * shown.flash : 0.1);
  horn.set(state.playing ? 0.05 * shown.beep : 0);

  showReadout(pct);
});
story.setStep(0, false);
