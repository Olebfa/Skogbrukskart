// Trykk i kartet: markør, koordinater, høyde og info fra de aktive lagene.
import VectorLayer from 'ol/layer/Vector.js';
import VectorSource from 'ol/source/Vector.js';
import Feature from 'ol/Feature.js';
import Point from 'ol/geom/Point.js';
import WMSGetFeatureInfo from 'ol/format/WMSGetFeatureInfo.js';
import { Style, Icon, Stroke, Circle as CircleStyle } from 'ol/style.js';
import MultiLineString from 'ol/geom/MultiLineString.js';
import { finnKlikkbart } from './klikkbare.js';

import { HOYDE_API, EIENDOM_PUNKT_API, gardskartLenke, tjenesteForLag } from './kilder.js';
import { sokEiendom, fjernEiendom, eiendomNokkel } from './eiendom.js';
import * as eiendom from './eiendom.js';
import { $, el, tilstand, lagre, modus, formaterKoordinat, melding, UTM_SONER, utmSoneFor, fyll } from './felles.js';
import { map, view } from './kart.js';
import { olLagFor } from './kartlag.js';
import { capsData } from './wms.js';
import { HELNING_URL, helningOgRetning, klasseFor, retningsnavn } from './helning.js';
import { visPanel, vedLukking, lukkPanel } from './panel.js';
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

/** Andre moduler kan ta trykk i kartet først (f.eks. trykk på en observasjon). fn(e) → true hvis håndtert */
const fangere = [];
export const fangKlikk = (fn) => fangere.push(fn);

map.on('singleclick', (e) => {
  if (modus.aktiv) return;
  if (fangere.some((fn) => fn(e))) return;
  // Trykk på en tegnet strek, et spor eller en vist grense (10 px slingringsmonn)
  const treff = finnKlikkbart(e.coordinate, 10 * view.getResolution());
  if (treff) return visObjekt(treff, e.coordinate);
  visPunkt(e.coordinate);
});

// Uthevingen av objektet som vises i panelet
const uthevKilde = new VectorSource();
map.addLayer(
  new VectorLayer({
    source: uthevKilde,
    zIndex: 290,
    style: new Style({
      stroke: new Stroke({ color: 'rgba(0,122,255,0.55)', width: 10 }),
      image: new CircleStyle({ radius: 13, stroke: new Stroke({ color: 'rgba(0,122,255,0.6)', width: 5 }) }),
    }),
  }),
);

vedLukking('infopanel', () => {
  markorKilde.clear();
  uthevKilde.clear();
});

const settTittel = (tekst) => ($('#infopanel .panel-topp h2').textContent = tekst);

/** Viser info om et trykket objekt (tegning, spor, grense) med knapper for å fjerne det */
function visObjekt({ feature, def }, koord) {
  ++teller;
  markorKilde.clear();
  uthevKilde.clear();
  const g = feature.getGeometry();
  // Uthev streken (for flater: kanten)
  uthevKilde.addFeature(new Feature(/Polygon/.test(g.getType()) ? new MultiLineString(g.getType() === 'Polygon' ? g.getCoordinates() : g.getCoordinates().flat()) : g.clone()));
  const lukk = () => lukkPanel();
  settTittel(def.tittel(feature));
  fyll(
    $('#infopanel-innhold'),
    ...def.innhold(feature, lukk),
    el('div', { class: 'objektbunn' }, el('button', { class: 'lenkeknapp liten', onclick: () => visPunkt(koord) }, 'Vis punktinfo her i stedet')),
  );
  visPanel('infopanel', { veksle: false });
}

export function visPunkt(koord) {
  const id = ++teller;
  markorKilde.clear();
  uthevKilde.clear();
  settTittel('Punkt');
  markorKilde.addFeature(new Feature(new Point(koord)));
  let k = formaterKoordinat(koord);
  const hoyde = el('span', { class: 'dempet' }, 'henter …');
  const utmTekst = el('span', {}, k.utm);
  const grader = el('div', { class: 'liten dempet' }, k.grader);

  // Sonevalg: «auto» følger lengdegraden, ellers fast sone
  const autoSone = utmSoneFor(k.lon);
  const sonevalg = el(
    'select',
    {
      class: 'sonevalg',
      'aria-label': 'UTM-sone',
      onchange: (e) => {
        tilstand.utmSone = e.target.value === 'auto' ? 'auto' : Number(e.target.value);
        lagre();
        k = formaterKoordinat(koord);
        utmTekst.textContent = k.utm;
      },
    },
    el('option', { value: 'auto' }, `UTM ${autoSone} (auto)`),
    UTM_SONER.map((z) => el('option', { value: String(z) }, `UTM ${z}`)),
  );
  sonevalg.value = String(tilstand.utmSone ?? 'auto');

  const kopier = el(
    'button',
    {
      class: 'ikonknapp',
      'aria-label': 'Kopier koordinater',
      onclick: async () => {
        try {
          await navigator.clipboard.writeText(`${k.utm} (UTM${k.sone}, EUREF89) / ${k.grader}`);
          melding('Koordinatene er kopiert.');
        } catch {
          melding('Klarte ikke å kopiere.');
        }
      },
    },
    ikon('kopier'),
  );

  const lagboks = el('div', { class: 'infolag' });
  const eiendomboks = el('div', { class: 'punkteiendom liten' }, el('span', { class: 'dempet' }, 'Eiendom: henter …'));
  fyll($('#infopanel-innhold'), 
    el(
      'div',
      { class: 'koordinater' },
      el('div', { class: 'rad' }, el('div', {}, el('div', { class: 'utmrad' }, utmTekst, sonevalg), grader), kopier),
      el('div', { class: 'liten' }, 'Høyde: ', hoyde),
    ),
    eiendomboks,
    ...(handlinger.length ? [el('div', { class: 'punkthandlinger' }, handlinger.map((fn) => fn(koord)))] : []),
    lagboks,
  );
  visPanel('infopanel', { veksle: false });

  hentEiendom(k).then((e) => {
    if (id !== teller) return;
    fyll(eiendomboks, ...visEiendom(e));
  });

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
      el('section', { class: 'infoseksjon' }, el('h3', {}, a.navn, el('span', { class: 'dempet' }, ` · ${tjenesteForLag(a.url, a.lag)?.navn || ''}`)), innhold),
    );
    hentInfo(a, koord).then((resultat) => {
      if (id !== teller) return;
      innhold.className = 'liten';
      fyll(innhold, ...visResultat(resultat));
    });
  }
}

async function hentEiendom({ lat, lon }) {
  try {
    const svar = await medTidsavbrudd(`${EIENDOM_PUNKT_API}?koordsys=4258&nord=${lat}&ost=${lon}&radius=1&treffPerSide=5`);
    if (!svar.ok) return { feil: true };
    const data = await svar.json();
    const treff = (data.eiendom || []).sort((a, b) => (a.meterFraPunkt ?? 0) - (b.meterFraPunkt ?? 0))[0];
    if (!treff) return null;
    return {
      knr: treff.kommunenummer,
      gnr: String(treff.gardsnummer),
      bnr: String(treff.bruksnummer),
      fnr: String(treff.festenummer || 0),
      snr: treff.seksjonsnummer || 0,
    };
  } catch {
    return { feil: true };
  }
}

function visEiendom(e) {
  if (!e) return [el('span', { class: 'dempet' }, 'Eiendom: ingen registrert eiendom her')];
  if (e.feil) return [el('span', { class: 'dempet' }, 'Eiendom: oppslaget feilet')];
  const tekst = `${e.gnr}/${e.bnr}${e.fnr !== '0' ? '/' + e.fnr : ''}${e.snr ? '/' + e.snr : ''}`;
  const nokkel = eiendomNokkel(e);
  const grenseknapp = el('button', { class: 'sekundaerknapp liten' });
  const oppdater = () => (grenseknapp.textContent = eiendom.vistEiendom === nokkel ? 'Skjul grensene' : 'Vis grensene');
  grenseknapp.onclick = async () => {
    if (eiendom.vistEiendom === nokkel) fjernEiendom();
    else {
      grenseknapp.textContent = 'Henter …';
      await sokEiendom(e);
    }
    oppdater();
  };
  oppdater();
  const gardskart = el('a', { class: 'sekundaerknapp liten', target: '_blank', rel: 'noopener' }, 'Gårdskart ↗');
  const settLenke = () => (gardskart.href = gardskartLenke(e, 'landbrukseiendom', { alle: tilstand.alleTilknyttede }));
  settLenke();
  const alleBoks = el('input', {
    type: 'checkbox',
    checked: !!tilstand.alleTilknyttede,
    onchange: async (ev) => {
      eiendom.settAlleTilknyttede(ev.target.checked);
      settLenke();
      // Vises grensene allerede, vis dem på nytt med eller uten de tilknyttede
      if (eiendom.vistEiendom === nokkel) {
        grenseknapp.textContent = 'Henter …';
        await sokEiendom(e);
        oppdater();
      }
    },
  });
  const landbruk = el('div', { class: 'liten dempet' });
  eiendom.hentTilknyttede(e).then((liste) => {
    if (!liste?.length || liste.length < 2) return;
    const egen = eiendomNokkel(e);
    landbruk.textContent = `Del av landbrukseiendom med ${liste.length} grunneiendommer: ${liste
      .map((x) => `${x.gnr}/${x.bnr}${x.fnr !== '0' ? '/' + x.fnr : ''}${eiendomNokkel(x) === egen ? ' (denne)' : ''}${x.knr !== e.knr ? ` (kommune ${x.knr})` : ''}`)
      .join(', ')}`;
  });
  return [
    el('div', {}, 'Eiendom: ', el('strong', {}, `gnr/bnr ${tekst}`), el('span', { class: 'dempet' }, ` · kommune ${e.knr}`)),
    landbruk,
    el('div', { class: 'smaa-knapper' }, gardskart, grenseknapp, el('a', { class: 'liten', href: gardskartLenke(e), target: '_blank', rel: 'noopener' }, 'bare grunneiendommen ↗')),
    el('label', { class: 'avkrysning liten' }, alleBoks, ' Alle tilknyttede eiendommer'),
  ];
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
  if (a.url === HELNING_URL) return hentHelning(koord, a.lag);
  const caps = capsData[a.url];
  const laginfo = caps?.lag.find((l) => l.lag === a.lag);
  if (laginfo && !laginfo.sporbar) return { melding: 'Dette laget gir ikke informasjon om punkter.' };
  // NIBIO har egne HTML-maler med norske feltnavn og uten tekniske felt
  const nibioHtml = a.url.includes('wms.nibio.no') && (!caps?.infoformater?.length || caps.infoformater.includes('text/html'));
  const format = nibioHtml
    ? 'text/html'
    : (caps?.infoformater?.length ? FORMATER.find((f) => caps.infoformater.includes(f)) : null) || 'application/vnd.ogc.gml';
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

async function hentHelning(koord, lag) {
  try {
    const svar = await helningOgRetning(koord);
    if (svar == null) return { melding: 'Ingen høydedata i dette punktet.' };
    const p = svar.prosent;
    const retning = p < 2 ? 'Flatt, ingen tydelig fallretning.' : `Heller ned mot ${retningsnavn(svar.retning)} (${Math.round(svar.retning)}°).`;
    if (lag === 'fallretning') return { elementer: [el('div', {}, retning, el('span', { class: 'dempet' }, ` Helning ${Math.round(p)} %.`))] };
    const k = klasseFor(p);
    const grader = (Math.atan(p / 100) * 180) / Math.PI;
    return {
      elementer: [
        el(
          'div',
          { class: 'helning-info' },
          el('span', { class: 'helning-farge', style: `background: rgba(${k.farge},${k.alfa})` }),
          el('strong', {}, `${Math.round(p)} % `),
          el('span', { class: 'dempet' }, `(${Math.round(grader)}°) · klasse ${k.klasse}, ${k.navn.toLowerCase()}`),
        ),
        el('div', {}, k.tekst),
        el('div', {}, retning),
        el('div', { class: 'dempet' }, 'Målt over 10 m i terrenget. Bæreevne, stein og ujevnheter avgjør også om det er kjørbart.'),
      ],
    };
  } catch {
    return { melding: 'Fikk ikke hentet høydedata fra Kartverket.' };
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
  return tolkHtml(tekst);
}

/** HTML leses som data, aldri som HTML: tabeller blir egenskaper, resten tekst */
export function tolkHtml(tekst) {
  const dok = new DOMParser().parseFromString(tekst, 'text/html');
  const objekter = [];
  for (const tabell of dok.querySelectorAll('table')) {
    const o = {};
    for (const rad of tabell.querySelectorAll('tr')) {
      const celler = [...rad.children].filter((c) => c.tagName === 'TD' || c.tagName === 'TH');
      if (celler.length < 2) continue;
      const nokkel = celler[0].textContent.trim();
      const verdi = celler.slice(1).map((c) => c.textContent.trim()).join(' ').trim();
      if (nokkel && verdi) o[nokkel] = verdi;
    }
    if (Object.keys(o).length) objekter.push(o);
  }
  if (objekter.length) return { objekter };
  const skript = tolkSr16(tekst);
  if (skript) return skript;
  const ren = dok.body?.textContent.replace(/\s+/g, ' ').trim();
  return ren ? { tekst: ren } : { objekter: [] };
}

const SR16_TRESLAG = { 1: 'Gran', 2: 'Furu', 3: 'Lauv' };

/**
 * SR16 svarer med et lite skript: if (verdi == 9999) {…} else { document.write("Navn: verdi") }.
 * Skriptet kjøres ikke; tekstene i riktig gren plukkes ut.
 */
function tolkSr16(tekst) {
  const blokker = [...tekst.matchAll(/if\s*\(\s*(-?[\d.]+)\s*==\s*9999\s*\)\s*\{([\s\S]*?)\}\s*else\s*\{([\s\S]*?)\}/g)];
  if (!blokker.length) return null;
  // Rasterlag svarer med samme celle flere ganger: bruk bare den første
  const [, verdi, , ellers] = blokker[0];
  if (Number(verdi) === 9999) return { objekter: [{ Verdi: 'Ikke relevant (ikke skog)' }] };
  // Tekstene i document.write("…") er HTML-biter; sett dem sammen og les dem som tabell
  const html = [...ellers.matchAll(/document\.write\(\s*"([^"]*)"\s*\)/g)].map((m) => m[1]).join('');
  const dok = new DOMParser().parseFromString(`<table>${html}</table>`, 'text/html');
  const o = {};
  const rader = [...dok.querySelectorAll('tr')];
  const linjer = rader.length
    ? rader.map((r) => [...r.children].map((c) => c.textContent.trim()))
    : dok.body.textContent.split(/\n|(?=\s[A-ZÆØÅ][^:]{2,40}:)/).map((t) => t.split(':').map((x) => x.trim()));
  for (let [navn, v] of linjer) {
    if (!navn || !v) continue;
    navn = navn.replace(/:$/, '');
    if (/TRESLAG$/i.test(navn)) {
      navn = 'Treslag';
      v = SR16_TRESLAG[v] || v;
    }
    o[navn] = v;
  }
  return { objekter: Object.keys(o).length ? [o] : [] };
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
  if (r.elementer) return r.elementer;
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
