// Eiendomsoppslag på kommune/gnr/bnr/fnr med grenser, areal og lagrede eiendommer.
import VectorLayer from 'ol/layer/Vector.js';
import VectorSource from 'ol/source/Vector.js';
import GeoJSON from 'ol/format/GeoJSON.js';
import { Style, Fill, Stroke, Circle as CircleStyle } from 'ol/style.js';
import { getArea } from 'ol/sphere.js';

import { EIENDOM_API, KOMMUNE_API, gardskartLenke } from './kilder.js';
import { $, el, tilstand, lagre, formaterAreal } from './felles.js';
import { map, view } from './kart.js';
import { vedApning } from './panel.js';

const eiendomKilde = new VectorSource();
map.addLayer(
  new VectorLayer({
    source: eiendomKilde,
    zIndex: 100,
    style: new Style({
      stroke: new Stroke({ color: '#ff2d55', width: 3 }),
      fill: new Fill({ color: 'rgba(255,45,85,0.08)' }),
      image: new CircleStyle({ radius: 7, fill: new Fill({ color: '#ff2d55' }), stroke: new Stroke({ color: '#fff', width: 2 }) }),
    }),
  }),
);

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

/** Nøkkel for eiendommen som vises i kartet nå (eller null) */
export let vistEiendom = null;
export const eiendomNokkel = ({ knr, gnr, bnr, fnr }) => `${knr}-${gnr}/${bnr}/${fnr || 0}`;

/** Fjerner eiendomsgrensene fra kartet */
export function fjernEiendom() {
  eiendomKilde.clear();
  vistEiendom = null;
  const status = $('#eiendom-status');
  if (status) status.textContent = '';
}

export async function sokEiendom({ knr, gnr, bnr, fnr }) {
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
      return false;
    }
    eiendomKilde.clear();
    eiendomKilde.addFeatures(objekter);
    vistEiendom = eiendomNokkel({ knr, gnr, bnr, fnr });
    view.fit(eiendomKilde.getExtent(), { padding: [60, 40, 60, 40], maxZoom: 17, duration: 600 });

    const flater = objekter.filter((f) => /Polygon/.test(f.getGeometry().getType()));
    const areal = flater.reduce((s, f) => s + getArea(f.getGeometry()), 0);
    const id = { knr, gnr, bnr, fnr: fnr || '0' };
    const tittel = `${knr}-${gnr}/${bnr}${fnr && fnr !== '0' ? '/' + fnr : ''}`;
    status.replaceChildren(
      el('strong', {}, `Eiendom ${tittel}`),
      el('br'),
      flater.length
        ? `${flater.length} teig${flater.length > 1 ? 'er' : ''}, ca. ${formaterAreal(areal)}`
        : 'Fant bare et punkt for eiendommen, ikke grensene.',
      el('br'),
      el('a', { href: gardskartLenke(id, 'landbrukseiendom'), target: '_blank', rel: 'noopener' }, 'Åpne i Gårdskart ↗'),
      ' · ',
      el('a', { href: gardskartLenke(id), target: '_blank', rel: 'noopener' }, 'bare denne grunneiendommen ↗'),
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
    return true;
  } catch (e) {
    console.warn('Eiendomsoppslag feilet', e);
    status.textContent = 'Oppslaget feilet. Sjekk nettforbindelsen og prøv igjen.';
    return false;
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

$('#eiendom-fjern').addEventListener('click', fjernEiendom);

vedApning('eiendompanel', hentKommuner);
renderFavoritter();
