// The numbers behind the photoelectric smoke alarm: how much smoke sets it off, what the
// sensor reads, how the chip decides, how loud the horn is and what the battery pays.

// The alarm itself, in metres.
export const ALARM_BODY = { width: 0.124, chamber: 0.046, piezo: 0.027 };

// The light: an infrared LED and a photodiode set off the beam by `angle` degrees.
// dark: the photodiode's reading in clean air, nA. perPercent: what each %/m of smoke adds, nA.
// (A model of a typical chamber: real ones differ, but all read a few nanoamps.)
export const SENSOR = { wavelength: 0.94e-6, angle: 45, dark: 0.2, perPercent: 0.5 };

// The LED flash: current in amps and length in seconds.
export const LED = { amps: 0.1, seconds: 200e-6 };

// The chip. perFoot: the smoke level that counts as "high", as the light a beam loses over one
// foot, in %. need: high readings in a row for an alarm. The rest are the seconds between
// readings: in standby, after one high reading and after two. microamps: what the chip uses asleep.
export const CHIP = { perFoot: 2, need: 3, standby: 10, afterOne: 2, afterTwo: 1, microamps: 1 };

// The horn: loudness at a distance, pitch, and the three-beep pattern in seconds.
export const HORN = { db: 85, metres: 3, hz: 3100, beeps: 3, on: 0.5, off: 0.5, gap: 1.5, chirpEvery: 40 };

// A sealed lithium cell.
export const BATTERY = { volts: 3, mAh: 1500, years: 10 };

// The slider: smoke from 0 to 20 %/m in steps of 0.2.
export const SLIDER = { step: 0.2, max: 100 };
export const percent = index => Math.round(index) * SLIDER.step;
export const sliderIndex = pct => Math.round(pct / SLIDER.step);

const FOOT = 0.3048;
// Smoke is measured by the light a beam loses. Losing p% over one foot is the same smoke as
// losing this many % over one metre.
export const perMetre = perFoot => 100 * (1 - (1 - perFoot / 100) ** (1 / FOOT));
// The level that counts as high, %/m.
export const threshold = () => perMetre(CHIP.perFoot);
// The share of light left after `metres` of smoke at pct %/m.
export const lightLeft = (pct, metres) => (1 - pct / 100) ** metres;

// The photodiode's current, nA: scattered light grows in step with the amount of smoke.
export const current = pct => SENSOR.dark + SENSOR.perPercent * pct;

// A particle much smaller than the wavelength scatters in proportion to its width to the
// sixth power (Rayleigh). Returns how many times less light a particle 1/n as wide scatters.
export const scatterDrop = n => n ** 6;

// The chip's routine. tick() counts down to the next flash; on a flash it takes a reading and
// returns true. periods lets the page run the same routine on a faster clock.
export const newChip = (wait = 0.6) => ({ wait, count: 0, alarm: false, reading: SENSOR.dark });
export function tick(chip, dt, pct, periods = CHIP) {
  chip.wait -= dt;
  if (chip.wait > 0) return false;
  chip.reading = current(pct);
  chip.count = pct >= threshold() ? Math.min(CHIP.need, chip.count + 1) : 0;
  chip.alarm = chip.count >= CHIP.need;
  chip.wait = chip.count === 0 ? periods.standby : chip.count === 1 ? periods.afterOne : periods.afterTwo;
  return true;
}
// Where the routine ends up if the smoke stays as it is.
export function settle(chip, pct) {
  chip.reading = current(pct);
  chip.count = pct >= threshold() ? CHIP.need : 0;
  chip.alarm = chip.count >= CHIP.need;
  return chip;
}
// Seconds from the first high reading to the alarm.
export const confirmTime = () => CHIP.afterOne + CHIP.afterTwo;

// The horn pattern: three beeps, a longer gap, and again. t is seconds since the alarm began.
export const hornCycle = () => HORN.beeps * HORN.on + (HORN.beeps - 1) * HORN.off + HORN.gap;
export function hornOn(t) {
  const c = ((t % hornCycle()) + hornCycle()) % hornCycle();
  return c < HORN.beeps * (HORN.on + HORN.off) - HORN.off && c % (HORN.on + HORN.off) < HORN.on;
}
// Loudness at another distance: sound from a small source drops 6 dB when the distance doubles.
export const loudness = metres => HORN.db - 20 * Math.log10(metres / HORN.metres);

// Energy. What the alarm may use on average to reach its years, µA, and the LED's share:
// a strong pulse, but so short and so rare that it averages out to very little.
const HOURS_PER_YEAR = 8766;
export const budgetMicroamps = () => BATTERY.mAh * 1000 / (BATTERY.years * HOURS_PER_YEAR);
export const ledMicroamps = () => LED.amps * LED.seconds / CHIP.standby * 1e6;

// Text for the readout.
export const smokeText = pct => `${pct.toFixed(1)} %/m`;
export const currentText = nA => `${nA.toFixed(1)} nA`;
export const checksText = count => `${count} of ${CHIP.need}`;
