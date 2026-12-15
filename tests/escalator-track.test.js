import test from 'node:test';
import assert from 'node:assert/strict';
import {
  RIDE, STEP, SPROCKET, TRACK, DRIVE, LOAD, PLACE, CHAIN, TRAILER, LOOP, COUNT, PITCH, MARK, RAILS,
  stepAt, trailerOf, passY, noseY, railGap, stepRise, stepsInUse, rideSeconds, shaftRpm, reduction, chainRatio, gearboxRatio,
  liftPower, motorPower, riding, stopSeconds, stopDistance, kw,
} from '../appliances/escalator/track.js';
import { ESCALATOR_STORY } from '../appliances/escalator/story.js';

const near = (a, b, tol, msg) => assert.ok(Math.abs(a - b) <= tol, `${msg ?? ''} ${a} is not ${b} ± ${tol}`);
const text = ESCALATOR_STORY.map(s => s.d).join(' ');
const says = (phrase, why) => assert.ok(text.includes(phrase), `the story should say "${phrase}" (${why})`);
const mm = m => Math.round(m * 1000);

test('the chain is a closed loop of 60 steps, 400 mm apart', () => {
  near(LOOP, COUNT * STEP.pitch, 0.001, 'loop length');
  near(PITCH, STEP.pitch, 1e-5);
  const a = CHAIN.at(0), b = CHAIN.at(LOOP - 1e-6);
  near(Math.hypot(a.x - b.x, a.y - b.y), 0, 0.001, 'the loop closes');
  near(Math.PI * SPROCKET.radius, 3 * STEP.pitch, 1e-9, 'half a turn of the wheel takes three steps');
  says(`${COUNT} steps`, 'step count');
  says(`${SPROCKET.teeth} teeth`, 'chain wheel');
  says(`links ${mm(STEP.pitch / STEP.links)} mm long`, 'link pitch');
  says(`${mm(STEP.pitch)} mm apart`, 'step pitch');
});

test('it climbs 3.6 m at 30° in about 20 s', () => {
  near(CHAIN.at(MARK.top).y - CHAIN.at(0).y, RIDE.rise, 0.001, 'rise');
  near(CHAIN.at(MARK.top / 2).angle, RIDE.slope, 1e-6, 'slope in the middle');
  near(noseY(PLACE.combLower), 0, 1e-9); near(noseY(PLACE.combUpper), RIDE.rise, 1e-6);
  says(`climbs ${RIDE.rise} m at ${Math.round(RIDE.slope * 180 / Math.PI)}°`, 'rise and slope');
  says(`moves at ${RIDE.speed} m/s, so the ride takes ${Math.round(rideSeconds())} seconds`, 'ride time');
  says(`Only ${stepsInUse()} of them carry people`, 'steps between the combs');
  near(stepRise(), 0.2, 1e-9); says(`${mm(stepRise())} mm higher`, 'rise per step');
  assert.ok(PLACE.flatUpper - TRACK.comb >= 0.8 && TRACK.flatLower - TRACK.comb >= 0.8, 'at least two flat steps at each landing');
});

test('the second rail keeps every tread level on the passenger side', () => {
  for (let s = 0.01; s < MARK.top - 0.01; s += 0.05) near(stepAt(s).tilt, 0, 1e-3, `tilt at ${s.toFixed(2)} m`);
  for (let s = MARK.back + 0.01; s < MARK.bottom - 0.4; s += 0.05) near(stepAt(s).tilt, -Math.PI, 1e-3, `upside down at ${s.toFixed(2)} m`);
  near(railGap(0), 0.2, 1e-9); near(railGap(RIDE.slope), 0.048, 0.0005);
  says(`the two rails are ${mm(railGap(RIDE.slope))} mm apart`, 'gap on the slope');
  says(`they move ${mm(railGap(0))} mm apart`, 'gap at the landings');
});

test('the trailer wheel stays on its rail all the way round, and the step turns over once', () => {
  const pts = TRAILER.points, b = {};
  let last = 0;
  for (let s = 0; s < LOOP; s += 0.02) {
    const step = stepAt(s); trailerOf(step, b);
    let best = Infinity;
    for (let i = 0; i < pts.length; i += 2) best = Math.min(best, Math.hypot(pts[i][0] - b.x, pts[i][1] - b.y));
    assert.ok(best < 0.006, `wheel is ${best.toFixed(4)} m off its rail at ${s.toFixed(2)} m`);
    assert.ok(step.tilt <= last + 0.01, 'the step only ever tips forward');
    last = step.tilt;
  }
  near(stepAt(LOOP - 1e-6).tilt, -2 * Math.PI, 1e-3);
  near(RAILS.arm, Math.hypot(...STEP.trailer), 1e-12);
  assert.equal(passY(-100), -STEP.top);
});

test('the gearing takes 960 rpm down to 12.5 rpm', () => {
  near(shaftRpm(), 12.5, 0.01);
  near(reduction(), 76.8, 0.01); near(gearboxRatio() * chainRatio(), reduction(), 1e-9);
  says(`${DRIVE.rpm} times a minute`, 'motor speed');
  says(`slow that down ${Math.round(reduction())} times`, 'reduction');
  says(`only ${shaftRpm().toFixed(1)} times a minute`, 'shaft speed');
});

test('the motor is large enough for a full load', () => {
  says(`${LOAD.full.toLocaleString('en-US')} people an hour up ${RIDE.rise} m takes ${kw(liftPower(LOAD.full))}`, 'lifting power');
  says(`rated ${kw(DRIVE.rated)}`, 'motor rating');
  assert.ok(motorPower(LOAD.full) < DRIVE.rated, 'full load is within the rating');
  near(motorPower(0), DRIVE.idle, 1e-9);
  assert.ok(riding(LOAD.full) < stepsInUse() * 2, 'no more than two people a step');
});

test('the brake stops the steps in 2 s, within 0.5 m', () => {
  says(`stop in ${stopSeconds()} seconds, within ${stopDistance()} m`, 'stopping');
  assert.ok(stopDistance() >= 0.2 && stopDistance() <= 1, 'inside the 0.2 to 1.0 m allowed at 0.5 m/s');
});
