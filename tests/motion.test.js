import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { damp, life, ease } from '../src/engine/motion.js';
import { createParticles } from '../src/kit/effects.js';

test('damp starts gently, never overshoots and settles on the goal', () => {
  const s = { x: 0, v: 0 }, seen = [];
  for (let i = 0; i < 120; i++) seen.push(damp(s, 10, 1 / 60, 5.5));
  assert.ok(seen[0] < 0.1, 'the first frame barely moves');
  assert.ok(seen.every((x, i) => x <= 10 && (i === 0 || x >= seen[i - 1])), 'monotonic, no overshoot');
  assert.ok(Math.abs(seen[59] - 10) < 0.3, 'about there after one second');
  assert.ok(Math.abs(seen[119] - 10) < 0.01);
});

test('damp gives the same path at 30 Hz and at 120 Hz', () => {
  const slow = { x: 0, v: 0 }, fast = { x: 0, v: 0 };
  for (let i = 0; i < 15; i++) damp(slow, 1, 1 / 30);
  for (let i = 0; i < 60; i++) damp(fast, 1, 1 / 120);
  assert.ok(Math.abs(slow.x - fast.x) < 1e-9);
});

test('damp keeps its speed when the goal changes mid-move', () => {
  const s = { x: 0, v: 0 };
  for (let i = 0; i < 10; i++) damp(s, 10, 1 / 60);
  const before = s.v;
  damp(s, 20, 1 / 60);
  assert.ok(before > 0 && s.v > before * 0.8, 'no stop and restart');
});

test('life fades a looping particle in and out', () => {
  assert.equal(life(0), 0);
  assert.equal(life(1), 0);
  assert.equal(life(0.5), 1);
  assert.equal(life(-0.2), 0, 'a phase below zero stays hidden');
  assert.ok(life(0.03) > 0 && life(0.03) < 1);
  assert.equal(life(0.1, 0.05, 0.4), 1);
  assert.ok(life(0.8, 0.05, 0.4) < 1);
});

test('ease never passes 1 and ignores a negative frame time', () => {
  assert.equal(ease(-1, 5), 0);
  assert.ok(ease(10, 5) <= 1);
  assert.ok(Math.abs(ease(1 / 60, 3) - 0.0488) < 1e-3);
});

test('particles are opaque until a page gives them their own alpha', () => {
  const cloud = createParticles(new THREE.Group(), 3);
  const alpha = i => cloud.points.geometry.attributes.color.getW(i);
  cloud.place(0, 1, 2, 3);
  assert.equal(alpha(0), 1);
  cloud.place(1, 0, 0, 0, 0.25);
  assert.equal(alpha(1), 0.25);
  assert.deepEqual([...cloud.points.geometry.attributes.position.array.slice(0, 3)], [1, 2, 3]);
  assert.ok(cloud.material.vertexColors);
});
