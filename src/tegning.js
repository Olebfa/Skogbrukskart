// Tegne- og måleverktøy: linjer (lengde) og flater (areal), lagret på enheten.
import VectorLayer from 'ol/layer/Vector.js';
import VectorSource from 'ol/source/Vector.js';
import Draw from 'ol/interaction/Draw.js';
import Modify from 'ol/interaction/Modify.js';
import GeoJSON from 'ol/format/GeoJSON.js';
import { getLength, getArea } from 'ol/sphere.js';
import { Style, Fill, Stroke, Text, Circle as CircleStyle } from 'ol/style.js';

import { $, el, modus, melding, formaterLengde, formaterAreal, fyll } from './felles.js';
import { map, view } from './kart.js';
import { visPanel, vedApning, vedLukking, apentPanel } from './panel.js';
import { visProfil } from './profil.js';
import { ikon } from './ikoner.js';
import { leggTilKlikkbart } from './klikkbare.js';
import { varsleEndring } from './lager.js';

const LAGRING = 'skogbrukskart:tegninger';
const FARGE = '#ff9500';
const geojson = new GeoJSON({ dataProjection: 'EPSG:4326', featureProjection: 'EPSG:3857' });

// ---------- Mål ----------
export function maal(geom) {
  const type = geom.getType();
  if (type === 'LineString') return { lengde: getLength(geom) };
  if (type === 'Polygon') return { areal: getArea(geom), omkrets: getLength(geom) };
  return {};
}

export function maalTekst(geom) {
  const m = maal(geom);
  if (m.areal != null) return `${formaterAreal(m.areal)} · omkrets ${formaterLengde(m.omkrets)}`;
  if (m.lengde != null) return formaterLengde(m.lengde);
  return '';
}

// ---------- Kartlag ----------
const stil = (feature) => {
  const geom = feature.getGeometry();
  const valgt = feature.get('valgt');
  const m = maal(geom);
  const etikett = m.areal != null ? formaterAreal(m.areal) : m.lengde != null ? formaterLengde(m.lengde) : '';
  return [
    new Style({
      stroke: new Stroke({ color: '#fff', width: valgt ? 7 : 5 }),
    }),
    new Style({
      stroke: new Stroke({ color: FARGE, width: valgt ? 4 : 2.5 }),
      fill: new Fill({ color: 'rgba(255,149,0,0.15)' }),
      text: new Text({
        text: etikett,
        font: '600 13px -apple-system, system-ui, sans-serif',
        fill: new Fill({ color: '#1c1c1e' }),
        stroke: new Stroke({ color: '#fff', width: 4 }),
        overflow: true,
        placement: geom.getType() === 'LineString' ? 'line' : 'point',
        textBaseline: 'bottom',
        offsetY: geom.getType() === 'LineString' ? -6 : 0,
      }),
    }),
  ];
};

const kilde = new VectorSource();
map.addLayer(new VectorLayer({ source: kilde, zIndex: 150, style: stil }));

const skisseStil = new Style({
  stroke: new Stroke({ color: FARGE, width: 2.5, lineDash: [8, 6] }),
  fill: new Fill({ color: 'rgba(255,149,0,0.12)' }),
  image: new CircleStyle({ radius: 6, fill: new Fill({ color: FARGE }), stroke: new Stroke({ color: '#fff', width: 2 }) }),
});

// ---------- Lagring ----------
function lagreAlle() {
  const data = geojson.writeFeaturesObject(
    kilde.getFeatures().map((f) => {
      const kopi = f.clone();
      kopi.unset('valgt');
      kopi.setId(f.getId());
      return kopi;
    }),
  );
  localStorage.setItem(LAGRING, JSON.stringify(data));
  varsleEndring('tegninger');
}

function lastAlle() {
  const data = JSON.parse(localStorage.getItem(LAGRING) || 'null');
  if (data) kilde.addFeatures(geojson.readFeatures(data));
}

/** Leser tegningene på nytt (etter synkronisering) */
export function lastTegningerPaaNytt() {
  kilde.clear();
  lastAlle();
  renderPanel();
}

// ---------- Tegning ----------
let tegner = null; // { draw, type, skisse }
const modify = new Modify({ source: kilde });
modify.setActive(false);
map.addInteraction(modify);
modify.on('modifyend', () => {
  lagreAlle();
  renderPanel();
});

export function startTegning(type) {
  stoppTegning();
  const draw = new Draw({ type, style: skisseStil, stopClick: true });
  tegner = { draw, type, skisse: null };
  modus.aktiv = 'tegn';
  draw.on('drawstart', (e) => {
    tegner.skisse = e.feature;
    e.feature.getGeometry().on('change', oppdaterLive);
  });
  draw.on('drawend', (e) => {
    const f = e.feature;
    const antall = kilde.getFeatures().filter((x) => x.getGeometry().getType() === type).length + 1;
    f.setId(crypto.randomUUID?.() || String(Date.now()));
    f.setProperties({ navn: `${type === 'Polygon' ? 'Areal' : 'Linje'} ${antall}`, opprettet: new Date().toISOString() });
    kilde.addFeature(f);
    lagreAlle();
    // Avslutt etter at OpenLayers er ferdig med hendelsen
    setTimeout(() => {
      stoppTegning();
      velg(f);
      renderPanel();
    });
  });
  map.addInteraction(draw);
  $('#malepanel').classList.add('kompakt');
  renderPanel();
}

export function stoppTegning() {
  if (!tegner) return;
  map.removeInteraction(tegner.draw);
  tegner = null;
  $('#malepanel').classList.remove('kompakt');
  // Vent litt så avsluttende trykk ikke åpner punktinfo
  setTimeout(() => {
    if (!tegner) modus.aktiv = null;
  }, 300);
  renderPanel();
}

function antallPunkter() {
  const g = tegner?.skisse?.getGeometry();
  if (!g) return 0;
  // Siste koordinat er den «flytende» posisjonen
  return g.getType() === 'Polygon' ? Math.max(0, g.getCoordinates()[0].length - 2) : g.getCoordinates().length - 1;
}

function ferdig() {
  const n = antallPunkter();
  const min = tegner.type === 'Polygon' ? 3 : 2;
  if (n < min) return melding(`Sett minst ${min} punkter først.`);
  tegner.draw.finishDrawing();
}

function oppdaterLive() {
  const boks = $('#maal-live');
  if (!boks || !tegner?.skisse) return;
  const geom = tegner.skisse.getGeometry();
  boks.textContent = antallPunkter() ? maalTekst(geom) : '–';
  $('#maal-angre')?.toggleAttribute('disabled', antallPunkter() === 0);
}

// ---------- Valg av tegning ----------
let valgt = null;
function velg(f) {
  if (valgt) valgt.set('valgt', false);
  valgt = f;
  if (f) f.set('valgt', true);
  modify.setActive(!!f && apentPanel() === 'malepanel');
}

function zoomTil(f) {
  view.fit(f.getGeometry().getExtent(), { padding: [80, 60, window.innerHeight * 0.5, 60], maxZoom: 17, duration: 500 });
}

/** Sletter en måling (etter bekreftelse). Gir true hvis den ble slettet. */
function slett(f) {
  if (!confirm(`Slette «${f.get('navn')}»?`)) return false;
  if (valgt === f) velg(null);
  kilde.removeFeature(f);
  lagreAlle();
  renderPanel();
  return true;
}

// ---------- Panel ----------
function renderPanel() {
  const innhold = $('#malepanel-innhold');
  if (!innhold) return;
  if (tegner) {
    const erFlate = tegner.type === 'Polygon';
    fyll(innhold, 
      el(
        'div',
        { class: 'tegnestatus' },
        el('div', { class: 'liten dempet' }, erFlate ? 'Areal' : 'Lengde'),
        el('div', { id: 'maal-live', class: 'stort-tall' }, '–'),
        el('p', { class: 'liten dempet tegnehjelp' }, erFlate ? 'Trykk i kartet for å sette hjørnene. Trykk «Ferdig» når flaten er tegnet.' : 'Trykk i kartet for å sette punkter langs linjen. Trykk «Ferdig» når du er ferdig.'),
      ),
      el(
        'div',
        { class: 'knapperad' },
        el('button', { id: 'maal-angre', class: 'sekundaerknapp', disabled: true, onclick: () => (tegner.draw.removeLastPoint(), oppdaterLive()) }, 'Angre punkt'),
        el('button', { class: 'sekundaerknapp', onclick: stoppTegning }, 'Avbryt'),
        el('button', { class: 'hovedknapp', onclick: ferdig }, 'Ferdig'),
      ),
    );
    oppdaterLive();
    return;
  }
  const tegninger = kilde.getFeatures().sort((a, b) => (b.get('opprettet') || '').localeCompare(a.get('opprettet') || ''));
  fyll(innhold, 
    el(
      'div',
      { class: 'knapperad' },
      el('button', { class: 'hovedknapp', onclick: () => startTegning('LineString') }, 'Mål avstand'),
      el('button', { class: 'hovedknapp', onclick: () => startTegning('Polygon') }, 'Mål areal'),
    ),
    el('h3', {}, 'Lagrede målinger'),
    tegninger.length
      ? el(
          'ul',
          { class: 'tegneliste' },
          tegninger.map((f) => {
            const erLinje = f.getGeometry().getType() === 'LineString';
            const navn = el('input', {
              class: 'navnefelt',
              value: f.get('navn'),
              'aria-label': 'Navn',
              onchange: (e) => {
                f.set('navn', e.target.value.trim() || f.get('navn'));
                lagreAlle();
              },
            });
            return el(
              'li',
              { class: f === valgt ? 'valgt' : '' },
              el(
                'div',
                {
                  class: 'tegning-tekst',
                  onclick: (e) => {
                    if (e.target === navn) return;
                    velg(f);
                    zoomTil(f);
                    renderPanel();
                  },
                },
                navn,
                el('span', { class: 'liten dempet' }, maalTekst(f.getGeometry())),
              ),
              erLinje ? el('button', { class: 'sekundaerknapp liten', onclick: () => visProfil(f) }, 'Høydeprofil') : null,
              el(
                'button',
                {
                  class: 'ikonknapp',
                  'aria-label': 'Slett',
                  onclick: () => slett(f),
                },
                ikon('kryss'),
              ),
            );
          }),
        )
      : el('p', { class: 'liten dempet' }, 'Ingen målinger ennå.'),
    valgt ? el('p', { class: 'liten dempet' }, 'Dra i punktene på den valgte målingen for å endre den.') : null,
  );
}

vedApning('malepanel', () => {
  renderPanel();
  modify.setActive(!!valgt);
});
vedLukking('malepanel', () => {
  stoppTegning();
  velg(null);
  modify.setActive(false);
});

lastAlle();

// ---------- Trykk på en måling i kartet ----------
const flis = (etikett, verdi) => el('div', { class: 'flis' }, el('div', { class: 'liten dempet' }, etikett), el('div', { class: 'flistall' }, verdi));
leggTilKlikkbart({
  kilde,
  tittel: (f) => (f.getGeometry().getType() === 'Polygon' ? 'Arealmåling' : 'Linje'),
  innhold: (f, lukk) => {
    const g = f.getGeometry();
    const m = maal(g);
    const erLinje = g.getType() === 'LineString';
    const opprettet = f.get('opprettet') ? new Date(f.get('opprettet')) : null;
    return [
      el('h3', { class: 'objektnavn' }, f.get('navn') || 'Måling'),
      el(
        'div',
        { class: 'fliser' },
        erLinje
          ? [flis('Lengde', formaterLengde(m.lengde)), flis('Knekkpunkter', String(g.getCoordinates().length))]
          : [flis('Areal', formaterAreal(m.areal)), flis('Omkrets', formaterLengde(m.omkrets))],
      ),
      opprettet ? el('div', { class: 'liten dempet' }, `Tegnet ${opprettet.toLocaleString('nb', { dateStyle: 'medium', timeStyle: 'short' })}`) : null,
      el(
        'div',
        { class: 'smaa-knapper' },
        erLinje ? el('button', { class: 'sekundaerknapp liten', onclick: () => visProfil(f) }, 'Høydeprofil') : null,
        el(
          'button',
          {
            class: 'sekundaerknapp liten',
            onclick: () => {
              visPanel('malepanel', { veksle: false });
              velg(f);
              renderPanel();
            },
          },
          'Endre',
        ),
        el('button', { class: 'sekundaerknapp liten farlig', onclick: () => slett(f) && (lukk(), melding('Målingen er slettet.')) }, 'Slett'),
      ),
    ];
  },
});

/** Åpner måleverktøyet (brukes fra verktøylinjen) */
export const visMaleverktoy = () => visPanel('malepanel');
