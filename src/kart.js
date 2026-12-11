// Kartet: visning, bakgrunnskart og berøringsstyring.
import Map from 'ol/Map.js';
import View from 'ol/View.js';
import TileLayer from 'ol/layer/Tile.js';
import LayerGroup from 'ol/layer/Group.js';
import XYZ from 'ol/source/XYZ.js';
import TileWMS from 'ol/source/TileWMS.js';
import { fromLonLat, toLonLat } from 'ol/proj.js';
import { defaults as defaultControls, Attribution, Rotate, ScaleLine } from 'ol/control.js';
import { defaults as defaultInteractions } from 'ol/interaction.js';

import { BAKGRUNNSKART } from './kilder.js';
import { tilstand, lagre, melding, forklarFeil } from './felles.js';
import { hentLagoversikt, velgProjeksjon } from './wms.js';
import { lagFlisLaster } from './flisfyll.js';

// Esri-flyfoto: der et zoomnivå mangler, forstørres et grovere bilde i stedet for den grå «Map data not yet available»-flisen
const xyz = (url, b) =>
  new XYZ({ url, maxZoom: b.maksZoom, attributions: b.kilde, crossOrigin: null, ...(/World_Imagery/.test(url) && { tileLoadFunction: lagFlisLaster(url) }) });
const flislag = (url, b) => new TileLayer({ source: xyz(url, b) });

// Hvert bakgrunnskart er ett lag, eller en gruppe (flyfoto + veier og navn) for hybridkart
export const bakgrunnslag = BAKGRUNNSKART.map((b) => {
  const synlig = b.id === tilstand.bakgrunn;
  if (b.overlegg)
    return new LayerGroup({ visible: synlig, properties: { id: b.id }, layers: [b.url, ...b.overlegg].map((u) => flislag(u, b)) });
  return new TileLayer({
    visible: synlig,
    source: b.url ? xyz(b.url, b) : null,
    properties: { id: b.id },
  });
});

export const view = new View({
  center: fromLonLat(tilstand.senter),
  zoom: tilstand.zoom,
  maxZoom: 20,
});

export const map = new Map({
  target: 'kart',
  layers: bakgrunnslag,
  view,
  controls: defaultControls({ attribution: false, rotate: false, zoom: false }).extend([
    new Attribution({ collapsible: true, collapsed: true }),
    // Kompass: vises bare når kartet er rotert, trykk for å snu mot nord
    new Rotate({ autoHide: true, label: '▲', tipLabel: 'Nord opp' }),
    // Målestokk oppe til venstre (over merkelappene), så panelene ikke dekker den
    new ScaleLine({ units: 'metric', minWidth: 56, maxWidth: 110, className: 'malestokk', target: document.getElementById('merker') }),
  ]),
  // Én finger: flytt. To fingre: zoom og roter. Dobbelttrykk: zoom inn.
  interactions: defaultInteractions({ pinchZoom: true, pinchRotate: true, doubleClickZoom: true, dragPan: true }),
});

if (import.meta.env.DEV) window.kart = map;

map.on('moveend', () => {
  tilstand.senter = toLonLat(view.getCenter());
  tilstand.zoom = view.getZoom();
  lagre();
});

export function velgBakgrunn(id) {
  tilstand.bakgrunn = id;
  lagre();
  bakgrunnslag.forEach((l) => l.setVisible(l.get('id') === id));
  const valgt = bakgrunnslag.find((l) => l.get('id') === id);
  if (valgt?.get('feil')) melding(valgt.get('feil'), 8000);
}

// ---------- Berøring ----------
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
// Bare to raske trykk på samme element regnes som dobbelttrykk, ellers
// ville f.eks. «Ferdig» rett etter et trykk i kartet blitt slukt.
let sisteTrykk = { tid: 0, mal: null };
document.addEventListener(
  'touchend',
  (e) => {
    const naa = Date.now();
    if (naa - sisteTrykk.tid < 300 && e.target === sisteTrykk.mal && !e.target.closest('#kart, input, select, textarea')) e.preventDefault();
    sisteTrykk = { tid: naa, mal: e.target };
  },
  { passive: false },
);

// ---------- WMS-bakgrunn ----------
// Lagnavn, projeksjon og bildeformat leses fra tjenesten. Hvis lagoversikten
// ikke kan leses, prøves navnene i `b.wms.lag`.
export const bakgrunnStatus = {}; // id -> tekst for feilsøking

export async function lastWmsBakgrunner() {
  BAKGRUNNSKART.forEach((b, i) => b.wms && lastWmsBakgrunn(bakgrunnslag[i], b));
}

async function lastWmsBakgrunn(lag, b) {
  let caps = null;
  let capsFeil = null;
  try {
    caps = await hentLagoversikt(b.wms.url);
  } catch (e) {
    capsFeil = forklarFeil(e);
  }
  let kandidater;
  if (caps) {
    const navn = caps.lag.map((l) => l.lag);
    const foretrukket = b.wms.lag.filter((l) => navn.includes(l));
    const lignende = caps.lag.filter((l) => /orto|nib|foto|bilde/i.test(l.lag + ' ' + l.navn)).map((l) => l.lag);
    kandidater = [...new Set([...foretrukket, ...lignende, navn[0]])].filter(Boolean).slice(0, 3);
  } else {
    kandidater = b.wms.lag;
  }
  const format = caps?.formater?.includes('image/jpeg')
    ? 'image/jpeg'
    : caps?.formater?.find((f) => f === 'image/png') || caps?.formater?.[0] || 'image/jpeg';
  const projeksjoner = caps ? [velgProjeksjon(caps)] : ['EPSG:3857', 'EPSG:25833'];
  const forsok = kandidater.flatMap((l) => projeksjoner.map((p) => ({ lag: l, projeksjon: p })));
  bakgrunnStatus[b.id] =
    `${caps ? `Lagoversikt OK (${caps.lag.length} lag)` : `Lagoversikt feilet: ${capsFeil}`}. ` +
    `Prøver: ${forsok.map((f) => `${f.lag} (${f.projeksjon})`).join(', ')}`;

  const prov = (i) => {
    const { lag: lagnavn, projeksjon } = forsok[i];
    const kilde = new TileWMS({
      url: b.wms.url,
      params: { LAYERS: lagnavn, FORMAT: format, VERSION: '1.3.0' },
      projection: projeksjon,
      attributions: b.kilde,
      crossOrigin: null,
    });
    let ok = 0;
    let feil = 0;
    kilde.on('tileloadend', () => {
      if (++ok === 1) bakgrunnStatus[b.id] += ` → virker med ${lagnavn} (${projeksjon})`;
    });
    kilde.on('tileloaderror', () => {
      if (ok || ++feil !== 4) return;
      if (i + 1 < forsok.length) return lag.setSource(prov(i + 1));
      bakgrunnStatus[b.id] += ' → ingen bilder lastet';
      lag.set('feil', `Klarte ikke å laste ${b.navn.toLowerCase()}. Se «Feilsøking» nederst i lagmenyen.`);
      if (lag.getVisible()) melding(lag.get('feil'), 8000);
    });
    return kilde;
  };
  lag.setSource(prov(0));
}
