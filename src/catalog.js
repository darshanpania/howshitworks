// The published appliances, in reading order. "No. 0N" on each page comes from here.
export const CATALOG = [
  { slug: 'ceiling-fan', no: 1, title: 'Ceiling Fan' },
  { slug: 'toaster', no: 2, title: 'Toaster' },
  { slug: 'pressure-cooker', no: 3, title: 'Pressure Cooker' },
  { slug: 'door-knob', no: 4, title: 'Door Knob' },
  { slug: 'door-lock', no: 5, title: 'Door Lock' },
  { slug: 'espresso-machine', no: 6, title: 'Espresso Machine' },
  { slug: 'mixer-grinder', no: 7, title: 'Mixer Grinder' },
  { slug: 'dishwasher', no: 8, title: 'Dishwasher' },
  { slug: 'washing-machine-top-load', no: 9, title: 'Washing Machine · Top Load' },
  { slug: 'washing-machine-front-load', no: 10, title: 'Washing Machine · Front Load' },
  { slug: 'window-ac', no: 11, title: 'Window AC' },
  { slug: 'hvac', no: 12, title: 'HVAC' },
  { slug: 'electric-chimney', no: 13, title: 'Electric Chimney' },
  { slug: 'microwave', no: 14, title: 'Microwave' },
  { slug: 'air-fryer', no: 15, title: 'Air Fryer' },
  { slug: 'landline-phone', no: 16, title: 'Landline Phone' },
  { slug: 'electric-guitar', no: 17, title: 'Electric Guitar' },
  { slug: 'amplifier', no: 18, title: 'Amplifier' },
  { slug: 'concert-speaker', no: 19, title: 'Concert Speaker' },
  { slug: 'bass-guitar', no: 20, title: 'Bass Guitar' },
  { slug: 'noise-cancelling-earphones', no: 21, title: 'Noise Cancelling Earphones' },
  { slug: 'cctv-camera', no: 22, title: 'CCTV Camera' },
  { slug: 'smoke-detector', no: 23, title: 'Smoke Detector' },
  { slug: 'speed-elevator', no: 24, title: 'Speed Elevator' },
  { slug: 'escalator', no: 25, title: 'Escalator' },
];

export const applianceUrl = slug => `/appliances/${slug}`;

// Where "Next" goes after the last step: the following appliance, or home after the last one.
export function nextAppliance(slug) {
  const i = CATALOG.findIndex(a => a.slug === slug);
  if (i < 0 || i === CATALOG.length - 1) return { href: '/', label: 'All appliances', slug: 'home' };
  const next = CATALOG[i + 1];
  return { href: applianceUrl(next.slug), label: `Next: ${next.title}`, slug: next.slug };
}
