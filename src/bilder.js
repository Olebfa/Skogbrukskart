// Bilder: nedskalering til JPEG, visning i stort format og objectURL-er.
import { el } from './felles.js';

/** Skalerer ned og lagrer som JPEG. Returnerer { full, mini } som Blob. */
export async function forberedBilde(fil) {
  const url = URL.createObjectURL(fil);
  try {
    const img = new Image();
    img.src = url;
    await img.decode();
    const lag = (maks, kvalitet) => {
      const skala = Math.min(1, maks / Math.max(img.naturalWidth, img.naturalHeight));
      const c = document.createElement('canvas');
      c.width = Math.round(img.naturalWidth * skala);
      c.height = Math.round(img.naturalHeight * skala);
      c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
      return new Promise((ok) => c.toBlob(ok, 'image/jpeg', kvalitet));
    };
    return { full: await lag(1600, 0.85), mini: await lag(320, 0.75) };
  } finally {
    URL.revokeObjectURL(url);
  }
}

const bildeUrler = new Map(); // blob → objectURL, ryddes når panelet lukkes
export function urlFor(blob) {
  if (!bildeUrler.has(blob)) bildeUrler.set(blob, URL.createObjectURL(blob));
  return bildeUrler.get(blob);
}
export function ryddUrler() {
  for (const u of bildeUrler.values()) URL.revokeObjectURL(u);
  bildeUrler.clear();
}

export function visBildeStort(blob) {
  const lag = el(
    'div',
    { class: 'bildevisning', onclick: () => lag.remove(), role: 'dialog', 'aria-label': 'Bilde' },
    el('img', { src: urlFor(blob), alt: '' }),
    el('button', { class: 'lukk', 'aria-label': 'Lukk' }, '✕'),
  );
  document.body.append(lag);
}
