// Keeps slow devices smooth. It watches the real time between frames, and when most of them
// come late it draws fewer pixels, one step at a time. Fine edges soften a little; the scene,
// the light and the animation stay the same.

const STEPS = [2, 1.5, 1.25, 1, 0.8]; // canvas pixels per CSS pixel, best first
const LATE = 22;                 // ms: a typical frame slower than this misses 60 a second
const WARM_UP = 1500;            // ms: shaders compile and the intro starts
const WINDOW = 40;               // frames per verdict
const KEY = 'hsw-pixels';

const median = list => [...list].sort((a, b) => a - b)[list.length >> 1];

// The steps open to a screen: its own sharpness, then everything below it. A phone packs three
// pixels into one CSS pixel, so it starts a little lower and nobody can tell.
export const ladder = (screen, touch = false) => { const top = Math.min(screen, touch ? 1.75 : STEPS[0]); return [top, ...STEPS.filter(s => s < top - 0.05)]; };

// sample(now) takes each frame's timestamp and returns the new pixel ratio when it changes.
// If a step does not help (the device is held to 30 frames a second, or the wait is not in the
// drawing), it goes back up and stays there.
export function createGovernor({ screen = 1, touch = false, start = Infinity } = {}) {
  const steps = ladder(screen, touch);
  let level = Math.max(0, steps.findIndex(s => s <= start)), last = 0, warm = 0, before = 0, settled = false;
  let times = [];
  return {
    get ratio() { return steps[level]; },
    sample(now) {
      const gap = now - last; last = now;
      if (settled || gap <= 0 || gap > 250) { times = []; return null; } // a hidden tab, or a long pause
      if (warm < WARM_UP) { warm += gap; return null; }
      times.push(gap);
      if (times.length < WINDOW) return null;
      const typical = median(times); times = [];
      if (before && typical > before * 0.92) { level--; settled = true; return steps[level]; }
      if (typical <= LATE) { before = 0; return null; }
      if (level === steps.length - 1) { settled = true; return null; }
      before = typical; level++;
      return steps[level];
    },
  };
}

// Runs a governor on a renderer. The next page starts at the step this one ended on.
export function governPixels(renderer) {
  let start;
  try { start = Number(sessionStorage.getItem(KEY)) || undefined; } catch { /* storage is blocked */ }
  const governor = createGovernor({
    screen: globalThis.devicePixelRatio || 1, start,
    touch: globalThis.matchMedia?.('(pointer: coarse)').matches,
  });
  renderer.setPixelRatio(governor.ratio);
  return now => {
    const ratio = governor.sample(now);
    if (ratio === null) return;
    renderer.setPixelRatio(ratio);
    try { sessionStorage.setItem(KEY, String(ratio)); } catch { /* storage is blocked */ }
  };
}
