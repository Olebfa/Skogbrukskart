// Felles hjelpere: DOM, meldinger, lagret tilstand, projeksjoner og formatering.
import { register } from 'ol/proj/proj4.js';
import { get as getProjection, transform } from 'ol/proj.js';
import proj4 from 'proj4';

// ---------- Projeksjoner (norske UTM-soner) ----------
proj4.defs('EPSG:25832', '+proj=utm +zone=32 +ellps=GRS80 +units=m +no_defs');
proj4.defs('EPSG:25833', '+proj=utm +zone=33 +ellps=GRS80 +units=m +no_defs');
proj4.defs('EPSG:25835', '+proj=utm +zone=35 +ellps=GRS80 +units=m +no_defs');
proj4.defs('EPSG:4258', '+proj=longlat +ellps=GRS80 +no_defs');
register(proj4);
// Utstrekning (samme som Kartverket bruker) så kartet kan deles i fliser
for (const kode of ['EPSG:25832', 'EPSG:25833', 'EPSG:25835']) {
  getProjection(kode).setExtent([-2500000, 3500000, 3045984, 9045984]);
}

// ---------- Lagret tilstand ----------
const LAGRING = 'skogbrukskart:v1';
export const tilstand = Object.assign(
  {
    bakgrunn: 'topo',
    aktive: [], // [{ url, lag, navn, kilde, opasitet, synlig }] nederst → øverst
    senter: [10.75, 61.0],
    zoom: 6,
    eiendommer: [], // favoritter
  },
  JSON.parse(localStorage.getItem(LAGRING) || '{}'),
);
for (const a of tilstand.aktive) a.synlig ??= true;
export const lagre = () => localStorage.setItem(LAGRING, JSON.stringify(tilstand));

// ---------- DOM ----------
export const $ = (sel) => document.querySelector(sel);
export const el = (tag, attrs = {}, ...barn) => {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (k.startsWith('on')) e.addEventListener(k.slice(2), v);
    else if (k === 'class') e.className = v;
    else if (v !== false && v != null) e.setAttribute(k, v === true ? '' : v);
  }
  for (const b of barn.flat()) if (b != null && b !== false) e.append(b);
  return e;
};

export function melding(tekst, varighet = 3500) {
  const m = $('#melding');
  m.textContent = tekst;
  m.hidden = false;
  clearTimeout(melding.t);
  melding.t = setTimeout(() => (m.hidden = true), varighet);
}

export function forklarFeil(e) {
  return e instanceof TypeError
    ? 'tjenesten tillot ikke oppslaget fra nettleseren (CORS) eller svarte ikke'
    : e.message;
}

// ---------- Formatering ----------
const tall = (v, des = 0) => v.toLocaleString('nb', { maximumFractionDigits: des, minimumFractionDigits: des });

export function formaterLengde(m) {
  return m < 1000 ? `${tall(m, m < 10 ? 1 : 0)} m` : `${tall(m / 1000, m < 10000 ? 2 : 1)} km`;
}

export function formaterAreal(m2) {
  if (m2 < 1000) return `${tall(m2)} m²`;
  if (m2 < 1e6) return `${tall(m2 / 1000, 1)} daa`;
  return `${tall(m2 / 1e4, 1)} ha (${tall(m2 / 1000)} daa)`;
}

/** Koordinat i kartprojeksjonen (EPSG:3857) → tekst i UTM33 og grader */
export function formaterKoordinat(koord) {
  const [ost, nord] = transform(koord, 'EPSG:3857', 'EPSG:25833');
  const [lon, lat] = transform(koord, 'EPSG:3857', 'EPSG:4326');
  return {
    utm: `Ø ${tall(Math.round(ost))}  N ${tall(Math.round(nord))}`,
    grader: `${lat.toFixed(5)}° N, ${lon.toFixed(5)}° Ø`,
    lat,
    lon,
  };
}

// ---------- Modus ----------
// Hvilket verktøy som eier trykk i kartet (null = info om punkt)
export const modus = { aktiv: null };
