// Lagoversikter (GetCapabilities) fra WMS-tjenestene.
import WMSCapabilities from 'ol/format/WMSCapabilities.js';
import { TJENESTER } from './kilder.js';
import { forklarFeil } from './felles.js';

const CAPS_LAGRING = 'skogbrukskart:caps3:';
const CAPS_GYLDIG_MS = 7 * 24 * 3600 * 1000;

// Rydd bort lagoversikter i gammelt format
for (const k of Object.keys(localStorage)) if (k.startsWith('skogbrukskart:caps:')) localStorage.removeItem(k);

const lopende = {}; // url -> Promise
export const capsData = {}; // url -> data (når hentet)
export const capsFeil = {}; // url -> forklaring
export const tjenesteStatus = {}; // tjeneste-id -> 'laster' | 'ok' | 'feil'

/**
 * @returns {Promise<{lag: {lag, navn, tegnforklaring, sporbar}[], crs: string[],
 *   formater: string[], infoformater: string[]}>}
 */
export function hentLagoversikt(url) {
  if (lopende[url]) return lopende[url];
  if (url.startsWith('beregnet:')) {
    // Lag som regnes ut i appen: ingen tjeneste å spørre
    const t = TJENESTER.find((x) => x.url === url);
    capsData[url] = { lag: t.forslag.map((f) => ({ lag: f.lag, navn: f.navn, tegnforklaring: null, sporbar: true })), crs: ['EPSG:3857'], formater: [], infoformater: [] };
    return (lopende[url] = Promise.resolve(capsData[url]));
  }
  lopende[url] = (async () => {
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
          sporbar: !!lag.queryable,
          rot: lag === caps.Capability.Layer, // hele tjenesten samlet
        });
        egneCrs.forEach((c) => crs.add(c));
      }
      (lag.Layer || []).forEach((l) => gaa(l, egneCrs));
    })(caps.Capability.Layer, []);
    const data = {
      lag: lagliste,
      crs: [...crs],
      formater: caps.Capability?.Request?.GetMap?.Format || [],
      infoformater: caps.Capability?.Request?.GetFeatureInfo?.Format || [],
    };
    localStorage.setItem(CAPS_LAGRING + url, JSON.stringify({ tid: Date.now(), data }));
    capsData[url] = data;
    return data;
  })().catch((feil) => {
    delete lopende[url];
    throw feil;
  });
  return lopende[url];
}

export function velgProjeksjon(caps) {
  if (!caps) return 'EPSG:3857';
  for (const p of ['EPSG:3857', 'EPSG:900913', 'EPSG:25833', 'EPSG:25832', 'EPSG:25835']) {
    if (caps.crs.includes(p)) return p === 'EPSG:900913' ? 'EPSG:3857' : p;
  }
  return 'EPSG:3857';
}

/** Henter lagoversikt for alle tjenester. `vedEndring` kalles etter hver. */
export async function lastLagoversikter(vedEndring) {
  await Promise.all(
    TJENESTER.map(async (t) => {
      tjenesteStatus[t.id] = 'laster';
      try {
        capsData[t.url] = await hentLagoversikt(t.url);
        tjenesteStatus[t.id] = 'ok';
      } catch (e) {
        console.warn('Lagoversikt feilet', t.url, e);
        tjenesteStatus[t.id] = 'feil';
        capsFeil[t.url] = forklarFeil(e);
      }
      vedEndring?.();
    }),
  );
}

export function tomLagoversikter() {
  for (const k of Object.keys(localStorage)) if (k.startsWith(CAPS_LAGRING)) localStorage.removeItem(k);
  for (const o of [lopende, capsData, capsFeil]) for (const k of Object.keys(o)) delete o[k];
}

/** Lesbart navn på et lag: eget navn fra kilder.js, ellers tittel fra tjenesten */
export function lagInfo(url, lagnavn) {
  return capsData[url]?.lag.find((l) => l.lag === lagnavn);
}
