// Høydeprofil langs en linje: høyder fra Kartverket, vist som arealdiagram.
import VectorLayer from 'ol/layer/Vector.js';
import VectorSource from 'ol/source/Vector.js';
import Feature from 'ol/Feature.js';
import Point from 'ol/geom/Point.js';
import LineString from 'ol/geom/LineString.js';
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
  // Ca. ett punkt per 10 m (høyst 400), så stigningen kan måles over korte strekk
  const nTotalt = Math.max(20, Math.min(400, Math.round(lengde / 10) + 1));
  const ut = [];
  let forskyvning = 0;
  for (const [nr, del] of deler.entries()) {
    const l = getLength(del);
    if (!l) continue;
    const n = Math.max(2, Math.round((nTotalt * l) / lengde));
    for (let i = 0; i < n; i++) {
      const f = i / (n - 1);
      const koord = del.getCoordinateAt(f);
      ut.push({ avstand: forskyvning + f * l, koord, lonlat: transform(koord, 'EPSG:3857', 'EPSG:4326'), del: nr });
    }
    forskyvning += l;
  }
  return ut;
}

// ---------- Stigning ----------
// Strekningene deles i tre klasser etter stigning (opp eller ned): slakt, bratt og
// svært bratt. Grensene (standard 12 % og 18 %) og målelengden kan justeres og huskes
// på enheten. Fargene er sjekket for fargeblindhet; i kartet brukes de lyse fargene,
// siden bakgrunnskartet alltid er lyst.
export const STANDARD_STIGNING = Object.freeze({ grenser: [12, 18], maalelengde: 20 });
export const MAALELENGDER = [10, 20, 30, 50];
const STIGNINGSNOKKEL = 'skogbrukskart:stigning';
const FARGER = ['#2e9d4f', '#f2a516', '#d7301f'];

/** Gyldige innstillinger, eller null: to stigende grenser mellom 1 og 100 %, og en kjent målelengde */
export function gyldigStigning(v) {
  const g = (v?.grenser || []).map(Number);
  const m = Number(v?.maalelengde);
  if (g.length !== 2 || !g.every((x) => Number.isFinite(x) && x >= 1 && x <= 100) || g[0] >= g[1]) return null;
  if (!MAALELENGDER.includes(m)) return null;
  return { grenser: g, maalelengde: m };
}

let stigningsvalg = (() => {
  try {
    return gyldigStigning(JSON.parse(localStorage.getItem(STIGNINGSNOKKEL))) || { ...STANDARD_STIGNING };
  } catch {
    return { ...STANDARD_STIGNING };
  }
})();

export const stigningsinnstillinger = () => ({ grenser: [...stigningsvalg.grenser], maalelengde: stigningsvalg.maalelengde });

/** Lagrer nye innstillinger; returnerer false hvis de er ugyldige */
export function settStigningsinnstillinger(v) {
  const g = gyldigStigning(v);
  if (!g) return false;
  stigningsvalg = g;
  try {
    localStorage.setItem(STIGNINGSNOKKEL, JSON.stringify(g));
  } catch {
    /* privat modus o.l. */
  }
  return true;
}

const pst = (x) => String(x).replace('.', ',');
/** Klassene med navn etter gjeldende grenser */
export function stigningsklasser(grenser = stigningsvalg.grenser) {
  const [a, b] = grenser.map(pst);
  return [
    { navn: `Under ${a} %`, kort: 'slakt', farge: FARGER[0] },
    { navn: `${a}–${b} %`, kort: 'bratt', farge: FARGER[1] },
    { navn: `Over ${b} %`, kort: 'svært bratt', farge: FARGER[2] },
  ];
}
export function klasseForStigning(prosent, grenser) {
  const [a, b] = Array.isArray(grenser) ? grenser : stigningsvalg.grenser;
  return Math.abs(prosent) < a ? 0 : Math.abs(prosent) < b ? 1 : 2;
}

/**
 * Stigning i % for hvert strekk mellom to punkter (fortegn: + opp, − ned), målt over
 * minst maalelengde meter rundt strekket. Strekk mellom delene i et spor (pauser) får null.
 */
export function stigninger(data, maalelengde = stigningsvalg.maalelengde) {
  const ut = [];
  for (let i = 0; i < data.length - 1; i++) {
    if (data[i].del !== data[i + 1].del) {
      ut.push(null);
      continue;
    }
    let a = i;
    let b = i + 1;
    // Utvid vinduet til begge sider (innenfor samme del) til det er langt nok
    while (data[b].avstand - data[a].avstand < maalelengde) {
      const kanBak = a > 0 && data[a - 1].del === data[i].del;
      const kanFrem = b < data.length - 1 && data[b + 1].del === data[i].del;
      if (!kanBak && !kanFrem) break;
      if (kanBak && (!kanFrem || data[i].avstand - data[a - 1].avstand <= data[b + 1].avstand - data[i + 1].avstand)) a--;
      else b++;
    }
    const d = data[b].avstand - data[a].avstand;
    ut.push(d > 0 ? ((data[b].z - data[a].z) / d) * 100 : null);
  }
  return ut;
}

/** Stigning i et punkt: snittet av strekkene på hver side */
export function stigningIPunkt(stig, i) {
  const v = [stig[i - 1], stig[i]].filter((x) => x != null);
  return v.length ? v.reduce((a, b) => a + b, 0) / v.length : null;
}

/** Lengde i hver klasse (m) og bratteste stigning */
export function klassefordeling(data, stig) {
  const lengder = [0, 0, 0];
  let brattest = 0;
  stig.forEach((p, i) => {
    if (p == null) return;
    lengder[klasseForStigning(p)] += data[i + 1].avstand - data[i].avstand;
    if (Math.abs(p) > Math.abs(brattest)) brattest = p;
  });
  return { lengder, brattest };
}

/** Sammenhengende løp med samme klasse: [{ klasse, fra, til }] (indekser i data) */
function lop(stig) {
  const ut = [];
  stig.forEach((p, i) => {
    if (p == null) return;
    const k = klasseForStigning(p);
    const siste = ut.at(-1);
    if (siste && siste.klasse === k && siste.til === i) siste.til = i + 1;
    else ut.push({ klasse: k, fra: i, til: i + 1 });
  });
  return ut;
}

// Linjen i kartet farges etter stigning mens høydeprofilen er åpen
const stigningKilde = new VectorSource();
map.addLayer(
  new VectorLayer({
    source: stigningKilde,
    zIndex: 305,
    style: (f) => [
      new Style({ stroke: new Stroke({ color: '#fff', width: 8, lineCap: 'butt' }) }),
      new Style({ stroke: new Stroke({ color: FARGER[f.get('klasse')], width: 5, lineCap: 'butt' }) }),
    ],
  }),
);
vedLukking('profilpanel', () => stigningKilde.clear());

function tegnIKartet(data, stig) {
  stigningKilde.clear();
  stigningKilde.addFeatures(
    lop(stig).map((l) => {
      const f = new Feature(new LineString(data.slice(l.fra, l.til + 1).map((d) => d.koord)));
      f.set('klasse', l.klasse);
      return f;
    }),
  );
}

const prosent = (v, des = 0) => `${tall(Math.abs(v), des)} %`;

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
  const resultat = el('div', { class: 'profilresultat' });
  const tillegg = el('div', {});

  // Tegner alt som avhenger av stigningsinnstillingene. Kalles på nytt når de endres.
  const tegn = () => {
    const { maalelengde } = stigningsinnstillinger();
    const stig = stigninger(data);
    const fordeling = klassefordeling(data, stig);
    const malt = fordeling.lengder.reduce((x, y) => x + y, 0) || 1;
    tegnIKartet(data, stig);
    const avlesning = el('div', { class: 'avlesning liten', 'aria-live': 'polite' }, 'Dra over diagrammet for å lese av');
    const tabellApen = tillegg.querySelector('details.tabellvisning')?.open ?? false;
    fyll(
      resultat,
      el(
        'div',
        { class: 'fliser' },
        flis('Lengde', formaterLengde(lengde)),
        flis('Stigning', `${tall(s.opp)} m`),
        flis('Fall', `${tall(s.ned)} m`),
        flis('Lavest', `${tall(s.min)} moh.`),
        flis('Høyest', `${tall(s.maks)} moh.`),
        flis('Brattest', prosent(fordeling.brattest)),
      ),
      avlesning,
      diagram(data, lengde, avlesning, stig),
      el(
        'ul',
        { class: 'stigningsforklaring', 'aria-label': 'Stigning langs linjen' },
        stigningsklasser().map((k, i) =>
          el(
            'li',
            {},
            el('span', { class: `stigningsmerke kl${i}` }),
            el('span', { class: 'stigningsnavn' }, k.navn),
            el('span', { class: 'stigningslengde' }, `${formaterLengde(fordeling.lengder[i])} · ${tall((fordeling.lengder[i] / malt) * 100)} %`),
          ),
        ),
      ),
    );
    fyll(
      tillegg,
      el(
        'details',
        { class: 'tabellvisning', open: tabellApen || undefined },
        el('summary', {}, 'Vis som tabell'),
        el(
          'table',
          { class: 'egenskaper' },
          el('thead', {}, el('tr', {}, el('th', {}, 'Avstand'), el('th', {}, 'Høyde'), el('th', {}, 'Stigning'))),
          el(
            'tbody',
            {},
            tynn(data.map((d, i) => ({ ...d, stigning: stigningIPunkt(stig, i) })), 30).map((d) =>
              el(
                'tr',
                {},
                el('td', {}, formaterLengde(d.avstand)),
                el('td', {}, `${tall(d.z)} moh.`),
                el('td', {}, d.stigning == null ? '–' : `${d.stigning < 0 ? '−' : ''}${prosent(d.stigning)}`),
              ),
            ),
          ),
        ),
      ),
      el(
        'p',
        { class: 'liten dempet' },
        `Høyder fra Kartverket (${data.length} punkter langs linjen). Stigningen måles over ca. ${maalelengde} m og gjelder både opp- og nedover. Linjen i kartet er farget på samme måte.`,
      ),
    );
  };

  fyll(innhold, topp(), resultat, stigningsvalgSkjema(tegn), tillegg);
  tegn();
}

/** Skjema for grensene og målelengden. Endringer lagres og tegnes med en gang. */
function stigningsvalgSkjema(vedEndring) {
  const v = stigningsinnstillinger();
  const tallfelt = (verdi, etikett) =>
    el('input', { type: 'number', inputmode: 'decimal', min: '1', max: '100', step: '0.5', value: String(verdi), 'aria-label': etikett });
  const nedre = tallfelt(v.grenser[0], 'Nedre grense i prosent');
  const ovre = tallfelt(v.grenser[1], 'Øvre grense i prosent');
  const lengdevalg = el(
    'select',
    { 'aria-label': 'Målelengde' },
    MAALELENGDER.map((m) => el('option', { value: String(m), selected: m === v.maalelengde || undefined }, `${m} m`)),
  );
  const melding = el('div', { class: 'liten feiltekst', role: 'alert' });
  const tilbakestill = el('button', { type: 'button', class: 'lenkeknapp' }, 'Tilbake til 12 % og 18 %, 20 m');

  const visTilbakestill = () => {
    const n = stigningsinnstillinger();
    const standard = n.grenser[0] === STANDARD_STIGNING.grenser[0] && n.grenser[1] === STANDARD_STIGNING.grenser[1] && n.maalelengde === STANDARD_STIGNING.maalelengde;
    tilbakestill.hidden = standard;
  };
  const bruk = () => {
    const tall2 = (f) => Number(String(f.value).replace(',', '.'));
    const forslag = { grenser: [tall2(nedre), tall2(ovre)], maalelengde: Number(lengdevalg.value) };
    if (nedre.value === '' || ovre.value === '') {
      melding.textContent = 'Fyll inn begge grensene.';
      return;
    }
    if (!settStigningsinnstillinger(forslag)) {
      melding.textContent =
        forslag.grenser[0] >= forslag.grenser[1] ? 'Den nedre grensen må være lavere enn den øvre.' : 'Grensene må være mellom 1 og 100 %.';
      return;
    }
    melding.textContent = '';
    visTilbakestill();
    vedEndring();
  };
  for (const f of [nedre, ovre]) f.addEventListener('input', bruk);
  lengdevalg.addEventListener('change', bruk);
  tilbakestill.addEventListener('click', () => {
    nedre.value = String(STANDARD_STIGNING.grenser[0]);
    ovre.value = String(STANDARD_STIGNING.grenser[1]);
    lengdevalg.value = String(STANDARD_STIGNING.maalelengde);
    bruk();
  });
  visTilbakestill();

  return el(
    'details',
    { class: 'stigningsvalg' },
    el('summary', {}, 'Juster grensene'),
    el(
      'div',
      { class: 'stigningsvalg-innhold' },
      el('label', {}, el('span', {}, 'Nedre grense'), el('span', { class: 'medenhet' }, nedre, ' %')),
      el('label', {}, el('span', {}, 'Øvre grense'), el('span', { class: 'medenhet' }, ovre, ' %')),
      el('label', {}, el('span', {}, 'Mål stigningen over'), lengdevalg),
      melding,
      el('p', { class: 'liten dempet' }, 'Grensene huskes på denne enheten og gjelder alle høydeprofiler. Kort målelengde viser korte kneiker, lang målelengde jevner ut ujevnheter i høydedataene.'),
      tilbakestill,
    ),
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

function diagram(data, lengde, avlesning, stig) {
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

  // Flate og linje farget etter stigning: ett løp per sammenhengende strekk i samme klasse
  const pkt = (d) => `${x(d.avstand).toFixed(1)},${y(d.z).toFixed(1)}`;
  for (const l of lop(stig)) {
    const del = data.slice(l.fra, l.til + 1);
    const linje = del.map((d, i) => `${i ? 'L' : 'M'}${pkt(d)}`).join('');
    const bunn = y(yMin).toFixed(1);
    rot.append(svg('path', { d: `${linje}L${x(del.at(-1).avstand).toFixed(1)},${bunn}L${x(del[0].avstand).toFixed(1)},${bunn}Z`, class: `profilflate kl${l.klasse}` }));
  }
  for (const l of lop(stig)) {
    const del = data.slice(l.fra, l.til + 1);
    rot.append(svg('path', { d: del.map((d, i) => `${i ? 'L' : 'M'}${pkt(d)}`).join(''), class: `profillinje kl${l.klasse}` }));
  }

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
    let i = 0;
    data.forEach((p, j) => {
      if (Math.abs(p.avstand - a) < Math.abs(data[i].avstand - a)) i = j;
    });
    const d = data[i];
    const st = stigningIPunkt(stig, i);
    vlinje.setAttribute('x1', x(d.avstand));
    vlinje.setAttribute('x2', x(d.avstand));
    prikk.setAttribute('cx', x(d.avstand));
    prikk.setAttribute('cy', y(d.z));
    kors.setAttribute('visibility', 'visible');
    fyll(
      avlesning,
      el('strong', {}, `${tall(d.z)} moh.`),
      ` · ${formaterLengde(d.avstand)} fra start`,
      st != null && [' · ', el('span', { class: `stigningsmerke kl${klasseForStigning(st)}` }), ` ${prosent(st)} ${Math.abs(st) < 0.5 ? 'flatt' : st > 0 ? 'opp' : 'ned'}`],
    );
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
