// Høydeprofil langs en linje: høyder fra Kartverket, vist som arealdiagram.
import VectorLayer from 'ol/layer/Vector.js';
import VectorSource from 'ol/source/Vector.js';
import Feature from 'ol/Feature.js';
import Point from 'ol/geom/Point.js';
import { getLength } from 'ol/sphere.js';
import { transform } from 'ol/proj.js';
import { Style, Fill, Stroke, Circle as CircleStyle } from 'ol/style.js';

import { HOYDE_API } from './kilder.js';
import { $, el, formaterLengde, fyll } from './felles.js';
import { map } from './kart.js';
import { visPanel, vedLukking } from './panel.js';

const SVGNS = 'http://www.w3.org/2000/svg';
const svg = (tag, attrs = {}) => {
  const e = document.createElementNS(SVGNS, tag);
  for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v);
  return e;
};
const tall = (v, des = 0) => v.toLocaleString('nb', { maximumFractionDigits: des, minimumFractionDigits: des });

// Markør i kartet som følger fingeren i diagrammet
const markorKilde = new VectorSource();
map.addLayer(
  new VectorLayer({
    source: markorKilde,
    zIndex: 310,
    style: new Style({
      image: new CircleStyle({ radius: 7, fill: new Fill({ color: '#ff9500' }), stroke: new Stroke({ color: '#fff', width: 2.5 }) }),
    }),
  }),
);
const markor = new Feature(new Point([0, 0]));
vedLukking('profilpanel', () => markorKilde.clear());

let teller = 0;

/**
 * Lager prøvepunkter langs linjen. Avstand fra start i meter (geodetisk).
 * For flerdelte linjer (spor med pauser) følges hver del, og hoppene mellom
 * delene telles ikke med.
 */
export function provepunkter(geom) {
  const deler = geom.getType() === 'MultiLineString' ? geom.getLineStrings() : [geom];
  const lengde = getLength(geom);
  const nTotalt = Math.max(20, Math.min(150, Math.round(lengde / 10) + 1));
  const ut = [];
  let forskyvning = 0;
  for (const del of deler) {
    const l = getLength(del);
    if (!l) continue;
    const n = Math.max(2, Math.round((nTotalt * l) / lengde));
    for (let i = 0; i < n; i++) {
      const f = i / (n - 1);
      const koord = del.getCoordinateAt(f);
      ut.push({ avstand: forskyvning + f * l, koord, lonlat: transform(koord, 'EPSG:3857', 'EPSG:4326') });
    }
    forskyvning += l;
  }
  return ut;
}

async function hentHoyder(punkter, vedFremdrift) {
  const hoyder = new Array(punkter.length).fill(null);
  const BUNKE = 50;
  for (let i = 0; i < punkter.length; i += BUNKE) {
    const del = punkter.slice(i, i + BUNKE);
    const liste = JSON.stringify(del.map((p) => [+p.lonlat[0].toFixed(6), +p.lonlat[1].toFixed(6)]));
    try {
      const svar = await fetch(`${HOYDE_API}?koordsys=4258&geojson=false&punkter=${encodeURIComponent(liste)}`);
      if (!svar.ok) throw new Error(`HTTP ${svar.status}`);
      const data = await svar.json();
      (data.punkter || []).forEach((p, j) => (hoyder[i + j] = typeof p.z === 'number' ? p.z : null));
    } catch {
      // Reserve: ett og ett punkt
      for (let j = 0; j < del.length; j++) {
        try {
          const [lon, lat] = del[j].lonlat;
          const svar = await fetch(`${HOYDE_API}?koordsys=4258&geojson=false&nord=${lat}&ost=${lon}`);
          const z = (await svar.json())?.punkter?.[0]?.z;
          hoyder[i + j] = typeof z === 'number' ? z : null;
        } catch {
          /* hopp over */
        }
      }
    }
    vedFremdrift?.(Math.min(1, (i + BUNKE) / punkter.length));
  }
  return hoyder;
}

/** Nøkkeltall. Stigning/fall glattes litt for å ikke telle støy. */
export function statistikk(data) {
  const z = data.map((d) => d.z);
  let opp = 0;
  let ned = 0;
  let forrige = z[0];
  for (const v of z.slice(1)) {
    const d = v - forrige;
    if (Math.abs(d) >= 1) {
      if (d > 0) opp += d;
      else ned -= d;
      forrige = v;
    }
  }
  return { min: Math.min(...z), maks: Math.max(...z), opp, ned, start: z[0], slutt: z.at(-1) };
}

export async function visProfil(feature, { tilbake = 'malepanel', tilbakeTekst = 'Til målingene' } = {}) {
  const id = ++teller;
  const geom = feature.getGeometry();
  const navn = feature.get('navn') || 'Linje';
  const innhold = $('#profilpanel-innhold');
  const fremdrift = el('div', { class: 'liten dempet' }, 'Henter høyder …');
  const topp = () => el('div', { class: 'rad' }, el('h3', { class: 'profilnavn' }, navn), el('button', { class: 'lenkeknapp', onclick: () => visPanel(tilbake, { veksle: false }) }, tilbakeTekst));
  fyll(innhold, topp(), fremdrift);
  visPanel('profilpanel', { veksle: false });

  const punkter = provepunkter(geom);
  const hoyder = await hentHoyder(punkter, (andel) => {
    if (id === teller) fremdrift.textContent = `Henter høyder … ${Math.round(andel * 100)} %`;
  });
  if (id !== teller) return;
  const data = punkter.map((p, i) => ({ ...p, z: hoyder[i] })).filter((d) => d.z != null);
  if (data.length < 2) {
    fremdrift.textContent = 'Fant ikke høydedata for linjen. Høydedata finnes bare for Norge.';
    return;
  }
  const s = statistikk(data);
  const lengde = getLength(geom);

  const flis = (etikett, verdi) => el('div', { class: 'flis' }, el('div', { class: 'liten dempet' }, etikett), el('div', { class: 'flistall' }, verdi));
  const avlesning = el('div', { class: 'avlesning liten', 'aria-live': 'polite' }, 'Dra over diagrammet for å lese av');

  fyll(innhold, 
    topp(),
    el(
      'div',
      { class: 'fliser' },
      flis('Lengde', formaterLengde(lengde)),
      flis('Stigning', `${tall(s.opp)} m`),
      flis('Fall', `${tall(s.ned)} m`),
      flis('Lavest', `${tall(s.min)} moh.`),
      flis('Høyest', `${tall(s.maks)} moh.`),
    ),
    avlesning,
    diagram(data, lengde, avlesning),
    el(
      'details',
      { class: 'tabellvisning' },
      el('summary', {}, 'Vis som tabell'),
      el(
        'table',
        { class: 'egenskaper' },
        el('thead', {}, el('tr', {}, el('th', {}, 'Avstand'), el('th', {}, 'Høyde'))),
        el(
          'tbody',
          {},
          tynn(data, 30).map((d) => el('tr', {}, el('td', {}, formaterLengde(d.avstand)), el('td', {}, `${tall(d.z)} moh.`))),
        ),
      ),
    ),
    el('p', { class: 'liten dempet' }, `Høyder fra Kartverket (${data.length} punkter langs linjen).`),
  );
}

/** Jevnt utvalg av maks n rader, alltid med første og siste */
function tynn(data, n) {
  if (data.length <= n) return data;
  return Array.from({ length: n }, (_, i) => data[Math.round((i * (data.length - 1)) / (n - 1))]);
}

/** Pene akseverdier */
function akseSteg(spenn, maksAntall) {
  const grov = spenn / maksAntall;
  const mag = 10 ** Math.floor(Math.log10(grov));
  return [1, 2, 2.5, 5, 10].map((m) => m * mag).find((s) => s >= grov);
}

function diagram(data, lengde, avlesning) {
  const B = 340;
  const H = 190;
  const marg = { v: 44, h: 10, o: 24, u: 26 };
  const bredde = B - marg.v - marg.h;
  const hoyde = H - marg.o - marg.u;

  const s = statistikk(data);
  const spenn = Math.max(10, s.maks - s.min);
  const ySteg = akseSteg(spenn, 4);
  const yMin = Math.floor((s.min - spenn * 0.05) / ySteg) * ySteg;
  const yMaks = Math.ceil((s.maks + spenn * 0.05) / ySteg) * ySteg;
  const x = (a) => marg.v + (a / lengde) * bredde;
  const y = (z) => marg.o + (1 - (z - yMin) / (yMaks - yMin)) * hoyde;

  const rot = svg('svg', { viewBox: `0 0 ${B} ${H}`, class: 'profil', role: 'img', 'aria-label': `Høydeprofil, ${tall(s.min)} til ${tall(s.maks)} moh.` });

  // Rutenett og y-akse
  for (let v = yMin; v <= yMaks + 1e-9; v += ySteg) {
    rot.append(svg('line', { x1: marg.v, x2: B - marg.h, y1: y(v), y2: y(v), class: 'rutenett' }));
    const t = svg('text', { x: marg.v - 6, y: y(v) + 4, 'text-anchor': 'end', class: 'akse' });
    t.textContent = tall(v);
    rot.append(t);
  }
  // x-akse
  const xSteg = akseSteg(lengde, 4);
  for (let a = 0; a <= lengde + 1e-9; a += xSteg) {
    const t = svg('text', { x: x(a), y: H - 8, 'text-anchor': a === 0 ? 'start' : 'middle', class: 'akse' });
    t.textContent = lengde >= 2000 ? `${tall(a / 1000, xSteg < 1000 ? 1 : 0)} km` : `${tall(a)} m`;
    rot.append(t);
  }
  const yAkseTittel = svg('text', { x: marg.v - 6, y: 10, 'text-anchor': 'end', class: 'akse' });
  yAkseTittel.textContent = 'moh.';
  rot.append(yAkseTittel);

  const linje = data.map((d, i) => `${i ? 'L' : 'M'}${x(d.avstand).toFixed(1)},${y(d.z).toFixed(1)}`).join('');
  rot.append(svg('path', { d: `${linje}L${x(data.at(-1).avstand).toFixed(1)},${y(yMin)}L${x(0)},${y(yMin)}Z`, class: 'profilflate' }));
  rot.append(svg('path', { d: linje, class: 'profillinje' }));

  // Trådkors
  const kors = svg('g', { class: 'traadkors', visibility: 'hidden' });
  const vlinje = svg('line', { y1: marg.o, y2: marg.o + hoyde, class: 'korslinje' });
  const prikk = svg('circle', { r: 5, class: 'korsprikk' });
  kors.append(vlinje, prikk);
  rot.append(kors);

  // Treffflate over hele plottet
  const flate = svg('rect', { x: marg.v, y: 0, width: bredde, height: H, fill: 'transparent', class: 'treff' });
  rot.append(flate);

  const standard = avlesning.textContent;
  const vis = (e) => {
    const r = rot.getBoundingClientRect();
    const px = ((e.clientX - r.left) / r.width) * B;
    const a = Math.max(0, Math.min(lengde, ((px - marg.v) / bredde) * lengde));
    let d = data[0];
    for (const p of data) if (Math.abs(p.avstand - a) < Math.abs(d.avstand - a)) d = p;
    vlinje.setAttribute('x1', x(d.avstand));
    vlinje.setAttribute('x2', x(d.avstand));
    prikk.setAttribute('cx', x(d.avstand));
    prikk.setAttribute('cy', y(d.z));
    kors.setAttribute('visibility', 'visible');
    fyll(avlesning, el('strong', {}, `${tall(d.z)} moh.`), ` · ${formaterLengde(d.avstand)} fra start`);
    markor.getGeometry().setCoordinates(d.koord);
    if (!markorKilde.hasFeature(markor)) markorKilde.addFeature(markor);
  };
  flate.addEventListener('pointerdown', (e) => {
    flate.setPointerCapture(e.pointerId);
    vis(e);
  });
  flate.addEventListener('pointermove', vis);
  flate.addEventListener('pointerleave', (e) => {
    if (e.pointerType !== 'mouse') return;
    kors.setAttribute('visibility', 'hidden');
    avlesning.textContent = standard;
    markorKilde.clear();
  });
  return rot;
}
