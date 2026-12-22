# How Shit Works — Agent Guide

## Project

This is a static Vite site that uses Three.js to explain the internals of everyday appliances. The landing page is `index.html`; every appliance lives in `appliances/<name>/` and has its own `index.html`, `main.js`, and `page.css`.

## Commands

- Install dependencies: `npm install`
- Run locally: `npm run dev`
- Build the production site: `npm run build`
- Preview the production build: `npm run preview`

## Development conventions

- Keep the site dependency-light. Use the existing Three.js version unless an upgrade is necessary.
- Preserve Vite's multi-page setup in `vite.config.js`: new appliance directories are discovered automatically.
- Model appliance parts with clear Three.js primitives and use real-world measurements or values when they improve the explanation.
- Structure each appliance as a concise, step-by-step visual story. Keep controls and animation understandable on touch devices as well as desktop.
- Keep shared styles in `src/base.css`; use each appliance's `page.css` only for page-specific styling.
- Stage every appliance in the shared studio: `createStage(canvas, { pbr: true })`, `addStudioLights(stage, { key, extent })` and `addFloor(stage, y, { size, cell })` (a grid that fades into the backdrop plus a soft contact shadow). The backdrop is CSS behind the transparent canvas.
- Give each page its own backdrop colour: `:root { --hue: 78; }` (an OKLCH hue, 0 to 360) at the top of its `page.css`.
- Surfaces, shadows and glow come from `src/engine/look.js`, for every `pbr` stage. Metal (metalness above 0.45) looks brushed and plastic gets a faint grain on its own. For timber set `material.userData.wood` to 1, 2 or 3 (grain along y, x or z). Lit parts glow when their emissive is above 0.3; `mesh.userData.noGlow` opts out.
- Frame cost: `src/engine/frame.js` redraws shadows and occlusion only when a mesh moves, so a mesh deformed in its own shader should also change `position.version`. `src/engine/quality.js` lowers the canvas resolution when frames come late. Time a change on a cutaway step and on a solid one.
- Parts registered with `createParts(root, { lively: true })` turn to an x-ray outline as their opacity drops, and parts in focus get a copper rim. Set `mesh.userData.noGhost` to keep a see-through part (water) plain.
- Call `createCallouts(stage, { parts, state, story })` once per page: it pins a numbered label with a leader line to the parts in focus. `object.userData.anchor` picks the point on a part; `anchorStatic` ignores the spin of its parents.
- `createCallouts` also turns on picking (`src/engine/pick.js`): a tap on a part goes to the first step that focuses it, a double tap resets the view, and the mouse pointer shows the step a part leads to. Parts that no step focuses are not tappable.
- A page without its own camera view per step calls `createFraming(stage, { parts, state })` (`src/engine/framing.js`): the camera moves in on the parts in focus. Pages with `VIEWS` in their story keep their own camera code.
- Move the camera with `stage.flyTo({ r, theta, phi, target })` (in `onStep` for a page with `VIEWS`). It glides on a critically damped spring, takes the short way round, jumps for reduced motion and `?capture`, and stops when the reader drags, pinches or scrolls. Do not ease `cam` by hand in the frame loop.
- Shared motion curves live in `src/engine/motion.js`: `damp` (spring), `ease(dt, rate)` and `life(t, rise, fall)`. A particle on a loop passes `life(t)` as the fifth value of `place(i, x, y, z, alpha)`, so it fades in and out instead of popping at the wrap. Leave closed loops (air going round, current in a coil) without it.
- `createStoryUI` keeps `?step=N` in the address (the share menu copies it), and handles the keys: arrows, Space, E, R (reset the view) and 1 to 9.
- The landing-page hero (`src/hero.js`) is the open-cube logo in 3D. It loads after first paint, and the flat logo stays in place without WebGL.
- The theme toggle, share menu and sound button live in `src/site.js`; `createStoryUI` mounts them on appliance pages. Build sounds with `src/engine/sound.js` (synthesised Web Audio, no audio files) and trigger them from the frame loop on state edges.
- Landing-page thumbnails are 16:11 WebP renders of the full-width stage with the UI hidden, including the studio backdrop: the whole machine at 800 and 1280 wide (`<slug>-800.webp`, `<slug>-dark-800.webp`), and the same view opened up at 880 wide (`<slug>-xray-880.webp`, `<slug>-dark-xray-880.webp`), which the card shows on hover. Give the card the page's `--hue`. Cards with the class `wide` take two columns; when the number of cards changes, move them so that no row has a gap. Open a page with `?capture` to skip the intro, hide the callouts and expose `window.__hswState`, `__hswCam` and `__hswScene` for framing a shot. Clear `__hswState.focus` so only cutaway parts show as x-ray.
- Before committing, run `npm run build` and resolve build errors.

## Deployment

- Production deploys use Vercel (`vercel.json`).
- The production domain is `howshitworks.darshanpania.me`.
- Do not commit generated `dist/`, `node_modules/`, or `.vercel/` files.
