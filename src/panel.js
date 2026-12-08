// Paneler som ark nederfra. Kan dras opp/ned i håndtaket, eller ned for å lukkes.
import { $ } from './felles.js';

const apnere = {}; // panel-id -> [fn]
const lukkere = {}; // panel-id -> [fn]
export const vedApning = (id, fn) => (apnere[id] ||= []).push(fn);
export const vedLukking = (id, fn) => (lukkere[id] ||= []).push(fn);

let apent = null;
export const apentPanel = () => apent;

export function visPanel(id, { veksle = true } = {}) {
  if (apent === id && veksle) return lukkPanel();
  const forrige = apent;
  for (const p of document.querySelectorAll('.panel')) p.hidden = p.id !== id;
  apent = id;
  oppdaterKnapper();
  if (forrige && forrige !== id) (lukkere[forrige] || []).forEach((fn) => fn());
  (apnere[id] || []).forEach((fn) => fn());
}

export function lukkPanel() {
  if (!apent) return;
  const id = apent;
  $('#' + id).hidden = true;
  apent = null;
  oppdaterKnapper();
  (lukkere[id] || []).forEach((fn) => fn());
}

function oppdaterKnapper() {
  document.querySelectorAll('[data-panel]').forEach((b) => b.classList.toggle('aktiv', b.dataset.panel === apent));
  // Verktøyknappen er aktiv når et av verktøyene i menyen er åpent
  const iMeny = !!document.querySelector(`#verktoymeny [data-panel="${apent}"]`);
  verktoyKnapp?.classList.toggle('aktiv', iMeny);
}

// ---------- Verktøymenyen ----------
const verktoyKnapp = $('#knapp-verktoy');
const verktoyMeny = $('#verktoymeny');
export function lukkVerktoymeny() {
  if (!verktoyMeny || verktoyMeny.hidden) return;
  verktoyMeny.hidden = true;
  verktoyKnapp.setAttribute('aria-expanded', 'false');
  verktoyKnapp.classList.remove('meny-apen');
}
verktoyKnapp?.addEventListener('click', (e) => {
  e.stopPropagation();
  const apne = verktoyMeny.hidden;
  verktoyMeny.hidden = !apne;
  verktoyKnapp.setAttribute('aria-expanded', String(apne));
  verktoyKnapp.classList.toggle('meny-apen', apne);
});
// Lukk menyen ved trykk utenfor
document.addEventListener('pointerdown', (e) => {
  if (!e.target.closest('#verktoymeny, #knapp-verktoy')) lukkVerktoymeny();
});

document.querySelectorAll('[data-panel]').forEach((b) =>
  b.addEventListener('click', () => {
    lukkVerktoymeny();
    visPanel(b.dataset.panel);
  }),
);
document.querySelectorAll('.panel .lukk').forEach((b) => b.addEventListener('click', lukkPanel));

// ---------- Dra i håndtaket ----------
const mobil = () => !matchMedia('(min-width: 700px)').matches;
const HOYDER = [0.28, 0.5, 0.92]; // andel av skjermhøyden: lav, middels, høy

for (const panel of document.querySelectorAll('.panel')) {
  const handtak = panel.querySelector('.panel-topp');
  let start = null;
  handtak.addEventListener('pointerdown', (e) => {
    if (!mobil() || panel.classList.contains('kompakt') || e.target.closest('button, input, a')) return;
    start = { y: e.clientY, h: panel.getBoundingClientRect().height };
    handtak.setPointerCapture(e.pointerId);
    panel.classList.add('dras');
  });
  handtak.addEventListener('pointermove', (e) => {
    if (!start) return;
    const h = Math.max(80, Math.min(window.innerHeight * 0.94, start.h - (e.clientY - start.y)));
    panel.style.height = `${h}px`;
  });
  const slipp = (e) => {
    if (!start) return;
    const flyttet = Math.abs(e.clientY - start.y);
    const h = panel.getBoundingClientRect().height / window.innerHeight;
    start = null;
    panel.classList.remove('dras');
    if (flyttet < 6) {
      // Trykk på håndtaket går til neste høyde (lav → middels → høy → lav)
      const neste = HOYDER.find((x) => x > h + 0.03) ?? HOYDER[0];
      panel.style.height = `${neste * 100}%`;
      return;
    }
    if (h < 0.18) {
      panel.style.height = '';
      lukkPanel();
      return;
    }
    const naermest = HOYDER.reduce((a, b) => (Math.abs(b - h) < Math.abs(a - h) ? b : a));
    panel.style.height = `${naermest * 100}%`;
  };
  handtak.addEventListener('pointerup', slipp);
  handtak.addEventListener('pointercancel', slipp);
}
