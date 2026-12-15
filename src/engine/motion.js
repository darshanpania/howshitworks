// Shared motion curves, so every appliance moves with the same feel.

// A critically damped spring: s = { x, v } follows goal, starting gently, with no overshoot,
// and it keeps its speed when the goal changes mid-move. rate is in 1/s: the move is about
// 95% done after 4.7 / rate seconds. Exact for any dt, so slow phones and 120 Hz screens agree.
export function damp(s, goal, dt, rate = 6) {
  const d = s.x - goal, k = (s.v + rate * d) * dt, e = Math.exp(-rate * dt);
  s.v = (s.v - rate * k) * e;
  s.x = goal + (d + k) * e;
  return s.x;
}

export const smooth = t => (t <= 0 ? 0 : t >= 1 ? 1 : t * t * (3 - 2 * t));

// Opacity over one trip of a looping particle (t from 0 to 1): it fades in over the first
// `rise` of the trip and out over the last `fall`, so it never pops in or out at the wrap.
export const life = (t, rise = 0.12, fall = 0.22) => smooth(Math.min(t / rise, (1 - t) / fall));

// Share of the way to cover this frame for an exponential ease at `rate` per second.
// Unlike dt * rate it is right at any frame time and never passes 1.
export const ease = (dt, rate) => 1 - Math.exp(-rate * Math.max(0, dt));
