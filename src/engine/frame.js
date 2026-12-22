// What has to be redrawn this frame. The scene is drawn from three sides (the key light, the
// floor and the camera) before the picture itself, and most frames do not need all of them:
// nothing moved, or a shadow one frame old looks the same. Particles and glows cast nothing,
// so they do not count as movement.

const REFRESH = 12; // frames after which everything is redrawn anyway, in case the key misses a change

// A number that changes when anything that casts a shadow or hides something moves, appears,
// fades or changes shape.
export function sceneKey(scene) {
  let key = 0;
  scene.traverseVisible(o => {
    if (!o.isMesh) return;
    const m = o.matrixWorld.elements, material = Array.isArray(o.material) ? o.material[0] : o.material;
    const alpha = material?.opacity ?? 1, solid = alpha >= 0.9 ? 2 : alpha > 0.5 ? 1 : 0;
    const shape = (o.geometry?.attributes?.position?.version ?? 0) + (o.instanceMatrix?.version ?? 0);
    key = (key * 1.61803 + o.id * 0.7 + solid * 3.3 + shape * 0.013
      + m[0] + m[1] * 1.3 + m[2] * 1.7 + m[4] * 2.3 + m[5] * 2.9 + m[6] * 3.7 + m[8] * 4.1 + m[9] * 4.7 + m[10] * 5.3
      + m[12] * 6.1 + m[13] * 6.7 + m[14] * 7.3) % 1e6;
  });
  return key;
}
const cameraKey = ({ matrixWorld: { elements: m }, projectionMatrix: { elements: p } }) =>
  m[0] + m[1] * 1.3 + m[2] * 1.7 + m[12] * 6.1 + m[13] * 6.7 + m[14] * 7.3 + p[0] * 8.3 + p[5] * 9.1;

// next() returns which passes to draw. always: true draws everything (?capture stills).
export function framePlan(scene, camera, { always = false } = {}) {
  let lastScene = NaN, lastView = NaN, frame = -1;
  const owed = { shadow: true, contact: true };
  return function next() {
    frame++;
    if (always) return { shadow: true, contact: true, view: true };
    const now = sceneKey(scene), view = now + cameraKey(camera), due = frame % REFRESH === 0;
    if (now !== lastScene || due) owed.shadow = owed.contact = true;
    const seen = view === lastView && !due;
    lastScene = now; lastView = view;
    // The two shadows take turns while things move. The first frame needs both.
    const both = frame === 0, turn = frame % 2 === 0;
    const plan = { shadow: owed.shadow && (both || turn), contact: owed.contact && (both || !turn), view: !seen };
    if (plan.shadow) plan.view = true; // the view's buffer holds the key shadow as well
    if (plan.shadow) owed.shadow = false;
    if (plan.contact) owed.contact = false;
    return plan;
  };
}
