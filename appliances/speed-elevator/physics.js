// The numbers behind the story: a high-speed traction elevator in a 300 m tower.
// Lengths are in metres, masses in kilograms, times in seconds.
export const G = 9.81;

export const LIFT = {
  rise: 300,        // travel from the lobby to the top floor
  speed: 10,        // rated speed, m/s
  accel: 1.0,       // the most the drive lets the car speed up or slow down, m/s²
  jerk: 1.0,        // how fast that acceleration may change, m/s³
  car: 3000,        // empty car with its frame
  load: 1600,       // rated load
  person: 75,       // one passenger, as lift makers count them
  balance: 0.45,    // share of the rated load the counterweight also balances
  ropes: 8,         // hoist ropes, each 16 mm thick
  ropeKgM: 1.0,     // one rope weighs about 1 kg a metre
  safety: 12,       // the ropes together hold this many times their working load
  sheave: 0.9,      // traction sheave diameter
  trip: 1.15,       // the governor trips at this share of the rated speed
  grip: 0.6,        // the safety gear slows the car at this share of g
  airPaM: 11.8,     // air pressure falls by this much for each metre climbed
};

export const people = () => Math.floor(LIFT.load / LIFT.person);
export const counterweight = () => LIFT.car + LIFT.balance * LIFT.load;
// What the motor has to hold: the car side minus the counterweight side. Negative when the
// counterweight is the heavier one.
export const imbalance = load => LIFT.car + load - counterweight();
// Power at the sheave. v is positive on the way up. A negative result means the load drives
// the motor, and the motor works as a generator.
export const motorKw = (load, v) => imbalance(load) * G * v / 1000;
// What a winch would need at full speed with no counterweight at all.
export const winchKw = load => (LIFT.car + load) * G * LIFT.speed / 1000;
export const ropeKg = () => LIFT.ropes * LIFT.ropeKgM * LIFT.rise;
export const sheaveRpm = (v = LIFT.speed) => v / (Math.PI * LIFT.sheave) * 60;
export const kmh = v => v * 3.6;

// The ride: the acceleration rises at the jerk limit, holds, and falls away again, so the car
// reaches full speed without a jolt. The same curve, mirrored, brings it to a stop.
const ramp = () => LIFT.accel / LIFT.jerk;                 // time for the acceleration to build
export const speedUpTime = () => LIFT.speed / LIFT.accel + ramp();
export const speedUpDistance = () => LIFT.speed * speedUpTime() / 2;
export const cruiseTime = () => (LIFT.rise - 2 * speedUpDistance()) / LIFT.speed;
export const tripTime = () => 2 * speedUpTime() + cruiseTime();
const phases = () => {
  const r = ramp(), hold = LIFT.speed / LIFT.accel - r, j = LIFT.jerk;
  return [[r, j], [hold, 0], [r, -j], [cruiseTime(), 0], [r, -j], [hold, 0], [r, j]];
};
// Height, speed and acceleration t seconds after the doors close, on the way up.
export function ride(t) {
  let h = 0, v = 0, a = 0, left = Math.max(0, Math.min(tripTime(), t));
  for (const [time, j] of phases()) {
    const s = Math.min(time, left);
    h += v * s + a * s * s / 2 + j * s * s * s / 6;
    v += a * s + j * s * s / 2;
    a += j * s;
    left -= s;
    if (left <= 0) break;
  }
  if (t >= tripTime()) { v = 0; a = 0; h = LIFT.rise; }
  return { h, v, a };
}
// How heavy a passenger feels, as a share of normal weight.
export const felt = a => 1 + a / G;

// Air pressure change over a climb, in pascals.
export const pressureDrop = (h = LIFT.rise) => LIFT.airPaM * h;
export const pressureRate = (v = LIFT.speed) => LIFT.airPaM * v;

// The last line of defence.
export const tripSpeed = () => LIFT.speed * LIFT.trip;
export const stopTime = (v = tripSpeed()) => v / (LIFT.grip * G);
export const stopDistance = (v = tripSpeed()) => v * v / (2 * LIFT.grip * G);

// Readout text.
export const speedText = v => `${Math.abs(v).toFixed(1)} m/s`;
export const powerText = kw => (Math.abs(kw) < 0.5 ? '0 kW' : `${kw > 0 ? '+' : '−'}${Math.round(Math.abs(kw))} kW`);

// A runaway, as the last step shows it: the car goes down at its rated speed for `lead`
// seconds, then gains speed until the governor trips, then the safety gear stops it.
// t is in seconds; d is how far the car has gone down since t = 0.
export const RUNAWAY = { lead: 1, gain: 1.0 };
export const runawayStop = () => RUNAWAY.lead + (tripSpeed() - LIFT.speed) / RUNAWAY.gain + stopTime();
export function runaway(t) {
  const v0 = LIFT.speed, gainTime = (tripSpeed() - v0) / RUNAWAY.gain, brake = LIFT.grip * G;
  let left = Math.max(0, t), d = 0, v = v0, a = 0, tripped = false;
  let s = Math.min(left, RUNAWAY.lead); d += v0 * s; left -= s;
  if (left > 0) { s = Math.min(left, gainTime); d += v0 * s + RUNAWAY.gain * s * s / 2; v = v0 + RUNAWAY.gain * s; a = -RUNAWAY.gain; left -= s; }
  if (left > 0) { tripped = true; s = Math.min(left, stopTime()); d += v * s - brake * s * s / 2; v = Math.max(0, v - brake * s); a = v > 0 ? brake : 0; }
  return { d, v, a, tripped, stopped: tripped && v === 0 };
}
