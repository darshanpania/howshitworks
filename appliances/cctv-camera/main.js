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
import { box, cylinder, roundedRect } from '../../src/kit/shapes.js';
import { createMaterials, linear } from '../../src/kit/materials.js';
import { softDot, createParticles } from '../../src/kit/effects.js';
import { CCTV_STORY } from './story.js';
import { FOCALS, LUX, LEDS, DETAIL, SENSOR, sensorWidth, sensorHeight, fovH, fovV, reach, nextMode, watts, mm, luxText } from './optics.js';

// ---------- Layout ----------
// Scale: 1 unit = 1 mm. The floor is y = 0. The camera looks along +x from a wall at the left;
// its own frame has its origin in the middle of the housing, on the axis of the lens. The model
// figure stands in front of it, and the recorder with its monitor stands behind, out of the picture.
const v3 = (x, y, z) => new THREE.Vector3(x, y, z);
const zero = v3(0, 0, 0);
const clamp01 = v => Math.max(0, Math.min(1, v));
const TAU = Math.PI * 2;

const CY = 95;                       // height of the lens axis above the floor
const XS = 41.3;                     // the face of the sensor
const SW = sensorWidth() * 1000, SH = sensorHeight() * 1000; // the sensor's picture area, mm
const FIGURE = { x: 295, h: 100 };   // the model figure: where it stands and how tall it is
const WINDOW_X = 82;                 // the front glass
const REC = { x: 112, z: -272, w: 220, h: 46, d: 180 }; // the recorder's box on the floor
const WALL_X = -125;

const VIEWS = {
  whole: { r: 720, theta: 0.42, phi: 1.2, target: [105, 78, -40] },
  lens: { r: 118, theta: 0.3, phi: 1.26, target: [62, CY, 0] },
  field: { r: 840, theta: 0.3, phi: 0.82, target: [150, 95, -70] },
  sensor: { r: 30, theta: 0.72, phi: 1.3, target: [XS, CY, 0] },
  filter: { r: 62, theta: 0.95, phi: 1.2, target: [44, CY, 3] },
  night: { r: 580, theta: 0.86, phi: 1.26, target: [150, 82, -70] },
  chip: { r: 96, theta: -0.8, phi: 1.25, target: [26, CY, 0] },
  record: { r: 690, theta: 0.2, phi: 0.98, target: [50, 100, -120] },
};

// ---------- Stage and light ----------
const stage = createStage(document.getElementById('c'), {
  fov: 36, pbr: true, camera: VIEWS.whole, zoom: [16, 1900], phiLimit: 0.15,
});
const { scene, cam, renderer } = stage;
stage.camera.near = 1; stage.camera.far = 7000; stage.camera.updateProjectionMatrix();
addStudioLights(stage, { key: [-240, 520, 420], extent: 420, far: 1600, scale: 12, shadowMap: 2048 });
addFloor(stage, 0, { size: 1800, cell: 20, opacity: 0.12, center: [90, -60], height: 240, blur: 3, shadowSize: 760, darkness: 1.3 }); // 2 cm grid

// ---------- Materials ----------
const M = createMaterials({
  shell: { color: 0xe9eaec, metalness: 0.25, roughness: 0.32, envMapIntensity: 0.7, side: THREE.DoubleSide }, // painted aluminium
  bezel: { color: 0x17191c, metalness: 0.3, roughness: 0.45 },
  glass: { color: 0xe6f1f5, metalness: 0, roughness: 0.05, side: THREE.DoubleSide },
  blueGlass: { color: 0x58c3dc, metalness: 0, roughness: 0.08, side: THREE.DoubleSide },
  barrel: { color: 0x16181b, metalness: 0.5, roughness: 0.42, side: THREE.DoubleSide },
  holder: { color: 0x25282d, roughness: 0.6, side: THREE.DoubleSide },
  pcb: { color: 0x1f5a45, roughness: 0.55 },
  blackPcb: { color: 0x15171a, roughness: 0.6, side: THREE.DoubleSide },
  chip: { color: 0x17191c, metalness: 0.2, roughness: 0.4 },
  mark: { color: 0x6c737c, metalness: 0.4, roughness: 0.4 },
  ceramic: { color: 0x2d3036, roughness: 0.5 },
  led: { color: 0xd9d2dc, roughness: 0.2 },
  cell: { color: 0xb5651d, roughness: 0.4 },
  gold: { color: 0xe0b85a, metalness: 0.9, roughness: 0.25 },
  copper: 'copper', steel: 'steel', brushed: 'brushed', dark: 'dark', iron: 'iron',
  can: { color: 0xcfd4da, metalness: 0.85, roughness: 0.3 },
  cap: { color: 0x2a2f3a, metalness: 0.4, roughness: 0.4 },
  ferrite: { color: 0x3a3d42, roughness: 0.7 },
  jacket: { color: 0x23262b, roughness: 0.7 },
  plug: { color: 0xd8dde2, roughness: 0.25 },
  wall: { color: 0xd9d4c8, roughness: 0.9 },
  stand: { color: 0x3a3f46, metalness: 0.5, roughness: 0.45 },
  skin: { color: 0xd8a78f, roughness: 0.7 },
  coat: { color: 0xd9552b, roughness: 0.65 },
  jeans: { color: 0x2c5a8c, roughness: 0.75 },
  recorder: { color: 0x1d2025, metalness: 0.4, roughness: 0.5 },
  tray: { color: 0x9aa1a9, metalness: 0.8, roughness: 0.4 },
  platter: { color: 0xe6e9ec, metalness: 1, roughness: 0.08 },
}, { pbr: true });

// ---------- Helpers ----------
const alongX = mesh => { mesh.rotation.z = -Math.PI / 2; return mesh; }; // a cylinder's top end points to +x
const facingX = mesh => { mesh.rotation.y = Math.PI / 2; return mesh; }; // a flat shape faces +x
const tag = (g, key) => { g.traverse(o => { if (o.isMesh) o.userData[key] = true; }); return g; };
// A see-through part stays plain glass instead of turning to an x-ray outline.
const glassy = g => { g.traverse(o => { if (o.isMesh) { o.userData.glass = true; o.userData.noGhost = true; o.userData.noShadow = true; } }); return g; };

// Spins a profile of [x, radius] points around the x axis. An outer wall listed toward +x faces
// out. from/sweep (radians) spin only part of the way round: the angle 0 points toward +z, a
// quarter turn toward -y. With caps, the two cut faces of a closed profile are filled in.
function spin(profile, mat, { from = 0, sweep = TAU, caps = false, segments = 56 } = {}) {
  const pts = profile.map(([x, r]) => new THREE.Vector2(Math.max(r, 0.001), x));
  const geo = new THREE.LatheGeometry(pts, Math.max(8, Math.round(segments * sweep / TAU)), from, sweep);
  geo.rotateZ(-Math.PI / 2);
  const mesh = new THREE.Mesh(geo, mat);
  if (!caps || sweep >= TAU) return mesh;
  const g = new THREE.Group(); g.add(mesh);
  const face = new THREE.ShapeGeometry(new THREE.Shape(profile.map(([x, r]) => new THREE.Vector2(x, r))));
  [from, from + sweep].forEach(phi => { const cap = new THREE.Mesh(face, mat); cap.rotation.x = phi + Math.PI / 2; g.add(cap); });
  return g;
}
// Parts round the lens are spun three quarters of the way, so the quarter toward the reader
// (+y, +z) is open and shows the glass inside.
const wedge = (profile, mat) => spin(profile, mat, { from: 0, sweep: Math.PI * 1.5, caps: true });
// One piece of glass in the lens: r wide, t thick at the edge, with a bulge on the front and the
// back (a negative bulge is a hollow).
function element(x, r, t, front, back, mat = M.glass) {
  const n = 10, pts = [];
  for (let i = 0; i <= n; i++) { const u = i / n; pts.push([x + t / 2 + front * (1 - u * u), u * r]); }
  for (let i = n; i >= 0; i--) { const u = i / n; pts.push([x - t / 2 - back * (1 - u * u), u * r]); }
  return spin(pts.reverse(), mat, { segments: 40 });
}
const path = points => new THREE.CatmullRomCurve3(points.map(p => v3(...p)), false, 'centripetal');
const tube = (points, mat, r, segments = 64) => new THREE.Mesh(new THREE.TubeGeometry(path(points), segments, r, 10, false), mat);
function canvasTexture(w, h, paint) {
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  paint(c.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(c); t.encoding = THREE.sRGBEncoding; return t;
}

// ---------- Parts ----------
const root = new THREE.Group(); scene.add(root);
const { parts, add, update } = createParts(root, { shadows: true, lively: true });
const body = new THREE.Group(); body.position.set(0, CY, 0); root.add(body);

// Housing: an aluminium tube with a cap at the back, a dark ring and a glass window at the
// front, and a sun shield on top that also keeps rain off the glass.
{
  const g = new THREE.Group();
  g.add(spin([[-72, 0.001], [-72, 27], [-70.5, 32], [-66, 36], [84, 36], [84, 33.4], [-64.5, 33.4], [-68.2, 30.5], [-69.4, 26], [-69.4, 0.001]], M.shell, { segments: 72 }));
  g.add(spin([[80, 36.05], [86, 36.05], [86, 31.5], [80, 31.5], [80, 36.05]], M.bezel, { segments: 72 }));
  g.add(spin([[-74.5, 6.5], [-74.5, 9], [-72, 9]], M.bezel, { segments: 24 })); // the cable gland
  const shield = new THREE.Mesh(new THREE.CylinderGeometry(39.5, 39.5, 162, 40, 1, true, Math.PI / 2 - 1.15, 2.3), M.shell);
  shield.rotation.z = Math.PI / 2; shield.position.set(25, 0, 0); g.add(shield);
  g.add(box([40, 4, 14], M.shell, [8, 37.4, 0], 1.2));
  g.add(box([26, 7, 22], M.shell, [-34, -38.5, 0], 1.5));                        // the foot the bracket holds
  tag(g, 'cutaway');
  const win = glassy(alongX(cylinder(31.4, 31.4, 2, M.glass, [WINDOW_X, 0, 0], { segments: 64 })));
  win.userData.cutaway = true; g.add(win);
  g.userData.anchor = [-10, 36, 0];
  add('housing', g, zero, v3(0, 96, 0), body);
}

// LED board: a black ring round the lens with 18 infrared LEDs and a light sensor.
const LED_AT = Array.from({ length: LEDS.count }, (_, i) => { const a = (i + 0.5) / LEDS.count * TAU; return [70.6, 21.5 * Math.cos(a), 21.5 * Math.sin(a)]; });
const glow = new THREE.MeshBasicMaterial({ color: 0xff3b2b, transparent: true, opacity: 0, depthWrite: false, toneMapped: false });
{
  const g = new THREE.Group();
  g.add(spin([[67.2, 10.5], [67.2, 30.5], [68.8, 30.5], [68.8, 10.5], [67.2, 10.5]], M.blackPcb, { segments: 64 }));
  const dome = new THREE.SphereGeometry(2.5, 16, 10);
  LED_AT.forEach(p => {
    const led = new THREE.Mesh(dome, M.led); led.position.set(...p); led.scale.x = 1.25; g.add(led);
    g.add(alongX(cylinder(2.8, 2.8, 1.4, M.can, [69.4, p[1], p[2]], { segments: 16 })));
  });
  g.add(alongX(cylinder(2.6, 2.6, 2.2, M.cell, [69.9, -13.5, 0], { segments: 20 })));   // the light sensor
  g.add(alongX(cylinder(1.7, 1.7, 0.3, M.gold, [71.1, -13.5, 0], { segments: 20 })));
  g.userData.anchor = [70.6, 21.5 * Math.cos(0.5 / LEDS.count * TAU), 21.5 * Math.sin(0.5 / LEDS.count * TAU)];
  const group = add('leds', g, zero, v3(52, 0, 0), body);
  // The glow of the lit LEDs. Added after add(), so focus and x-ray leave it alone.
  const disc = new THREE.CircleGeometry(2.3, 16);
  LED_AT.forEach(p => { const d = facingX(new THREE.Mesh(disc, glow)); d.position.set(p[0] + 3.3, p[1], p[2]); d.userData.noContactShadow = true; group.children[0].add(d); });
}

// Lens: a threaded barrel 14 mm wide in a holder, with four pieces of glass inside.
{
  const g = new THREE.Group();
  g.add(wedge([[48, 5.4], [48, 7], [65.5, 7], [65.5, 8.6], [70, 8.6], [70, 6.6], [68.6, 5.4]], M.barrel));
  g.add(wedge([[46, 7.05], [46, 13], [47.6, 13], [47.6, 10.6], [55, 10.6], [55, 7.05]], M.holder));
  const lenses = new THREE.Group();
  lenses.add(element(67.6, 6, 0.7, 1.1, -0.7), element(62.4, 5.3, 0.6, 0.5, 1.2), element(57, 5.3, 0.6, 1.3, 0.9), element(51.4, 5.2, 0.7, 0.9, 0.2));
  g.add(glassy(lenses));
  g.add(wedge([[59.5, 2.2], [59.5, 5.4], [59.9, 5.4], [59.9, 2.2]], M.barrel)); // the opening that sets how much light gets in
  g.userData.anchor = [61, 7, 0];
  add('lens', g, zero, v3(36, 0, 0), body);
}

// Day and night filter: a frame in front of the sensor with a carrier that slides sideways.
// One window of the carrier holds blue glass that stops infrared, the other clear glass.
const carrier = new THREE.Group();
{
  const g = new THREE.Group();
  [[7.2], [-7.2]].forEach(([y]) => g.add(box([3.2, 1.6, 34], M.holder, [44, y, 2], 0.3)));
  [-15, 19].forEach(z => g.add(box([3.2, 16, 1.6], M.holder, [44, 0, z], 0.3)));
  const plate = new THREE.Shape(); roundedRect(19.4, 11.6, 1, 0, 0, plate);
  [-4.75, 4.75].forEach(cx => plate.holes.push(roundedRect(7.6, 7.6, 0.6, cx, 0, new THREE.Path())));
  const frame = new THREE.Mesh(new THREE.ExtrudeGeometry(plate, { depth: 1, bevelEnabled: false, curveSegments: 6 }), M.barrel);
  frame.rotation.y = Math.PI / 2; frame.position.x = 43.5; carrier.add(frame);
  // After the turn, the shape's +x is the part's -z: the blue glass sits toward +z.
  carrier.add(glassy(box([0.6, 7.6, 7.6], M.blueGlass, [44, 0, 4.75], 0)));
  carrier.add(glassy(box([0.6, 7.6, 7.6], M.glass, [44, 0, -4.75], 0)));
  g.add(carrier);
  // The magnet coil that pushes the carrier.
  g.add(box([3, 7, 5], M.holder, [44, 0, 22.6], 0.4));
  const coil = cylinder(2.6, 2.6, 4.6, M.copper, [44, 0, 22.6], { segments: 20 }); coil.rotation.x = Math.PI / 2; g.add(coil);
  g.userData.anchor = [44.8, 5.8, 2];
  add('ircut', g, zero, v3(22, 0, 0), body);
}

// Sensor: the chip on its own small board. Its face shows the picture the lens draws, upside
// down, under a grid of pixels (drawn 40 times larger than life).
let sensorFace;
{
  const g = new THREE.Group();
  g.add(box([1.6, 38, 38], M.pcb, [39.2, 0, 0], 0.3));
  g.add(box([1.2, 9, 11.4], M.ceramic, [40.6, 0, 0], 0.15));
  [[-12, 11], [12, -12], [-13, -10]].forEach(([y, z]) => g.add(box([0.7, 2.4, 3.6], M.chip, [40.35, y, z], 0.1)));
  [[14, 14], [14, -14], [-14, 14], [-14, -14]].forEach(([y, z]) => g.add(alongX(cylinder(1.6, 1.6, 0.4, M.gold, [40.1, y, z], { segments: 16 }))));
  g.add(box([9.6, 3.2, 14], M.dark, [33.6, -13, 0], 0.4)); // the plug to the processor board
  g.userData.anchor = [XS, SH / 2, SW / 2];
  const group = add('sensor', g, zero, v3(10, 0, 0), body);
  sensorFace = new THREE.Group(); sensorFace.position.set(XS - 0.06, 0, 0); group.children[0].add(sensorFace);
}

// Processor board: the chip that makes and compresses the picture, with its memory.
{
  const g = new THREE.Group();
  g.add(box([1.6, 38, 38], M.pcb, [28, 0, 0], 0.3));
  g.add(box([1.5, 13, 13], M.chip, [26.5, 2, -2], 0.2));
  g.add(box([0.08, 6, 6], M.mark, [25.72, 2, -2], 0));
  g.add(box([1.1, 8, 11], M.chip, [26.7, -11.5, -4], 0.15));          // memory
  g.add(box([0.9, 5, 6.4], M.chip, [26.8, 13, 10], 0.1));             // flash
  g.add(box([1.4, 3.4, 9], M.can, [26.5, 14, -8], 0.3));              // crystal
  [[-4, 12.5], [4, 12.5], [-11, 12]].forEach(([y, z]) => g.add(box([0.7, 1.4, 2.6], M.gold, [26.9, y, z], 0.1)));
  g.userData.anchor = [25.7, 4, -4];
  add('soc', g, zero, v3(-6, 0, 0), body);
}

// Power board: takes 48 V from the network cable and makes the low voltages the chips need.
{
  const g = new THREE.Group();
  g.add(box([1.6, 38, 38], M.pcb, [6, 0, 0], 0.3));
  g.add(box([9.5, 12, 13], M.ferrite, [11.6, 8, -8], 0.8));            // transformer
  g.add(box([9.8, 9, 3], M.copper, [11.6, 8, -8], 0.4));
  [[-9, -11], [-9, -3.5]].forEach(([y, z]) => g.add(alongX(cylinder(3.2, 3.2, 10, M.cap, [11.9, y, z], { segments: 24 }))));
  g.add(box([4.6, 8, 13], M.chip, [9.1, -8, 9.5], 0.3));               // the network transformer
  g.add(box([1.2, 6, 6], M.chip, [7.4, 10, 9], 0.15));
  g.add(box([12, 13, 16], M.can, [-0.8, -3, 0], 0.5));                 // the socket for the cable
  g.userData.anchor = [16.3, 8, -4];
  add('poe', g, zero, v3(-24, 0, 0), body);
}

// Bracket: an arm from a plate on the wall to a ball joint under the housing.
{
  const g = new THREE.Group();
  g.add(box([10, 190, 250], M.wall, [WALL_X - 5, 95, -15], 1.5));
  g.add(alongX(cylinder(27, 27, 6, M.shell, [WALL_X + 3, CY - 46, 0], { segments: 48 })));
  g.add(tube([[WALL_X + 5, CY - 46, 0], [-95, CY - 47, 0], [-62, CY - 53, 0], [-40, CY - 56, 0]], M.shell, 8.5, 32));
  const ball = new THREE.Mesh(new THREE.SphereGeometry(10.5, 28, 18), M.shell); ball.position.set(-34, CY - 55, 0); g.add(ball);
  g.add(cylinder(5, 5, 12, M.steel, [-34, CY - 46, 0], { segments: 20 }));
  add('bracket', g, zero, zero);
}

// Network cable: from the back of the housing down the wall and across the floor to the recorder.
const CABLE = [[-70, CY, 0], [-88, CY - 2, 0], [-106, CY - 22, -6], [-112, 56, -14], [-110, 20, -30], [-96, 5, -70], [-70, 4.5, -170], [-48, 5, -240], [-26, 12, -276], [REC.x - REC.w / 2, 20, -278]];
{
  const g = new THREE.Group();
  g.add(tube(CABLE, M.jacket, 3.1, 160));
  g.add(alongX(cylinder(4.6, 4.6, 10, M.plug, [REC.x - REC.w / 2 - 5, 20, -278], { segments: 16 })));
  g.userData.anchor = [-112, 56, -14];
  add('cable', g, zero, zero);
}

// The figure the camera watches: 10 cm tall, on a stand that brings it level with the lens.
{
  const g = new THREE.Group(); g.position.set(FIGURE.x, 0, 0);
  const base = CY - FIGURE.h / 2;
  g.add(cylinder(24, 26, base, M.stand, [0, base / 2, 0], { segments: 48 }));
  [-5.2, 5.2].forEach(z => g.add(cylinder(4.4, 3.8, 44, M.jeans, [0, base + 22, z], { segments: 20 })));
  g.add(cylinder(8.2, 10.4, 36, M.coat, [0, base + 62, 0], { segments: 28 }));
  [-12.4, 12.4].forEach(z => { const arm = cylinder(3.2, 2.8, 32, M.coat, [0, base + 62, z], { segments: 16 }); arm.rotation.x = z > 0 ? -0.16 : 0.16; g.add(arm); });
  g.add(cylinder(3, 3, 4, M.skin, [0, base + 81.5, 0], { segments: 16 }));
  const head = new THREE.Mesh(new THREE.SphereGeometry(8.6, 28, 20), M.skin); head.position.set(0, base + 91.4, 0); g.add(head);
  g.userData.anchor = [0, base + 62, 10.4];
  add('subject', g, zero, zero);
}

// Recorder: a flat box with a hard drive and a small board inside. Its lid can be seen through.
// The monitor stands on top and shows the live picture.
const driveArm = new THREE.Group(), platter = new THREE.Group();
let monitor;
{
  const g = new THREE.Group(); g.position.set(REC.x, 0, REC.z);
  const { w, h, d } = REC;
  g.add(box([w, 2, d], M.recorder, [0, 1, 0], 0.6));
  [[0, d / 2 - 1, w, 2], [0, -d / 2 + 1, w, 2]].forEach(([x, z, sx, sz]) => g.add(box([sx, h - 2, sz], M.recorder, [x, h / 2, z], 0.6)));
  [-w / 2 + 1, w / 2 - 1].forEach(x => g.add(box([2, h - 2, d], M.recorder, [x, h / 2, 0], 0.6)));
  const lid = box([w, 2, d], M.recorder, [0, h, 0], 0.6); lid.userData.lid = true; g.add(lid);
  // The hard drive, with its cover off: a tray, a platter that turns and the arm that writes.
  const drive = new THREE.Group(); drive.position.set(-48, 2, 0);
  drive.add(box([102, 18, 146], M.tray, [0, 9, 0], 2));
  platter.position.set(0, 19.4, -22); drive.add(platter);
  platter.add(cylinder(47, 47, 1.6, M.platter, [0, 0, 0], { segments: 64 }));
  platter.add(cylinder(12, 12, 2.6, M.brushed, [0, 0.4, 0], { segments: 32 }));
  driveArm.position.set(36, 20.6, 52);
  driveArm.add(box([7, 1.4, 62], M.brushed, [0, 0, -29], 0.5));
  driveArm.add(cylinder(7, 7, 4, M.steel, [0, 0, 0], { segments: 24 }));
  drive.add(driveArm);
  g.add(drive);
  g.add(box([84, 1.6, 120], M.pcb, [58, 6, 0], 0.3));
  g.add(box([22, 2.4, 22], M.chip, [52, 8, -12], 0.3));
  g.add(box([16, 12, 14], M.can, [-w / 2 + 9, 20, -6], 0.6));          // the socket that feeds the camera
  [0, 1, 2].forEach(i => g.add(box([3, 3, 1], M.plug, [w / 2 - 20 - i * 9, h / 2, d / 2 + 0.3], 0.3)));
  g.userData.anchor = [-48, 21, 26];
  const group = add('recorder', g, zero, zero);

  // The monitor. Its screen shows a render from the camera's own lens (see "The live picture").
  monitor = new THREE.Group(); monitor.position.set(18, h + 1, -30); monitor.rotation.y = 0.3;
  const dark = new THREE.MeshStandardMaterial({ color: linear(0x1d2025), metalness: 0.4, roughness: 0.5 });
  const piece = (mesh, shadow = true) => { mesh.castShadow = shadow; monitor.add(mesh); return mesh; };
  piece(box([80, 3, 46], dark, [0, 1.5, 0], 1));
  piece(box([12, 26, 5], dark, [0, 15, -6], 1));
  piece(box([172, 104, 7], dark, [0, 74, 0], 2.4));
  group.children[0].add(monitor);
}

// ---------- The live picture ----------
// A second camera sits where the lens brings the light together and looks the way the CCTV
// camera looks, with the field of view of the lens on the Zoom slider. It renders the scene
// 25 times a second into a small texture. The monitor shows that texture; the sensor shows it
// upside down, as the lens draws it. At night the picture is black and white.
const feed = new THREE.WebGLRenderTarget(512, 288);
feed.texture.encoding = THREE.sRGBEncoding; feed.texture.generateMipmaps = false;
const eye = new THREE.PerspectiveCamera(40, 16 / 9, 66, 4000);
eye.rotation.y = -Math.PI / 2; scene.add(eye);
const night = { value: 0 }, signal = { value: 1 };
function screenMaterial() {
  const m = new THREE.MeshBasicMaterial({ map: feed.texture, toneMapped: false });
  m.onBeforeCompile = shader => {
    Object.assign(shader.uniforms, { uNight: night, uSignal: signal });
    shader.fragmentShader = `uniform float uNight, uSignal;\n${shader.fragmentShader.replace('#include <map_fragment>', `#include <map_fragment>
      float hswGrey = dot( diffuseColor.rgb, vec3( 0.3, 0.59, 0.11 ) );
      float hswEdge = smoothstep( 0.85, 0.25, distance( vUv, vec2( 0.5 ) ) );
      diffuseColor.rgb = mix( diffuseColor.rgb, vec3( hswGrey ) * mix( 0.35, 1.15, hswEdge ), uNight );
      diffuseColor.rgb = mix( vec3( 0.012, 0.02, 0.035 ), diffuseColor.rgb, uSignal );`)}`;
  };
  return m;
}
const overlays = new THREE.Group(); root.add(overlays); // hidden while the live picture renders
{
  const screen = new THREE.Mesh(new THREE.PlaneGeometry(160, 90), screenMaterial());
  screen.position.set(0, 74, 3.6); screen.userData.noContactShadow = true; monitor.add(screen);
  // The label a recorder prints over the picture, and the red dot that says it is recording.
  const label = new THREE.Mesh(new THREE.PlaneGeometry(160, 90), new THREE.MeshBasicMaterial({
    transparent: true, depthWrite: false, toneMapped: false,
    map: canvasTexture(640, 360, (c, w) => {
      c.font = '600 26px ui-monospace, Menlo, Consolas, monospace'; c.fillStyle = 'rgba(255,255,255,.92)';
      c.shadowColor = 'rgba(0,0,0,.6)'; c.shadowBlur = 4;
      c.fillText('CAM 01', 22, 42); c.textAlign = 'right'; c.fillText('REC', w - 22, 42);
    }),
  }));
  label.position.set(0, 74, 3.8); label.userData.noContactShadow = true; monitor.add(label);
  // The same picture on the sensor, upside down, under a grid of red, green and blue pixels.
  const face = facingX(new THREE.Mesh(new THREE.PlaneGeometry(SW, SH), screenMaterial()));
  face.scale.y = -1; sensorFace.add(face); // seen from the lens side, a picture turned half a circle is flipped top to bottom
  const mosaic = canvasTexture(384, 216, (c, w, h) => {
    const cell = 8, hue = [['#39b54a', '#e5383b'], ['#2f6fe4', '#39b54a']];
    for (let y = 0; y < h; y += cell) for (let x = 0; x < w; x += cell) { c.fillStyle = hue[(y / cell) % 2][(x / cell) % 2]; c.fillRect(x + 0.5, y + 0.5, cell - 1, cell - 1); }
  });
  mosaic.magFilter = THREE.NearestFilter;
  const grid = facingX(new THREE.Mesh(new THREE.PlaneGeometry(SW, SH), new THREE.MeshBasicMaterial({ map: mosaic, transparent: true, opacity: 0.3, depthWrite: false, toneMapped: false })));
  grid.position.x = 0.03; sensorFace.add(grid);
  sensorFace.traverse(o => { o.userData.noContactShadow = true; });
}
const recDot = new THREE.Mesh(new THREE.CircleGeometry(2.4, 20), new THREE.MeshBasicMaterial({ color: 0xff3b2b, toneMapped: false }));
recDot.position.set(52, 110.2, 3.9); recDot.userData.noContactShadow = true; monitor.add(recDot);

const backdrop = { day: new THREE.Color(), now: new THREE.Color(), dark: new THREE.Color(0x0c0d10) };
onThemeChange(() => requestAnimationFrame(() => backdrop.day.set(getComputedStyle(document.documentElement).getPropertyValue('--bg').trim() || '#f3f0ea')));
const EXPOSURE = 1.05, keep = new THREE.Color();
let feedDue = 0;
function renderFeed() {
  const shadows = renderer.shadowMap.autoUpdate, exposure = renderer.toneMappingExposure, alpha = renderer.getClearAlpha();
  renderer.getClearColor(keep);
  renderer.shadowMap.autoUpdate = false; renderer.toneMappingExposure = EXPOSURE;
  renderer.setClearColor(backdrop.now.copy(backdrop.day).lerp(backdrop.dark, night.value), 1);
  overlays.visible = false;
  renderer.setRenderTarget(feed); renderer.clear(); renderer.render(scene, eye); renderer.setRenderTarget(null);
  overlays.visible = true;
  renderer.setClearColor(keep, alpha); renderer.shadowMap.autoUpdate = shadows; renderer.toneMappingExposure = exposure;
}

// ---------- Light on its way ----------
// Three rays from the figure (head, middle, feet) go straight through the centre of the lens
// and land on the sensor, the head at the bottom. The edges of the picture are drawn as a cone.
function ribbon(hex) {
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(12), 3));
  geo.setIndex([0, 1, 2, 1, 3, 2]);
  const material = new THREE.MeshBasicMaterial({ color: linear(hex), transparent: true, opacity: 0, side: THREE.DoubleSide, depthWrite: false, depthTest: false });
  const mesh = new THREE.Mesh(geo, material);
  mesh.frustumCulled = false; mesh.visible = false; mesh.renderOrder = 4; mesh.userData.noContactShadow = true; overlays.add(mesh);
  return { mesh, material };
}
function beam(rb, a, b, width, alpha) {
  rb.mesh.visible = alpha > 0.01;
  if (!rb.mesh.visible) return;
  rb.material.opacity = alpha;
  const dx = b[0] - a[0], dy = b[1] - a[1], len = Math.hypot(dx, dy) || 1, nx = -dy / len * width / 2, ny = dx / len * width / 2;
  const p = rb.mesh.geometry.attributes.position;
  p.setXYZ(0, a[0] + nx, a[1] + ny, 0); p.setXYZ(1, a[0] - nx, a[1] - ny, 0);
  p.setXYZ(2, b[0] + nx, b[1] + ny, 0); p.setXYZ(3, b[0] - nx, b[1] - ny, 0);
  p.needsUpdate = true;
}
const DAYLIGHT = linear(0xd9783a), INFRARED = linear(0xe5383b), hue = new THREE.Color();
const RAYS = [0.46, 0, -0.46].map(k => ({ from: [FIGURE.x - 11, CY + FIGURE.h * k], to: [XS, CY], rb: ribbon(0xd9783a), on: 1 }));

const cone = new THREE.LineSegments(new THREE.BufferGeometry(), new THREE.LineBasicMaterial({ transparent: true, opacity: 0, depthWrite: false }));
cone.geometry.setAttribute('position', new THREE.BufferAttribute(new Float32Array(8 * 6), 3));
cone.frustumCulled = false; overlays.add(cone);
const edge = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.MeshBasicMaterial({ transparent: true, opacity: 0, side: THREE.DoubleSide, depthWrite: false }));
edge.rotation.y = Math.PI / 2; edge.position.set(FIGURE.x, CY, 0); edge.userData.noContactShadow = true; overlays.add(edge);
onPalette(p => { cone.material.color.set(p.ghost).convertSRGBToLinear(); edge.material.color.set(p.ghost).convertSRGBToLinear(); });

// The infrared light of the LEDs, drawn in red: a faint cone, and dots that fly out to the scene.
const flood = alongX(new THREE.Mesh(new THREE.CylinderGeometry(118, 24, FIGURE.x - WINDOW_X - 2, 40, 1, true),
  new THREE.MeshBasicMaterial({ color: 0xff3b2b, transparent: true, opacity: 0, side: THREE.DoubleSide, depthWrite: false, toneMapped: false })));
flood.position.set((FIGURE.x + WINDOW_X + 2) / 2, CY, 0); flood.userData.noContactShadow = true; overlays.add(flood);

const dot = softDot();
function cloud(parent, count, hex, seed) {
  const c = createParticles(parent, count, { color: linear(hex).getHex(), size: 1, map: dot, seed });
  c.points.frustumCulled = false; c.material.depthTest = false; c.points.renderOrder = 5; c.points.visible = false;
  return c;
}
const photons = cloud(overlays, RAYS.length * 5, 0xd9783a, i => ({ ray: i % RAYS.length, u: (i * 0.618) % 1 }));
const infrared = cloud(overlays, 42, 0xe5383b, i => {
  const led = LED_AT[i % LED_AT.length], a = Math.atan2(led[2], led[1]), spread = 0.35 + 0.65 * ((i * 0.37) % 1);
  return { from: [led[0] + 4, CY + led[1], led[2]], to: [FIGURE.x - 10, CY + 100 * spread * Math.cos(a), 100 * spread * Math.sin(a)], u: (i * 0.618) % 1 };
});
// What runs in the cable: video down to the recorder (blue), power up to the camera (copper).
const cablePath = path(CABLE);
const SIGNALS = {
  data: Object.assign(cloud(overlays, 16, 0x2c5a8c, i => ({ u: i / 16 })), { speed: 0.16 }),
  power: Object.assign(cloud(overlays, 10, 0xd6a44a, i => ({ u: (i + 0.5) / 10 })), { speed: -0.09 }),
};
onPalette(p => SIGNALS.data.material.color.set(p.ghost).convertSRGBToLinear());

// ---------- State and UI ----------
const state = { step: 0, explode: 0, targetExplode: 0, playing: true, focus: [], cut: false, open: false, t: 0, zoom: 3, light: 11, mode: 'day', sweep: '', rays: false, cone: false, beam: false, signals: [], hide: [] };
const shown = { night: 0, rays: 0, cone: 0, f: FOCALS[3] * 1000, text: '', dusk: -1 };
// The views are framed for a desktop stage (about 1.15 wide to 1 high). A narrower stage pulls
// the camera back; on phones the title and buttons cover the top and bottom, so the model sits lower.
function fit() {
  const c = renderer.domElement, a = c.clientWidth / Math.max(1, c.clientHeight);
  const small = globalThis.matchMedia?.('(max-width: 800px)').matches;
  return { zoom: Math.min(1.8, Math.max(1, 1.15 / a)) * (small ? 1.2 : 1), lift: small ? 0.06 : 0 };
}
const zoomInput = document.getElementById('zoom'), lightInput = document.getElementById('light');
function setZoom(i) {
  state.zoom = Math.max(0, Math.min(FOCALS.length - 1, Math.round(i)));
  zoomInput.value = String(state.zoom);
  showRange(zoomInput, mm(FOCALS[state.zoom]));
}
function setLight(i, mode) {
  state.light = Math.max(0, Math.min(LUX.length - 1, Math.round(i)));
  lightInput.value = String(state.light);
  showRange(lightInput, luxText(LUX[state.light]));
  state.mode = nextMode(mode ?? state.mode, LUX[state.light]);
}
const story = createStoryUI({
  story: CCTV_STORY, state,
  onStep: s => {
    state.focus = s.focus; state.cut = !!s.cut; state.open = !!s.open; state.t = 0;
    state.rays = !!s.rays; state.cone = !!s.cone; state.beam = !!s.beam; state.sweep = s.sweep ?? ''; state.signals = s.signals ?? []; state.hide = s.hide ?? [];
    setZoom(s.zoom); setLight(s.light, 'day');
    const v = VIEWS[s.view], f = fit(), r = v.r * f.zoom;
    stage.flyTo({ ...v, r, target: new THREE.Vector3(...v.target).add(v3(0, r * f.lift, 0)) });
  },
});
// Dragging a slider takes over from its sweep.
bindRange('zoom', v => { if (state.sweep === 'zoom') state.sweep = ''; setZoom(v); });
bindRange('light', v => { if (state.sweep === 'light') state.sweep = ''; setLight(v); });
createCallouts(stage, { parts, state, story: CCTV_STORY });

const focusStyle = {
  highlight: 0.16,
  opacity(name, mesh, hot) {
    if (name === 'bracket' || name === 'subject' || name === 'cable') return 1;
    if (name === 'recorder') return mesh.userData.lid && state.open ? 0.1 : 1;
    if (state.hide.includes(name)) return 0;
    let alpha = mesh.userData.glass ? 0.34 : 1;
    if (mesh.userData.cutaway && state.cut) alpha = Math.min(alpha, hot ? 0.3 : 0.1);
    if (state.cut && state.focus.length && !hot) alpha = Math.min(alpha, mesh.userData.glass ? 0.06 : 0.26);
    return alpha;
  },
};

// ---------- Readout ----------
const $ = id => document.getElementById(id);
const OUT = { box: $('readout'), view: $('r-view'), face: $('r-face'), mode: $('r-mode'), power: $('r-power') };
function showReadout() {
  const f = FOCALS[state.zoom], dark = state.mode === 'night';
  const text = [`${Math.round(fovH(f))}° wide`, `${reach(f, DETAIL.identify).toFixed(1)} m`, dark ? 'Night · infrared' : 'Day · colour', `${watts(state.mode).toFixed(1)} W`];
  if (text.join() === shown.text) return;
  shown.text = text.join();
  [OUT.view.textContent, OUT.face.textContent, OUT.mode.textContent, OUT.power.textContent] = text;
  OUT.box.classList.toggle('night', dark);
}

// ---------- Sound ----------
// The filter clicks across when the camera changes mode, and the recorder's drive hums in the last step.
const hum = sound.loop({ type: 'noise', filter: 'lowpass', freq: 220, q: 0.8 });
let wasMode = 'day';
function playSounds() {
  if (state.mode !== wasMode) { sound.click(0.22); wasMode = state.mode; }
  hum.set(state.playing && state.open ? 0.07 : 0);
}

// ---------- Frame ----------
const snap = reduced || stage.capture; // ?capture renders stills, so it skips every ease
const tmp = new THREE.Vector3(), stageEl = renderer.domElement.parentElement;
const LOG = LUX.map(Math.log10);
stage.beforeRender(() => { if (feedDue <= 0) { renderFeed(); feedDue = snap ? 0 : 1 / SENSOR.fps; } });
startLoop(stage, dt => {
  dt = Math.max(0, dt);
  update(state, focusStyle, snap ? 1 : 0.09, dt);
  if (state.playing) state.t += dt;
  feedDue -= dt;

  // The sweeps: the zoom goes from 2.8 mm to 12 mm and back in 16 s; the light goes from an
  // office (300 lux) down to a moonlit night (0.1 lux) and back in 14 s.
  if (state.playing && !snap) {
    const wave = (period, from = 0) => { const c = (state.t / period + from) % 1; return c < 0.5 ? c * 2 : 2 - c * 2; };
    if (state.sweep === 'zoom') setZoom(wave(16, 0.14) * (FOCALS.length - 1));
    if (state.sweep === 'light') setLight(2 + (1 - wave(14)) * 9);
  }
  const k = snap ? 1 : ease(dt, 6);
  shown.f += (FOCALS[state.zoom] * 1000 - shown.f) * k;
  shown.night += ((state.mode === 'night' ? 1 : 0) - shown.night) * (snap ? 1 : ease(dt, 4));
  night.value = shown.night;

  // The model is whole and the intro is over: only then is the light drawn, and only then
  // does the camera have a picture to send.
  const calm = clamp01(1 - state.explode * 8) * (stage.intro.t >= 1 ? 1 : 0);
  signal.value += ((state.explode < 0.06 ? 1 : 0) - signal.value) * (snap ? 1 : ease(dt, 5));
  recDot.visible = signal.value > 0.5 && (snap || state.t % 1.2 < 0.75);

  // The lens: where the light crosses, and what the live picture sees.
  const f = shown.f, nx = XS + f, far = FIGURE.x - nx;
  eye.position.set(nx, CY, 0);
  if (Math.abs(eye.fov - fovV(f / 1000)) > 0.01) { eye.fov = fovV(f / 1000); eye.updateProjectionMatrix(); }
  const hw = far * SW / 2 / f, hh = far * SH / 2 / f;

  // How dark it is. The stage dims with the Light slider; the camera's own picture does not,
  // because the camera turns its gain up and then its LEDs on.
  const dusk = 1 - smooth((LOG[state.light] + 1) / 3.5); // 0 at 300 lux and more, 1 at 0.1 lux and less
  shown.dusk = shown.dusk < 0 ? dusk : shown.dusk + (dusk - shown.dusk) * (snap ? 1 : ease(dt, 3));
  renderer.toneMappingExposure = EXPOSURE * (1 - 0.66 * shown.dusk);
  const veil = shown.dusk.toFixed(2);
  if (veil !== shown.veil) { shown.veil = veil; stageEl.style.setProperty('--dusk', veil); }

  // Day and night filter, and the LEDs.
  carrier.position.z = -4.75 + 9.5 * smooth(shown.night);
  glow.opacity = 0.95 * shown.night;
  flood.material.opacity = 0.075 * shown.night * calm * (state.beam ? 1 : 0.45);
  flood.visible = flood.material.opacity > 0.003;

  // Rays and dots of light from the figure to the sensor.
  shown.rays += ((state.rays ? 1 : 0) - shown.rays) * (snap ? 1 : ease(dt, 5));
  shown.cone += ((state.cone ? 1 : 0) - shown.cone) * (snap ? 1 : ease(dt, 5));
  const see = (reduced && !stage.capture ? 0 : 1) * calm;
  const width = Math.max(0.1, cam.r * 0.0035);
  hue.copy(DAYLIGHT).lerp(INFRARED, shown.night);
  RAYS.forEach(ray => {
    const y = CY - (ray.from[1] - CY) * f / (ray.from[0] - nx);
    ray.to[1] = y; ray.on = Math.abs(y - CY) <= SH / 2 ? 1 : 0.22; // a ray that misses the sensor is outside the picture
    ray.rb.material.color.copy(hue);
    beam(ray.rb, ray.from, ray.to, width, 0.85 * shown.rays * see * ray.on);
  });
  if (photons.fade(state.rays && calm > 0.5 && !reduced ? 0.95 : 0, snap ? 1 : ease(dt, 5))) {
    photons.points.visible = true; photons.material.size = Math.max(0.5, cam.r / 55); photons.material.color.copy(hue);
    photons.seeds.forEach((s, i) => {
      if (state.playing) s.u = THREE.MathUtils.euclideanModulo(s.u + dt * 0.3, 1);
      const ray = RAYS[s.ray];
      photons.place(i, ray.from[0] + (ray.to[0] - ray.from[0]) * s.u, ray.from[1] + (ray.to[1] - ray.from[1]) * s.u, 0, life(s.u, 0.08, 0.05) * ray.on);
    });
    photons.commit();
  } else photons.points.visible = false;
  if (infrared.fade(state.beam && shown.night > 0.5 && calm > 0.5 && !reduced ? 0.9 : 0, snap ? 1 : ease(dt, 5))) {
    infrared.points.visible = true; infrared.material.size = Math.max(0.5, cam.r / 60);
    infrared.seeds.forEach((s, i) => {
      if (state.playing) s.u = THREE.MathUtils.euclideanModulo(s.u + dt * 0.45, 1);
      infrared.place(i, s.from[0] + (s.to[0] - s.from[0]) * s.u, s.from[1] + (s.to[1] - s.from[1]) * s.u, s.from[2] + (s.to[2] - s.from[2]) * s.u, life(s.u, 0.1, 0.25));
    });
    infrared.commit();
  } else infrared.points.visible = false;

  // The edges of the picture: four lines from the lens to a frame at the figure.
  cone.material.opacity = 0.75 * shown.cone * calm; cone.visible = cone.material.opacity > 0.01;
  edge.material.opacity = 0.07 * shown.cone * calm; edge.visible = cone.visible;
  if (cone.visible) {
    const p = cone.geometry.attributes.position, corner = [[1, 1], [1, -1], [-1, -1], [-1, 1]];
    corner.forEach(([sy, sz], i) => {
      const [ny, nz] = corner[(i + 1) % 4];
      p.setXYZ(i * 4, nx, CY, 0); p.setXYZ(i * 4 + 1, FIGURE.x, CY + sy * hh, sz * hw);
      p.setXYZ(i * 4 + 2, FIGURE.x, CY + sy * hh, sz * hw); p.setXYZ(i * 4 + 3, FIGURE.x, CY + ny * hh, nz * hw);
    });
    p.needsUpdate = true;
    edge.scale.set(hw * 2, hh * 2, 1);
  }

  // Video and power in the cable.
  for (const [key, c] of Object.entries(SIGNALS)) {
    const on = state.signals.includes(key) && calm > 0.5 && !reduced;
    if (!c.fade(on ? 0.95 : 0, snap ? 1 : ease(dt, 5))) { c.points.visible = false; continue; }
    c.points.visible = true; c.material.size = Math.max(3, cam.r / 62);
    c.seeds.forEach((s, i) => {
      if (state.playing) s.u = THREE.MathUtils.euclideanModulo(s.u + dt * c.speed, 1);
      cablePath.getPointAt(s.u, tmp); c.place(i, tmp.x, tmp.y, tmp.z, life(s.u, 0.06, 0.06));
    });
    c.commit();
  }

  // The recorder's drive: the platter turns and the arm moves across it as it writes.
  if (state.playing && !snap) platter.rotation.y -= dt * 9;
  driveArm.rotation.y = -0.62 + 0.2 * Math.sin(state.t * 0.7);

  playSounds();
  showReadout();
});
story.setStep(0, false);
