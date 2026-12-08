import 'ol/ol.css';
import './style.css';

import Map from 'ol/Map.js';
import View from 'ol/View.js';
import TileLayer from 'ol/layer/Tile.js';
import VectorLayer from 'ol/layer/Vector.js';
import XYZ from 'ol/source/XYZ.js';
import TileWMS from 'ol/source/TileWMS.js';
import WMTS, { optionsFromCapabilities } from 'ol/source/WMTS.js';
import WMTSCapabilities from 'ol/format/WMTSCapabilities.js';
import VectorSource from 'ol/source/Vector.js';
import Feature from 'ol/Feature.js';
import Point from 'ol/geom/Point.js';
import { circular } from 'ol/geom/Polygon.js';
import GeoJSON from 'ol/format/GeoJSON.js';
import WMSCapabilities from 'ol/format/WMSCapabilities.js';
import { Style, Fill, Stroke, Circle as CircleStyle } from 'ol/style.js';
import { fromLonLat, toLonLat } from 'ol/proj.js';
import { register } from 'ol/proj/proj4.js';
import { getArea } from 'ol/sphere.js';
import { defaults as defaultControls, Attribution, Rotate } from 'ol/control.js';
import { defaults as defaultInteractions } from 'ol/interaction.js';
import proj4 from 'proj4';

import {
  BAKGRUNNSKART,
  GRUPPER,
  TJENESTER,
  EIENDOM_API,
  KOMMUNE_API,
  gardskartLenke,
} from './kilder.js';

// ---------- Projeksjoner (norske UTM-soner) ----------
proj4.defs('EPSG:25832', '+proj=utm +zone=32 +ellps=GRS80 +units=m +no_defs');
proj4.defs('EPSG:25833', '+proj=utm +zone=33 +ellps=GRS80 +units=m +no_defs');
proj4.defs('EPSG:25835', '+proj=utm +zone=35 +ellps=GRS80 +units=m +no_defs');
proj4.defs('EPSG:4258', '+proj=longlat +ellps=GRS80 +no_defs');
register(proj4);

// ---------- Lagret tilstand ----------
const LAGRING = 'skogbrukskart:v1';
const tilstand = Object.assign(
  {
    bakgrunn: 'topo',
    aktive: [], // [{ url, lag, navn, kilde, opasitet }]
    senter: [10.75, 61.0],
    zoom: 6,
    eiendommer: [], // favoritter
  },
  JSON.parse(localStorage.getItem(LAGRING) || '{}'),
);
const lagre = () => localStorage.setItem(LAGRING, JSON.stringify(tilstand));

// ---------- Kart ----------
const bakgrunnslag = BAKGRUNNSKART.map((b) => {
  const lag = new TileLayer({
    visible: b.id === tilstand.bakgrunn,
    source: b.url ? new XYZ({ url: b.url, maxZoom: b.maksZoom, attributions: b.kilde, crossOrigin: null }) : null,
    properties: { id: b.id },
  });
  if (b.wmts) lastWmtsBakgrunn(lag, b);
  return lag;
});

// WMTS-bakgrunn: les oppsettet (lag og flisrutenett) fra tjenesten selv
async function lastWmtsBakgrunn(lag, b) {
  let grunn;
  try {
    const svar = await fetch(b.wmts.capabilities);
    if (!svar.ok) throw new Error(`tjenesten svarte HTTP ${svar.status}`);
    const caps = new WMTSCapabilities().read(await svar.text());
    const lagliste = caps.Contents.Layer.map((l) => l.Identifier);
    const lagId = b.wmts.lag && lagliste.includes(b.wmts.lag) ? b.wmts.lag : lagliste[0];
    const matrisesett = caps.Contents.TileMatrixSet.map((m) => m.Identifier);
    const sett = matrisesett.find((m) => b.wmts.matrisesett.includes(m)) || matrisesett.find((m) => /3857|mercator|google/i.test(m));
    const valg = optionsFromCapabilities(caps, { layer: lagId, matrixSet: sett });
    if (!valg) throw new Error('fant ikke lag/rutenett i tjenesten');
    valg.attributions = b.kilde;
    valg.crossOrigin = null;
    lag.setSource(new WMTS(valg));
    return;
  } catch (e) {
    grunn = e instanceof TypeError ? 'tjenesten tillot ikke oppslaget (CORS) eller svarte ikke' : e.message;
    console.warn('WMTS-bakgrunn feilet, prøver WMS', b.id, e);
  }
  if (b.wms) return bakgrunnFraWms(lag, b, grunn);
  lag.set('feil', `Klarte ikke å laste ${b.navn.toLowerCase()}: ${grunn}.`);
  if (lag.getVisible()) melding(lag.get('feil'), 8000);
}

// Reserve: WMS-bilder trenger ikke lese noe oppsett først (ingen CORS-krav)
function bakgrunnFraWms(lag, b, wmtsGrunn) {
  const projeksjoner = ['EPSG:3857', 'EPSG:25833'];
  const lagKilde = (i) => {
    const kilde = new TileWMS({
      url: b.wms.url,
      params: { LAYERS: b.wms.lag, FORMAT: 'image/jpeg', VERSION: '1.3.0' },
      projection: projeksjoner[i],
      attributions: b.kilde,
      crossOrigin: null,
    });
    let ok = 0;
    let feil = 0;
    kilde.on('tileloadend', () => ok++);
    kilde.on('tileloaderror', () => {
      if (ok || ++feil !== 4) return;
      if (i + 1 < projeksjoner.length) return lag.setSource(lagKilde(i + 1));
      lag.set('feil', `Klarte ikke å laste ${b.navn.toLowerCase()}. WMTS: ${wmtsGrunn}. WMS: bildene lastet ikke.`);
      if (lag.getVisible()) melding(lag.get('feil'), 8000);
    });
    return kilde;
  };
  lag.setSource(lagKilde(0));
}

const eiendomKilde = new VectorSource();
const eiendomLag = new VectorLayer({
  source: eiendomKilde,
  zIndex: 100,
  style: new Style({
    stroke: new Stroke({ color: '#ff2d55', width: 3 }),
    fill: new Fill({ color: 'rgba(255,45,85,0.08)' }),
    image: new CircleStyle({ radius: 7, fill: new Fill({ color: '#ff2d55' }), stroke: new Stroke({ color: '#fff', width: 2 }) }),
  }),
});

const posisjonKilde = new VectorSource();
const posisjonLag = new VectorLayer({ source: posisjonKilde, zIndex: 200 });

const view = new View({
  center: fromLonLat(tilstand.senter),
  zoom: tilstand.zoom,
  maxZoom: 20,
});

const map = new Map({
  target: 'kart',
  layers: [...bakgrunnslag, eiendomLag, posisjonLag],
  view,
  controls: defaultControls({ attribution: false, rotate: false, zoom: false }).extend([
    new Attribution({ collapsible: true, collapsed: true }),
    // Kompass: vises bare når kartet er rotert, trykk for å snu mot nord
    new Rotate({ autoHide: true, label: '▲', tipLabel: 'Nord opp' }),
  ]),
  // Én finger: flytt. To fingre: zoom og roter. Dobbelttrykk: zoom inn.
  interactions: defaultInteractions({ pinchZoom: true, pinchRotate: true, doubleClickZoom: true, dragPan: true }),
});

if (import.meta.env.DEV) window.kart = map;

// Hindre at Safari zoomer hele siden i stedet for kartet
for (const type of ['gesturestart', 'gesturechange', 'gestureend']) {
  document.addEventListener(type, (e) => e.preventDefault(), { passive: false });
}
document.getElementById('kart').addEventListener(
  'touchmove',
  (e) => {
    if (e.touches.length > 1) e.preventDefault();
  },
  { passive: false },
);
// Hindre side-zoom ved dobbelttrykk utenfor kartet (knapper, paneler)
let sisteTrykk = 0;
document.addEventListener(
  'touchend',
  (e) => {
    const naa = Date.now();
    if (naa - sisteTrykk < 300 && !e.target.closest('#kart, input, select, textarea')) e.preventDefault();
    sisteTrykk = naa;
  },
  { passive: false },
);

map.on('moveend', () => {
  tilstand.senter = toLonLat(view.getCenter());
  tilstand.zoom = view.getZoom();
  lagre();
});

// ---------- Hjelpere ----------
const $ = (sel) => document.querySelector(sel);
const el = (tag, attrs = {}, ...barn) => {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (k.startsWith('on')) e.addEventListener(k.slice(2), v);
    else if (k === 'class') e.className = v;
    else if (v !== false && v != null) e.setAttribute(k, v === true ? '' : v);
  }
  for (const b of barn.flat()) if (b != null) e.append(b);
  return e;
};
const nokkel = (url, lag) => `${url}|${lag}`;

function melding(tekst, varighet = 3500) {
  const m = $('#melding');
  m.textContent = tekst;
  m.hidden = false;
  clearTimeout(melding.t);
  melding.t = setTimeout(() => (m.hidden = true), varighet);
}

// ---------- WMS: lagoversikt (GetCapabilities) ----------
const capsCache = {};
const CAPS_LAGRING = 'skogbrukskart:caps:';
const CAPS_GYLDIG_MS = 7 * 24 * 3600 * 1000;

async function hentLagoversikt(url) {
  if (capsCache[url]) return capsCache[url];
  capsCache[url] = (async () => {
    const lagret = JSON.parse(localStorage.getItem(CAPS_LAGRING + url) || 'null');
    if (lagret && Date.now() - lagret.tid < CAPS_GYLDIG_MS) return lagret.data;
    const svar = await fetch(`${url}?SERVICE=WMS&REQUEST=GetCapabilities&VERSION=1.3.0`);
    if (!svar.ok) throw new Error(`HTTP ${svar.status}`);
    const caps = new WMSCapabilities().read(await svar.text());
    const lagliste = [];
    const crs = new Set();
    (function gaa(lag, arvetCrs) {
      const egneCrs = [...arvetCrs, ...(lag.CRS || [])];
      if (lag.Name) {
        const stil = (lag.Style || [])[0];
        lagliste.push({
          lag: lag.Name,
          navn: lag.Title || lag.Name,
          tegnforklaring: stil?.LegendURL?.[0]?.OnlineResource || null,
        });
        egneCrs.forEach((c) => crs.add(c));
      }
      (lag.Layer || []).forEach((l) => gaa(l, egneCrs));
    })(caps.Capability.Layer, []);
    const data = { lag: lagliste, crs: [...crs] };
    localStorage.setItem(CAPS_LAGRING + url, JSON.stringify({ tid: Date.now(), data }));
    return data;
  })().catch((feil) => {
    delete capsCache[url];
    throw feil;
  });
  return capsCache[url];
}

function velgProjeksjon(caps) {
  if (!caps) return 'EPSG:3857';
  const crs = caps.crs;
  for (const p of ['EPSG:3857', 'EPSG:900913', 'EPSG:25833', 'EPSG:25832', 'EPSG:25835']) {
    if (crs.includes(p)) return p === 'EPSG:900913' ? 'EPSG:3857' : p;
  }
  return 'EPSG:3857';
}

// ---------- Aktive kartlag ----------
const olLag = {}; // nokkel -> TileLayer

async function leggTilKartlag(def) {
  const k = nokkel(def.url, def.lag);
  if (olLag[k]) return;
  let caps = null;
  try {
    caps = await hentLagoversikt(def.url);
  } catch {
    /* bruk standard projeksjon */
  }
  const lag = new TileLayer({
    opacity: def.opasitet ?? 0.7,
    zIndex: 10 + tilstand.aktive.findIndex((a) => nokkel(a.url, a.lag) === k),
    source: new TileWMS({
      url: def.url,
      params: { LAYERS: def.lag, FORMAT: 'image/png', TRANSPARENT: true, VERSION: '1.3.0' },
      projection: velgProjeksjon(caps),
      attributions: def.kilde,
      crossOrigin: null,
      transition: 0,
    }),
  });
  let feil = 0;
  lag.getSource().on('tileloaderror', () => {
    if (++feil === 3) melding(`Klarte ikke å laste «${def.navn}». Tjenesten svarer ikke, eller lagnavnet er feil.`);
  });
  olLag[k] = lag;
  map.addLayer(lag);
}

function fjernKartlag(url, lagnavn) {
  const k = nokkel(url, lagnavn);
  if (olLag[k]) {
    map.removeLayer(olLag[k]);
    delete olLag[k];
  }
}

function slaaPaa(def, tjeneste) {
  if (tilstand.aktive.some((a) => a.url === tjeneste.url && a.lag === def.lag)) return;
  const aktiv = { url: tjeneste.url, lag: def.lag, navn: def.navn, kilde: tjeneste.kilde, opasitet: 0.7 };
  tilstand.aktive.push(aktiv);
  lagre();
  leggTilKartlag(aktiv);
}

function slaaAv(url, lag) {
  tilstand.aktive = tilstand.aktive.filter((a) => !(a.url === url && a.lag === lag));
  lagre();
  fjernKartlag(url, lag);
}

function tegnforklaringUrl(aktiv) {
  const caps = capsCacheData[aktiv.url];
  const fraCaps = caps?.lag.find((l) => l.lag === aktiv.lag)?.tegnforklaring;
  if (fraCaps) return fraCaps;
  const sep = aktiv.url.includes('?') ? '&' : '?';
  return (
    `${aktiv.url}${sep}SERVICE=WMS&REQUEST=GetLegendGraphic&VERSION=1.3.0` +
    `&FORMAT=image/png&SLD_VERSION=1.1.0&LAYER=${encodeURIComponent(aktiv.lag)}`
  );
}
const capsCacheData = {}; // url -> data (synkron kopi for tegnforklaring)

// ---------- Lagvelger ----------
const tjenesteStatus = {}; // id -> 'laster' | 'ok' | 'feil'

function renderLagvelger() {
  const panel = $('#lagpanel-innhold');
  panel.replaceChildren();

  // Bakgrunnskart
  panel.append(
    el('h3', {}, 'Bakgrunnskart'),
    el(
      'div',
      { class: 'segment' },
      BAKGRUNNSKART.map((b) =>
        el(
          'button',
          {
            class: b.id === tilstand.bakgrunn ? 'valgt' : '',
            onclick: () => {
              tilstand.bakgrunn = b.id;
              lagre();
              bakgrunnslag.forEach((l) => l.setVisible(l.get('id') === b.id));
              const valgt = bakgrunnslag.find((l) => l.get('id') === b.id);
              if (valgt.get('feil')) melding(valgt.get('feil'), 8000);
              renderLagvelger();
            },
          },
          b.navn,
        ),
      ),
    ),
  );

  // Aktive lag
  if (tilstand.aktive.length) {
    panel.append(el('h3', {}, 'Aktive lag'));
    for (const a of tilstand.aktive) {
      const k = nokkel(a.url, a.lag);
      const tegnforklaring = el('img', { class: 'tegnforklaring', alt: '', loading: 'lazy', src: tegnforklaringUrl(a) });
      tegnforklaring.onerror = () => tegnforklaring.remove();
      panel.append(
        el(
          'div',
          { class: 'aktivt-lag' },
          el(
            'div',
            { class: 'rad' },
            el('strong', {}, a.navn),
            el('button', { class: 'lenkeknapp', onclick: () => { slaaAv(a.url, a.lag); renderLagvelger(); } }, 'Fjern'),
          ),
          el(
            'label',
            { class: 'rad liten' },
            'Gjennomsiktighet',
            el('input', {
              type: 'range',
              min: 0,
              max: 1,
              step: 0.05,
              value: a.opasitet,
              oninput: (e) => {
                a.opasitet = +e.target.value;
                olLag[k]?.setOpacity(a.opasitet);
                lagre();
              },
            }),
          ),
          el('details', {}, el('summary', {}, 'Tegnforklaring'), tegnforklaring),
        ),
      );
    }
  }

  // Grupper med tjenester
  for (const gruppe of GRUPPER) {
    panel.append(el('h3', {}, gruppe));
    for (const t of TJENESTER.filter((t) => t.gruppe === gruppe)) panel.append(renderTjeneste(t));
  }

  panel.append(
    el(
      'p',
      { class: 'liten dempet' },
      'Lagoversikten hentes fra tjenestene og lagres i en uke. ',
      el('button', { class: 'lenkeknapp', onclick: tomCaps }, 'Hent på nytt'),
    ),
  );
}

function renderTjeneste(t) {
  const caps = capsCacheData[t.url];
  const status = tjenesteStatus[t.id];
  const erAktiv = (lag) => tilstand.aktive.some((a) => a.url === t.url && a.lag === lag);

  const avkrysning = (def) =>
    el(
      'label',
      { class: 'lagvalg' },
      el('input', {
        type: 'checkbox',
        checked: erAktiv(def.lag),
        onchange: (e) => {
          if (e.target.checked) slaaPaa(def, t);
          else slaaAv(t.url, def.lag);
          renderLagvelger();
        },
      }),
      el('span', {}, def.navn, def.ukjent ? el('span', { class: 'advarsel', title: 'Finnes ikke i lagoversikten' }, ' ⚠️') : null),
    );

  // Forslag: navngi med tittel fra tjenesten hvis den finnes
  const forslag = t.forslag.map((f) => {
    const fraCaps = caps?.lag.find((l) => l.lag === f.lag);
    return { ...f, ukjent: caps && !fraCaps };
  });
  const forslagNavn = new Set(t.forslag.map((f) => f.lag));
  const ovrige = caps ? caps.lag.filter((l) => !forslagNavn.has(l.lag)) : [];

  const statusTekst =
    status === 'laster' ? ' – henter lag …' : status === 'feil' ? ' – lagoversikt utilgjengelig' : '';

  return el(
    'div',
    { class: 'tjeneste' },
    el('div', { class: 'tjeneste-navn' }, t.navn, el('span', { class: 'liten dempet' }, statusTekst)),
    forslag.map(avkrysning),
    ovrige.length
      ? el(
          'details',
          { open: forslag.length === 0 && ovrige.some((l) => erAktiv(l.lag)) ? true : null },
          el('summary', {}, forslag.length ? `Vis alle lag (${ovrige.length})` : `Velg lag (${ovrige.length})`),
          ovrige.map(avkrysning),
        )
      : null,
    !caps && !forslag.length && status === 'feil'
      ? el('p', { class: 'liten dempet' }, 'Ingen lag kan vises før lagoversikten er hentet.')
      : null,
  );
}

async function lastLagoversikter() {
  await Promise.all(
    TJENESTER.map(async (t) => {
      tjenesteStatus[t.id] = 'laster';
      try {
        capsCacheData[t.url] = await hentLagoversikt(t.url);
        tjenesteStatus[t.id] = 'ok';
      } catch (e) {
        console.warn('Lagoversikt feilet', t.url, e);
        tjenesteStatus[t.id] = 'feil';
      }
      if (!$('#lagpanel').hidden) renderLagvelger();
    }),
  );
}

function tomCaps() {
  for (const k of Object.keys(localStorage)) if (k.startsWith(CAPS_LAGRING)) localStorage.removeItem(k);
  for (const k of Object.keys(capsCache)) delete capsCache[k];
  for (const k of Object.keys(capsCacheData)) delete capsCacheData[k];
  renderLagvelger();
  lastLagoversikter();
}

// ---------- Min posisjon ----------
let folgerPosisjon = false;
let posisjonId = null;
let forstePosisjon = true;

function oppdaterPosisjon(pos) {
  const { longitude, latitude, accuracy } = pos.coords;
  const punkt = fromLonLat([longitude, latitude]);
  const noyaktighet = circular([longitude, latitude], accuracy, 48).transform('EPSG:4326', 'EPSG:3857');
  posisjonKilde.clear();
  posisjonKilde.addFeatures([
    new Feature({ geometry: noyaktighet }),
    new Feature({ geometry: new Point(punkt) }),
  ]);
  posisjonKilde.getFeatures()[0].setStyle(
    new Style({ fill: new Fill({ color: 'rgba(0,122,255,0.12)' }), stroke: new Stroke({ color: 'rgba(0,122,255,0.4)', width: 1 }) }),
  );
  posisjonKilde.getFeatures()[1].setStyle(
    new Style({ image: new CircleStyle({ radius: 8, fill: new Fill({ color: '#007aff' }), stroke: new Stroke({ color: '#fff', width: 3 }) }) }),
  );
  if (forstePosisjon) {
    view.animate({ center: punkt, zoom: Math.max(view.getZoom(), 15), duration: 500 });
    forstePosisjon = false;
  } else if (folgerPosisjon) {
    view.animate({ center: punkt, duration: 300 });
  }
}

$('#knapp-posisjon').addEventListener('click', () => {
  if (!('geolocation' in navigator)) return melding('Posisjon er ikke tilgjengelig på denne enheten.');
  if (posisjonId == null) {
    forstePosisjon = true;
    folgerPosisjon = true;
    posisjonId = navigator.geolocation.watchPosition(oppdaterPosisjon, (e) => {
      melding(e.code === 1 ? 'Appen har ikke lov til å bruke posisjon. Sjekk Innstillinger → Personvern → Stedstjenester.' : 'Fant ikke posisjonen.');
      stoppPosisjon();
    }, { enableHighAccuracy: true, maximumAge: 5000 });
    $('#knapp-posisjon').classList.add('aktiv');
  } else {
    stoppPosisjon();
  }
});
function stoppPosisjon() {
  if (posisjonId != null) navigator.geolocation.clearWatch(posisjonId);
  posisjonId = null;
  folgerPosisjon = false;
  posisjonKilde.clear();
  $('#knapp-posisjon').classList.remove('aktiv');
}
map.on('pointerdrag', () => {
  folgerPosisjon = false;
});

// ---------- Eiendomsoppslag ----------
let kommuner = null;

async function hentKommuner() {
  if (kommuner) return kommuner;
  try {
    const svar = await fetch(KOMMUNE_API);
    const data = await svar.json();
    kommuner = data
      .map((k) => ({ nr: k.kommunenummer, navn: k.kommunenavnNorsk || k.kommunenavn }))
      .sort((a, b) => a.navn.localeCompare(b.navn, 'nb'));
    $('#kommuneliste').replaceChildren(...kommuner.map((k) => el('option', { value: `${k.navn} (${k.nr})` })));
  } catch (e) {
    console.warn('Kommuneliste feilet', e);
    kommuner = [];
  }
  return kommuner;
}

function tolkKommune(tekst) {
  const nr = tekst.match(/\d{4}/)?.[0];
  if (nr) return nr;
  const treff = (kommuner || []).find((k) => k.navn.toLowerCase() === tekst.trim().toLowerCase());
  return treff?.nr || null;
}

async function sokEiendom({ knr, gnr, bnr, fnr }) {
  const status = $('#eiendom-status');
  status.textContent = 'Søker …';
  const params = new URLSearchParams({
    kommunenummer: knr,
    gardsnummer: gnr,
    bruksnummer: bnr,
    omrade: 'true',
    utkoordsys: '4258',
  });
  if (fnr) params.set('festenummer', fnr);
  try {
    const svar = await fetch(`${EIENDOM_API}?${params}`);
    if (!svar.ok) throw new Error(`HTTP ${svar.status}`);
    const geojson = await svar.json();
    const objekter = new GeoJSON().readFeatures(geojson, {
      dataProjection: 'EPSG:4258',
      featureProjection: 'EPSG:3857',
    });
    if (!objekter.length) {
      status.textContent = 'Fant ingen eiendom med dette nummeret.';
      return;
    }
    eiendomKilde.clear();
    eiendomKilde.addFeatures(objekter);
    view.fit(eiendomKilde.getExtent(), { padding: [60, 40, 60, 40], maxZoom: 17, duration: 600 });

    const flater = objekter.filter((f) => /Polygon/.test(f.getGeometry().getType()));
    const areal = flater.reduce((s, f) => s + getArea(f.getGeometry()), 0);
    const id = { knr, gnr, bnr, fnr: fnr || '0' };
    const tittel = `${knr}-${gnr}/${bnr}${fnr && fnr !== '0' ? '/' + fnr : ''}`;
    status.replaceChildren(
      el('strong', {}, `Eiendom ${tittel}`),
      el('br'),
      flater.length
        ? `${flater.length} teig${flater.length > 1 ? 'er' : ''}, ca. ${(areal / 1000).toLocaleString('nb', { maximumFractionDigits: 1 })} dekar`
        : 'Fant bare et punkt for eiendommen, ikke grensene.',
      el('br'),
      el('a', { href: gardskartLenke(id), target: '_blank', rel: 'noopener' }, 'Åpne i Gårdskart ↗'),
      ' · ',
      el(
        'button',
        {
          class: 'lenkeknapp',
          onclick: () => {
            if (!tilstand.eiendommer.some((e) => e.tittel === tittel)) {
              tilstand.eiendommer.push({ ...id, tittel });
              lagre();
              renderFavoritter();
            }
          },
        },
        'Lagre',
      ),
    );
  } catch (e) {
    console.warn('Eiendomsoppslag feilet', e);
    status.textContent = 'Oppslaget feilet. Sjekk nettforbindelsen og prøv igjen.';
  }
}

function renderFavoritter() {
  const liste = $('#favoritter');
  liste.replaceChildren(
    ...tilstand.eiendommer.map((e) =>
      el(
        'li',
        {},
        el('button', { class: 'lenkeknapp', onclick: () => sokEiendom(e) }, e.tittel),
        el(
          'button',
          {
            class: 'lenkeknapp dempet',
            'aria-label': 'Slett',
            onclick: () => {
              tilstand.eiendommer = tilstand.eiendommer.filter((x) => x.tittel !== e.tittel);
              lagre();
              renderFavoritter();
            },
          },
          '✕',
        ),
      ),
    ),
  );
  $('#favoritt-tittel').hidden = !tilstand.eiendommer.length;
}

$('#eiendom-skjema').addEventListener('submit', async (e) => {
  e.preventDefault();
  const f = new FormData(e.target);
  await hentKommuner();
  const knr = tolkKommune(f.get('kommune'));
  if (!knr) return ($('#eiendom-status').textContent = 'Velg kommune fra listen, eller skriv kommunenummeret.');
  sokEiendom({ knr, gnr: f.get('gnr'), bnr: f.get('bnr'), fnr: f.get('fnr') || '' });
});

$('#eiendom-fjern').addEventListener('click', () => {
  eiendomKilde.clear();
  $('#eiendom-status').textContent = '';
});

// ---------- Paneler ----------
function visPanel(id) {
  for (const p of document.querySelectorAll('.panel')) p.hidden = p.id !== id || !p.hidden;
  document.querySelectorAll('.verktoy button[data-panel]').forEach((b) =>
    b.classList.toggle('aktiv', !$('#' + b.dataset.panel).hidden),
  );
  if (id === 'lagpanel' && !$('#lagpanel').hidden) renderLagvelger();
  if (id === 'eiendompanel' && !$('#eiendompanel').hidden) hentKommuner();
}
document.querySelectorAll('[data-panel]').forEach((b) => b.addEventListener('click', () => visPanel(b.dataset.panel)));
document.querySelectorAll('.panel .lukk').forEach((b) => b.addEventListener('click', () => visPanel(null)));

// ---------- Oppstart ----------
tilstand.aktive.forEach(leggTilKartlag);
renderFavoritter();
lastLagoversikter();

if ('serviceWorker' in navigator && import.meta.env.PROD) {
  navigator.serviceWorker.register('./sw.js');
}
