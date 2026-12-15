// Aktive kartlag (WMS-lag lagt oppå bakgrunnskartet).
import TileLayer from 'ol/layer/Tile.js';
import TileWMS from 'ol/source/TileWMS.js';

import { TJENESTER, lagnavn } from './kilder.js';
import { tilstand, lagre, melding } from './felles.js';
import { map, view } from './kart.js';
import { hentLagoversikt, velgProjeksjon, capsData } from './wms.js';
import { HELNING_URL, lagHelningslag, lagPillag, vedHelningsfeil, tegnforklaring as helningForklaring, pilforklaring, MIN_ZOOM as HELNING_MIN_ZOOM } from './helning.js';

const nokkel = (url, lag) => `${url}|${lag}`;
const olLag = {}; // nokkel -> TileLayer
const lyttere = new Set();

export const vedEndring = (fn) => lyttere.add(fn);
const varsle = () => lyttere.forEach((fn) => fn());

export const erAktiv = (url, lag) => tilstand.aktive.some((a) => a.url === url && a.lag === lag);
export const olLagFor = (a) => olLag[nokkel(a.url, a.lag)];
export const tjenesteFor = (url) => TJENESTER.find((t) => t.url === url);

vedHelningsfeil(() => melding('Fikk ikke hentet høydedata fra Kartverket. Sjekk nettforbindelsen, eller prøv igjen om litt.', 5000));

function oppdaterRekkefolge() {
  tilstand.aktive.forEach((a, i) => olLagFor(a)?.setZIndex(10 + i));
}

async function leggTilIKart(a) {
  const k = nokkel(a.url, a.lag);
  if (olLag[k]) return;
  let caps = null;
  try {
    caps = await hentLagoversikt(a.url);
  } catch {
    /* bruk standard projeksjon */
  }
  if (!erAktiv(a.url, a.lag) || olLag[k]) return; // slått av mens vi ventet
  const lag = a.url === HELNING_URL ? (a.lag === 'fallretning' ? lagPillag(a) : lagHelningslag(a)) : new TileLayer({
    opacity: a.opasitet ?? 0.7,
    visible: a.synlig !== false,
    source: new TileWMS({
      url: a.url,
      params: { LAYERS: a.lag, FORMAT: 'image/png', TRANSPARENT: true, VERSION: '1.3.0' },
      projection: velgProjeksjon(caps),
      attributions: a.kilde,
      crossOrigin: null,
      transition: 0,
    }),
  });
  let feil = 0;
  lag.getSource().on('tileloaderror', () => {
    if (++feil === 3) melding(`Klarte ikke å laste «${a.navn}». Tjenesten svarer ikke, eller lagnavnet er feil.`);
  });
  olLag[k] = lag;
  map.addLayer(lag);
  oppdaterRekkefolge();
}

export function slaaPaa(tjeneste, lag, navn) {
  if (erAktiv(tjeneste.url, lag)) return;
  if (tjeneste.url === HELNING_URL && view.getZoom() < HELNING_MIN_ZOOM) melding('Zoom inn for å se laget. Det vises fra kommunenivå og innover.', 4500);
  const a = { url: tjeneste.url, lag, navn, kilde: tjeneste.kilde, opasitet: lag === 'fallretning' ? 0.9 : 0.7, synlig: true };
  tilstand.aktive.push(a);
  lagre();
  leggTilIKart(a);
  varsle();
}

export function slaaAv(url, lag) {
  const k = nokkel(url, lag);
  tilstand.aktive = tilstand.aktive.filter((a) => !(a.url === url && a.lag === lag));
  lagre();
  if (olLag[k]) {
    map.removeLayer(olLag[k]);
    delete olLag[k];
  }
  oppdaterRekkefolge();
  varsle();
}

export function veksle(tjeneste, lag, navn) {
  if (erAktiv(tjeneste.url, lag)) slaaAv(tjeneste.url, lag);
  else slaaPaa(tjeneste, lag, navn);
}

export function settSynlig(a, synlig) {
  a.synlig = synlig;
  olLagFor(a)?.setVisible(synlig);
  lagre();
  varsle();
}

export function settOpasitet(a, verdi) {
  a.opasitet = verdi;
  olLagFor(a)?.setOpacity(verdi);
  lagre();
}

/** Flytt et lag opp (+1, tegnes over) eller ned (-1) */
export function flytt(a, retning) {
  const i = tilstand.aktive.indexOf(a);
  const j = i + retning;
  if (i < 0 || j < 0 || j >= tilstand.aktive.length) return;
  [tilstand.aktive[i], tilstand.aktive[j]] = [tilstand.aktive[j], tilstand.aktive[i]];
  lagre();
  oppdaterRekkefolge();
  varsle();
}

export function fjernAlle() {
  for (const a of [...tilstand.aktive]) slaaAv(a.url, a.lag);
}

export function tegnforklaringUrl(a) {
  if (a.url === HELNING_URL) return a.lag === 'fallretning' ? pilforklaring() : helningForklaring();
  const fraCaps = capsData[a.url]?.lag.find((l) => l.lag === a.lag)?.tegnforklaring;
  if (fraCaps) return fraCaps;
  return (
    `${a.url}?SERVICE=WMS&REQUEST=GetLegendGraphic&VERSION=1.3.0` +
    `&FORMAT=image/png&SLD_VERSION=1.1.0&LAYER=${encodeURIComponent(a.lag)}`
  );
}

export function lastAktiveLag() {
  // Oppdater navn på lagrede lag hvis de har fått nye navn i kilder.js
  for (const a of tilstand.aktive) a.navn = lagnavn(a.url, a.lag) || a.navn;
  tilstand.aktive.forEach(leggTilIKart);
}
