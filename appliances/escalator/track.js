// The numbers behind the escalator: the path of the step chain, the second rail that keeps
// every step level, and what the motor has to do. SI units: m, s, kg, W. Angles in radians.
//
// Side view: x runs from the lower landing to the upper one, y is up, and y = 0 is the top of
// a tread on the lower landing. Each step hangs on its chain axle A; its trailer wheel B is a
// fixed distance behind and below.

const TAU = Math.PI * 2;
export const G = 9.81;

// The ride. slope: 30° is the standard angle. speed: the usual 0.5 m/s. rise: one storey here.
export const RIDE = { slope: Math.PI / 6, speed: 0.5, rise: 3.6 };

// One step. pitch: from one chain axle to the next. The chain has three links per step.
// tread and riser are measured from the chain axle: the tread's top is 90 mm above it, its
// back edge 30 mm ahead of it, and its nose `depth` behind that. trailer is the trailer
// wheel's axle. wheel radii are the chain roller's and the trailer wheel's.
export const STEP = {
  pitch: 0.4, links: 3, width: 1.0, depth: 0.4, top: 0.09, back: 0.03,
  trailer: [-0.25, -0.2], roller: 0.05, wheel: 0.04,
};

// The two chain wheels on the main shaft, and the idle pair at the bottom: 18 teeth at the
// chain's 133 mm pitch, so half a turn takes exactly three steps.
export const SPROCKET = { teeth: 18, radius: 18 * (STEP.pitch / STEP.links) / TAU };

// The track. flat: the level run of the chain at each landing, from above the wheel's centre.
// bend: the radius of the curve between a landing and the slope. comb: how far past the
// wheel's centre the comb plate ends. guide: how far the trailer wheel's turn is set outward.
export const TRACK = { flatLower: 1.4, bendLower: 1.0, bendUpper: 1.5, comb: 0.42, guide: 0.28, count: 60 };

// The drive. rpm: a six-pole motor. rated: its power, W. idle: what the empty escalator takes
// to keep moving. efficiency: gearbox, chains and wheels. bigWheel/smallWheel: the radii of
// the chain wheels between the gearbox and the main shaft.
export const DRIVE = { rpm: 960, rated: 7500, idle: 1300, efficiency: 0.85, bigWheel: 0.2, smallWheel: 0.08 };

// The load. person: kg. full: people an hour on a 1 m step at 0.5 m/s (the EN 115 figure).
export const LOAD = { person: 75, full: 6000 };

// The brake. It slows the steps at this rate, m/s².
export const BRAKE = { decel: 0.25 };

// ---------- The chain's path ----------
const R = SPROCKET.radius, S = RIDE.slope;
const AY = -STEP.top;                                   // the chain axle's height on the lower landing
const bendRise = r => r * (1 - Math.cos(S)), bendRun = r => r * Math.sin(S), bendLength = r => r * S;
const inclineRise = RIDE.rise - bendRise(TRACK.bendLower) - bendRise(TRACK.bendUpper);
const inclineLength = inclineRise / Math.sin(S);
// The upper flat run takes up the slack, so the loop is a whole number of steps long.
const passLength = (TRACK.count * STEP.pitch - TAU * R) / 2;
const flatUpper = passLength - TRACK.flatLower - bendLength(TRACK.bendLower) - inclineLength - bendLength(TRACK.bendUpper);
const span = TRACK.flatLower + bendRun(TRACK.bendLower) + inclineLength * Math.cos(S) + bendRun(TRACK.bendUpper) + flatUpper;

// Where things are, for the model. lower/upper: the centres of the bottom and top chain wheels.
const X0 = -span / 2;
export const PLACE = {
  lower: [X0, AY - R], upper: [X0 + span, RIDE.rise + AY - R],
  combLower: X0 + TRACK.comb, combUpper: X0 + span - TRACK.comb,
  kneeLower: X0 + TRACK.flatLower + bendRun(TRACK.bendLower) / 2,
  kneeUpper: X0 + span - flatUpper - bendRun(TRACK.bendUpper) / 2,
  flatUpper, span, passLength,
};

// A path builder: straight lines and arcs as a list of close points.
const STEP_LEN = 0.004;
function pen(x, y) {
  const pts = [[x, y]];
  return {
    pts,
    line(nx, ny) {
      const [px, py] = pts[pts.length - 1], n = Math.max(1, Math.ceil(Math.hypot(nx - px, ny - py) / STEP_LEN));
      for (let i = 1; i <= n; i++) pts.push([px + (nx - px) * i / n, py + (ny - py) * i / n]);
      return this;
    },
    // An arc of radius r around (cx, cy) from angle a0 to a1.
    arc(cx, cy, r, a0, a1) {
      const n = Math.max(2, Math.ceil(Math.abs(a1 - a0) * r / STEP_LEN));
      for (let i = 1; i <= n; i++) { const a = a0 + (a1 - a0) * i / n; pts.push([cx + r * Math.cos(a), cy + r * Math.sin(a)]); }
      return this;
    },
  };
}
// The passenger side of the chain, from above the lower wheel to above the upper wheel.
function passSide() {
  const p = pen(X0, AY);
  let x = X0 + TRACK.flatLower;
  p.line(x, AY).arc(x, AY + TRACK.bendLower, TRACK.bendLower, -Math.PI / 2, -Math.PI / 2 + S);
  let [px, py] = p.pts[p.pts.length - 1];
  px += inclineLength * Math.cos(S); py += inclineLength * Math.sin(S);
  p.line(px, py);
  const cx = px + TRACK.bendUpper * Math.sin(S), cy = py - TRACK.bendUpper * Math.cos(S);
  p.arc(cx, cy, TRACK.bendUpper, Math.PI / 2 + S, Math.PI / 2);
  p.line(X0 + span, RIDE.rise + AY);
  return p.pts;
}
const PASS = passSide();
const shifted = (pts, dx, dy) => pts.map(([x, y]) => [x + dx, y + dy]);
const backward = pts => pts.slice().reverse();

// The whole loop of the chain axle: up the passenger side, round the top wheel, back
// underneath (the same shape, one wheel diameter lower) and round the bottom wheel.
function chainLoop() {
  const p = pen(...PASS[0]);
  p.pts.push(...PASS.slice(1));
  p.arc(PLACE.upper[0], PLACE.upper[1], R, Math.PI / 2, -Math.PI / 2);
  p.pts.push(...backward(shifted(PASS, 0, -2 * R)).slice(1));
  p.arc(PLACE.lower[0], PLACE.lower[1], R, 1.5 * Math.PI, Math.PI / 2);
  return p.pts;
}
// The loop of the trailer wheel. On the passenger side it is the chain's path moved by the
// step's own offset, so the tread stays level. On the way back the step is upside down, so
// the offset is the other way. The two turns are smaller and set outward from the chain's.
const [BX, BY] = STEP.trailer;
const ARM = Math.hypot(BX, BY);
const GUIDE = { r: R + BY, upper: [PLACE.upper[0] + TRACK.guide, PLACE.upper[1]], lower: [PLACE.lower[0] - TRACK.guide, PLACE.lower[1]] };
function trailerLoop() {
  const up = shifted(PASS, BX, BY), down = backward(shifted(PASS, -BX, -2 * R - BY));
  const p = pen(...up[0]);
  p.pts.push(...up.slice(1));
  p.line(GUIDE.upper[0], up[up.length - 1][1]).arc(GUIDE.upper[0], GUIDE.upper[1], GUIDE.r, Math.PI / 2, -Math.PI / 2);
  p.line(...down[0]);
  p.pts.push(...down.slice(1));
  p.line(GUIDE.lower[0], down[down.length - 1][1]).arc(GUIDE.lower[0], GUIDE.lower[1], GUIDE.r, 1.5 * Math.PI, Math.PI / 2);
  p.line(...up[0]);
  return p.pts;
}

// A closed path as a table: at(s, out) gives the point at distance s along it and the
// direction of travel there.
export function loopTable(points) {
  const n = points.length, at = new Float64Array(n);
  for (let i = 1; i < n; i++) at[i] = at[i - 1] + Math.hypot(points[i][0] - points[i - 1][0], points[i][1] - points[i - 1][1]);
  const length = at[n - 1];
  let hint = 0;
  return {
    length, points,
    at(s, out = {}) {
      s = ((s % length) + length) % length;
      if (at[hint] > s) hint = 0;
      while (hint < n - 2 && at[hint + 1] < s) hint++;
      const a = points[hint], b = points[hint + 1], u = (s - at[hint]) / Math.max(1e-12, at[hint + 1] - at[hint]);
      out.x = a[0] + (b[0] - a[0]) * u; out.y = a[1] + (b[1] - a[1]) * u; out.angle = Math.atan2(b[1] - a[1], b[0] - a[0]);
      return out;
    },
  };
}
export const CHAIN = loopTable(chainLoop());
export const TRAILER = loopTable(trailerLoop());
export const LOOP = CHAIN.length;
export const COUNT = TRACK.count;
export const PITCH = LOOP / COUNT;
// Distances along the chain: the top of the upper wheel, the start of the way back, and the
// bottom of the lower wheel.
export const MARK = { top: passLength, back: passLength + Math.PI * R, bottom: 2 * passLength + Math.PI * R };
export const RAILS = { pass: PASS, guide: GUIDE, arm: ARM };

// ---------- The step's tilt ----------
// For every place of the chain axle, the trailer wheel is the point of its own loop one arm's
// length behind. The table holds the step's turn: 0 on the passenger side (level), half a turn
// on the way back (upside down), and the tipping over at each end.
const DS = 0.005, N = Math.round(LOOP / DS);
const TILT = new Float64Array(N + 1);
{
  const rest = Math.atan2(BY, BX), a = {}, b = {};
  const gap = (s, t) => { CHAIN.at(s, a); TRAILER.at(t, b); return Math.hypot(b.x - a.x, b.y - a.y); };
  let t = 0, last = 0;
  for (let i = 0; i <= N; i++) {
    const s = i * LOOP / N;
    // The wheel trails the axle: move it on until it is one arm's length away again.
    let guard = 0;
    while (gap(s, t) > ARM && guard++ < 4000) t += 0.0005;
    gap(s, t);
    let angle = Math.atan2(b.y - a.y, b.x - a.x) - rest;
    while (angle - last > Math.PI) angle -= TAU;
    while (angle - last < -Math.PI) angle += TAU;
    TILT[i] = last = angle;
  }
  TILT[N] = TILT[0] - TAU; // one loop is one whole turn of the step
}
// The chain axle of a step at distance s along the loop, and the step's turn.
export function stepAt(s, out = {}) {
  CHAIN.at(s, out);
  const u = (((s % LOOP) + LOOP) % LOOP) / LOOP * N, i = Math.min(N - 1, Math.floor(u));
  out.tilt = TILT[i] + (TILT[i + 1] - TILT[i]) * (u - i);
  return out;
}
// The trailer wheel's axle for a step at (x, y) turned by tilt.
export function trailerOf(step, out = {}) {
  const c = Math.cos(step.tilt), s = Math.sin(step.tilt);
  out.x = step.x + BX * c - BY * s; out.y = step.y + BX * s + BY * c;
  return out;
}
// The height of the chain axle's path above x on the passenger side.
export function passY(x) {
  if (x <= PASS[0][0]) return PASS[0][1];
  const n = PASS.length;
  if (x >= PASS[n - 1][0]) return PASS[n - 1][1];
  let lo = 0, hi = n - 1;
  while (hi - lo > 1) { const mid = (lo + hi) >> 1; if (PASS[mid][0] <= x) lo = mid; else hi = mid; }
  const a = PASS[lo], b = PASS[hi];
  return a[1] + (b[1] - a[1]) * (x - a[0]) / Math.max(1e-12, b[0] - a[0]);
}
// The line through the noses of the treads: the handrail and the glass follow it.
export const noseY = x => passY(x + STEP.depth - STEP.back) + STEP.top;

// ---------- The numbers ----------
// How far apart the two rails are, measured square to the track, where the track climbs at `angle`.
export const railGap = angle => Math.abs(BX * -Math.sin(angle) + BY * Math.cos(angle));
// One step climbs this much on the slope.
export const stepRise = () => STEP.pitch * Math.sin(RIDE.slope);
// Steps between the two combs, where people stand.
export const stepsInUse = () => Math.floor((MARK.top - 2 * TRACK.comb) / PITCH);
export const stepsPerSecond = (speed = RIDE.speed) => speed / PITCH;
export const rideSeconds = () => (MARK.top - 2 * TRACK.comb) / RIDE.speed;

// The main shaft, and the gearing down from the motor.
export const shaftRpm = (speed = RIDE.speed) => speed / SPROCKET.radius * 60 / TAU;
export const reduction = () => DRIVE.rpm / shaftRpm();
export const chainRatio = () => DRIVE.bigWheel / DRIVE.smallWheel;
export const gearboxRatio = () => reduction() / chainRatio();

// The power that goes into lifting people, and what the motor draws for it.
export const liftPower = perHour => perHour / 3600 * LOAD.person * G * RIDE.rise;
export const motorPower = (perHour, speed = RIDE.speed) => (DRIVE.idle + liftPower(perHour) / DRIVE.efficiency) * speed / RIDE.speed;
// People on the steps at one moment.
export const riding = perHour => perHour / 3600 * rideSeconds();

// The brake: time and distance to stop from full speed.
export const stopSeconds = () => RIDE.speed / BRAKE.decel;
export const stopDistance = () => RIDE.speed ** 2 / (2 * BRAKE.decel);

// ---------- Text ----------
export const kw = watts => `${(watts / 1000).toFixed(1)} kW`;
export const speedText = v => `${v.toFixed(2)} m/s`;
export const rpmText = rpm => `${rpm.toFixed(1)} rpm`;
export const ridersText = perHour => `${Math.round(perHour).toLocaleString('en-US')} /h`;
