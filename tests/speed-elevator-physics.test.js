import test from 'node:test';
import assert from 'node:assert/strict';
import {
  LIFT, G, people, counterweight, imbalance, motorKw, winchKw, ropeKg, sheaveRpm, kmh, speedUpTime, speedUpDistance,
  cruiseTime, tripTime, ride, felt, pressureDrop, pressureRate, tripSpeed, stopTime, stopDistance, runaway, runawayStop,
  RUNAWAY, speedText, powerText,
} from '../appliances/speed-elevator/physics.js';
import { ELEVATOR_STORY } from '../appliances/speed-elevator/story.js';

const near = (a, b, tol, msg) => assert.ok(Math.abs(a - b) <= tol, `${msg ?? ''} ${a} is not ${b} ± ${tol}`);
const text = ELEVATOR_STORY.map(s => s.d).join(' ');
const says = (phrase, why) => assert.ok(text.includes(phrase), `the story should say "${phrase}" (${why})`);
const kg = n => n.toLocaleString('en-US');

test('the trip: 300 m at 10 m/s in 41 seconds', () => {
  says(`climbs ${LIFT.rise} m at ${LIFT.speed} m/s, which is ${kmh(LIFT.speed)} km/h`, 'rise and speed');
  says(`the trip takes ${tripTime()} seconds`, 'trip time');
  assert.equal(tripTime(), LIFT.rise / LIFT.speed + LIFT.speed / LIFT.accel + LIFT.accel / LIFT.jerk);
  says(`full speed after ${speedUpTime()} seconds and ${speedUpDistance()} m`, 'speeding up');
  assert.ok(cruiseTime() > 0, 'the shaft is long enough to reach full speed');
});

test('the ride never passes its limits and ends at rest at the top', () => {
  near(ride(0).h, 0, 1e-9); assert.equal(ride(0).v, 0);
  const end = ride(tripTime());
  assert.deepEqual(end, { h: LIFT.rise, v: 0, a: 0 });
  near(ride(speedUpTime()).v, LIFT.speed, 1e-9, 'full speed');
  near(ride(speedUpTime()).h, speedUpDistance(), 1e-9);
  near(ride(tripTime() / 2).h, LIFT.rise / 2, 1e-9, 'halfway');
  near(ride(tripTime() - 1e-6).h, LIFT.rise, 1e-3, 'no jump at the end');
  let last = ride(0);
  for (let t = 0.05; t <= tripTime(); t += 0.05) {
    const now = ride(t);
    assert.ok(now.h >= last.h - 1e-9, `height falls at ${t}`);
    assert.ok(now.v <= LIFT.speed + 1e-9 && now.v >= -1e-9, `speed ${now.v} at ${t}`);
    assert.ok(Math.abs(now.a) <= LIFT.accel + 1e-9, `acceleration ${now.a} at ${t}`);
    assert.ok(Math.abs(now.a - last.a) <= LIFT.jerk * 0.05 + 1e-9, `jolt at ${t}`);
    last = now;
  }
  says(`over ${LIFT.accel / LIFT.jerk} second, holds it at ${LIFT.accel} m/s²`, 'jerk and acceleration');
  says(`feel ${Math.round((felt(LIFT.accel) - 1) * 100)}% heavier`, 'felt weight');
});

test('the counterweight leaves the motor only the difference', () => {
  assert.equal(people(), 21);
  says(`weighs ${kg(LIFT.car)} kg and carries ${people()} people, or ${kg(LIFT.load)} kg`, 'car and load');
  says(`counterweight weighs ${kg(counterweight())} kg: the car plus ${LIFT.balance * 100}% of the load`, 'counterweight');
  says(`${imbalance(LIFT.load)} kg at most`, 'imbalance');
  assert.ok(Math.abs(imbalance(0)) < imbalance(LIFT.load), 'the full car is the worst case');
  says(`needs about ${Math.round(motorKw(LIFT.load, LIFT.speed))} kW`, 'full car, full speed');
  says(`would need ${Math.round(winchKw(LIFT.load))} kW`, 'no counterweight');
  says(`The ${LIFT.ropes} ropes weigh ${kg(ropeKg())} kg`, 'ropes');
});

test('an empty car going up, or a full car going down, drives the motor', () => {
  assert.ok(motorKw(0, LIFT.speed) < 0);
  assert.ok(motorKw(LIFT.load, -LIFT.speed) < 0);
  assert.ok(motorKw(LIFT.load, LIFT.speed) > 0);
  assert.ok(motorKw(0, -LIFT.speed) > 0);
  says(`sends about ${Math.round(-motorKw(0, LIFT.speed))} kW back`, 'regeneration');
  assert.equal(ELEVATOR_STORY.find(s => s.d.includes('generator')).people, 0, 'that step runs the car empty');
});

test('the gearless sheave turns slowly', () => {
  says(`${LIFT.sheave} m wide, so at ${LIFT.speed} m/s it turns only ${Math.round(sheaveRpm())} times a minute`, 'sheave speed');
  says(`hold ${LIFT.safety} times their load`, 'rope safety factor');
});

test('air pressure over the climb', () => {
  says(`${Math.round(pressureDrop() / 100)} hPa over ${LIFT.rise} m, or ${Math.round(pressureRate())} Pa every second`, 'pressure');
});

test('the governor trips at 115% and the safety gear stops the car', () => {
  says(`at ${tripSpeed()} m/s, ${Math.round((LIFT.trip - 1) * 100)}% over its rated speed`, 'trip speed');
  says(`in about ${Math.round(stopTime())} seconds and ${Math.round(stopDistance())} m`, 'stop');
  near(stopDistance(), tripSpeed() ** 2 / (2 * LIFT.grip * G), 1e-9);
  assert.ok(LIFT.grip < 1, 'the stop is gentler than 1 g');
});

test('the runaway: rated speed, then faster, then the wedges', () => {
  assert.deepEqual(runaway(0), { d: 0, v: LIFT.speed, a: 0, tripped: false, stopped: false });
  const before = runaway(RUNAWAY.lead + 1);
  assert.ok(before.v > LIFT.speed && before.v < tripSpeed() && !before.tripped);
  const end = runaway(runawayStop());
  assert.ok(end.tripped && end.stopped);
  assert.equal(end.v, 0);
  assert.deepEqual(runaway(runawayStop() + 5), end, 'it stays stopped');
  let last = runaway(0);
  for (let t = 0.02; t <= runawayStop(); t += 0.02) {
    const now = runaway(t);
    assert.ok(now.d >= last.d, 'the car only goes down');
    assert.ok(now.v <= tripSpeed() + 1e-9, 'never faster than the trip speed');
    last = now;
  }
});

test('readout text and the people slider', () => {
  assert.equal(speedText(-9.96), '10.0 m/s');
  assert.equal(powerText(86.3), '+86 kW');
  assert.equal(powerText(-70.6), '−71 kW');
  assert.equal(powerText(0.2), '0 kW');
  for (const s of ELEVATOR_STORY) assert.ok(s.people >= 0 && s.people <= people(), s.t);
});
