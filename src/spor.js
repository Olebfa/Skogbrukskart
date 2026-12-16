// GPS-sporing av ruter: start/pause/stopp, live lengde og tid, lagring på
// enheten, høydeprofil og eksport som GPX. Spor kan også hentes inn fra
// GPX-filer fra andre apper (med veipunkter og bilder), og deles med alle
// brukere via lagringen i skyen.
//
// Begrensning: iPhone stopper GPS-en for nettapper når appen er i bakgrunnen
// eller skjermen er låst. Derfor holdes skjermen på (Wake Lock) under sporing,
// og sporet lagres fortløpende så ingenting går tapt.
import VectorLayer from 'ol/layer/Vector.js';
import VectorSource from 'ol/source/Vector.js';
import Feature from 'ol/Feature.js';
import MultiLineString from 'ol/geom/MultiLineString.js';
import Point from 'ol/geom/Point.js';
import { fromLonLat } from 'ol/proj.js';
import { getDistance } from 'ol/sphere.js';
import { createEmpty, extend, isEmpty, buffer } from 'ol/extent.js';
import { Style, Stroke, Fill, Circle as CircleStyle, Text } from 'ol/style.js';

import { $, el, fyll, melding, formaterLengde, formaterKoordinat } from './felles.js';
import { map, view } from './kart.js';
import { visPanel, vedApning, vedLukking, apentPanel, lukkVerktoymeny } from './panel.js';
import { startPosisjon } from './posisjon.js';
import { visProfil } from './profil.js';
import { ikon } from './ikoner.js';
import * as lager from './lager.js';
import { leggTilKlikkbart } from './klikkbare.js';
import { lagGpx, lesZip, delFil, filnavnDato } from './eksport.js';
import { lesGpx, bildefilnavn, tidFraPunkter } from './gpx.js';
import { forberedBilde, urlFor, visBildeStort } from './bilder.js';

const FARGE = '#d81b60'; // egne GPS-spor
const IMPORTFARGE = '#1e88e5'; // spor hentet fra GPX-filer
export const FARGER = ['#d81b60', '#1e88e5', '#f57c00', '#2e7d32', '#8e24aa', '#212121'];
const MAKS_NOYAKTIGHET = 40; // m – dårligere punkter forkastes
const MIN_AVSTAND = 3; // m mellom lagrede punkter
const KONTO = 'skogbrukskart:synk-konto'; // samme nøkkel som i synk.js

const fargeFor = (s) => s.farge || (s.importert ? IMPORTFARGE : FARGE);
/** Brukernavnet i skylagringen, eller null hvis ikke innlogget (leses direkte for å unngå sirkulær import) */
function brukernavn() {
  try {
    return JSON.parse(localStorage.getItem(KONTO) || 'null')?.bruker || null;
  } catch {
    return null;
  }
}

// ---------- Kartlag ----------
// Et markert spor tegnes tykkere med en gul glorie og over de andre; når et spor er
// markert, tones de andre ned så det markerte er lett å se.
const DEMPET = 0.3;
function medAlfa(hex, a) {
  const n = parseInt(hex.slice(1), 16);
  return `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${a})`;
}
const stilBuffer = new Map();
function stil(f, res) {
  const farge = f.get('farge') || FARGE;
  const valgt = f.get('valgt');
  const dempet = f.get('dempet');
  if (f.get('veipunkt')) {
    // Navnet vises bare når man har zoomet inn (ca. zoom 15+), og ikke for nedtonede spor
    const navn = res < 5 && !dempet ? f.get('navn') || '' : '';
    const nokkel = `p|${farge}|${navn}|${valgt}|${dempet}`;
    if (!stilBuffer.has(nokkel))
      stilBuffer.set(
        nokkel,
        new Style({
          zIndex: valgt ? 3 : dempet ? 0 : 1,
          // Punktet vises alltid; navn som ville dekket andre navn eller punkter, skjules
          image: new CircleStyle({
            radius: valgt ? 7 : 6,
            fill: new Fill({ color: dempet ? medAlfa(farge, DEMPET) : farge }),
            stroke: new Stroke({ color: dempet ? `rgba(255,255,255,${DEMPET})` : '#fff', width: 2 }),
            declutterMode: 'obstacle',
          }),
          text: navn
            ? new Text({
                text: navn,
                offsetY: -15,
                font: '600 12px system-ui, sans-serif',
                fill: new Fill({ color: '#1a1a1a' }),
                stroke: new Stroke({ color: 'rgba(255,255,255,0.9)', width: 3 }),
              })
            : undefined,
        }),
      );
    return stilBuffer.get(nokkel);
  }
  const aktiv = f.get('aktiv');
  const nokkel = `l|${farge}|${aktiv}|${valgt}|${dempet}`;
  if (!stilBuffer.has(nokkel)) {
    let stiler;
    if (valgt)
      stiler = [
        new Style({ zIndex: 2, stroke: new Stroke({ color: 'rgba(255,213,79,0.9)', width: 13 }) }),
        new Style({ zIndex: 2, stroke: new Stroke({ color: '#fff', width: 8 }) }),
        new Style({ zIndex: 2, stroke: new Stroke({ color: farge, width: 5 }) }),
      ];
    else if (dempet)
      stiler = [
        new Style({ zIndex: 0, stroke: new Stroke({ color: `rgba(255,255,255,${DEMPET})`, width: 5 }) }),
        new Style({ zIndex: 0, stroke: new Stroke({ color: medAlfa(farge, DEMPET + 0.1), width: 2.5 }) }),
      ];
    else
      stiler = [
        new Style({ zIndex: 1, stroke: new Stroke({ color: '#fff', width: aktiv ? 7 : 6 }) }),
        new Style({ zIndex: 1, stroke: new Stroke({ color: farge, width: aktiv ? 4 : 3 }) }),
      ];
    stilBuffer.set(nokkel, stiler);
  }
  return stilBuffer.get(nokkel);
}
const kilde = new VectorSource();
map.addLayer(new VectorLayer({ source: kilde, zIndex: 160, style: stil, declutter: true }));

// ---------- Data ----------
let lagrede = []; // ferdige spor (egne, importerte og delte)
let valgtId = null; // sporet som er markert i listen og i kartet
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

/** Varighet i lister: «12 min» eller «1 t 31 min» (ikke m:ss, som kan forveksles med et klokkeslett) */
function formaterVarighet(ms) {
  const min = Math.max(1, Math.round(ms / 60000));
  return min < 60 ? `${min} min` : `${Math.floor(min / 60)} t ${String(min % 60).padStart(2, '0')} min`;
}

function geometri(spor) {
  const linjer = segmenter(spor).map((seg) => seg.map((p) => fromLonLat([p.lon, p.lat])));
  return new MultiLineString(linjer);
}

/** Området sporet og veipunktene dekker (kartkoordinater) */
function utstrekning(spor) {
  const e = createEmpty();
  if (spor.punkter.length) extend(e, geometri(spor).getExtent());
  for (const v of spor.veipunkter || []) extend(e, fromLonLat([v.lon, v.lat]).concat(fromLonLat([v.lon, v.lat])));
  return isEmpty(e) ? null : buffer(e, 30);
}

function visISporet(s) {
  if (s.skjult) {
    s.skjult = false;
    lager.lagre(lager.SPOR, s);
    tegn();
  }
  const e = utstrekning(s);
  if (e) view.fit(e, { padding: [80, 60, window.innerHeight * 0.5, 60], maxZoom: 17, duration: 500 });
}

/** Kort tekst om sporet: dato · lengde · tid (· antall veipunkter) */
function sammendrag(s) {
  const deler = [new Date(s.start).toLocaleDateString('nb', { day: 'numeric', month: 'short', year: 'numeric' })];
  if (s.punkter.length > 1) deler.push(formaterLengde(s.lengde || lengde(s)));
  if (s.tidForPause) deler.push(formaterVarighet(s.tidForPause));
  const n = s.veipunkter?.length || 0;
  if (n) deler.push(n === 1 ? '1 veipunkt' : `${n} veipunkter`);
  return deler.join(' · ');
}

function tegn() {
  kilde.clear();
  const nye = [];
  const valgt = lagrede.some((s) => s.id === valgtId && !s.skjult) ? valgtId : null;
  for (const s of lagrede) {
    if (s.skjult) continue;
    const farge = fargeFor(s);
    const egenskaper = { farge, valgt: s.id === valgt, dempet: !!valgt && s.id !== valgt };
    if (s.punkter.length >= 2) {
      const f = new Feature(geometri(s));
      f.setId(s.id);
      f.setProperties(egenskaper);
      nye.push(f);
    }
    (s.veipunkter || []).forEach((v, i) => {
      const f = new Feature(new Point(fromLonLat([v.lon, v.lat])));
      f.setProperties({ veipunkt: true, sporId: s.id, indeks: i, navn: v.navn, ...egenskaper });
      nye.push(f);
    });
  }
  if (opptak && opptak.spor.punkter.length) {
    const f = new Feature(geometri(opptak.spor));
    f.set('aktiv', true);
    f.set('farge', FARGE);
    nye.push(f);
  }
  kilde.addFeatures(nye);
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

// ---------- Import av GPX ----------
const filvelger = el('input', {
  type: 'file',
  multiple: true,
  hidden: true,
  // Ingen accept-filter: iPhone gråer ellers ut .gpx-filer den ikke kjenner igjen
  onchange: (e) => {
    const filer = [...e.target.files];
    e.target.value = '';
    if (filer.length) importer(filer);
  },
});
document.body.append(filvelger);
export const velgGpxFil = () => filvelger.click();

// Veiledningen for import vises øverst i GPS-spor til den lukkes
let visImport = false;
export function visImportveiledning() {
  visImport = true;
  if (apentPanel() === 'sporpanel') renderPanel();
  else visPanel('sporpanel', { veksle: false });
  $('#sporpanel .importkort')?.scrollIntoView({ block: 'nearest' });
}
vedLukking('sporpanel', () => (visImport = false));
$('#knapp-gpx')?.addEventListener('click', () => {
  lukkVerktoymeny();
  visImportveiledning();
});

const pc = () => matchMedia('(hover: hover) and (pointer: fine)').matches;
function importkort() {
  return el(
    'div',
    { class: 'importkort' },
    el(
      'div',
      { class: 'importkort-topp' },
      el('h3', {}, 'Hent inn spor fra en annen app'),
      el('button', { class: 'ikonknapp', 'aria-label': 'Lukk veiledningen', onclick: () => ((visImport = false), renderPanel()) }, ikon('kryss')),
    ),
    el(
      'ol',
      { class: 'importsteg' },
      el(
        'li',
        {},
        el('strong', {}, 'Lagre sporet som GPX-fil. '),
        'I appen sporet ligger i (f.eks. Topo GPS): åpne sporet, trykk ',
        el('em', {}, 'Del'),
        ' eller ',
        el('em', {}, 'Eksporter'),
        ', velg GPX og ',
        el('em', {}, 'Arkiver i Filer'),
        '.',
      ),
      el(
        'li',
        {},
        el('strong', {}, 'Trykk «Velg GPX-fil» og finn filen. '),
        pc() ? 'Du kan også dra filene rett inn på kartet.' : 'Spør telefonen hva du vil gjøre, velg «Velg fil» (eller «Bla gjennom»).',
      ),
      el(
        'li',
        {},
        el('strong', {}, 'Bilder (valgfritt). '),
        'Har veipunktene bilder, velg bildefilene samtidig med GPX-filen, eller velg en ZIP-fil med både GPX og bilder.',
      ),
    ),
    el('div', { class: 'knapperad' }, el('button', { class: 'hovedknapp', onclick: velgGpxFil }, 'Velg GPX-fil')),
  );
}

const erGpx = (navn) => /\.gpx$/i.test(navn);
const erZip = (navn) => /\.zip$/i.test(navn);
const erBilde = (navn, type = '') => type.startsWith('image/') || /\.(jpe?g|png|heic|heif|webp|gif)$/i.test(navn);
const signatur = (s) => (s.punkter.length ? [s.punkter[0], s.punkter.at(-1)] : [s.veipunkter[0], s.veipunkter.at(-1)]).map((p) => `${p.lon},${p.lat}`).join('|') + `|${s.punkter.length}|${s.veipunkter?.length || 0}`;

/**
 * Henter inn GPX-filer. Bilder som veipunktene lenker til, kan følge med som
 * egne filer (velg dem sammen med GPX-filen) eller ligge i samme ZIP-fil.
 */
export async function importer(filer) {
  melding('Leser filen …', 20000);
  const gpxer = []; // { navn, tekst }
  const bilder = new Map(); // filnavn (små bokstaver) → Blob
  const feil = [];
  for (const f of filer) {
    try {
      if (erGpx(f.name) || f.type === 'application/gpx+xml') gpxer.push({ navn: f.name, tekst: await f.text() });
      else if (erZip(f.name)) {
        for (const [navn, data] of await lesZip(f)) {
          const kort = navn.split('/').pop();
          if (kort.startsWith('.') || navn.includes('__MACOSX')) continue;
          if (erGpx(kort)) gpxer.push({ navn: kort, tekst: new TextDecoder().decode(data) });
          else if (erBilde(kort)) bilder.set(kort.toLowerCase(), new Blob([data], { type: 'image/jpeg' }));
        }
      } else if (erBilde(f.name, f.type)) bilder.set(f.name.toLowerCase(), f);
      else feil.push(`«${f.name}» er ikke en GPX-fil`);
    } catch (e) {
      feil.push(`«${f.name}»: ${e.message}`);
    }
  }
  if (!gpxer.length) return melding(feil[0] || 'Velg en GPX-fil (eller en ZIP-fil med GPX og bilder).', 6000);

  const finnes = new Set(lagrede.map(signatur));
  const nye = [];
  let dubletter = 0;
  let manglerBilde = 0;
  for (const g of gpxer) {
    let data;
    try {
      data = lesGpx(g.tekst, g.navn);
    } catch (e) {
      feil.push(`«${g.navn}»: ${e.message}`);
      continue;
    }
    for (const d of data.spor) {
      const id = lager.nyId();
      const tider = [...d.punkter, ...d.veipunkter].map((p) => p.t).filter((t) => t != null);
      const spor = {
        id,
        navn: d.navn,
        ...(d.beskrivelse && { beskrivelse: d.beskrivelse }),
        start: tider.length ? Math.min(...tider) : Date.now(),
        ...(tider.length && { slutt: Math.max(...tider) }),
        punkter: d.punkter,
        veipunkter: d.veipunkter,
        tidForPause: tidFraPunkter(d.punkter),
        status: 'ferdig',
        importert: { fil: g.navn, ...(data.app && { app: data.app }), dato: Date.now() },
      };
      if (finnes.has(signatur(spor))) {
        dubletter++;
        continue;
      }
      // Bilder som veipunktene lenker til
      for (const v of spor.veipunkter) {
        if (!v.bildefil) continue;
        const blob = bilder.get(v.bildefil);
        if (!blob) {
          manglerBilde++;
          continue;
        }
        try {
          const b = await forberedBilde(blob);
          const bid = lager.nyId();
          await lager.lagre(lager.BILDER, { id: bid, sporId: id, full: b.full, mini: b.mini }, { stille: true });
          v.bilde = bid;
        } catch {
          manglerBilde++;
        }
      }
      spor.lengde = lengde(spor);
      finnes.add(signatur(spor));
      nye.push(spor);
    }
  }
  for (const s of nye) await lager.lagre(lager.SPOR, s);
  if (nye.length) visImport = false;
  lagrede = [...nye, ...lagrede].sort((a, b) => b.start - a.start);
  tegn();

  if (nye.length) {
    const e = createEmpty();
    for (const s of nye) {
      const u = utstrekning(s);
      if (u) extend(e, u);
    }
    if (!isEmpty(e)) view.fit(e, { padding: [80, 60, window.innerHeight * 0.45, 60], maxZoom: 17, duration: 600 });
  }
  visPanel('sporpanel', { veksle: false });
  renderPanel();

  const deler = [];
  if (nye.length) deler.push(nye.length === 1 ? `Hentet inn «${nye[0].navn}»` : `Hentet inn ${nye.length} spor`);
  if (dubletter) deler.push(dubletter === 1 ? '1 spor var allerede hentet inn' : `${dubletter} spor var allerede hentet inn`);
  if (manglerBilde) deler.push(`${manglerBilde === 1 ? '1 bilde' : `${manglerBilde} bilder`} fulgte ikke med (velg bildene sammen med GPX-filen, eller bruk en ZIP-fil)`);
  if (feil.length) deler.push(feil.join('. '));
  melding(`${deler.join('. ')}.`, nye.length && !feil.length && !manglerBilde ? 4000 : 8000);
}

// Dra og slipp filer på kartet (PC)
const kartEl = map.getTargetElement();
kartEl.addEventListener('dragover', (e) => {
  if (![...(e.dataTransfer?.types || [])].includes('Files')) return;
  e.preventDefault();
  e.dataTransfer.dropEffect = 'copy';
});
kartEl.addEventListener('drop', (e) => {
  const filer = [...(e.dataTransfer?.files || [])];
  if (!filer.some((f) => erGpx(f.name) || erZip(f.name))) return;
  e.preventDefault();
  importer(filer);
});
// GPX-filer åpnet med appen (installert på PC, Chrome/Edge)
if ('launchQueue' in window) {
  window.launchQueue.setConsumer(async (p) => {
    if (!p.files?.length) return;
    importer(await Promise.all(p.files.map((h) => h.getFile())));
  });
}

// ---------- Deling med alle brukere ----------
async function delMedAlle(s) {
  const bruker = brukernavn();
  if (!bruker) {
    melding('Logg inn under «Lagring i skyen» for å dele spor med de andre brukerne.', 6000);
    return false;
  }
  if (s.delt) {
    if (!confirm(`Slutte å dele «${s.navn}»? Det fjernes fra de andre brukerne og blir bare liggende hos deg.`)) return false;
    delete s.delt;
    delete s.delAv;
  } else {
    s.delt = true;
    s.delAv = bruker;
  }
  await lager.lagre(lager.SPOR, s);
  melding(s.delt ? 'Sporet deles med alle brukere ved neste synkronisering.' : 'Sporet er ikke delt lenger.', 4000);
  tegn();
  renderPanel();
  return true;
}

async function settFarge(s, farge) {
  s.farge = farge;
  await lager.lagre(lager.SPOR, s);
  tegn();
  renderPanel();
}

const fargevalg = (s, etter) =>
  el(
    'div',
    { class: 'fargevalg', role: 'group', 'aria-label': 'Farge' },
    FARGER.map((f) =>
      el('button', {
        class: `fargeprikk${fargeFor(s) === f ? ' valgt' : ''}`,
        style: `--farge:${f}`,
        'aria-label': `Farge ${f}`,
        'aria-pressed': String(fargeFor(s) === f),
        onclick: async () => {
          await settFarge(s, f);
          etter?.();
        },
      }),
    ),
  );

// ---------- Liste: søk, filter, sortering og mapper ----------
const VISNING = 'skogbrukskart:spor-visning';
const visning = { filter: 'alle', sortering: 'nyest', lukkede: [] };
try {
  Object.assign(visning, JSON.parse(localStorage.getItem(VISNING) || '{}'));
} catch {
  /* ugyldig lagret visning */
}
const lagreVisning = () => localStorage.setItem(VISNING, JSON.stringify(visning));
let sok = '';
const UTEN_MAPPE = 'Uten mappe';
const FILTRE = [
  ['alle', 'Alle'],
  ['mine', 'Mine'],
  ['delt', 'Delt'],
  ['synlige', 'Synlige'],
];
const SORTERINGER = [
  ['nyest', 'Nyeste først'],
  ['eldst', 'Eldste først'],
  ['navn', 'Navn'],
  ['lengde', 'Lengst først'],
];
const navnSammenlign = (a, b) => a.localeCompare(b, 'nb', { numeric: true, sensitivity: 'base' });
const SORTER = {
  nyest: (a, b) => b.start - a.start,
  eldst: (a, b) => a.start - b.start,
  navn: (a, b) => navnSammenlign(a.navn, b.navn),
  lengde: (a, b) => (b.lengde || 0) - (a.lengde || 0),
};

/** Sporene som passer søk og filter, sortert */
function filtrert() {
  const q = sok.trim().toLowerCase();
  return lagrede
    .filter((s) => {
      if (visning.filter === 'mine' && s.delt) return false;
      if (visning.filter === 'delt' && !s.delt) return false;
      if (visning.filter === 'synlige' && s.skjult) return false;
      return !q || `${s.navn} ${s.mappe || ''} ${s.beskrivelse || ''} ${s.delAv || ''}`.toLowerCase().includes(q);
    })
    .sort(SORTER[visning.sortering] || SORTER.nyest);
}

/** Mappene som finnes, i alfabetisk rekkefølge */
const alleMapper = () => [...new Set(lagrede.map((s) => s.mappe).filter(Boolean))].sort(navnSammenlign);

/** [[mappe, [spor]]] med «Uten mappe» sist */
function grupper(liste) {
  const g = new Map();
  for (const s of liste) {
    const m = s.mappe || UTEN_MAPPE;
    if (!g.has(m)) g.set(m, []);
    g.get(m).push(s);
  }
  return [...g].sort(([a], [b]) => (a === UTEN_MAPPE ? 1 : b === UTEN_MAPPE ? -1 : navnSammenlign(a, b)));
}
/** Sporene i den rekkefølgen de står i listen (for forrige/neste) */
const iListen = () => grupper(filtrert()).flatMap(([, l]) => l);

// ---------- Synlighet og markering ----------
async function settSynlig(liste, synlig) {
  for (const s of liste) {
    if (!s.skjult === synlig) continue;
    s.skjult = !synlig;
    await lager.lagre(lager.SPOR, s);
  }
  if (!synlig && liste.some((s) => s.id === valgtId)) valgtId = null;
  tegn();
  renderListe();
}

/** Viser bare dette sporet i kartet */
async function visBare(s) {
  await settSynlig(
    lagrede.filter((x) => x.id !== s.id),
    false,
  );
  await settSynlig([s], true);
  velg(s);
  melding('Bare dette sporet vises. Trykk «Vis alle» for å vise de andre igjen.', 4000);
}

/** Markerer et spor i listen og i kartet (null fjerner markeringen) */
function velg(s, { zoom = true, rull = true } = {}) {
  valgtId = s?.id ?? null;
  if (s?.skjult) {
    s.skjult = false;
    lager.lagre(lager.SPOR, s);
  }
  const m = s && (s.mappe || UTEN_MAPPE);
  if (m && visning.lukkede.includes(m)) {
    visning.lukkede = visning.lukkede.filter((x) => x !== m);
    lagreVisning();
  }
  tegn();
  if (s && zoom) visISporet(s);
  renderListe();
  if (s && rull) document.querySelector(`#sporpanel [data-id="${CSS.escape(s.id)}"]`)?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
}

/** Markerer forrige (-1) eller neste (1) spor i listen */
function stegVis(retning) {
  const l = iListen();
  if (!l.length) return;
  const i = l.findIndex((s) => s.id === valgtId);
  velg(l[i < 0 ? (retning > 0 ? 0 : l.length - 1) : (i + retning + l.length) % l.length]);
}

// Markeringen fjernes når man trykker i kartet utenfor sporene, eller lukker sporvisningen
map.on('singleclick', (e) => {
  if (!valgtId) return;
  const treff = map.forEachFeatureAtPixel(e.pixel, (f) => f, { layerFilter: (l) => l.getSource() === kilde, hitTolerance: 10 });
  if (!treff) velg(null, { zoom: false, rull: false });
});
const SPORPANELER = ['sporpanel', 'infopanel', 'profilpanel'];
for (const id of SPORPANELER)
  vedLukking(id, () => {
    if (valgtId && !SPORPANELER.includes(apentPanel())) {
      valgtId = null;
      tegn();
    }
  });

// ---------- Mapper ----------
async function settMappe(s, mappe) {
  if (mappe) s.mappe = mappe;
  else delete s.mappe;
  await lager.lagre(lager.SPOR, s);
  renderListe();
}

function mappevalg(s, etter) {
  const NY = '\u0000ny';
  return el(
    'label',
    { class: 'mappevalg' },
    ikon('mappe'),
    el(
      'select',
      {
        'aria-label': 'Mappe',
        onchange: async (e) => {
          let verdi = e.target.value;
          if (verdi === NY) {
            verdi = (prompt('Navn på ny mappe:', '') || '').trim();
            if (!verdi) return (e.target.value = s.mappe || '');
          }
          await settMappe(s, verdi);
          etter?.();
        },
      },
      el('option', { value: '', selected: !s.mappe }, 'Ingen mappe'),
      alleMapper().map((m) => el('option', { value: m, selected: s.mappe === m }, m)),
      el('option', { value: NY }, 'Ny mappe …'),
    ),
  );
}

async function giMappeNyttNavn(gammel) {
  const ny = (prompt(`Nytt navn på mappen «${gammel}»:`, gammel) || '').trim();
  if (!ny || ny === gammel) return;
  for (const s of lagrede.filter((x) => x.mappe === gammel)) {
    s.mappe = ny;
    await lager.lagre(lager.SPOR, s);
  }
  if (visning.lukkede.includes(gammel)) visning.lukkede = visning.lukkede.map((x) => (x === gammel ? ny : x));
  lagreVisning();
  renderListe();
}

// ---------- Detaljer om et spor (i listen og i kartet) ----------
function sporDetaljer(s, { iPanel, lukk }) {
  const boks = el('div', { class: 'spordetaljer' });
  const oppdater = () => {
    const opphav = [];
    if (s.importert) opphav.push(`Importert fra ${s.importert.app || 'GPX-fil'}`);
    if (s.delt) opphav.push(s.delAv ? `Delt med alle av ${s.delAv}` : 'Delt med alle');
    const navnefelt = el('input', {
      class: 'navnefelt objektnavn',
      value: s.navn,
      'aria-label': 'Navn på sporet',
      onchange: async (e) => {
        s.navn = e.target.value.trim() || s.navn;
        await lager.lagre(lager.SPOR, s);
        if (!iPanel) renderPanel();
      },
    });
    fyll(
      boks,
      navnefelt,
      s.beskrivelse && el('p', { class: 'liten' }, s.beskrivelse),
      el('div', { class: 'liten dempet' }, `${sammendrag(s)}${s.punkter.length ? ` · ${s.punkter.length} punkter` : ''}`),
      opphav.length > 0 && el('div', { class: 'liten dempet' }, opphav.join(' · ')),
      el('div', { class: 'detaljrad' }, mappevalg(s, oppdater), fargevalg(s, oppdater)),
      el(
        'div',
        { class: 'smaa-knapper' },
        iPanel && el('button', { class: 'sekundaerknapp liten', onclick: () => visBare(s) }, 'Vis bare dette'),
        s.punkter.length > 1 &&
          el('button', { class: 'sekundaerknapp liten', onclick: () => visProfil(sporFeature(s), { tilbake: 'sporpanel', tilbakeTekst: 'Til sporene' }) }, 'Høydeprofil'),
        el('button', { class: 'sekundaerknapp liten', onclick: async () => (await delMedAlle(s)) && oppdater() }, s.delt ? 'Slutt å dele' : 'Del med alle'),
        el('button', { class: 'sekundaerknapp liten', onclick: () => eksporter([s]) }, 'GPX'),
        !iPanel &&
          el(
            'button',
            {
              class: 'sekundaerknapp liten',
              onclick: async () => {
                s.skjult = true;
                await lager.lagre(lager.SPOR, s);
                valgtId = null;
                tegn();
                renderPanel();
                lukk();
                melding('Sporet er skjult. Vis det igjen under GPS-spor.');
              },
            },
            'Skjul',
          ),
        !iPanel &&
          el(
            'button',
            {
              class: 'sekundaerknapp liten',
              onclick: () => {
                visPanel('sporpanel', { veksle: false });
                velg(s, { zoom: false });
              },
            },
            'Vis i listen',
          ),
        el(
          'button',
          { class: 'sekundaerknapp liten farlig', onclick: async () => (await slettSpor(s)) && (lukk?.(), melding('Sporet er slettet.')) },
          'Slett',
        ),
      ),
    );
  };
  oppdater();
  return boks;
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
    spor: liste.filter((s) => s.punkter.length > 1).map((s) => ({ navn: s.navn, segmenter: segmenter(s) })),
    punkter: liste.flatMap((s) => (s.veipunkter || []).map((v) => ({ navn: v.navn, beskrivelse: v.beskrivelse, lon: v.lon, lat: v.lat, z: v.z, t: v.t }))),
  });
  const navn = liste.length === 1 ? liste[0].navn.replace(/[^\wæøåÆØÅ.-]+/g, '_') : `spor_${filnavnDato()}`;
  await delFil(new File([gpx], `${navn}.gpx`, { type: 'application/gpx+xml' }));
}

/** Én rad i listen: avkrysning for synlighet, farge, navn og sammendrag. Trykk markerer sporet. */
function sporRad(s, nr, antall) {
  const valgt = s.id === valgtId;
  return el(
    'li',
    { class: `sporrad${valgt ? ' valgt' : ''}${s.skjult ? ' skjult' : ''}`, 'data-id': s.id },
    el(
      'div',
      {
        class: 'sporrad-hoved',
        role: 'button',
        tabindex: '0',
        'aria-expanded': String(valgt),
        onclick: (e) => {
          if (e.target.closest('input')) return;
          velg(valgt ? null : s, { zoom: !valgt, rull: false });
        },
        onkeydown: (e) => {
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            velg(valgt ? null : s, { zoom: !valgt });
          }
        },
      },
      el('input', {
        type: 'checkbox',
        class: 'synlig',
        checked: !s.skjult,
        'aria-label': `Vis «${s.navn}» i kartet`,
        title: s.skjult ? 'Vis i kartet' : 'Skjul i kartet',
        onclick: (e) => e.stopPropagation(),
        onchange: (e) => settSynlig([s], e.target.checked),
      }),
      el('span', { class: 'sporfarge', style: `--farge:${fargeFor(s)}` }),
      el(
        'div',
        { class: 'sporrad-tekst' },
        el('span', { class: 'sporrad-navn' }, s.navn),
        el('span', { class: 'liten dempet' }, sammendrag(s), s.delt && el('span', { class: 'deltmerke' }, s.delAv ? `Delt av ${s.delAv}` : 'Delt')),
      ),
      ikon(valgt ? 'opp' : 'ned', 'ikon pil'),
    ),
    valgt &&
      el(
        'div',
        { class: 'sporrad-detaljer' },
        el(
          'div',
          { class: 'stegrad' },
          el('button', { class: 'sekundaerknapp liten', 'aria-label': 'Forrige spor', onclick: () => stegVis(-1) }, ikon('venstre'), 'Forrige'),
          el('span', { class: 'liten dempet' }, `${nr} av ${antall}`),
          el('button', { class: 'sekundaerknapp liten', 'aria-label': 'Neste spor', onclick: () => stegVis(1) }, 'Neste', ikon('hoyre')),
        ),
        sporDetaljer(s, { iPanel: true, lukk: () => velg(null, { zoom: false }) }),
      ),
  );
}

let listeboks = null;
/** Tegner bare listen på nytt (så søkefeltet beholder fokus) */
function renderListe() {
  if (!listeboks || !listeboks.isConnected) return renderPanel();
  const liste = filtrert();
  const grupperte = grupper(liste);
  const rekkefolge = grupperte.flatMap(([, l]) => l);
  const nr = (s) => rekkefolge.indexOf(s) + 1;
  const deler = [];
  if (!liste.length) deler.push(el('p', { class: 'liten dempet' }, sok ? 'Ingen spor passer søket.' : 'Ingen spor i dette utvalget.'));
  else if (grupperte.length === 1 && grupperte[0][0] === UTEN_MAPPE)
    deler.push(el('ul', { class: 'sporliste' }, liste.map((s) => sporRad(s, nr(s), rekkefolge.length))));
  else
    for (const [mappe, l] of grupperte) {
      const lukket = visning.lukkede.includes(mappe) && !l.some((s) => s.id === valgtId);
      const synlige = l.filter((s) => !s.skjult).length;
      const boks = el('input', {
        type: 'checkbox',
        class: 'synlig',
        checked: synlige === l.length,
        'aria-label': `Vis alle i «${mappe}»`,
        onchange: (e) => settSynlig(l, e.target.checked),
      });
      boks.indeterminate = synlige > 0 && synlige < l.length;
      deler.push(
        el(
          'section',
          { class: 'sporgruppe' },
          el(
            'div',
            { class: 'gruppetopp' },
            boks,
            el(
              'button',
              {
                class: 'gruppenavn',
                'aria-expanded': String(!lukket),
                onclick: () => {
                  visning.lukkede = lukket ? visning.lukkede.filter((x) => x !== mappe) : [...visning.lukkede, mappe];
                  lagreVisning();
                  renderListe();
                },
              },
              ikon(lukket ? 'hoyre' : 'ned', 'ikon pil'),
              el('span', {}, mappe),
              el('span', { class: 'antall' }, synlige === l.length ? String(l.length) : `${synlige} av ${l.length} vises`),
            ),
            mappe !== UTEN_MAPPE && el('button', { class: 'lenkeknapp liten', onclick: () => giMappeNyttNavn(mappe) }, 'Endre navn'),
          ),
          !lukket && el('ul', { class: 'sporliste' }, l.map((s) => sporRad(s, nr(s), rekkefolge.length))),
        ),
      );
    }
  fyll(listeboks, deler);
}

function verktoylinje() {
  const synligeIUtvalg = () => filtrert();
  return el(
    'div',
    { class: 'sporverktoy' },
    el('input', {
      type: 'search',
      class: 'sporsok',
      placeholder: 'Søk i spor og mapper',
      'aria-label': 'Søk i spor',
      value: sok,
      oninput: (e) => {
        sok = e.target.value;
        renderListe();
      },
    }),
    el(
      'div',
      { class: 'filterrad', role: 'group', 'aria-label': 'Utvalg' },
      FILTRE.map(([id, navn]) =>
        el(
          'button',
          {
            class: `filterknapp${visning.filter === id ? ' valgt' : ''}`,
            'aria-pressed': String(visning.filter === id),
            onclick: () => {
              visning.filter = id;
              lagreVisning();
              renderPanel();
            },
          },
          navn,
          id !== 'alle' && el('span', { class: 'antall' }, String(lagrede.filter((s) => (id === 'mine' ? !s.delt : id === 'delt' ? s.delt : !s.skjult)).length)),
        ),
      ),
    ),
    el(
      'div',
      { class: 'sorterrad' },
      el(
        'select',
        {
          'aria-label': 'Sortering',
          onchange: (e) => {
            visning.sortering = e.target.value;
            lagreVisning();
            renderListe();
          },
        },
        SORTERINGER.map(([id, navn]) => el('option', { value: id, selected: visning.sortering === id }, navn)),
      ),
      el('span', { class: 'fyll' }),
      el('button', { class: 'lenkeknapp liten', onclick: () => settSynlig(synligeIUtvalg(), true) }, 'Vis alle'),
      el('button', { class: 'lenkeknapp liten', onclick: () => settSynlig(synligeIUtvalg(), false) }, 'Skjul alle'),
    ),
  );
}

function renderPanel() {
  const innhold = $('#sporpanel-innhold');
  if (!innhold || apentPanel() !== 'sporpanel') return;
  tallboks = null;
  listeboks = null;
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
      // Under sporingen, der den virker: holder skjermen på så GPS-en ikke stopper
      'wakeLock' in navigator &&
        el(
          'label',
          { class: 'bryterrad' },
          el('input', {
            type: 'checkbox',
            class: 'bryter',
            checked: holdSkjermPa,
            onchange: (e) => {
              holdSkjermPa = e.target.checked;
              if (holdSkjermPa) holdVaaken();
              else slippVaaken();
            },
          }),
          el('span', {}, 'Hold skjermen på', el('span', { class: 'liten dempet blokk' }, 'Nødvendig for at GPS-en skal fortsette på iPhone')),
        ),
    );
  } else {
    deler.push(
      el(
        'div',
        { class: 'knapperad' },
        el('button', { class: 'hovedknapp', onclick: startSporing }, 'Start sporing'),
        el('button', { class: 'sekundaerknapp', onclick: visImportveiledning }, 'Importer GPX-fil'),
      ),
      el('p', { class: 'liten dempet' }, 'wakeLock' in navigator ? 'Skjermen holdes på under sporingen, så GPS-en ikke stopper.' : 'Hold appen åpen og skjermen på mens du sporer. iPhone stopper GPS-en i bakgrunnen.'),
    );
  }

  // Veiledningen øverst når den er bedt om, og under sporingsknappene når det ikke finnes spor ennå
  if (!opptak && visImport) deler.unshift(importkort());
  else if (!opptak && !lagrede.length) deler.push(importkort());

  deler.push(el('h3', {}, lagrede.length ? `Lagrede spor (${lagrede.length})` : 'Lagrede spor'));
  if (!lagrede.length) deler.push(el('p', { class: 'liten dempet' }, 'Ingen lagrede spor ennå. Start en sporing, eller hent inn en GPX-fil som beskrevet over.'));
  else {
    listeboks = el('div', { class: 'sporlisteboks' });
    deler.push(
      verktoylinje(),
      el('p', { class: 'liten dempet hjelpetekst' }, 'Kryss av for å vise et spor i kartet. Trykk på et spor for å markere det og bla gjennom sporene ett og ett.'),
      listeboks,
    );
  }
  deler.push(
    el(
      'p',
      { class: 'liten dempet' },
      brukernavn()
        ? 'Delte spor synkroniseres til alle som er logget inn. Marker et spor og velg «Del med alle» for å dele det.'
        : 'Logg inn under «Lagring i skyen» for å dele spor med de andre brukerne og se sporene de har delt.',
    ),
  );
  if (lagrede.length) deler.push(el('button', { class: 'lenkeknapp', onclick: () => eksporter(filtrert()) }, 'Eksporter sporene i listen (GPX)'));
  fyll(innhold, deler);
  if (listeboks) renderListe();
  oppdaterTall();
}

vedApning('sporpanel', renderPanel);

/** Sletter bildene som hører til et spors veipunkter */
async function slettBilder(s) {
  for (const v of s.veipunkter || []) if (v.bilde) await lager.slett(lager.BILDER, v.bilde, { stille: true });
}

/** Sletter et lagret spor (etter bekreftelse). Gir true hvis det ble slettet. */
async function slettSpor(s) {
  if (!confirm(s.delt ? `Slette «${s.navn}»? Sporet er delt, og slettes for alle brukere.` : `Slette «${s.navn}»?`)) return false;
  await slettBilder(s);
  await lager.slett(lager.SPOR, s.id);
  lagrede = lagrede.filter((x) => x.id !== s.id);
  if (valgtId === s.id) valgtId = null;
  tegn();
  renderPanel();
  return true;
}

// ---------- Trykk på et spor eller veipunkt i kartet ----------
function veipunktInnhold(s, i, lukk) {
  const v = s.veipunkter[i];
  const k = formaterKoordinat(fromLonLat([v.lon, v.lat]));
  const bildeboks = el('div', { class: 'bildeliste' });
  if (v.bilde)
    lager.hent(lager.BILDER, v.bilde).then((b) => {
      if (b) bildeboks.append(el('div', { class: 'bildeminiatyr stort' }, el('img', { src: urlFor(b.mini), alt: v.navn || 'Bilde', onclick: () => visBildeStort(b.full) })));
      else bildeboks.append(el('p', { class: 'liten dempet' }, 'Bildet er ikke hentet til denne enheten ennå.'));
    });
  const info = [];
  if (v.t) info.push(new Date(v.t).toLocaleString('nb', { dateStyle: 'medium', timeStyle: 'short' }));
  if (v.z != null) info.push(`${Math.round(v.z)} moh.`);
  return [
    el('h3', { class: 'objektnavn' }, v.navn || 'Veipunkt'),
    v.beskrivelse && el('p', { class: 'liten' }, v.beskrivelse),
    info.length > 0 && el('div', { class: 'liten dempet' }, info.join(' · ')),
    el('div', { class: 'liten dempet' }, `${k.utm} · ${k.grader}`),
    bildeboks,
    !v.bilde && v.bildefil && el('p', { class: 'liten dempet' }, `Bildet (${v.bildefil}) fulgte ikke med GPX-filen.`),
    el('div', { class: 'liten dempet' }, 'Fra ', el('strong', {}, s.navn)),
    el(
      'div',
      { class: 'smaa-knapper' },
      el('button', { class: 'sekundaerknapp liten', onclick: () => (lukk(), visISporet(s)) }, 'Vis hele sporet'),
      el(
        'button',
        {
          class: 'sekundaerknapp liten farlig',
          onclick: async () => {
            if (!confirm(`Slette veipunktet «${v.navn || 'uten navn'}»${s.delt ? ' for alle brukere' : ''}?`)) return;
            if (v.bilde) await lager.slett(lager.BILDER, v.bilde, { stille: true });
            s.veipunkter.splice(i, 1);
            if (!s.punkter.length && !s.veipunkter.length) {
              await lager.slett(lager.SPOR, s.id);
              lagrede = lagrede.filter((x) => x.id !== s.id);
            } else await lager.lagre(lager.SPOR, s);
            tegn();
            renderPanel();
            lukk();
            melding('Veipunktet er slettet.');
          },
        },
        'Slett veipunkt',
      ),
    ),
  ];
}

function sporInnhold(s, lukk) {
  // Trykk på et spor i kartet markerer det også
  if (valgtId !== s.id) {
    valgtId = s.id;
    tegn();
  }
  return [sporDetaljer(s, { iPanel: false, lukk })];
}

leggTilKlikkbart({
  kilde,
  tittel: (f) => (f.get('veipunkt') ? 'Veipunkt' : 'GPS-spor'),
  innhold: (f, lukk) => {
    if (f.get('aktiv')) {
      return [
        el('h3', { class: 'objektnavn' }, opptak?.spor.navn || 'Spor'),
        el('div', { class: 'liten' }, `${opptak?.pauset ? 'Sporingen er på pause' : 'Sporing pågår'} · ${formaterLengde(lengde(opptak.spor))}`),
        el('div', { class: 'smaa-knapper' }, el('button', { class: 'sekundaerknapp liten', onclick: () => visPanel('sporpanel', { veksle: false }) }, 'Åpne GPS-spor')),
      ];
    }
    const s = lagrede.find((x) => x.id === (f.get('veipunkt') ? f.get('sporId') : f.getId()));
    if (!s) return [el('p', { class: 'dempet' }, 'Fant ikke sporet.')];
    if (f.get('veipunkt')) return s.veipunkter?.[f.get('indeks')] ? veipunktInnhold(s, f.get('indeks'), lukk) : [el('p', { class: 'dempet' }, 'Fant ikke veipunktet.')];
    return sporInnhold(s, lukk);
  },
});

/** Leser lagrede spor på nytt (etter import eller synkronisering) */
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
