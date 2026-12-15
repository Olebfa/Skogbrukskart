// Helningskart: fargelegger terrenget etter hvor bratt det er, med fast skala
// etter terrengklassifiseringen for skogsmaskiner (helningsklasse 1–5).
//
// Høydene hentes som rå verdier fra Kartverkets terrengmodell (DTM, 1 m) via
// WCS, og helningen regnes ut i nettleseren. Helningen måles over 10 m i
// terrenget (±5 m), så småknauser og grøfter ikke dominerer. Når man har zoomet
// langt ut, blir målestrekningen lengre og helningen jevnes ut.

import TileLayer from 'ol/layer/Tile.js';
import TileImage from 'ol/source/TileImage.js';
import TileState from 'ol/TileState.js';
import { createXYZ } from 'ol/tilegrid.js';
import { toLonLat } from 'ol/proj.js';

export const HELNING_URL = 'beregnet:helning';
export const HELNING_LAG = 'helning';
const WCS =
  'https://wms.geonorge.no/skwms1/wcs.hoyde-dtm-nhm-25833?service=WCS&request=GetCoverage&version=1.0.0' +
  '&coverage=nhm_dtm_topo_25833&crs=EPSG:3857&format=GeoTIFF';
const KILDE = 'Helning beregnet fra terrengmodell © Kartverket';
const MAALELENGDE = 10; // m, helningen måles over denne avstanden
const FLIS = 256;
export const MIN_ZOOM = 11;

// Fast skala: helningsklasser i prosent (høydeforskjell / vannrett lengde × 100)
export const KLASSER = [
  { klasse: 1, fra: 0, til: 10, farge: [26, 152, 80], alfa: 0.35, navn: 'Lett', tekst: 'Flatt eller svakt hellende. Kjørbart.' },
  { klasse: 2, fra: 10, til: 20, farge: [145, 207, 96], alfa: 0.7, navn: 'Middels', tekst: 'Kjørbart for skogsmaskiner.' },
  { klasse: 3, fra: 20, til: 33, farge: [254, 224, 70], alfa: 0.8, navn: 'Krevende', tekst: 'Kjørbart, men krevende. Kjør helst rett opp og ned.' },
  { klasse: 4, fra: 33, til: 50, farge: [244, 109, 67], alfa: 0.85, navn: 'Svært bratt', tekst: 'Bare med spesialutstyr (vinsj, belter). Ofte ikke kjørbart.' },
  { klasse: 5, fra: 50, til: Infinity, farge: [165, 0, 38], alfa: 0.9, navn: 'Ikke kjørbart', tekst: 'For bratt for markgående maskiner (taubane).' },
];
export const klasseFor = (prosent) => KLASSER.find((k) => prosent < k.til) || KLASSER[KLASSER.length - 1];

// Fargetabel: 0,5 % per trinn opp til 100 %
const TABELL = new Uint8ClampedArray(201 * 4);
for (let i = 0; i <= 200; i++) {
  const k = klasseFor(i / 2);
  TABELL.set([...k.farge, Math.round(k.alfa * 255)], i * 4);
}

// ---------- GeoTIFF (ukomprimert float32, fliser eller striper) ----------
/** Gir høydene som Float32Array (bredde × høyde), NaN der det mangler data (sjø, utenfor Norge) */
export function lesTiff(buffer, bredde, hoyde) {
  const dv = new DataView(buffer);
  const le = dv.getUint16(0) === 0x4949;
  const u16 = (o) => dv.getUint16(o, le);
  const u32 = (o) => dv.getUint32(o, le);
  const ifd = u32(4);
  const tagger = {};
  for (let i = 0, n = u16(ifd); i < n; i++) {
    const o = ifd + 2 + i * 12;
    const type = u16(o + 2);
    const antall = u32(o + 4);
    const storrelse = type === 3 ? 2 : 4;
    const start = antall * storrelse > 4 ? u32(o + 8) : o + 8;
    const verdier = [];
    for (let j = 0; j < Math.min(antall, 100000); j++) verdier.push(type === 3 ? u16(start + j * 2) : u32(start + j * 4));
    tagger[u16(o)] = verdier;
  }
  const b = tagger[256][0];
  const h = tagger[257][0];
  if (tagger[258]?.[0] !== 32 || (tagger[259]?.[0] ?? 1) !== 1) throw new Error('Uventet TIFF-format');
  const ut = new Float32Array(bredde * hoyde).fill(NaN);
  const flisB = tagger[322]?.[0] ?? b;
  const flisH = tagger[323]?.[0] ?? tagger[278]?.[0] ?? h;
  const forskyvninger = tagger[324] || tagger[273];
  const lengder = tagger[325] || tagger[279];
  const perRad = tagger[322] ? Math.ceil(b / flisB) : 1;
  forskyvninger.forEach((start, i) => {
    if (!start || !lengder[i] || start + flisB * flisH * 4 > buffer.byteLength) return; // manglende flis = ingen data
    const x0 = (i % perRad) * flisB;
    const y0 = Math.floor(i / perRad) * flisH;
    const data = new DataView(buffer, start, flisB * flisH * 4);
    for (let y = 0; y < flisH && y0 + y < Math.min(h, hoyde); y++)
      for (let x = 0; x < flisB && x0 + x < Math.min(b, bredde); x++) {
        const v = data.getFloat32((y * flisB + x) * 4, le);
        if (v > -500 && v < 9000) ut[(y0 + y) * bredde + x0 + x] = v;
      }
  });
  return ut;
}

async function hentHoyder([minX, minY, maxX, maxY], bredde, hoyde) {
  const svar = await fetch(`${WCS}&bbox=${minX},${minY},${maxX},${maxY}&width=${bredde}&height=${hoyde}`);
  if (!svar.ok) throw new Error(`HTTP ${svar.status}`);
  if (!/tiff/.test(svar.headers.get('content-type') || '')) throw new Error('Tjenesten svarte ikke med høydedata');
  return lesTiff(await svar.arrayBuffer(), bredde, hoyde);
}

// ---------- Helning ----------
/**
 * Helning i prosent for hver piksel i et rutenett med kant `k` piksler rundt.
 * z: høyder (bredde × høyde, med kant), oppl: meter i kartet per piksel.
 * Ved bredden `breddegrad` er én meter i Web Mercator cos(φ) meter i terrenget.
 */
function helninger(z, bredde, hoyde, k, oppl, topp) {
  const ut = new Float32Array((bredde - 2 * k) * (hoyde - 2 * k)).fill(NaN);
  const yMerc = (rad) => topp - (rad + 0.5) * oppl;
  for (let y = k; y < hoyde - k; y++) {
    const lat = (2 * Math.atan(Math.exp(yMerc(y) / 6378137)) - Math.PI / 2);
    const d = 2 * k * oppl * Math.cos(lat); // avstand i terrenget mellom målepunktene
    for (let x = k; x < bredde - k; x++) {
      // Horn-metoden: vektet gjennomsnitt over et 3 × 3-vindu med avstand k
      const a = z[(y - k) * bredde + x - k], b = z[(y - k) * bredde + x], c = z[(y - k) * bredde + x + k];
      const dd = z[y * bredde + x - k], f = z[y * bredde + x + k];
      const g = z[(y + k) * bredde + x - k], hh = z[(y + k) * bredde + x], i = z[(y + k) * bredde + x + k];
      const dzdx = (c + 2 * f + i - (a + 2 * dd + g)) / (4 * d);
      const dzdy = (g + 2 * hh + i - (a + 2 * b + c)) / (4 * d);
      ut[(y - k) * (bredde - 2 * k) + x - k] = Math.hypot(dzdx, dzdy) * 100;
    }
  }
  return ut;
}

/** Antall piksler mellom målepunktene, så målelengden blir ca. 10 m i terrenget */
function kantFor(oppl, lat) {
  return Math.max(1, Math.round(MAALELENGDE / 2 / (oppl * Math.cos(lat))));
}

// ---------- Kartlaget ----------
const grid = createXYZ({ tileSize: FLIS, maxZoom: 16 });

async function lastFlis(flis) {
  const [z, x, y] = flis.getTileCoord();
  const [minX, minY, maxX, maxY] = grid.getTileCoordExtent([z, x, y]);
  const oppl = (maxX - minX) / FLIS;
  const lat = (2 * Math.atan(Math.exp((minY + maxY) / 2 / 6378137)) - Math.PI / 2);
  const k = kantFor(oppl, lat);
  const n = FLIS + 2 * k;
  try {
    const hoyder = await hentHoyder([minX - k * oppl, minY - k * oppl, maxX + k * oppl, maxY + k * oppl], n, n);
    const prosent = helninger(hoyder, n, n, k, oppl, maxY + k * oppl);
    const lerret = document.createElement('canvas');
    lerret.width = lerret.height = FLIS;
    const ctx = lerret.getContext('2d');
    const bilde = ctx.createImageData(FLIS, FLIS);
    for (let i = 0; i < prosent.length; i++) {
      const p = prosent[i];
      if (Number.isNaN(p)) continue; // gjennomsiktig
      bilde.data.set(TABELL.subarray(Math.min(200, Math.round(p * 2)) * 4, Math.min(200, Math.round(p * 2)) * 4 + 4), i * 4);
    }
    ctx.putImageData(bilde, 0, 0);
    flis.setImage(lerret);
  } catch (e) {
    console.warn('Helningsflis feilet', e);
    flis.setState(TileState.ERROR);
  }
}

export function lagHelningslag(a) {
  return new TileLayer({
    opacity: a.opasitet ?? 0.7,
    visible: a.synlig !== false,
    minZoom: MIN_ZOOM - 0.5,
    source: new TileImage({
      tileGrid: grid,
      projection: 'EPSG:3857',
      attributions: KILDE,
      transition: 0,
      tileUrlFunction: (c) => c.join('/'), // brukes bare som nøkkel
      tileLoadFunction: lastFlis,
    }),
  });
}

/** Helningen i et punkt (EPSG:3857), målt over 10 m, eller null */
export async function helningIPunkt(koord) {
  const [, lat] = toLonLat(koord);
  const oppl = 1 / Math.cos((lat * Math.PI) / 180); // 1 m i terrenget
  const k = kantFor(oppl, (lat * Math.PI) / 180);
  const n = 2 * k + 1;
  const [x, y] = koord;
  const halv = (n / 2) * oppl;
  const hoyder = await hentHoyder([x - halv, y - halv, x + halv, y + halv], n, n);
  const p = helninger(hoyder, n, n, k, oppl, y + halv)[0];
  return Number.isNaN(p) ? null : p;
}

/** Tegnforklaring som SVG (data-URL) */
export function tegnforklaring() {
  const rad = 30;
  const svg =
    `<svg xmlns="http://www.w3.org/2000/svg" width="300" height="${KLASSER.length * rad + 8}" font-family="-apple-system,Helvetica,Arial,sans-serif" font-size="13">` +
    KLASSER.map((k, i) => {
      const y = 4 + i * rad;
      const spenn = k.til === Infinity ? `over ${k.fra} %` : `${k.fra}–${k.til} %`;
      return (
        `<rect x="2" y="${y + 3}" width="30" height="20" rx="3" fill="rgb(${k.farge})" fill-opacity="${k.alfa}" stroke="#0003"/>` +
        `<text x="42" y="${y + 18}" fill="#222"><tspan font-weight="600">${k.klasse} ${k.navn}</tspan> · ${spenn}</text>`
      );
    }).join('') +
    `</svg>`;
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
}
