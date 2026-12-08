// Trykk i kartet: markør, koordinater, høyde og info fra de aktive lagene.
import VectorLayer from 'ol/layer/Vector.js';
import VectorSource from 'ol/source/Vector.js';
import Feature from 'ol/Feature.js';
import Point from 'ol/geom/Point.js';
import WMSGetFeatureInfo from 'ol/format/WMSGetFeatureInfo.js';
import { Style, Icon } from 'ol/style.js';

import { HOYDE_API } from './kilder.js';
import { $, el, tilstand, modus, formaterKoordinat, melding } from './felles.js';
import { map, view } from './kart.js';
import { olLagFor, tjenesteFor } from './kartlag.js';
import { capsData } from './wms.js';
import { visPanel, vedLukking } from './panel.js';
import { ikon } from './ikoner.js';

const NAL_SVG =
  'data:image/svg+xml;charset=utf-8,' +
  encodeURIComponent(
    '<svg xmlns="http://www.w3.org/2000/svg" width="36" height="48" viewBox="0 0 36 48">' +
      '<path d="M18 1C8.6 1 1 8.6 1 18c0 12.8 17 29 17 29s17-16.2 17-29C35 8.6 27.4 1 18 1Z" fill="#e53935" stroke="#fff" stroke-width="2"/>' +
      '<circle cx="18" cy="18" r="6.5" fill="#fff"/></svg>',
  );

const markorKilde = new VectorSource();
map.addLayer(
  new VectorLayer({
    source: markorKilde,
    zIndex: 300,
    style: new Style({ image: new Icon({ src: NAL_SVG, anchor: [0.5, 1], scale: 0.8 }) }),
  }),
);

/** Ekstern hendelse: andre moduler kan legge til knapper for punktet (f.eks. observasjon) */
const handlinger = [];
export const leggTilPunkthandling = (fn) => handlinger.push(fn);

let teller = 0;

map.on('singleclick', (e) => {
  if (modus.aktiv) return;
  visPunkt(e.coordinate);
});

vedLukking('infopanel', () => markorKilde.clear());

export function visPunkt(koord) {
  const id = ++teller;
  markorKilde.clear();
  markorKilde.addFeature(new Feature(new Point(koord)));
  const k = formaterKoordinat(koord);
  const hoyde = el('span', { class: 'dempet' }, 'henter …');

  const kopier = el(
    'button',
    {
      class: 'ikonknapp',
      'aria-label': 'Kopier koordinater',
      onclick: async () => {
        try {
          await navigator.clipboard.writeText(`${k.utm} (UTM33) / ${k.grader}`);
          melding('Koordinatene er kopiert.');
        } catch {
          melding('Klarte ikke å kopiere.');
        }
      },
    },
    ikon('kopier'),
  );

  const lagboks = el('div', { class: 'infolag' });
  $('#infopanel-innhold').replaceChildren(
    el(
      'div',
      { class: 'koordinater' },
      el('div', { class: 'rad' }, el('div', {}, el('div', {}, k.utm, el('span', { class: 'liten dempet' }, '  UTM33')), el('div', { class: 'liten dempet' }, k.grader)), kopier),
      el('div', { class: 'liten' }, 'Høyde: ', hoyde),
    ),
    ...(handlinger.length ? [el('div', { class: 'punkthandlinger' }, handlinger.map((fn) => fn(koord)))] : []),
    lagboks,
  );
  visPanel('infopanel', { veksle: false });

  hentHoyde(k).then((z) => {
    if (id !== teller) return;
    hoyde.className = '';
    hoyde.textContent = z == null ? 'ukjent' : `${Math.round(z)} moh.`;
  });

  const synlige = [...tilstand.aktive].reverse().filter((a) => a.synlig !== false && olLagFor(a));
  if (!synlige.length) {
    lagboks.append(el('p', { class: 'liten dempet' }, 'Slå på kartlag for å se informasjon om punktet.'));
    return;
  }
  for (const a of synlige) {
    const innhold = el('div', { class: 'liten dempet' }, 'henter …');
    lagboks.append(
      el('section', { class: 'infoseksjon' }, el('h3', {}, a.navn, el('span', { class: 'dempet' }, ` · ${tjenesteFor(a.url)?.navn || ''}`)), innhold),
    );
    hentInfo(a, koord).then((resultat) => {
      if (id !== teller) return;
      innhold.className = 'liten';
      innhold.replaceChildren(...visResultat(resultat));
    });
  }
}

async function hentHoyde({ lat, lon }) {
  try {
    const svar = await medTidsavbrudd(`${HOYDE_API}?koordsys=4258&nord=${lat}&ost=${lon}&geojson=false`);
    const data = await svar.json();
    return data?.punkter?.[0]?.z ?? null;
  } catch {
    return null;
  }
}

const FORMATER = ['application/geo+json', 'application/json', 'application/vnd.ogc.gml', 'application/vnd.ogc.gml/3.1.1', 'text/xml', 'text/plain', 'text/html'];

async function hentInfo(a, koord) {
  const caps = capsData[a.url];
  const laginfo = caps?.lag.find((l) => l.lag === a.lag);
  if (laginfo && !laginfo.sporbar) return { melding: 'Dette laget gir ikke informasjon om punkter.' };
  const format = (caps?.infoformater?.length ? FORMATER.find((f) => caps.infoformater.includes(f)) : null) || 'application/vnd.ogc.gml';
  const url = olLagFor(a)
    .getSource()
    .getFeatureInfoUrl(koord, view.getResolution(), 'EPSG:3857', { INFO_FORMAT: format, FEATURE_COUNT: 5 });
  if (!url) return { melding: 'Kunne ikke lage forespørsel.' };
  try {
    const svar = await medTidsavbrudd(url);
    if (!svar.ok) return { melding: `Tjenesten svarte med feil (HTTP ${svar.status}).` };
    const tekst = await svar.text();
    return tolk(tekst, format);
  } catch (e) {
    return { melding: e.name === 'AbortError' ? 'Tjenesten svarte ikke i tide.' : 'Tjenesten tillot ikke oppslaget (CORS) eller svarte ikke.' };
  }
}

const SKJULTE = new Set(['geometry', 'boundedBy', 'msGeometry', 'the_geom', 'shape', 'gml_id']);

function tolk(tekst, format) {
  if (/ServiceException/i.test(tekst)) return { melding: 'Tjenesten svarte med en feilmelding.' };
  if (format.includes('json')) {
    const data = JSON.parse(tekst);
    return { objekter: (data.features || []).map((f) => rensEgenskaper(f.properties || {})) };
  }
  if (format.includes('gml') || format === 'text/xml') {
    const objekter = new WMSGetFeatureInfo().readFeatures(tekst).map((f) => rensEgenskaper(f.getProperties()));
    return { objekter };
  }
  if (format === 'text/plain') return { objekter: tolkTekst(tekst) };
  // HTML: vis bare teksten, aldri som HTML
  const ren = new DOMParser().parseFromString(tekst, 'text/html').body.textContent.trim();
  return ren ? { tekst: ren } : { objekter: [] };
}

function rensEgenskaper(egenskaper) {
  const ut = Object.fromEntries(
    Object.entries(egenskaper).filter(([k, v]) => !SKJULTE.has(k) && v != null && v !== '' && typeof v !== 'object'),
  );
  // Slå sammen kode og beskrivelse: «artype 30» + «artype_beskrivelse Skog» → «artype: Skog (30)»
  for (const k of Object.keys(ut)) {
    const besk = Object.keys(ut).find((b) => b.toLowerCase() === `${k.toLowerCase()}_beskrivelse`);
    if (besk) {
      ut[k] = `${ut[besk]} (${ut[k]})`;
      delete ut[besk];
    }
  }
  return ut;
}

/** MapServer text/plain: «Feature 1:» etterfulgt av «  navn = 'verdi'» */
function tolkTekst(tekst) {
  const objekter = [];
  let gjeldende = null;
  for (const linje of tekst.split('\n')) {
    if (/^\s*Feature\s+\d+/i.test(linje)) objekter.push((gjeldende = {}));
    const m = linje.match(/^\s+([^=]+?)\s*=\s*'?(.*?)'?\s*$/);
    if (m && gjeldende && !SKJULTE.has(m[1])) gjeldende[m[1]] = m[2];
  }
  return objekter;
}

function visResultat(r) {
  if (r.melding) return [el('span', { class: 'dempet' }, r.melding)];
  if (r.tekst) return [el('pre', { class: 'infotekst' }, r.tekst.slice(0, 2000))];
  if (!r.objekter?.length) return [el('span', { class: 'dempet' }, 'Ingen data i dette punktet.')];
  return r.objekter.slice(0, 5).map((o) =>
    el(
      'table',
      { class: 'egenskaper' },
      el(
        'tbody',
        {},
        Object.entries(o)
          .slice(0, 25)
          .map(([k, v]) => el('tr', {}, el('th', {}, penNokkel(k)), el('td', {}, String(v)))),
      ),
    ),
  );
}

const penNokkel = (k) => {
  const t = k.replace(/_/g, ' ').trim();
  return t.charAt(0).toUpperCase() + t.slice(1);
};

function medTidsavbrudd(url, ms = 12000) {
  const kontroll = new AbortController();
  const t = setTimeout(() => kontroll.abort(), ms);
  return fetch(url, { signal: kontroll.signal }).finally(() => clearTimeout(t));
}
