import test from 'node:test';
import assert from 'node:assert/strict';
import {
  SENSOR, FOCALS, LUX, SWITCH, LIGHT, LEDS, DETAIL, VIDEO, POE, POWER, DRIVE,
  sensorWidth, sensorHeight, megapixels, fovH, fovV, sceneWidth, pixelsPerMetre, imageHeight, imagePixels, reach,
  nextMode, rawBitrate, squeeze, framesBetweenKeys, watts, amps, bytesPerDay, daysKept, mm, luxText,
} from '../appliances/cctv-camera/optics.js';
import { CCTV_STORY } from '../appliances/cctv-camera/story.js';

const near = (a, b, tol, msg) => assert.ok(Math.abs(a - b) <= tol, `${msg ?? ''} ${a} is not ${b} ± ${tol}`);
const text = CCTV_STORY.map(s => s.d).join(' ');
const says = (phrase, why) => assert.ok(text.includes(phrase), `the story should say "${phrase}" (${why})`);

test('the sensor is 5.6 mm wide and has 2 million pixels', () => {
  near(sensorWidth() * 1000, 5.57, 0.01);
  near(sensorHeight() * 1000, 3.13, 0.01);
  near(megapixels(), 2.07, 0.01);
  says(`${(sensorWidth() * 1000).toFixed(1)} mm wide`, 'sensor width');
  says(`${SENSOR.cols} × ${SENSOR.rows} pixels`, 'pixel count');
  says(`${+(SENSOR.pitch * 1e6).toFixed(1)} µm across`, 'pixel size');
  says(`${SENSOR.fps} pictures a second`, 'frame rate');
});

test('a short lens sees wide and a long lens sees narrow', () => {
  near(fovH(0.0028), 89.7, 0.1); near(fovH(0.004), 69.7, 0.1); near(fovH(0.012), 26.1, 0.1);
  assert.ok(fovV(0.004) < fovH(0.004));
  for (let i = 1; i < FOCALS.length; i++) assert.ok(fovH(FOCALS[i]) < fovH(FOCALS[i - 1]), 'the view narrows as the lens gets longer');
  says(`A 2.8 mm lens sees ${Math.round(fovH(0.0028))}° from side to side`, 'widest view');
  says(`A 12 mm lens sees only ${Math.round(fovH(0.012))}°`, 'narrowest view');
  assert.ok(0.012 / 0.0028 > 4);
  says('more than 4 times as large', 'magnification of 12 mm over 2.8 mm');
});

test('the picture of a far person is tiny and upside down', () => {
  near(imageHeight(0.004, 1.7, 10) * 1000, 0.68, 0.001);
  near(imagePixels(0.004, 1.7, 10), 234.5, 0.1);
  says(`A person 1.7 m tall who stands 10 m away is only ${(imageHeight(0.004, 1.7, 10) * 1000).toFixed(2)} mm tall on the sensor`, 'image size');
  says('crosses 4 mm in front of the sensor', 'focal length of the first lens');
  assert.equal(FOCALS[CCTV_STORY[1].zoom], 0.004);
});

test('a face needs 250 pixels for each metre of the scene', () => {
  assert.equal(DETAIL.identify, 250);
  near(pixelsPerMetre(0.004, reach(0.004, DETAIL.identify)), 250, 1e-9);
  near(sceneWidth(0.004, 10), 13.92, 0.01);
  says(`A 4 mm lens gives that up to ${reach(0.004, 250).toFixed(1)} m away`, '4 mm reach');
  says(`a 12 mm lens up to ${reach(0.012, 250).toFixed(1)} m`, '12 mm reach');
  assert.ok(reach(0.004, DETAIL.detect) > reach(0.004, DETAIL.recognise));
});

test('the camera switches to night below 2 lux and back above 5 lux', () => {
  assert.equal(nextMode('day', 1), 'night');
  assert.equal(nextMode('day', 3), 'day', 'between the two levels it stays as it was');
  assert.equal(nextMode('night', 3), 'night');
  assert.equal(nextMode('night', 10), 'day');
  says(`below ${SWITCH.night} lux`, 'night level'); says(`above ${SWITCH.day} lux`, 'day level');
  says(`stops everything past ${LIGHT.cut} nm`, 'filter edge');
  says(`${LEDS.count} LEDs that shine at ${LIGHT.led} nm`, 'LEDs');
  says(`about ${LEDS.reach} m`, 'LED reach');
  assert.ok(LIGHT.red < LIGHT.led && LIGHT.led < LIGHT.silicon, 'the LEDs shine where the eye is blind and silicon is not');
  for (const step of CCTV_STORY) assert.ok(LUX[step.light] < SWITCH.night || LUX[step.light] > SWITCH.day, `${step.t}: the light is clear of the switch band`);
  assert.equal(nextMode('day', LUX[CCTV_STORY[5].light]), 'night', 'the night step is dark');
});

test('the chip makes the video about 311 times smaller', () => {
  assert.equal(rawBitrate(), 622080000);
  near(squeeze(), 311.04, 0.01);
  says('622 million bits every second', 'raw rate');
  says(`about ${VIDEO.stream / 1e6} million bits a second`, 'stream rate');
  assert.match(CCTV_STORY[6].t, new RegExp(`${Math.round(squeeze())} times smaller`));
  says(`one whole picture every ${VIDEO.keyEvery} seconds`, 'key pictures');
  says(`the ${framesBetweenKeys()} pictures in between`, 'pictures between');
});

test('one cable carries enough power, and the drive keeps weeks of video', () => {
  assert.equal(watts('day'), POWER.day);
  assert.equal(watts('night'), 6.5);
  assert.ok(watts('night') < POE.device, 'the camera stays inside what the cable can carry');
  near(amps('night'), 0.135, 0.001);
  says(`The LEDs add ${POWER.leds} W, and the camera now uses ${watts('night')} W`, 'night power');
  says(`${POE.volts} V`, 'cable voltage'); says(`${POE.device} W`, 'cable power'); says(`${POE.metres} m long`, 'cable length');
  near(bytesPerDay() / 1e9, 21.6, 1e-9);
  says(`${bytesPerDay() / 1e9} GB a day`, 'storage per day');
  says(`A ${DRIVE.bytes / 1e12} TB drive keeps ${DRIVE.cameras} cameras for ${Math.floor(daysKept(DRIVE.cameras))} days`, 'days kept');
});

test('the sliders show plain values', () => {
  assert.equal(mm(0.0028), '2.8 mm'); assert.equal(mm(0.004), '4 mm');
  assert.equal(luxText(0.3), '0.3 lux'); assert.equal(luxText(10000), '10k lux');
});
