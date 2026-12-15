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
import ImageLayer from 'ol/layer/Image.js';
import ImageCanvasSource from 'ol/source/ImageCanvas.js';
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

// Siste høydeforespørsler huskes, så helningskartet og pilene deler samme data
const buffer = new Map();
function hentHoyder([minX, minY, maxX, maxY], bredde, hoyde) {
  const url = `${WCS}&bbox=${minX},${minY},${maxX},${maxY}&width=${bredde}&height=${hoyde}`;
  if (!buffer.has(url)) {
    const hent = async () => {
      const kontroll = new AbortController();
      const tid = setTimeout(() => kontroll.abort(), 25000);
      try {
        const svar = await fetch(url, { signal: kontroll.signal });
        if (!svar.ok) throw new Error(`HTTP ${svar.status}`);
        if (!/tiff/.test(svar.headers.get('content-type') || '')) throw new Error('Tjenesten svarte ikke med høydedata');
        return lesTiff(await svar.arrayBuffer(), bredde, hoyde);
      } finally {
        clearTimeout(tid);
      }
    };
    // Ett nytt forsøk ved feil (ustabilt mobilnett)
    const lofte = hent().catch(() => new Promise((ok) => setTimeout(ok, 1500)).then(hent));
    lofte.catch(() => buffer.delete(url));
    buffer.set(url, lofte);
    if (buffer.size > 48) buffer.delete(buffer.keys().next().value);
  }
  return buffer.get(url);
}

// ---------- Helning ----------
/**
 * Stigning mot øst (gx) og mot sør (gy) for hver piksel i et rutenett med kant
 * `k` piksler rundt (z: høyder, bredde × høyde med kant; oppl: meter i kartet per
 * piksel). Én meter i Web Mercator er cos(φ) meter i terrenget.
 */
function gradienter(z, bredde, hoyde, k, oppl, topp) {
  const n = (bredde - 2 * k) * (hoyde - 2 * k);
  const gx = new Float32Array(n).fill(NaN);
  const gy = new Float32Array(n).fill(NaN);
  for (let y = k; y < hoyde - k; y++) {
    const lat = 2 * Math.atan(Math.exp((topp - (y + 0.5) * oppl) / 6378137)) - Math.PI / 2;
    const d = 2 * k * oppl * Math.cos(lat); // avstand i terrenget mellom målepunktene
    for (let x = k; x < bredde - k; x++) {
      // Horn-metoden: vektet gjennomsnitt over et 3 × 3-vindu med avstand k
      const a = z[(y - k) * bredde + x - k], b = z[(y - k) * bredde + x], c = z[(y - k) * bredde + x + k];
      const dd = z[y * bredde + x - k], f = z[y * bredde + x + k];
      const g = z[(y + k) * bredde + x - k], hh = z[(y + k) * bredde + x], i = z[(y + k) * bredde + x + k];
      const j = (y - k) * (bredde - 2 * k) + x - k;
      gx[j] = (c + 2 * f + i - (a + 2 * dd + g)) / (4 * d);
      gy[j] = (g + 2 * hh + i - (a + 2 * b + c)) / (4 * d);
    }
  }
  return { gx, gy };
}

function helninger(z, bredde, hoyde, k, oppl, topp) {
  const { gx, gy } = gradienter(z, bredde, hoyde, k, oppl, topp);
  return gx.map((v, i) => Math.hypot(v, gy[i]) * 100);
}

/** Antall piksler mellom målepunktene, så målelengden blir ca. 10 m i terrenget */
function kantFor(oppl, lat) {
  return Math.max(1, Math.round(MAALELENGDE / 2 / (oppl * Math.cos(lat))));
}

// ---------- Kartlaget ----------
const grid = createXYZ({ tileSize: FLIS, maxZoom: 16 });

/** Høyder for en flis med kant rundt, og det som trengs for å regne helning */
// Høydene hentes i blokker på 256 × 256 (zoom 14 og ut) eller 128 × 128 punkter
// (zoom 15 og inn). Kartverket leverer i blokker på 128, så andre størrelser blir
// rundet opp og gir mye mer data. Punktavstanden blir da 2–5 m i terrenget når man
// har zoomet inn, som er nok når helningen måles over 10 m.
async function flisdata(flisEllerKoord) {
  const koord = Array.isArray(flisEllerKoord) ? flisEllerKoord : flisEllerKoord.getTileCoord();
  const [minX, minY, maxX, maxY] = grid.getTileCoordExtent(koord);
  const lat = 2 * Math.atan(Math.exp((minY + maxY) / 2 / 6378137)) - Math.PI / 2;
  const n = koord[0] <= 14 ? 256 : 128;
  const k = kantFor((maxX - minX) / n, lat);
  const s = n - 2 * k; // punkter som dekker selve flisen
  const oppl = (maxX - minX) / s;
  const hoyder = await hentHoyder([minX - k * oppl, minY - k * oppl, maxX + k * oppl, maxY + k * oppl], n, n);
  return { hoyder, n, k, s, oppl, topp: maxY + k * oppl };
}

let flisfeil = 0;
let varsleFeil = null;
/** Kalles når flere fliser på rad ikke kunne lastes */
export const vedHelningsfeil = (fn) => (varsleFeil = fn);

async function lastFlis(flis) {
  try {
    const { hoyder, n, k, s, oppl, topp } = await flisdata(flis);
    const prosent = helninger(hoyder, n, n, k, oppl, topp);
    const lite = document.createElement('canvas');
    lite.width = lite.height = s;
    const ctx = lite.getContext('2d');
    const bilde = ctx.createImageData(s, s);
    for (let i = 0; i < prosent.length; i++) {
      const p = prosent[i];
      if (Number.isNaN(p)) continue; // gjennomsiktig
      bilde.data.set(TABELL.subarray(Math.min(200, Math.round(p * 2)) * 4, Math.min(200, Math.round(p * 2)) * 4 + 4), i * 4);
    }
    ctx.putImageData(bilde, 0, 0);
    // Forstørr til flisstørrelse med utjevning
    const lerret = document.createElement('canvas');
    lerret.width = lerret.height = FLIS;
    const stor = lerret.getContext('2d');
    stor.imageSmoothingEnabled = true;
    stor.imageSmoothingQuality = 'high';
    stor.drawImage(lite, 0, 0, FLIS, FLIS);
    flis.setImage(lerret);
    flisfeil = 0;
  } catch (e) {
    console.warn('Helningsflis feilet', e);
    flis.setState(TileState.ERROR);
    if (++flisfeil === 3) varsleFeil?.();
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

// ---------- Helningspiler (fallretning) ----------
// Pilene tegnes på nytt for hver visning, med fast størrelse og avstand på
// skjermen. Stigningen hentes fra de samme flisene som helningskartet, og
// summeres i små celler per flis (bufret), så hver pil kan vise snittet for
// området rundt seg.
const PIL_AVSTAND = 42; // skjermpunkter mellom pilene
const PIL_MIN = 5; // % – flatere enn dette får ingen pil
const CELLE = 4; // px i flisen per celle
const CELLER = FLIS / CELLE;
const cellebuffer = new Map(); // 'z/x/y' -> Promise<{ sx, sy, n }>

function cellerFor(koord) {
  const nokkel = koord.join('/');
  if (!cellebuffer.has(nokkel)) {
    const lofte = flisdata(koord).then(({ hoyder, n, k, s, oppl, topp }) => {
      const { gx, gy } = gradienter(hoyder, n, n, k, oppl, topp);
      const sx = new Float32Array(CELLER * CELLER);
      const sy = new Float32Array(CELLER * CELLER);
      const antall = new Uint16Array(CELLER * CELLER);
      for (let y = 0; y < s; y++)
        for (let x = 0; x < s; x++) {
          const v = gx[y * s + x];
          if (Number.isNaN(v)) continue;
          const c = Math.floor(((y + 0.5) * CELLER) / s) * CELLER + Math.floor(((x + 0.5) * CELLER) / s);
          sx[c] += v;
          sy[c] += gy[y * s + x];
          antall[c]++;
        }
      return { sx, sy, antall };
    });
    lofte.catch(() => cellebuffer.delete(nokkel));
    cellebuffer.set(nokkel, lofte);
    lofte.then((d) => (lofte.ferdig = d));
    if (cellebuffer.size > 160) cellebuffer.delete(cellebuffer.keys().next().value);
  }
  return cellebuffer.get(nokkel);
}

function tegnPil(ctx, x1, y1, x2, y2, klasse, skala) {
  const v = Math.atan2(y2 - y1, x2 - x1);
  const hode = 4 * skala;
  const sti = () => {
    ctx.beginPath();
    ctx.moveTo(x1, y1);
    ctx.lineTo(x2, y2);
    ctx.moveTo(x2 - hode * Math.cos(v - 0.5), y2 - hode * Math.sin(v - 0.5));
    ctx.lineTo(x2, y2);
    ctx.lineTo(x2 - hode * Math.cos(v + 0.5), y2 - hode * Math.sin(v + 0.5));
  };
  // Mørk kant gir kontrast mot både kart og helningsfarger; selve pila har klassens farge
  sti();
  ctx.strokeStyle = 'rgba(20,20,20,0.4)';
  ctx.lineWidth = 3 * skala;
  ctx.stroke();
  sti();
  ctx.strokeStyle = `rgb(${klasse.farge})`;
  ctx.lineWidth = 1.6 * skala;
  ctx.stroke();
}

function lagPilkilde() {
  let kilde;
  const tegn = (extent, opplosning, pikselforhold, storrelse) => {
    const lerret = document.createElement('canvas');
    lerret.width = Math.round(storrelse[0]);
    lerret.height = Math.round(storrelse[1]);
    const zoom = grid.getZForResolution(opplosning, 0);
    if (zoom < MIN_ZOOM - 1) return lerret;
    const z = Math.min(16, zoom);
    const ctx = lerret.getContext('2d');
    ctx.lineCap = ctx.lineJoin = 'round';
    const [minX, minY, maxX, maxY] = extent;
    const S = PIL_AVSTAND * opplosning; // avstand mellom pilene i kartet (oppløsning er per skjermpunkt)
    const halv = S / 2;
    const flisOppl = grid.getResolution(z);
    const celleStr = CELLE * flisOppl;
    // Fliser som trengs, og deres ferdige celler
    const fliser = new Map();
    let mangler = false;
    grid.forEachTileCoord([minX - halv, minY - halv, maxX + halv, maxY + halv], z, (koord) => {
      const lofte = cellerFor(koord);
      if (lofte.ferdig) fliser.set(koord.join('/'), lofte.ferdig);
      else {
        mangler = true;
        lofte.then(() => kilde.changed(), () => {});
      }
    });
    if (mangler && !fliser.size) return lerret;
    const verden = grid.getTileCoordExtent([z, 0, 0]);
    const x0 = verden[0];
    const y0 = verden[3];
    const flisBredde = FLIS * flisOppl;
    // Pilene ligger i et fast rutenett i kartet, så de står stille når man drar i kartet
    for (let my = Math.floor(minY / S) * S + halv; my < maxY + halv; my += S)
      for (let mx = Math.floor(minX / S) * S + halv; mx < maxX + halv; mx += S) {
        let sx = 0, sy = 0, n = 0;
        for (let cy = my - halv + celleStr / 2; cy < my + halv; cy += celleStr)
          for (let cx = mx - halv + celleStr / 2; cx < mx + halv; cx += celleStr) {
            const fx = Math.floor((cx - x0) / flisBredde);
            const fy = Math.floor((y0 - cy) / flisBredde);
            const d = fliser.get(`${z}/${fx}/${fy}`);
            if (!d) continue;
            const ix = Math.floor((cx - x0 - fx * flisBredde) / celleStr);
            const iy = Math.floor((y0 - cy - fy * flisBredde) / celleStr);
            const c = iy * CELLER + ix;
            if (!d.antall[c]) continue;
            sx += d.sx[c];
            sy += d.sy[c];
            n += d.antall[c];
          }
        if (n < 3) continue;
        sx /= n;
        sy /= n;
        const prosent = Math.hypot(sx, sy) * 100;
        if (prosent < PIL_MIN) continue;
        // Pila peker nedover: motsatt av stigningen. Lengre pil = brattere.
        const lengde = PIL_AVSTAND * (0.22 + 0.23 * Math.min(1, prosent / 50)) * pikselforhold;
        const ux = -sx / Math.hypot(sx, sy);
        const uy = -sy / Math.hypot(sx, sy);
        const px = ((mx - minX) / opplosning) * pikselforhold;
        const py = ((maxY - my) / opplosning) * pikselforhold;
        tegnPil(ctx, px - (ux * lengde) / 2, py - (uy * lengde) / 2, px + (ux * lengde) / 2, py + (uy * lengde) / 2, klasseFor(prosent), pikselforhold);
      }
    return lerret;
  };
  kilde = new ImageCanvasSource({ canvasFunction: tegn, ratio: 1, projection: 'EPSG:3857', attributions: KILDE });
  return kilde;
}

export function lagPillag(a) {
  return new ImageLayer({
    opacity: a.opasitet ?? 0.9,
    visible: a.synlig !== false,
    minZoom: MIN_ZOOM - 0.5,
    source: lagPilkilde(),
  });
}

/** Fallretningen (kompassretning nedover skråningen) i grader, fra stigning mot øst/sør */
const fallretning = (gx, gy) => ((Math.atan2(-gx, gy) * 180) / Math.PI + 360) % 360;
const RETNINGER = ['nord', 'nordøst', 'øst', 'sørøst', 'sør', 'sørvest', 'vest', 'nordvest'];
export const retningsnavn = (grader) => RETNINGER[Math.round(grader / 45) % 8];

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

/** Helning (%) og fallretning (grader fra nord) i et punkt, eller null */
export async function helningOgRetning(koord) {
  const [, lat] = toLonLat(koord);
  const oppl = 1 / Math.cos((lat * Math.PI) / 180);
  const k = kantFor(oppl, (lat * Math.PI) / 180);
  const n = 2 * k + 1;
  const [x, y] = koord;
  const halv = (n / 2) * oppl;
  const { gx, gy } = gradienter(await hentHoyder([x - halv, y - halv, x + halv, y + halv], n, n), n, n, k, oppl, y + halv);
  if (Number.isNaN(gx[0])) return null;
  return { prosent: Math.hypot(gx[0], gy[0]) * 100, retning: fallretning(gx[0], gy[0]) };
}

/** Tegnforklaring for pilene */
export function pilforklaring() {
  const pil = (x, y, l, farge) =>
    `<g stroke-linecap="round" stroke-linejoin="round" fill="none"><path d="M${x} ${y}h${l}m-3.7 -2.6l3.7 2.6l-3.7 2.6" stroke="#141414" stroke-opacity="0.4" stroke-width="3"/><path d="M${x} ${y}h${l}m-3.7 -2.6l3.7 2.6l-3.7 2.6" stroke="rgb(${farge})" stroke-width="1.6"/></g>`;
  const rad = 26;
  const topp = 54;
  const svg =
    `<svg xmlns="http://www.w3.org/2000/svg" width="300" height="${topp + KLASSER.length * rad}" font-family="-apple-system,Helvetica,Arial,sans-serif" font-size="13">` +
    `<rect width="300" height="${topp + KLASSER.length * rad}" fill="#fff"/>` +
    `<text x="4" y="18" fill="#222">Pila peker nedover skråningen.</text>` +
    `<text x="4" y="38" fill="#222">Lengre pil = brattere. Farge = helningsklasse:</text>` +
    KLASSER.map((k, i) => {
      const y = topp + i * rad + 10;
      const spenn = k.til === Infinity ? `over ${k.fra} %` : `${k.fra}–${k.til} %`;
      return pil(10, y, 9 + i * 4, k.farge) + `<text x="56" y="${y + 4}" fill="#222"><tspan font-weight="600">${k.klasse} ${k.navn}</tspan> · ${spenn}</text>`;
    }).join('') +
    `</svg>`;
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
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
