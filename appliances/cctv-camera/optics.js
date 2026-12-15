// The numbers behind the CCTV camera: what the lens sees, how much detail lands on the sensor,
// when the camera switches to night, how far the video is compressed, what the cable carries
// and how long the recorder keeps it. SI units: m, s, W, bit.

// The sensor: a 1/2.8 inch chip with 1920 × 1080 pixels, each 2.9 µm wide.
export const SENSOR = { cols: 1920, rows: 1080, pitch: 2.9e-6, bits: 12, fps: 25 };
export const sensorWidth = () => SENSOR.cols * SENSOR.pitch;   // 5.57 mm
export const sensorHeight = () => SENSOR.rows * SENSOR.pitch;  // 3.13 mm
export const megapixels = () => SENSOR.cols * SENSOR.rows / 1e6;

// The slider's focal lengths, m. A fixed lens is 2.8, 4 or 6 mm; a zoom lens covers the range.
export const FOCALS = [2.8, 3.2, 3.6, 4, 5, 6, 7, 8, 9, 10, 11, 12].map(mm => mm / 1000);
export const LENS = { fNumber: 1.6 };

const deg = rad => rad * 180 / Math.PI;
// Field of view across the picture and from top to bottom, in degrees.
export const fovH = f => deg(2 * Math.atan(sensorWidth() / 2 / f));
export const fovV = f => deg(2 * Math.atan(sensorHeight() / 2 / f));

// How wide a strip of the scene fills the picture at a distance, m.
export const sceneWidth = (f, distance) => distance * sensorWidth() / f;
// How many pixels one metre of the scene gets at that distance.
export const pixelsPerMetre = (f, distance) => SENSOR.cols / sceneWidth(f, distance);
// How tall something is on the sensor, m, and in pixels.
export const imageHeight = (f, height, distance) => height * f / distance;
export const imagePixels = (f, height, distance) => imageHeight(f, height, distance) / SENSOR.pitch;

// What an operator can do with the picture depends on the pixels per metre (IEC 62676-4).
export const DETAIL = { detect: 25, observe: 62.5, recognise: 125, identify: 250 };
// The furthest distance at which the picture still has that much detail, m.
export const reach = (f, perMetre) => SENSOR.cols * f / (sensorWidth() * perMetre);

// Light. The slider's light levels in lux, from a moonless night to full sun.
export const LUX = [0.01, 0.03, 0.1, 0.3, 1, 2, 3, 5, 10, 30, 100, 300, 1000, 10000, 100000];
// The camera goes to night mode below `night` lux and back to day above `day` lux. The gap
// keeps it from flipping back and forth at dusk.
export const SWITCH = { night: 2, day: 5 };
export function nextMode(mode, lux) {
  if (lux < SWITCH.night) return 'night';
  if (lux > SWITCH.day) return 'day';
  return mode;
}
// Light the eye sees, the edge of the day filter, the LEDs' light and the end of what silicon sees, nm.
export const LIGHT = { violet: 400, red: 700, cut: 650, led: 850, silicon: 1000 };
export const LEDS = { count: 18, reach: 30 };

// Video. raw: what the sensor reads out. stream: what the chip sends after H.265.
export const VIDEO = { stream: 2e6, keyEvery: 2 };
export const rawBitrate = () => SENSOR.cols * SENSOR.rows * SENSOR.bits * SENSOR.fps;
export const squeeze = () => rawBitrate() / VIDEO.stream;
export const framesBetweenKeys = () => VIDEO.keyEvery * SENSOR.fps - 1;

// Power over Ethernet (IEEE 802.3af): the switch may feed 15.4 W; 12.95 W is sure to arrive
// at the far end of 100 m of cable.
export const POE = { volts: 48, source: 15.4, device: 12.95, metres: 100, link: 100e6 };
export const POWER = { day: 3.5, leds: 3 };
export const watts = mode => POWER.day + (mode === 'night' ? POWER.leds : 0);
export const amps = mode => watts(mode) / POE.volts;

// The recorder: a hard drive that is written round and round.
export const DRIVE = { bytes: 2e12, cameras: 4 };
export const bytesPerDay = () => VIDEO.stream * 86400 / 8;
export const daysKept = (cameras = 1) => DRIVE.bytes / (bytesPerDay() * cameras);

// ---------- Text ----------
export const mm = f => `${+(f * 1000).toFixed(1)} mm`;
export const luxText = lux => (lux >= 1000 ? `${(lux / 1000).toLocaleString('en-US')}k lux` : `${lux} lux`);
