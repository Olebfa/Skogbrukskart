// Avstand til nærmeste eiendomsgrense, fra min posisjon (følger GPS-en) eller
// fra et punkt i kartet. Grensene er teigene i matrikkelen (Kartverket).
// Viser en strek og pil til grensepunktet, og en pil i kanten av skjermen når
// grensepunktet er utenfor bildet.
import VectorLayer from 'ol/layer/Vector.js';
import VectorSource from 'ol/source/Vector.js';
import Feature from 'ol/Feature.js';
import Point from 'ol/geom/Point.js';
import LineString from 'ol/geom/LineString.js';
import Polygon from 'ol/geom/Polygon.js';
import { fromLonLat, toLonLat, transform } from 'ol/proj.js';
import { Style, Stroke, Fill, Circle as CircleStyle, RegularShape, Text, Icon } from 'ol/style.js';

import { EIENDOM_PUNKT_API } from './kilder.js';
import { $, el, fyll, melding, utmSoneFor, formaterLengde, forklarFeil } from './felles.js';
import { map, view } from './kart.js';
import { lukkVerktoymeny, lukkPanel, apentPanel } from './panel.js';
import { sistePosisjon, startPosisjon, vedPosisjon } from './posisjon.js';
import { leggTilPunkthandling } from './info.js';
import * as kompass from './kompass.js';
import { leggTilKlikkbart } from './klikkbare.js';

const RADIUS = 250; // m rundt punktet det hentes teiger for
const NY_HENTING = 100; // hent på nytt når man har flyttet seg så langt (m)
const FARGE = '#f59e0b';

// ---------- Geometri (i UTM, meter) ----------
function ringer(geom) {
  if (geom.type === 'Polygon') return geom.coordinates;
  if (geom.type === 'MultiPolygon') return geom.coordinates.flat();
  return [];
}
function polygoner(geom) {
  if (geom.type === 'Polygon') return [geom.coordinates];
  if (geom.type === 'MultiPolygon') return geom.coordinates;
  return [];
}

/** Nærmeste punkt på linjestykket a–b fra p */
function naermestePaaStykke(p, a, b) {
  const dx = b[0] - a[0];
  const dy = b[1] - a[1];
  const l2 = dx * dx + dy * dy;
  const t = l2 ? Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / l2)) : 0;
  return [a[0] + t * dx, a[1] + t * dy];
}
const avstand = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);

function naermestePaaTeig(p, teig) {
  let best = { d: Infinity, punkt: null };
  for (const r of teig.ringer)
    for (let i = 1; i < r.length; i++) {
      const q = naermestePaaStykke(p, r[i - 1], r[i]);
      const d = avstand(p, q);
      if (d < best.d) best = { d, punkt: q };
    }
  return best;
}

function iRing(p, r) {
  let inne = false;
  for (let i = 0, j = r.length - 1; i < r.length; j = i++) {
    if (r[i][1] > p[1] !== r[j][1] > p[1] && p[0] < ((r[j][0] - r[i][0]) * (p[1] - r[i][1])) / (r[j][1] - r[i][1]) + r[i][0]) inne = !inne;
  }
  return inne;
}
const iTeig = (p, teig) => teig.polygoner.some(([ytre, ...hull]) => iRing(p, ytre) && !hull.some((h) => iRing(p, h)));

/** Kompassretning (0–360°, fra sann nord) fra a til b i lengde/bredde */
function retning([lon1, lat1], [lon2, lat2]) {
  const r = Math.PI / 180;
  const y = Math.sin((lon2 - lon1) * r) * Math.cos(lat2 * r);
  const x = Math.cos(lat1 * r) * Math.sin(lat2 * r) - Math.sin(lat1 * r) * Math.cos(lat2 * r) * Math.cos((lon2 - lon1) * r);
  return ((Math.atan2(y, x) / r) + 360) % 360;
}
const STREK = ['N', 'NØ', 'Ø', 'SØ', 'S', 'SV', 'V', 'NV'];
const strek = (grader) => STREK[Math.round(grader / 45) % 8];

// ---------- Henting ----------
async function hentTeiger(lon, lat, sone, radius = RADIUS) {
  const url = `${EIENDOM_PUNKT_API}/omrader?nord=${lat}&ost=${lon}&koordsys=4258&utkoordsys=258${sone}&radius=${radius}&maksTreff=200`;
  const svar = await fetch(url);
  if (!svar.ok) throw new Error(`Eiendomstjenesten svarte ${svar.status}`);
  const data = await svar.json();
  return (data.features || []).map((f) => ({
    // «Mnr vann mangler» o.l. betyr areal uten matrikkelnummer (vann, vei …)
    navn: f.properties.matrikkelnummertekst.replace(/^Mnr (.+) mangler$/i, '$1 (uten matrikkelnr.)'),
    knr: f.properties.kommunenummer,
    klasse: f.properties['nøyaktighetsklasseteig'],
    ringer: ringer(f.geometry),
    polygoner: polygoner(f.geometry),
  }));
}

// ---------- Tilstand ----------
let aktiv = null; // { kilde: 'gps'|'punkt', ref: [lon,lat], sone, teiger, hentetVed, resultat, henter, tilpasset }

async function oppdater(lonlat, noyaktighet = null) {
  if (!aktiv) return;
  aktiv.ref = lonlat;
  aktiv.noyaktighet = noyaktighet;
  const sone = utmSoneFor(lonlat[0]);
  const trengerHenting =
    !aktiv.teiger || aktiv.sone !== sone || avstand(transform(lonlat, 'EPSG:4326', `EPSG:258${sone}`), transform(aktiv.hentetVed, 'EPSG:4326', `EPSG:258${sone}`)) > NY_HENTING;
  if (trengerHenting && !aktiv.henter) {
    aktiv.henter = true;
    const denne = aktiv;
    try {
      let teiger = await hentTeiger(lonlat[0], lonlat[1], sone);
      if (!teiger.length) teiger = await hentTeiger(lonlat[0], lonlat[1], sone, 3000);
      if (denne !== aktiv) return;
      Object.assign(aktiv, { teiger, sone, hentetVed: lonlat });
    } catch (e) {
      if (denne === aktiv) melding(forklarFeil(e));
    } finally {
      denne.henter = false;
    }
    if (denne !== aktiv) return;
  }
  beregn();
}

function beregn() {
  if (!aktiv?.teiger) return tegnMerke();
  const proj = `EPSG:258${aktiv.sone}`;
  const p = transform(aktiv.ref, 'EPSG:4326', proj);
  let best = null;
  for (const t of aktiv.teiger) {
    const n = naermestePaaTeig(p, t);
    if (!best || n.d < best.d) best = { ...n, teig: t };
  }
  if (!best) {
    aktiv.resultat = null;
    tegn();
    return;
  }
  const her = aktiv.teiger.find((t) => iTeig(p, t)) || null;
  // Teigen(e) på den andre siden: de som grenser til grensepunktet, men ikke er der vi står
  const andre = [...new Set(aktiv.teiger.filter((t) => t !== her && t.navn !== her?.navn && naermestePaaTeig(best.punkt, t).d < 0.5).map((t) => t.navn))];
  const malLonLat = transform(best.punkt, proj, 'EPSG:4326');
  aktiv.resultat = {
    d: best.d,
    mal: malLonLat,
    retning: retning(aktiv.ref, malLonLat),
    her,
    andre,
    klasse: (her || best.teig).klasse,
    teigRinger: (her || best.teig).ringer.map((r) => r.map((k) => fromLonLat(transform(k, proj, 'EPSG:4326')))),
  };
  tegn();
  if (!aktiv.tilpasset) {
    aktiv.tilpasset = true;
    visBegge();
  }
}

// ---------- Tegning i kartet ----------
const kilde = new VectorSource();
const lag = new VectorLayer({
  source: kilde,
  zIndex: 240,
  style: (f) => STILER[f.get('type')]?.(f),
});
map.addLayer(lag);

const STILER = {
  teig: () => [
    new Style({ stroke: new Stroke({ color: 'rgba(0,0,0,0.35)', width: 5 }) }),
    new Style({ stroke: new Stroke({ color: FARGE, width: 2.5 }) }),
  ],
  strek: (f) => [
    new Style({ stroke: new Stroke({ color: 'rgba(255,255,255,0.9)', width: 5 }) }),
    new Style({
      stroke: new Stroke({ color: '#1c1c1e', width: 2.5, lineDash: [8, 6] }),
      text: new Text({
        text: f.get('tekst'),
        placement: 'point',
        font: '700 14px system-ui, sans-serif',
        fill: new Fill({ color: '#1c1c1e' }),
        stroke: new Stroke({ color: '#fff', width: 4 }),
        offsetY: -14,
      }),
    }),
  ],
  pil: (f) =>
    new Style({
      image: new RegularShape({
        points: 3,
        radius: 11,
        fill: new Fill({ color: FARGE }),
        stroke: new Stroke({ color: '#1c1c1e', width: 2 }),
        rotation: f.get('vinkel'),
        rotateWithView: true,
      }),
    }),
  start: () => new Style({ image: new CircleStyle({ radius: 6, fill: new Fill({ color: '#1c1c1e' }), stroke: new Stroke({ color: '#fff', width: 2.5 }) }) }),
};

// Synskjegle (hvilken vei telefonen peker) ved posisjonen, under den blå prikken
const KJEGLE_SVG =
  'data:image/svg+xml,' +
  encodeURIComponent(
    '<svg xmlns="http://www.w3.org/2000/svg" width="80" height="80" viewBox="0 0 80 80"><defs><radialGradient id="g" cx="40" cy="80" r="80" gradientUnits="userSpaceOnUse"><stop offset="0" stop-color="#007aff" stop-opacity="0.55"/><stop offset="1" stop-color="#007aff" stop-opacity="0"/></radialGradient></defs><path d="M40 80 4 8A80 80 0 0 1 76 8Z" fill="url(#g)"/></svg>',
  );
const kjegleKilde = new VectorSource();
map.addLayer(new VectorLayer({ source: kjegleKilde, zIndex: 195 }));
const kjegle = new Feature();
kjegle.setStyle((f) => new Style({ image: new Icon({ src: KJEGLE_SVG, anchor: [0.5, 1], rotation: f.get('vinkel') || 0, rotateWithView: true }) }));

const brukerKompass = () => aktiv?.kilde === 'gps' && kompass.kurs != null;

function tegnKjegle() {
  if (!brukerKompass() || !aktiv.ref) return kjegleKilde.clear();
  kjegle.setGeometry(new Point(fromLonLat(aktiv.ref)));
  kjegle.set('vinkel', kompass.kurs * (Math.PI / 180));
  if (!kjegleKilde.hasFeature(kjegle)) kjegleKilde.addFeature(kjegle);
}

/** Retning i ord i forhold til hvor telefonen peker */
function relativRetning(grader) {
  const d = ((grader % 360) + 540) % 360 - 180; // −180 … 180, positiv = til høyre
  const a = Math.abs(d);
  const side = d > 0 ? 'høyre' : 'venstre';
  if (a <= 15) return 'rett fram';
  if (a <= 60) return `litt til ${side}`;
  if (a <= 120) return `til ${side}`;
  if (a <= 165) return `bak til ${side}`;
  return 'bak deg';
}

function tegn() {
  kilde.clear();
  tegnKjegle();
  const r = aktiv?.resultat;
  if (r) {
    const a = fromLonLat(aktiv.ref);
    const b = fromLonLat(r.mal);
    const vinkel = Math.atan2(b[0] - a[0], b[1] - a[1]);
    kilde.addFeatures([
      new Feature({ type: 'teig', geometry: new Polygon(r.teigRinger) }),
      new Feature({ type: 'strek', geometry: new LineString([a, b]), tekst: formaterLengde(r.d) }),
      ...(aktiv.kilde === 'punkt' ? [new Feature({ type: 'start', geometry: new Point(a) })] : []),
      new Feature({ type: 'pil', geometry: new Point(b), vinkel }),
    ]);
  }
  tegnMerke();
  plasserKantpil();
}

/** Zoomer slik at både punktet og grensepunktet synes (over et eventuelt panel) */
function visBegge() {
  const r = aktiv?.resultat;
  if (!r) return;
  const a = fromLonLat(aktiv.ref);
  const b = fromLonLat(r.mal);
  const panel = apentPanel() ? $('#' + apentPanel()) : null;
  const bunn = panel && matchMedia('(max-width: 699px)').matches ? panel.getBoundingClientRect().height : 0;
  view.fit([Math.min(a[0], b[0]), Math.min(a[1], b[1]), Math.max(a[0], b[0]), Math.max(a[1], b[1])], {
    padding: [110, 70, bunn + 70, 70],
    maxZoom: 18,
    duration: 500,
  });
}

// ---------- Merke oppe til venstre ----------
const pilSvg = () => {
  const s = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  s.setAttribute('viewBox', '0 0 24 24');
  s.innerHTML = '<path d="M12 2 5 20l7-4 7 4-7-18Z"/>';
  return s;
};
const merkePil = pilSvg();
const merkeTekst = el('span', { class: 'grense-tekst' });
const merke = el(
  'div',
  { id: 'grensemerke', hidden: true },
  el('button', { class: 'grense-hoved', onclick: () => visBegge(), 'aria-label': 'Vis grensepunktet' }, merkePil, merkeTekst),
  el('button', { class: 'grense-lukk', 'aria-label': 'Slutt å måle til grensen', onclick: () => stopp() }, '✕'),
);
$('#merker').append(merke);

const KLASSE = { Grønt: 'god', Gult: 'middels', Rødt: 'usikker' };

function tegnMerke() {
  merke.hidden = !aktiv;
  if (!aktiv) return;
  const r = aktiv.resultat;
  if (!r) {
    merkePil.style.visibility = 'hidden';
    fyll(merkeTekst, el('strong', {}, aktiv.kilde === 'gps' && !aktiv.ref ? 'Venter på posisjon …' : aktiv.teiger ? 'Fant ingen eiendomsgrenser' : 'Henter grenser …'));
    return;
  }
  merkePil.style.visibility = '';
  merkePil.style.transform = `rotate(${pilvinkel()}rad)`;
  const usikkerGps = aktiv.noyaktighet != null && aktiv.noyaktighet > 10;
  const medKompass = brukerKompass();
  merke.classList.toggle('kompass', medKompass);
  const usikkertKompass = medKompass && kompass.noyaktighet != null && (kompass.noyaktighet < 0 || kompass.noyaktighet > 25);
  fyll(
    merkeTekst,
    el(
      'strong',
      {},
      medKompass
        ? `${formaterLengde(r.d)} til grensen · ${relativRetning(r.retning - kompass.kurs)}`
        : `${formaterLengde(r.d)} til grensen · ${strek(r.retning)} ${Math.round(r.retning)}°`,
    ),
    el(
      'span',
      { class: 'grense-detalj' },
      [
        r.her ? `Du står på ${r.her.navn}` : 'Utenfor registrerte teiger',
        r.andre.length ? `grense mot ${r.andre.join(', ')}` : null,
        r.klasse ? `grensenøyaktighet ${KLASSE[r.klasse] || r.klasse.toLowerCase()}` : null,
        medKompass ? `${strek(r.retning)} ${Math.round(r.retning)}°` : null,
        usikkerGps ? `GPS ± ${Math.round(aktiv.noyaktighet)} m` : null,
        usikkertKompass ? 'kompasset er unøyaktig: beveg telefonen i et åttetall' : null,
      ]
        .filter(Boolean)
        .join(' · '),
    ),
  );
}

/**
 * Vinkel for pila i merket (radianer, med klokka fra opp). Med kompass: i forhold
 * til hvor toppen av telefonen peker. Ellers: retningen på kartet.
 */
function pilvinkel() {
  if (brukerKompass() && aktiv.resultat) return (aktiv.resultat.retning - kompass.kurs) * (Math.PI / 180);
  return skjermvinkel();
}

/** Vinkel på skjermen (radianer, med klokka fra opp) fra punktet til grensepunktet */
function skjermvinkel() {
  const r = aktiv?.resultat;
  if (!r) return 0;
  const a = fromLonLat(aktiv.ref);
  const b = fromLonLat(r.mal);
  return Math.atan2(b[0] - a[0], b[1] - a[1]) + view.getRotation();
}

// ---------- Pil i skjermkanten når grensepunktet er utenfor bildet ----------
const kantpil = el('div', { id: 'grensepil', hidden: true, 'aria-hidden': 'true' }, pilSvg(), el('span', {}));
document.body.append(kantpil);

function plasserKantpil() {
  const r = aktiv?.resultat;
  const px = r && map.getPixelFromCoordinate(fromLonLat(r.mal));
  if (!px) return (kantpil.hidden = true);
  const kart = map.getTargetElement().getBoundingClientRect();
  const panel = apentPanel() ? $('#' + apentPanel()) : null;
  const panelTopp = panel && matchMedia('(max-width: 699px)').matches ? panel.getBoundingClientRect().top : kart.height;
  const topp = parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--topp')) || 0;
  // Øverst ligger målestokk, merker og verktøyknapper: hold pilen under dem
  const boks = { x0: 34, y0: topp + 160, x1: kart.width - 34, y1: Math.min(kart.height, panelTopp) - 34 };
  if (px[0] >= boks.x0 && px[0] <= boks.x1 && px[1] >= boks.y0 && px[1] <= boks.y1) return (kantpil.hidden = true);
  // Fra midten av synlig kart mot grensepunktet, klipt mot kanten
  const m = [(boks.x0 + boks.x1) / 2, (boks.y0 + boks.y1) / 2];
  const dx = px[0] - m[0];
  const dy = px[1] - m[1];
  const t = Math.min(dx ? (dx > 0 ? boks.x1 - m[0] : boks.x0 - m[0]) / dx : Infinity, dy ? (dy > 0 ? boks.y1 - m[1] : boks.y0 - m[1]) / dy : Infinity);
  kantpil.hidden = false;
  kantpil.style.left = `${m[0] + dx * t}px`;
  kantpil.style.top = `${m[1] + dy * t}px`;
  kantpil.querySelector('svg').style.transform = `rotate(${Math.atan2(dx, -dy)}rad)`;
  kantpil.querySelector('span').textContent = formaterLengde(r.d);
}
map.on('postrender', () => {
  if (!aktiv?.resultat) return;
  plasserKantpil();
  merkePil.style.transform = `rotate(${pilvinkel()}rad)`;
});

// Teksten trenger ikke oppdateres for hver bildeoppdatering: høyst fire ganger
// i sekundet, og alltid én gang til når telefonen har stoppet å snu seg.
let tekstTimer = null;
kompass.vedKurs(() => {
  if (aktiv?.kilde !== 'gps') return;
  tegnKjegle();
  if (!aktiv.resultat) return;
  merkePil.style.transform = `rotate(${pilvinkel()}rad)`;
  tekstTimer ??= setTimeout(() => {
    tekstTimer = null;
    tegnMerke();
  }, 250);
});

// ---------- Trykk på teiggrensen eller streken ----------
leggTilKlikkbart({
  kilde,
  filter: (f) => f.get('type') === 'teig' || f.get('type') === 'strek',
  tittel: () => 'Eiendomsgrense',
  innhold: (f, lukk) => {
    const r = aktiv?.resultat;
    if (!r) return [el('p', { class: 'dempet' }, 'Ingen grense vises.')];
    return [
      el('h3', { class: 'objektnavn' }, r.her ? `Teig ${r.her.navn}` : 'Nærmeste teig'),
      el(
        'div',
        { class: 'liten' },
        `${formaterLengde(r.d)} til grensen, retning ${strek(r.retning)} ${Math.round(r.retning)}°`,
        r.andre.length ? ` · grense mot ${r.andre.join(', ')}` : '',
      ),
      r.klasse ? el('div', { class: 'liten dempet' }, `Grensenøyaktighet i matrikkelen: ${KLASSE[r.klasse] || r.klasse.toLowerCase()} (${r.klasse.toLowerCase()})`) : null,
      el('div', { class: 'liten dempet' }, aktiv.kilde === 'gps' ? 'Måles fra din posisjon og følger GPS-en.' : 'Målt fra et punkt i kartet.'),
      el(
        'div',
        { class: 'smaa-knapper' },
        el('button', { class: 'sekundaerknapp liten', onclick: () => (lukk(), visBegge()) }, 'Vis begge punktene'),
        el('button', { class: 'sekundaerknapp liten farlig', onclick: () => (stopp(), lukk()) }, 'Fjern fra kartet'),
      ),
    ];
  },
});

// ---------- Start og stopp ----------
export function maalFraPunkt(koord) {
  kompass.stoppKompass();
  aktiv = { kilde: 'punkt' };
  lukkPanel();
  tegnMerke();
  oppdater(toLonLat(koord));
}

export function maalFraPosisjon() {
  // Kompasset først: iPhone spør bare om lov direkte i et trykk
  kompass.startKompass().then((ok) => {
    if (!ok && typeof DeviceOrientationEvent !== 'undefined' && typeof DeviceOrientationEvent.requestPermission === 'function')
      melding('Uten tilgang til kompasset viser pila retningen i kartet (nord opp).', 6000);
  });
  aktiv = { kilde: 'gps' };
  tegnMerke();
  if (!startPosisjon({ sentrer: false })) return stopp();
  if (sistePosisjon && Date.now() - sistePosisjon.tid < 15000) oppdater(sistePosisjon.lonlat, sistePosisjon.noyaktighet);
}

export function stopp() {
  aktiv = null;
  kompass.stoppKompass();
  kjegleKilde.clear();
  kilde.clear();
  kantpil.hidden = true;
  tegnMerke();
}

vedPosisjon((pos) => {
  if (aktiv?.kilde === 'gps') oppdater(pos.lonlat, pos.noyaktighet);
});

$('#knapp-grense')?.addEventListener('click', () => {
  lukkVerktoymeny();
  maalFraPosisjon();
});
leggTilPunkthandling((koord) => el('button', { class: 'sekundaerknapp liten', onclick: () => maalFraPunkt(koord) }, 'Avstand til grense'));
