import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import * as THREE from 'three';
import { xray } from '../src/engine/look.js';
import { sceneKey, framePlan } from '../src/engine/frame.js';
import { createGovernor, ladder } from '../src/engine/quality.js';

const compile = material => {
  const shader = { uniforms: {}, vertexShader: THREE.ShaderLib.physical.vertexShader, fragmentShader: THREE.ShaderLib.physical.fragmentShader };
  material.onBeforeCompile(shader);
  return shader;
};

test('the look finds every place it changes in the three.js shaders', () => {
  const { vertexShader, fragmentShader, uniforms } = compile(xray(new THREE.MeshStandardMaterial()));
  assert.match(vertexShader, /vHswP = position/);
  // surface grain, glass, the shared shadow, occlusion and the copper rim
  for (const mark of ['hswNoise2(', 'hswGlass = vec4( ( tint', 'hswSeen ? hswLit', 'hswBounce', 'uRimTint * pow']) assert.ok(fragmentShader.includes(mark), mark);
  assert.match(THREE.ShaderChunk.tonemapping_pars_fragment, /const float start = 0\.72/);
  assert.match(THREE.ShaderChunk.shadowmap_pars_fragment, /shadow = hswSoftShadow\(/);
  const declared = [...fragmentShader.matchAll(/uniform \w+ (u[A-Z][^;]*);/g)].flatMap(m => m[1].split(',').map(s => s.trim()));
  declared.forEach(name => assert.ok(uniforms[name], `${name} has a value`));
});

test('glass returns before the lights, so cutaway steps stay cheap', () => {
  const { fragmentShader } = compile(xray(new THREE.MeshStandardMaterial()));
  assert.ok(fragmentShader.indexOf('return;\n  }\n}') < fragmentShader.indexOf('#include <lights_physical_fragment>'));
});

test('a material is patched once, and a wooden one keeps its grain when cloned', () => {
  const material = xray(new THREE.MeshStandardMaterial()), hook = material.onBeforeCompile;
  assert.equal(xray(material).onBeforeCompile, hook);
  const wood = new THREE.MeshStandardMaterial(); wood.userData.wood = 2;
  assert.equal(compile(xray(wood.clone())).uniforms.uWood.value, 2);
});

function world() {
  const scene = new THREE.Scene(), camera = new THREE.PerspectiveCamera();
  const box = new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshStandardMaterial());
  scene.add(box); scene.updateMatrixWorld();
  return { scene, camera, box };
}

test('the scene key changes when a part moves, turns, fades out or hides', () => {
  const { scene, box } = world(), seen = [sceneKey(scene)];
  const next = change => { change(); scene.updateMatrixWorld(); const key = sceneKey(scene); assert.ok(!seen.includes(key)); seen.push(key); };
  next(() => { box.position.x = 0.001; });
  next(() => { box.rotation.y = 0.001; });
  next(() => { box.material.opacity = 0.7; });
  next(() => { box.visible = false; });
});

test('a still scene is redrawn from the light, the floor and the camera only now and then', () => {
  const { scene, camera } = world(), plan = framePlan(scene, camera);
  assert.deepEqual(plan(), { shadow: true, contact: true, view: true });
  const drawn = Array.from({ length: 24 }, plan);
  ['shadow', 'contact', 'view'].forEach(pass => assert.ok([1, 2].includes(drawn.filter(p => p[pass]).length), pass));
});

test('while a part moves, the two shadows take turns and the view is always fresh', () => {
  const { scene, camera, box } = world(), plan = framePlan(scene, camera); plan();
  for (let i = 0; i < 10; i++) {
    box.position.x += 0.1; scene.updateMatrixWorld();
    const p = plan();
    assert.notEqual(p.shadow, p.contact); assert.equal(p.view, true);
  }
});

test('a part that stops moving gets both shadows in their final place', () => {
  const { scene, camera, box } = world(), plan = framePlan(scene, camera); plan();
  box.position.x = 1; scene.updateMatrixWorld();
  const after = [plan(), plan()];
  assert.ok(after.some(p => p.shadow) && after.some(p => p.contact));
});

// Feeds a governor frames whose length depends on the pixel ratio in use.
function run(governor, frameTime, frames = 600) {
  let now = 0; const changes = [];
  for (let i = 0; i < frames; i++) { now += frameTime(governor.ratio); const r = governor.sample(now); if (r !== null) changes.push(r); }
  return changes;
}

test('a fast device keeps full sharpness', () => {
  const governor = createGovernor({ screen: 2 });
  assert.deepEqual(run(governor, () => 16.7), []);
  assert.equal(governor.ratio, 2);
});

test('a slow device draws fewer pixels until frames are on time', () => {
  const governor = createGovernor({ screen: 3 });
  run(governor, ratio => 9 * ratio * ratio);
  assert.equal(governor.ratio, 1.5);
});

test('when fewer pixels do not help, the sharpness comes back for good', () => {
  const governor = createGovernor({ screen: 2 });
  assert.deepEqual(run(governor, () => 33.3), [1.5, 2]);
});

test('one long pause does not count as a slow device', () => {
  const governor = createGovernor({ screen: 2 });
  let i = 0;
  assert.deepEqual(run(governor, () => (i++ % 50 === 0 ? 900 : 16.7)), []);
});

test('the steps start at the screen, or a little lower on a phone, and only go down', () => {
  assert.deepEqual(ladder(1), [1, 0.8]);
  assert.deepEqual(ladder(3), [2, 1.5, 1.25, 1, 0.8]);
  assert.deepEqual(ladder(3, true), [1.75, 1.5, 1.25, 1, 0.8]);
  assert.equal(createGovernor({ screen: 3, start: 1.25 }).ratio, 1.25);
});

test('every appliance page picks a hue for its backdrop', () => {
  for (const name of fs.readdirSync('appliances')) {
    assert.match(fs.readFileSync(`appliances/${name}/page.css`, 'utf8'), /--hue: \d+;/, name);
  }
});
