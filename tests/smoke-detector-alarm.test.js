import test from 'node:test';
import assert from 'node:assert/strict';
import {
  ALARM_BODY, SENSOR, LED, CHIP, HORN, BATTERY, SLIDER, percent, sliderIndex, perMetre, threshold, lightLeft, current,
  scatterDrop, newChip, tick, settle, confirmTime, hornCycle, hornOn, loudness, budgetMicroamps, ledMicroamps,
  smokeText, currentText, checksText,
} from '../appliances/smoke-detector/smoke.js';
import { SMOKE_DETECTOR_STORY } from '../appliances/smoke-detector/story.js';

const near = (a, b, tol, msg) => assert.ok(Math.abs(a - b) <= tol, `${msg ?? ''} ${a} is not ${b} ± ${tol}`);
const text = SMOKE_DETECTOR_STORY.map(s => s.d).join(' ');
const says = (phrase, why) => assert.ok(text.includes(phrase), `the story should say "${phrase}" (${why})`);

test('the sizes in the story are the sizes of the model', () => {
  says(`about ${Math.round(ALARM_BODY.width * 100)} cm wide`, 'alarm');
  says(`a black chamber ${ALARM_BODY.chamber * 100} cm wide`, 'chamber');
  says(`a brass disc ${ALARM_BODY.piezo * 1000} mm wide`, 'piezo disc');
});

test('2% per foot is 6.4% per metre, and a room is still clear at that level', () => {
  near(threshold(), 6.41, 0.01);
  near(perMetre(0), 0, 1e-12);
  // One metre at the per-metre figure loses what 1 / 0.3048 feet lose.
  near(lightLeft(threshold(), 0.3048), 1 - CHIP.perFoot / 100, 1e-12);
  says(`${CHIP.perFoot}% of the light from a beam over one foot, or ${threshold().toFixed(1)}% over one metre`, 'threshold');
  says(`Across a room 5 m wide, ${Math.round(lightLeft(threshold(), 5) * 100)}% of the light would still get through`, 'visibility');
});

test('the LED flash and the sensor', () => {
  says(`flashes it for ${LED.seconds * 1e6} µs, a five-thousandth of a second`, 'flash length');
  near(1 / LED.seconds, 5000, 1e-6);
  says(`Every ${CHIP.standby} seconds`, 'standby period');
  says(`sits ${SENSOR.angle}° off to the side`, 'photodiode angle');
  says(`the ${SENSOR.wavelength * 1e6} µm wavelength`, 'wavelength');
  says(`half as wide scatters ${scatterDrop(2)} times less`, 'Rayleigh');
  // A few billionths of an amp at the alarm level, and more smoke gives more current.
  assert.ok(current(threshold()) > 1 && current(threshold()) < 10);
  assert.ok(current(10) > current(5) && current(0) === SENSOR.dark);
});

test('the chip wants three high readings in a row', () => {
  const chip = newChip(0);
  const waits = [];
  for (let i = 0; i < CHIP.need; i++) { assert.equal(tick(chip, 100, 10), true); waits.push(chip.wait); assert.equal(chip.alarm, i === CHIP.need - 1); }
  assert.deepEqual(waits.slice(0, 2), [CHIP.afterOne, CHIP.afterTwo]);
  assert.equal(confirmTime(), 3);
  says(`again after ${CHIP.afterOne} seconds, and again after ${CHIP.afterTwo} second.`, 'faster checks');
  says('Three high readings in a row', 'count');
  assert.equal(CHIP.need, 3);
  // One clean reading ends it, and the chip goes back to its slow routine.
  tick(chip, 100, 2);
  assert.deepEqual([chip.count, chip.alarm, chip.wait], [0, false, CHIP.standby]);
  // Smoke under the level never counts; no reading is taken between flashes.
  for (let i = 0; i < 10; i++) tick(chip, 100, 5);
  assert.equal(chip.count, 0);
  assert.equal(tick(chip, 1, 10), false);
  // The page runs the same routine on a faster clock.
  const fast = newChip(0); tick(fast, 1, 10, { standby: 2.4, afterOne: 1.3, afterTwo: 0.9 });
  assert.equal(fast.wait, 1.3);
  assert.equal(settle(newChip(), 10).alarm, true);
  assert.equal(settle(newChip(), 5).alarm, false);
});

test('the horn: 85 dB at 3 m in a pattern of three beeps', () => {
  assert.equal(hornCycle(), 4);
  const on = t => hornOn(t);
  assert.deepEqual([0.1, 0.6, 1.1, 1.6, 2.1, 2.6, 3.4, 4.1].map(on), [true, false, true, false, true, false, false, true]);
  says(`${HORN.hz.toLocaleString('en-US')} times a second`, 'pitch');
  says(`${HORN.db} dB at ${HORN.metres} m, and about ${Math.round(loudness(1))} dB at 1 m`, 'loudness');
  near(loudness(6), HORN.db - 6.02, 0.01, 'twice as far is 6 dB less');
  says(`${HORN.beeps} beeps of ${HORN.on} seconds, a pause of ${HORN.gap} seconds`, 'pattern');
  says(`chirps about every ${HORN.chirpEvery} seconds`, 'low battery');
});

test('the battery budget', () => {
  near(budgetMicroamps(), 17.1, 0.05);
  says(`${BATTERY.volts} V lithium cell holds ${BATTERY.mAh.toLocaleString('en-US')} mAh`, 'cell');
  says(`To last ${BATTERY.years} years, the alarm may use only ${Math.round(budgetMicroamps())} µA`, 'budget');
  near(ledMicroamps(), 2, 1e-9);
  says(`The chip needs ${CHIP.microamps} µA`, 'chip');
  says(`takes ${LED.amps * 1000} mA, but only for ${LED.seconds * 1e6} µs every ${CHIP.standby} seconds, which averages ${Math.round(ledMicroamps())} µA`, 'LED average');
  assert.ok(CHIP.microamps + ledMicroamps() < budgetMicroamps());
});

test('the slider and the readout text', () => {
  assert.equal(percent(SLIDER.max), 20);
  for (const s of SMOKE_DETECTOR_STORY) {
    const i = sliderIndex(s.smoke);
    assert.ok(i >= 0 && i <= SLIDER.max && Math.abs(percent(i) - s.smoke) < 1e-9, s.t);
  }
  // The chip and horn steps start above the alarm level, the scatter step below it.
  const at = t => SMOKE_DETECTOR_STORY.find(s => s.t.includes(t)).smoke;
  assert.ok(at('scatters') < threshold() && at('three times') > threshold() && at('brass disc') > threshold());
  assert.equal(smokeText(6.4), '6.4 %/m');
  assert.equal(currentText(current(5)), '2.7 nA');
  assert.equal(checksText(2), '2 of 3');
});
