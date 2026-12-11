// Eiendomsoppslag på kommune/gnr/bnr/fnr med grenser, areal og lagrede eiendommer.
import VectorLayer from 'ol/layer/Vector.js';
import VectorSource from 'ol/source/Vector.js';
import GeoJSON from 'ol/format/GeoJSON.js';
import { Style, Fill, Stroke, Circle as CircleStyle } from 'ol/style.js';
import { getArea } from 'ol/sphere.js';

import { EIENDOM_API, KOMMUNE_API, KILDEN_EIENDOMMER, gardskartLenke } from './kilder.js';
import { $, el, tilstand, lagre, formaterAreal, fyll, melding } from './felles.js';
import { leggTilKlikkbart } from './klikkbare.js';
import { varsleEndring } from './lager.js';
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
    fyll($('#kommuneliste'), ...kommuner.map((k) => el('option', { value: `${k.navn} (${k.nr})` })));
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

const tittelFor = ({ knr, gnr, bnr, fnr }) => `${knr}-${gnr}/${bnr}${fnr && fnr !== '0' ? '/' + fnr : ''}`;
const kortTittel = ({ gnr, bnr, fnr }) => `${gnr}/${bnr}${fnr && fnr !== '0' ? '/' + fnr : ''}`;

const tilknyttetBuffer = new Map();
/**
 * Alle grunneiendommene i landbrukseiendommen som eiendommen hører til (fra NIBIO/Kilden).
 * Gir [] hvis den ikke er en landbrukseiendom, og null hvis oppslaget feilet.
 */
export async function hentTilknyttede({ knr, gnr, bnr, fnr }) {
  const nokkel = eiendomNokkel({ knr, gnr, bnr, fnr });
  if (tilknyttetBuffer.has(nokkel)) return tilknyttetBuffer.get(nokkel);
  try {
    const svar = await fetch(`${KILDEN_EIENDOMMER}?knr=${knr}&gnr=${gnr}&bnr=${bnr}&fnr=${fnr || 0}`);
    if (!svar.ok) throw new Error(`HTTP ${svar.status}`);
    const liste = (await svar.json()).map((e) => ({ knr: String(e.knr), gnr: String(e.gnr), bnr: String(e.bnr), fnr: String(e.fnr || 0) }));
    tilknyttetBuffer.set(nokkel, liste);
    return liste;
  } catch (e) {
    console.warn('Tilknyttede eiendommer feilet', e);
    return null;
  }
}

async function hentGrenser({ knr, gnr, bnr, fnr }) {
  const params = new URLSearchParams({ kommunenummer: knr, gardsnummer: gnr, bruksnummer: bnr, omrade: 'true', utkoordsys: '4258' });
  if (fnr && fnr !== '0') params.set('festenummer', fnr);
  const svar = await fetch(`${EIENDOM_API}?${params}`);
  if (!svar.ok) throw new Error(`HTTP ${svar.status}`);
  const objekter = new GeoJSON().readFeatures(await svar.json(), { dataProjection: 'EPSG:4258', featureProjection: 'EPSG:3857' });
  const id = { knr, gnr, bnr, fnr: fnr || '0' };
  objekter.forEach((f) => f.setProperties({ eiendom: id, tittel: tittelFor(id) }));
  return objekter;
}

/**
 * Viser grensene til en eiendom. Med `alle` vises alle grunneiendommene i
 * landbrukseiendommen den hører til.
 */
export async function sokEiendom({ knr, gnr, bnr, fnr }, { alle = tilstand.alleTilknyttede } = {}) {
  const status = $('#eiendom-status');
  status.textContent = 'Søker …';
  const id = { knr, gnr, bnr, fnr: fnr || '0' };
  const tittel = tittelFor(id);
  try {
    let eiendommer = [id];
    let landbruk = null;
    if (alle) {
      landbruk = await hentTilknyttede(id);
      if (landbruk?.length) eiendommer = [id, ...landbruk.filter((e) => eiendomNokkel(e) !== eiendomNokkel(id))];
    }
    const resultater = await Promise.allSettled(eiendommer.map(hentGrenser));
    const objekter = resultater.flatMap((r) => (r.status === 'fulfilled' ? r.value : []));
    if (!objekter.length) {
      status.textContent = resultater.some((r) => r.status === 'rejected') ? 'Oppslaget feilet. Sjekk nettforbindelsen og prøv igjen.' : 'Fant ingen eiendom med dette nummeret.';
      return false;
    }
    const tilLandbruk = eiendommer.length > 1 ? eiendommer.map(kortTittel) : null;
    objekter.forEach((f) => f.set('landbruk', tilLandbruk));
    eiendomKilde.clear();
    eiendomKilde.addFeatures(objekter);
    vistEiendom = eiendomNokkel(id);
    view.fit(eiendomKilde.getExtent(), { padding: [60, 40, 60, 40], maxZoom: 17, duration: 600 });

    const flater = objekter.filter((f) => /Polygon/.test(f.getGeometry().getType()));
    const areal = flater.reduce((s, f) => s + getArea(f.getGeometry()), 0);
    fyll(
      status,
      el('strong', {}, `Eiendom ${tittel}`),
      el('br'),
      tilLandbruk
        ? [`Landbrukseiendom med ${eiendommer.length} grunneiendommer: ${tilLandbruk.join(', ')}`, el('br')]
        : alle && landbruk && !landbruk.length
          ? [el('span', { class: 'dempet' }, 'Ikke registrert som landbrukseiendom, viser bare denne.'), el('br')]
          : alle && landbruk === null
            ? [el('span', { class: 'dempet' }, 'Fikk ikke hentet tilknyttede eiendommer, viser bare denne.'), el('br')]
            : null,
      flater.length
        ? `${flater.length} teig${flater.length > 1 ? 'er' : ''}, ca. ${formaterAreal(areal)}`
        : 'Fant bare et punkt for eiendommen, ikke grensene.',
      el('br'),
      el('a', { href: gardskartLenke(id, 'landbrukseiendom', { alle }), target: '_blank', rel: 'noopener' }, 'Åpne i Gårdskart ↗'),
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
              varsleEndring('eiendommer');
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

/** Tegner listen over lagrede eiendommer på nytt (også etter synkronisering) */
export function renderFavoritter() {
  const liste = $('#favoritter');
  fyll(liste, 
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
              varsleEndring('eiendommer');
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

// Avkrysningen huskes, og gjelder også Gårdskart-knappene i punktinfo
const alleBoks = $('#eiendom-alle');
alleBoks.checked = !!tilstand.alleTilknyttede;
alleBoks.addEventListener('change', () => {
  tilstand.alleTilknyttede = alleBoks.checked;
  lagre();
});
export const settAlleTilknyttede = (verdi) => {
  tilstand.alleTilknyttede = verdi;
  alleBoks.checked = verdi;
  lagre();
};

// ---------- Trykk på en vist eiendomsgrense ----------
leggTilKlikkbart({
  kilde: eiendomKilde,
  tittel: () => 'Eiendomsgrense',
  innhold: (f, lukk) => {
    const id = f.get('eiendom');
    const g = f.getGeometry();
    const flate = /Polygon/.test(g.getType());
    const alleTeiger = eiendomKilde.getFeatures().filter((x) => x.get('tittel') === f.get('tittel') && /Polygon/.test(x.getGeometry().getType()));
    const landbruk = f.get('landbruk');
    return [
      el('div', {}, 'Eiendom: ', el('strong', {}, `gnr/bnr ${kortTittel(id)}`), el('span', { class: 'dempet' }, ` · kommune ${id.knr}`)),
      flate
        ? el(
            'div',
            { class: 'liten' },
            `Denne teigen: ca. ${formaterAreal(getArea(g))}`,
            alleTeiger.length > 1 ? ` · eiendommen totalt ${alleTeiger.length} teiger, ca. ${formaterAreal(alleTeiger.reduce((s, x) => s + getArea(x.getGeometry()), 0))}` : '',
          )
        : null,
      landbruk ? el('div', { class: 'liten dempet' }, `Vist som del av landbrukseiendom: ${landbruk.join(', ')}`) : null,
      el(
        'div',
        { class: 'smaa-knapper' },
        el('a', { class: 'sekundaerknapp liten', href: gardskartLenke(id, 'landbrukseiendom', { alle: tilstand.alleTilknyttede }), target: '_blank', rel: 'noopener' }, 'Gårdskart ↗'),
        el('button', { class: 'sekundaerknapp liten farlig', onclick: () => (fjernEiendom(), lukk(), melding('Grensene er fjernet fra kartet.')) }, 'Fjern grensene'),
      ),
    ];
  },
});

$('#eiendom-fjern').addEventListener('click', fjernEiendom);

vedApning('eiendompanel', hentKommuner);
renderFavoritter();
