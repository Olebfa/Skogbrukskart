// GPS-sporing av ruter: start/pause/stopp, live lengde og tid, lagring på
// enheten, høydeprofil og eksport som GPX.
//
// Begrensning: iPhone stopper GPS-en for nettapper når appen er i bakgrunnen
// eller skjermen er låst. Derfor holdes skjermen på (Wake Lock) under sporing,
// og sporet lagres fortløpende så ingenting går tapt.
import VectorLayer from 'ol/layer/Vector.js';
import VectorSource from 'ol/source/Vector.js';
import Feature from 'ol/Feature.js';
import MultiLineString from 'ol/geom/MultiLineString.js';
import { fromLonLat } from 'ol/proj.js';
import { getDistance } from 'ol/sphere.js';
import { Style, Stroke } from 'ol/style.js';

import { $, el, fyll, melding, formaterLengde } from './felles.js';
import { map, view } from './kart.js';
import { visPanel, vedApning, apentPanel } from './panel.js';
import { startPosisjon } from './posisjon.js';
import { visProfil } from './profil.js';
import { ikon } from './ikoner.js';
import * as lager from './lager.js';
import { leggTilKlikkbart } from './klikkbare.js';
import { lagGpx, delFil, filnavnDato } from './eksport.js';

const FARGE = '#d81b60';
const MAKS_NOYAKTIGHET = 40; // m – dårligere punkter forkastes
const MIN_AVSTAND = 3; // m mellom lagrede punkter

// ---------- Kartlag ----------
const stil = (f) => [
  new Style({ stroke: new Stroke({ color: '#fff', width: f.get('aktiv') ? 7 : 6 }) }),
  new Style({ stroke: new Stroke({ color: FARGE, width: f.get('aktiv') ? 4 : 3 }) }),
];
const kilde = new VectorSource();
map.addLayer(new VectorLayer({ source: kilde, zIndex: 160, style: stil }));

// ---------- Data ----------
let lagrede = []; // ferdige spor
let opptak = null; // { spor, vaktId, pauset, segStart }
let vekkLas = null;
let holdSkjermPa = true;
let timer = null;

/** Punktene delt i segmenter (ny del etter hver pause) */
export function segmenter(spor) {
  const ut = [];
  for (const p of spor.punkter) (ut[p.seg] ||= []).push(p);
  return ut.filter((s) => s?.length);
}

function lengde(spor) {
  let sum = 0;
  for (const seg of segmenter(spor)) for (let i = 1; i < seg.length; i++) sum += getDistance([seg[i - 1].lon, seg[i - 1].lat], [seg[i].lon, seg[i].lat]);
  return sum;
}

/** Aktiv tid i ms (uten pauser) */
function varighet(spor) {
  let sum = spor.tidForPause || 0;
  if (opptak?.spor === spor && !opptak.pauset) sum += Date.now() - opptak.segStart;
  return sum;
}

function formaterTid(ms) {
  const s = Math.floor(ms / 1000);
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sek = s % 60;
  return h ? `${h} t ${String(m).padStart(2, '0')} min` : `${m}:${String(sek).padStart(2, '0')}`;
}

function geometri(spor) {
  const linjer = segmenter(spor).map((seg) => seg.map((p) => fromLonLat([p.lon, p.lat])));
  return new MultiLineString(linjer);
}

function tegn() {
  kilde.clear();
  for (const s of lagrede) {
    if (s.skjult || s.punkter.length < 2) continue;
    const f = new Feature(geometri(s));
    f.setId(s.id);
    kilde.addFeature(f);
  }
  if (opptak && opptak.spor.punkter.length) {
    const f = new Feature(geometri(opptak.spor));
    f.set('aktiv', true);
    kilde.addFeature(f);
  }
}

// ---------- Opptak ----------
async function lagreOpptak() {
  if (opptak) await lager.lagre(lager.SPOR, { ...opptak.spor, lengde: lengde(opptak.spor) });
}

function vedPosisjon(pos) {
  if (!opptak || opptak.pauset) return;
  const { longitude: lon, latitude: lat, accuracy, altitude } = pos.coords;
  opptak.noyaktighet = accuracy;
  if (accuracy > MAKS_NOYAKTIGHET) return renderPanel();
  const spor = opptak.spor;
  const forrige = spor.punkter.at(-1);
  if (forrige && forrige.seg === opptak.seg && getDistance([forrige.lon, forrige.lat], [lon, lat]) < Math.max(MIN_AVSTAND, accuracy / 3)) return;
  spor.punkter.push({ lon, lat, z: altitude ?? null, t: pos.timestamp, n: Math.round(accuracy), seg: opptak.seg });
  if (spor.punkter.length % 5 === 0) lagreOpptak();
  tegn();
  renderPanel();
}

function vedFeil(e) {
  if (e.code === 1) {
    melding('Appen har ikke lov til å bruke posisjon. Sjekk Innstillinger → Personvern → Stedstjenester.', 8000);
    stoppGps();
    opptak.pauset = true;
    renderPanel();
  }
}

function startGps() {
  opptak.vaktId = navigator.geolocation.watchPosition(vedPosisjon, vedFeil, { enableHighAccuracy: true, maximumAge: 0, timeout: 30000 });
}
function stoppGps() {
  if (opptak?.vaktId != null) navigator.geolocation.clearWatch(opptak.vaktId);
  if (opptak) opptak.vaktId = null;
}

async function holdVaaken() {
  if (!holdSkjermPa || !('wakeLock' in navigator) || vekkLas || !opptak || opptak.pauset) return;
  try {
    vekkLas = await navigator.wakeLock.request('screen');
    vekkLas.addEventListener('release', () => (vekkLas = null));
  } catch {
    /* ikke tillatt nå */
  }
}
function slippVaaken() {
  vekkLas?.release();
  vekkLas = null;
}
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible') holdVaaken();
});

function startTimer() {
  clearInterval(timer);
  timer = setInterval(() => {
    oppdaterMerke();
    if (apentPanel() === 'sporpanel') oppdaterTall();
  }, 1000);
}

export async function startSporing() {
  if (!('geolocation' in navigator)) return melding('Posisjon er ikke tilgjengelig på denne enheten.');
  if (opptak) return;
  const naa = new Date();
  const spor = {
    id: lager.nyId(),
    navn: `Spor ${naa.toLocaleDateString('nb', { day: 'numeric', month: 'short' })} kl. ${naa.toLocaleTimeString('nb', { hour: '2-digit', minute: '2-digit' })}`,
    start: naa.getTime(),
    punkter: [],
    tidForPause: 0,
    status: 'pagar',
  };
  opptak = { spor, seg: 0, pauset: false, segStart: Date.now(), noyaktighet: null };
  startGps();
  startPosisjon({ sentrer: true });
  await holdVaaken();
  await lagreOpptak();
  startTimer();
  tegn();
  renderPanel();
  oppdaterMerke();
}

function pause() {
  if (!opptak || opptak.pauset) return;
  opptak.spor.tidForPause += Date.now() - opptak.segStart;
  opptak.pauset = true;
  stoppGps();
  slippVaaken();
  lagreOpptak();
  renderPanel();
  oppdaterMerke();
}

function fortsett() {
  if (!opptak || !opptak.pauset) return;
  opptak.pauset = false;
  opptak.seg += 1;
  opptak.segStart = Date.now();
  startGps();
  holdVaaken();
  renderPanel();
  oppdaterMerke();
}

async function stopp() {
  if (!opptak) return;
  if (!opptak.pauset) opptak.spor.tidForPause += Date.now() - opptak.segStart;
  stoppGps();
  slippVaaken();
  clearInterval(timer);
  const spor = opptak.spor;
  opptak = null;
  if (spor.punkter.length < 2) {
    await lager.slett(lager.SPOR, spor.id);
    melding('Sporet hadde for få punkter og ble ikke lagret.');
  } else {
    Object.assign(spor, { status: 'ferdig', slutt: Date.now(), lengde: lengde(spor) });
    await lager.lagre(lager.SPOR, spor);
    lagrede.unshift(spor);
    melding(`Sporet er lagret (${formaterLengde(spor.lengde)}).`);
  }
  tegn();
  renderPanel();
  oppdaterMerke();
}

// ---------- Merke på kartet mens det spores ----------
const merke = el('button', { id: 'sporemerke', hidden: true, onclick: () => visPanel('sporpanel', { veksle: false }) });
$('#merker').append(merke);
function oppdaterMerke() {
  merke.hidden = !opptak;
  if (!opptak) return;
  merke.classList.toggle('pauset', opptak.pauset);
  fyll(merke, el('span', { class: 'prikk' }), `${opptak.pauset ? 'Pause' : 'Sporer'} · ${formaterLengde(lengde(opptak.spor))} · ${formaterTid(varighet(opptak.spor))}`);
}

// ---------- Panel ----------
let tallboks = null;
function oppdaterTall() {
  if (!tallboks || !opptak) return;
  const s = opptak.spor;
  const n = opptak.noyaktighet;
  fyll(
    tallboks,
    flis('Tid', formaterTid(varighet(s))),
    flis('Lengde', formaterLengde(lengde(s))),
    flis('Punkter', String(s.punkter.length)),
    flis('Nøyaktighet', n == null ? 'venter …' : `± ${Math.round(n)} m`, n != null && n > MAKS_NOYAKTIGHET),
  );
}
const flis = (etikett, verdi, varsel) =>
  el('div', { class: `flis${varsel ? ' varsel' : ''}` }, el('div', { class: 'liten dempet' }, etikett), el('div', { class: 'flistall' }, verdi));

function sporFeature(s) {
  const f = new Feature(geometri(s));
  f.set('navn', s.navn);
  return f;
}

async function eksporter(liste) {
  const gpx = lagGpx({
    spor: liste.map((s) => ({ navn: s.navn, segmenter: segmenter(s) })),
  });
  const navn = liste.length === 1 ? liste[0].navn.replace(/[^\wæøåÆØÅ.-]+/g, '_') : `spor_${filnavnDato()}`;
  await delFil(new File([gpx], `${navn}.gpx`, { type: 'application/gpx+xml' }));
}

function renderPanel() {
  const innhold = $('#sporpanel-innhold');
  if (!innhold || apentPanel() !== 'sporpanel') return;
  tallboks = null;
  const deler = [];
  if (opptak) {
    tallboks = el('div', { class: 'fliser' });
    deler.push(
      tallboks,
      opptak.pauset
        ? el('p', { class: 'liten dempet' }, 'Sporingen er på pause. GPS-en er av.')
        : el('p', { class: 'liten dempet' }, 'Hold appen åpen. iPhone stopper GPS-en når skjermen låses eller du bytter app.'),
      el(
        'div',
        { class: 'knapperad' },
        opptak.pauset
          ? el('button', { class: 'sekundaerknapp', onclick: fortsett }, 'Fortsett')
          : el('button', { class: 'sekundaerknapp', onclick: pause }, 'Pause'),
        el('button', { class: 'hovedknapp stoppknapp', onclick: stopp }, 'Stopp og lagre'),
      ),
    );
  } else {
    deler.push(
      el('div', { class: 'knapperad' }, el('button', { class: 'hovedknapp', onclick: startSporing }, 'Start sporing')),
      'wakeLock' in navigator
        ? el(
            'label',
            { class: 'bryterrad' },
            el('input', { type: 'checkbox', class: 'bryter', checked: holdSkjermPa, onchange: (e) => (holdSkjermPa = e.target.checked) }),
            el('span', {}, 'Hold skjermen på under sporing', el('span', { class: 'liten dempet blokk' }, 'Nødvendig for at GPS-en skal fortsette på iPhone')),
          )
        : el('p', { class: 'liten dempet' }, 'Hold appen åpen og skjermen på mens du sporer. iPhone stopper GPS-en i bakgrunnen.'),
    );
  }

  deler.push(el('h3', {}, 'Lagrede spor'));
  if (!lagrede.length) deler.push(el('p', { class: 'liten dempet' }, 'Ingen lagrede spor ennå.'));
  else {
    deler.push(
      el(
        'ul',
        { class: 'tegneliste' },
        lagrede.map((s) => {
          const navn = el('input', {
            class: 'navnefelt',
            value: s.navn,
            'aria-label': 'Navn',
            onchange: async (e) => {
              s.navn = e.target.value.trim() || s.navn;
              await lager.lagre(lager.SPOR, s);
            },
          });
          return el(
            'li',
            {},
            el(
              'button',
              {
                class: 'ikonknapp',
                'aria-label': s.skjult ? 'Vis i kartet' : 'Skjul i kartet',
                onclick: async () => {
                  s.skjult = !s.skjult;
                  await lager.lagre(lager.SPOR, s);
                  tegn();
                  renderPanel();
                },
              },
              ikon(s.skjult ? 'oyeAv' : 'oye'),
            ),
            el(
              'div',
              {
                class: 'tegning-tekst',
                onclick: (e) => {
                  if (e.target === navn) return;
                  if (s.skjult) {
                    s.skjult = false;
                    tegn();
                  }
                  view.fit(geometri(s).getExtent(), { padding: [80, 60, window.innerHeight * 0.5, 60], maxZoom: 17, duration: 500 });
                },
              },
              navn,
              el(
                'span',
                { class: 'liten dempet' },
                `${new Date(s.start).toLocaleDateString('nb', { day: 'numeric', month: 'short', year: 'numeric' })} · ${formaterLengde(s.lengde || lengde(s))} · ${formaterTid(s.tidForPause || 0)}`,
              ),
            ),
            el('button', { class: 'sekundaerknapp liten', onclick: () => visProfil(sporFeature(s), { tilbake: 'sporpanel', tilbakeTekst: 'Til sporene' }) }, 'Profil'),
            el('button', { class: 'sekundaerknapp liten', onclick: () => eksporter([s]) }, 'GPX'),
            el(
              'button',
              {
                class: 'ikonknapp',
                'aria-label': 'Slett',
                onclick: () => slettSpor(s),
              },
              ikon('kryss'),
            ),
          );
        }),
      ),
      el('button', { class: 'lenkeknapp', onclick: () => eksporter(lagrede) }, 'Eksporter alle spor (GPX)'),
    );
  }
  fyll(innhold, deler);
  oppdaterTall();
}

vedApning('sporpanel', renderPanel);

/** Sletter et lagret spor (etter bekreftelse). Gir true hvis det ble slettet. */
async function slettSpor(s) {
  if (!confirm(`Slette «${s.navn}»?`)) return false;
  await lager.slett(lager.SPOR, s.id);
  lagrede = lagrede.filter((x) => x.id !== s.id);
  tegn();
  renderPanel();
  return true;
}

// ---------- Trykk på et spor i kartet ----------
leggTilKlikkbart({
  kilde,
  tittel: () => 'GPS-spor',
  innhold: (f, lukk) => {
    if (f.get('aktiv')) {
      return [
        el('h3', { class: 'objektnavn' }, opptak?.spor.navn || 'Spor'),
        el('div', { class: 'liten' }, `${opptak?.pauset ? 'Sporingen er på pause' : 'Sporing pågår'} · ${formaterLengde(lengde(opptak.spor))}`),
        el('div', { class: 'smaa-knapper' }, el('button', { class: 'sekundaerknapp liten', onclick: () => visPanel('sporpanel', { veksle: false }) }, 'Åpne GPS-spor')),
      ];
    }
    const s = lagrede.find((x) => x.id === f.getId());
    if (!s) return [el('p', { class: 'dempet' }, 'Fant ikke sporet.')];
    return [
      el('h3', { class: 'objektnavn' }, s.navn),
      el(
        'div',
        { class: 'liten dempet' },
        `${new Date(s.start).toLocaleString('nb', { dateStyle: 'medium', timeStyle: 'short' })} · ${formaterLengde(s.lengde || lengde(s))} · ${formaterTid(s.tidForPause || 0)} · ${s.punkter.length} punkter`,
      ),
      el(
        'div',
        { class: 'smaa-knapper' },
        el('button', { class: 'sekundaerknapp liten', onclick: () => visProfil(sporFeature(s), { tilbake: 'sporpanel', tilbakeTekst: 'Til sporene' }) }, 'Høydeprofil'),
        el('button', { class: 'sekundaerknapp liten', onclick: () => eksporter([s]) }, 'GPX'),
        el(
          'button',
          {
            class: 'sekundaerknapp liten',
            onclick: async () => {
              s.skjult = true;
              await lager.lagre(lager.SPOR, s);
              tegn();
              lukk();
              melding('Sporet er skjult. Vis det igjen under GPS-spor.');
            },
          },
          'Skjul',
        ),
        el('button', { class: 'sekundaerknapp liten farlig', onclick: async () => (await slettSpor(s)) && (lukk(), melding('Sporet er slettet.')) }, 'Slett'),
      ),
    ];
  },
});

/** Leser lagrede spor på nytt (etter import) */
export async function lastSporPaaNytt() {
  const alle = await lager.alle(lager.SPOR);
  lagrede = alle.filter((s) => s.status === 'ferdig').sort((a, b) => b.start - a.start);
  tegn();
  renderPanel();
}

// ---------- Oppstart ----------
(async () => {
  try {
    const alle = await lager.alle(lager.SPOR);
    lagrede = alle.filter((s) => s.status === 'ferdig').sort((a, b) => b.start - a.start);
    // Et opptak som ble avbrutt (appen lukket): gjenoppta som pauset
    const avbrutt = alle.find((s) => s.status === 'pagar');
    if (avbrutt) {
      const seg = Math.max(0, ...avbrutt.punkter.map((p) => p.seg));
      opptak = { spor: avbrutt, seg, pauset: true, segStart: Date.now(), noyaktighet: null };
      startTimer();
      melding('Et spor ble avbrutt da appen ble lukket. Det er satt på pause: trykk på merket for å fortsette eller lagre.', 8000);
    }
    tegn();
    oppdaterMerke();
  } catch (e) {
    console.warn('Kunne ikke lese lagrede spor', e);
  }
})();
