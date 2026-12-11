// Observasjoner festet til et punkt: tittel, kategori, notat og bilder.
// Lagres på enheten (IndexedDB), vises som markører og kan eksporteres som
// ZIP med GeoJSON, GPX og bildene. ZIP-en fungerer også som sikkerhetskopi.
import VectorLayer from 'ol/layer/Vector.js';
import VectorSource from 'ol/source/Vector.js';
import Feature from 'ol/Feature.js';
import Point from 'ol/geom/Point.js';
import { fromLonLat, toLonLat } from 'ol/proj.js';
import { Style, Fill, Stroke, Circle as CircleStyle, Text } from 'ol/style.js';

import { $, el, fyll, melding, formaterKoordinat } from './felles.js';
import { map, view } from './kart.js';
import { visPanel, vedApning, vedLukking, apentPanel } from './panel.js';
import { leggTilPunkthandling, fangKlikk } from './info.js';
import { sistePosisjon } from './posisjon.js';
import * as lager from './lager.js';
import { segmenter, lastSporPaaNytt } from './spor.js';
import { lagGpx, lagZip, lesZip, delFil, filnavnDato } from './eksport.js';

export const KATEGORIER = [
  { id: 'skade', navn: 'Skogskade', farge: '#e53935' },
  { id: 'hogst', navn: 'Hogst og skjøtsel', farge: '#2e7d32' },
  { id: 'vilt', navn: 'Vilt', farge: '#8e24aa' },
  { id: 'grense', navn: 'Grense og merke', farge: '#1e88e5' },
  { id: 'vei', navn: 'Vei, grøft og bekk', farge: '#6d4c41' },
  { id: 'annet', navn: 'Annet', farge: '#616161' },
];
const kategori = (id) => KATEGORIER.find((k) => k.id === id) || KATEGORIER.at(-1);

// ---------- Kartlag ----------
const stilBuffer = new Map();
function stil(f) {
  const k = kategori(f.get('kategori'));
  const valgt = f.get('valgt');
  const nokkel = `${k.id}|${valgt}`;
  if (!stilBuffer.has(nokkel)) {
    stilBuffer.set(
      nokkel,
      new Style({
        image: new CircleStyle({
          radius: valgt ? 11 : 8,
          fill: new Fill({ color: k.farge }),
          stroke: new Stroke({ color: '#fff', width: valgt ? 3.5 : 2.5 }),
        }),
      }),
    );
  }
  return stilBuffer.get(nokkel);
}
const kilde = new VectorSource();
const obsLag = new VectorLayer({ source: kilde, zIndex: 250, style: stil });
map.addLayer(obsLag);

// Midlertidig nål mens en observasjon redigeres
const nalKilde = new VectorSource();
map.addLayer(
  new VectorLayer({
    source: nalKilde,
    zIndex: 260,
    style: new Style({
      image: new CircleStyle({ radius: 10, fill: new Fill({ color: 'rgba(255,255,255,0.6)' }), stroke: new Stroke({ color: '#1c1c1e', width: 2.5, lineDash: [4, 3] }) }),
      text: new Text({ text: '+', font: '700 16px system-ui', fill: new Fill({ color: '#1c1c1e' }) }),
    }),
  }),
);

// ---------- Data ----------
let observasjoner = [];
let visning = { type: 'liste' }; // liste | detalj {obs} | skjema {utkast}

function tegn() {
  kilde.clear();
  for (const o of observasjoner) {
    const f = new Feature(new Point(fromLonLat([o.lon, o.lat])));
    f.setId(o.id);
    f.set('kategori', o.kategori);
    f.set('valgt', visning.obs?.id === o.id || visning.utkast?.id === o.id);
    kilde.addFeature(f);
  }
}

// Trykk på en markør åpner observasjonen
fangKlikk((e) => {
  const f = map.forEachFeatureAtPixel(e.pixel, (x) => x, { layerFilter: (l) => l === obsLag, hitTolerance: 8 });
  if (!f) return false;
  const o = observasjoner.find((x) => x.id === f.getId());
  if (o) visObservasjon(o);
  return !!o;
});

/** Flytter kartet slik at punktet havner over panelet */
function visOverPanel(koord, zoom) {
  const z = zoom ?? view.getZoom();
  const res = view.getResolutionForZoom(z);
  const panel = $('#obspanel');
  const h = panel && !panel.hidden && matchMedia('(max-width: 699px)').matches ? panel.getBoundingClientRect().height : 0;
  view.animate({ center: [koord[0], koord[1] - (res * h) / 2], zoom: z, duration: 400 });
}

// ---------- Bilder ----------
/** Skalerer ned og lagrer som JPEG. Returnerer { full, mini } som Blob. */
async function forberedBilde(fil) {
  const url = URL.createObjectURL(fil);
  try {
    const img = new Image();
    img.src = url;
    await img.decode();
    const lag = (maks, kvalitet) => {
      const skala = Math.min(1, maks / Math.max(img.naturalWidth, img.naturalHeight));
      const c = document.createElement('canvas');
      c.width = Math.round(img.naturalWidth * skala);
      c.height = Math.round(img.naturalHeight * skala);
      c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
      return new Promise((ok) => c.toBlob(ok, 'image/jpeg', kvalitet));
    };
    return { full: await lag(1600, 0.85), mini: await lag(320, 0.75) };
  } finally {
    URL.revokeObjectURL(url);
  }
}

const bildeUrler = new Map(); // blob → objectURL, ryddes når panelet lukkes
function urlFor(blob) {
  if (!bildeUrler.has(blob)) bildeUrler.set(blob, URL.createObjectURL(blob));
  return bildeUrler.get(blob);
}
function ryddUrler() {
  for (const u of bildeUrler.values()) URL.revokeObjectURL(u);
  bildeUrler.clear();
}

function visBildeStort(blob) {
  const lag = el(
    'div',
    { class: 'bildevisning', onclick: () => lag.remove(), role: 'dialog', 'aria-label': 'Bilde' },
    el('img', { src: urlFor(blob), alt: '' }),
    el('button', { class: 'lukk', 'aria-label': 'Lukk' }, '✕'),
  );
  document.body.append(lag);
}

// ---------- Ny / rediger ----------
function nyttUtkast(koord, noyaktighet = null) {
  const [lon, lat] = toLonLat(koord);
  return { id: null, tittel: '', kategori: 'annet', notat: '', lon, lat, noyaktighet, bilder: [], nyeBilder: [], fjernBilder: [] };
}

export function nyObservasjon(koord, noyaktighet) {
  visning = { type: 'skjema', utkast: nyttUtkast(koord, noyaktighet) };
  visPanel('obspanel', { veksle: false });
  render();
}

async function nyPaaMinPosisjon() {
  if (sistePosisjon && Date.now() - sistePosisjon.tid < 15000) {
    nyObservasjon(sistePosisjon.koord, sistePosisjon.noyaktighet);
    return visOverPanel(sistePosisjon.koord);
  }
  if (!('geolocation' in navigator)) return melding('Posisjon er ikke tilgjengelig på denne enheten.');
  melding('Finner posisjonen …', 15000);
  navigator.geolocation.getCurrentPosition(
    (pos) => {
      melding('Posisjonen er funnet.', 1500);
      const koord = fromLonLat([pos.coords.longitude, pos.coords.latitude]);
      nyObservasjon(koord, pos.coords.accuracy);
      visOverPanel(koord, Math.max(view.getZoom(), 16));
    },
    (e) => melding(e.code === 1 ? 'Appen har ikke lov til å bruke posisjon.' : 'Fant ikke posisjonen. Prøv «Midt i kartet» i stedet.', 6000),
    { enableHighAccuracy: true, timeout: 15000, maximumAge: 5000 },
  );
}

async function redigerObservasjon(o) {
  const bilder = await Promise.all(o.bilder.map((id) => lager.hent(lager.BILDER, id)));
  visning = {
    type: 'skjema',
    utkast: { ...o, bilder: bilder.filter(Boolean), nyeBilder: [], fjernBilder: [] },
  };
  render();
}

async function lagreUtkast(u) {
  const naa = Date.now();
  const id = u.id || lager.nyId();
  for (const b of u.fjernBilder) await lager.slett(lager.BILDER, b);
  const nyeIder = [];
  for (const b of u.nyeBilder) {
    const bid = lager.nyId();
    await lager.lagre(lager.BILDER, { id: bid, obsId: id, full: b.full, mini: b.mini });
    nyeIder.push(bid);
  }
  const gammel = observasjoner.find((x) => x.id === id);
  const obs = {
    id,
    tittel: u.tittel.trim() || kategori(u.kategori).navn,
    kategori: u.kategori,
    notat: u.notat.trim(),
    lon: u.lon,
    lat: u.lat,
    noyaktighet: u.noyaktighet,
    opprettet: gammel?.opprettet || naa,
    endret: naa,
    bilder: [...u.bilder.map((b) => b.id), ...nyeIder],
  };
  await lager.lagre(lager.OBS, obs);
  observasjoner = [obs, ...observasjoner.filter((x) => x.id !== id)];
  lager.sikreLagring();
  visning = { type: 'detalj', obs };
  nalKilde.clear();
  tegn();
  render();
  melding('Observasjonen er lagret.');
}

async function slettObservasjon(o) {
  if (!confirm(`Slette «${o.tittel}»${o.bilder.length ? ` og ${o.bilder.length} bilde${o.bilder.length > 1 ? 'r' : ''}` : ''}?`)) return;
  for (const b of o.bilder) await lager.slett(lager.BILDER, b);
  await lager.slett(lager.OBS, o.id);
  observasjoner = observasjoner.filter((x) => x !== o);
  visning = { type: 'liste' };
  tegn();
  render();
}

export function visObservasjon(o) {
  visning = { type: 'detalj', obs: o };
  visPanel('obspanel', { veksle: false });
  tegn();
  render();
}

// ---------- Deling og eksport ----------
async function delObservasjon(o) {
  const bilder = (await Promise.all(o.bilder.map((id) => lager.hent(lager.BILDER, id)))).filter(Boolean);
  const k = formaterKoordinat(fromLonLat([o.lon, o.lat]));
  const tekst = [o.tittel, `${kategori(o.kategori).navn} · ${new Date(o.opprettet).toLocaleString('nb')}`, o.notat, `${k.utm} (UTM${k.sone})`, `${o.lat.toFixed(6)}, ${o.lon.toFixed(6)}`]
    .filter(Boolean)
    .join('\n');
  const filer = bilder.map((b, i) => new File([b.full], `${o.tittel.replace(/[^\wæøåÆØÅ-]+/g, '_')}_${i + 1}.jpg`, { type: 'image/jpeg' }));
  try {
    if (navigator.canShare?.({ files: filer, text: tekst }) && filer.length) await navigator.share({ title: o.tittel, text: tekst, files: filer });
    else if (navigator.share) await navigator.share({ title: o.tittel, text: tekst });
    else {
      await navigator.clipboard.writeText(tekst);
      melding('Teksten er kopiert.');
    }
  } catch (e) {
    if (e.name !== 'AbortError') melding('Klarte ikke å dele.');
  }
}

/** ZIP med observasjoner (GeoJSON + GPX + bilder), spor (GPX) og alt som data.json for gjenoppretting */
async function eksporterAlt() {
  melding('Lager eksportfil …', 20000);
  const spor = await lager.alle(lager.SPOR);
  const filer = [];
  const bildeNavn = new Map();
  for (const o of observasjoner) {
    for (const [i, bid] of o.bilder.entries()) {
      const b = await lager.hent(lager.BILDER, bid);
      if (!b) continue;
      const navn = `bilder/${o.id}_${i + 1}.jpg`;
      bildeNavn.set(bid, navn);
      filer.push({ navn, data: b.full });
    }
  }
  const geojson = {
    type: 'FeatureCollection',
    features: observasjoner.map((o) => ({
      type: 'Feature',
      geometry: { type: 'Point', coordinates: [o.lon, o.lat] },
      properties: {
        tittel: o.tittel,
        kategori: kategori(o.kategori).navn,
        notat: o.notat,
        opprettet: new Date(o.opprettet).toISOString(),
        noyaktighet_m: o.noyaktighet != null ? Math.round(o.noyaktighet) : null,
        bilder: o.bilder.map((b) => bildeNavn.get(b)).filter(Boolean),
      },
    })),
  };
  const gpx = lagGpx({
    punkter: observasjoner.map((o) => ({ navn: o.tittel, beskrivelse: o.notat, type: kategori(o.kategori).navn, lon: o.lon, lat: o.lat, t: o.opprettet })),
    spor: spor.filter((s) => s.punkter.length > 1).map((s) => ({ navn: s.navn, segmenter: segmenter(s) })),
  });
  const data = { app: 'Skogbrukskart', versjon: 1, eksportert: new Date().toISOString(), observasjoner, spor, bilder: Object.fromEntries(bildeNavn) };
  filer.unshift(
    { navn: 'observasjoner.geojson', data: JSON.stringify(geojson, null, 2) },
    { navn: 'observasjoner_og_spor.gpx', data: gpx },
    { navn: 'data.json', data: JSON.stringify(data) },
    {
      navn: 'LES_MEG.txt',
      data:
        'Eksport fra Skogbrukskart.\n\nobservasjoner.geojson – observasjonene med egenskaper (kan åpnes i QGIS m.fl.)\n' +
        'observasjoner_og_spor.gpx – observasjoner som punkter og spor som linjer (GPS-apper, Garmin m.fl.)\n' +
        'bilder/ – bildene, navnet etter observasjonen\ndata.json – brukes til å gjenopprette alt i appen\n',
    },
  );
  const zip = await lagZip(filer);
  melding('Eksportfilen er klar.', 1500);
  await delFil(new File([zip], `skogbrukskart_${filnavnDato()}.zip`, { type: 'application/zip' }));
}

async function importer(fil) {
  try {
    const zip = await lesZip(fil);
    const data = JSON.parse(new TextDecoder().decode(zip.get('data.json')));
    if (data.app !== 'Skogbrukskart') throw new Error('Ikke en eksport fra Skogbrukskart');
    const bildeFiler = Object.fromEntries(Object.entries(data.bilder || {}));
    let nyeObs = 0;
    let nyeSpor = 0;
    const finnes = new Set(observasjoner.map((o) => o.id));
    for (const o of data.observasjoner || []) {
      if (finnes.has(o.id)) continue;
      for (const bid of o.bilder) {
        const bytes = zip.get(bildeFiler[bid]);
        if (!bytes) continue;
        const full = new Blob([bytes], { type: 'image/jpeg' });
        const mini = (await forberedBilde(full)).mini;
        await lager.lagre(lager.BILDER, { id: bid, obsId: o.id, full, mini });
      }
      await lager.lagre(lager.OBS, o);
      observasjoner.push(o);
      nyeObs++;
    }
    const sporFinnes = new Set((await lager.alle(lager.SPOR)).map((s) => s.id));
    for (const s of data.spor || []) {
      if (sporFinnes.has(s.id) || s.status !== 'ferdig') continue;
      await lager.lagre(lager.SPOR, s);
      nyeSpor++;
    }
    observasjoner.sort((a, b) => b.opprettet - a.opprettet);
    tegn();
    render();
    if (nyeSpor) await lastSporPaaNytt();
    melding(`Hentet inn ${nyeObs} observasjoner og ${nyeSpor} spor.`, 5000);
  } catch (e) {
    console.warn('Import feilet', e);
    melding(`Klarte ikke å lese filen: ${e.message}`, 6000);
  }
}

// ---------- Panel ----------
function render() {
  const innhold = $('#obspanel-innhold');
  if (!innhold || apentPanel() !== 'obspanel') return;
  ryddUrler();
  if (visning.type === 'skjema') return fyll(innhold, renderSkjema(visning.utkast));
  if (visning.type === 'detalj') return renderDetalj(innhold, visning.obs);
  fyll(innhold, renderListe());
}

function renderListe() {
  nalKilde.clear();
  const filvalg = el('input', { type: 'file', accept: '.zip,application/zip', hidden: true, onchange: (e) => e.target.files[0] && importer(e.target.files[0]) });
  return [
    el(
      'div',
      { class: 'knapperad' },
      el('button', { class: 'hovedknapp', onclick: nyPaaMinPosisjon }, 'Ny på min posisjon'),
      el('button', { class: 'sekundaerknapp', onclick: () => nyObservasjon(view.getCenter(), null) }, 'Midt i kartet'),
    ),
    el('p', { class: 'liten dempet' }, 'Du kan også trykke i kartet og velge «Ny observasjon her».'),
    el('h3', {}, `Observasjoner${observasjoner.length ? ` (${observasjoner.length})` : ''}`),
    observasjoner.length
      ? el(
          'ul',
          { class: 'obsliste' },
          observasjoner.map((o) => {
            const k = kategori(o.kategori);
            const mini = el('span', { class: 'obsmini', style: `--farge:${k.farge}` });
            if (o.bilder[0])
              lager.hent(lager.BILDER, o.bilder[0]).then((b) => b && mini.append(el('img', { src: urlFor(b.mini), alt: '' })));
            return el(
              'li',
              { onclick: () => (visObservasjon(o), visOverPanel(fromLonLat([o.lon, o.lat]))) },
              mini,
              el(
                'span',
                { class: 'obstekst' },
                el('strong', {}, o.tittel),
                el('span', { class: 'liten dempet' }, `${k.navn} · ${new Date(o.opprettet).toLocaleDateString('nb', { day: 'numeric', month: 'short', year: 'numeric' })}${o.bilder.length ? ` · ${o.bilder.length} bilde${o.bilder.length > 1 ? 'r' : ''}` : ''}`),
              ),
            );
          }),
        )
      : el('p', { class: 'liten dempet' }, 'Ingen observasjoner ennå.'),
    el('h3', {}, 'Eksport og sikkerhetskopi'),
    el(
      'p',
      { class: 'liten dempet' },
      'Observasjoner, bilder og spor ligger bare på denne telefonen. Eksporter jevnlig for å ha en kopi. ZIP-filen kan åpnes i kartprogrammer og hentes inn igjen her.',
    ),
    el(
      'div',
      { class: 'knapperad' },
      el('button', { class: 'sekundaerknapp', onclick: eksporterAlt }, 'Eksporter alt (ZIP)'),
      el('button', { class: 'sekundaerknapp', onclick: () => filvalg.click() }, 'Hent inn'),
      filvalg,
    ),
    plassLinje(),
  ];
}

function plassLinje() {
  const p = el('p', { class: 'liten dempet' });
  lager.plass().then((pl) => {
    if (pl?.brukt != null) p.textContent = `Brukt lagringsplass: ${(pl.brukt / 1e6).toLocaleString('nb', { maximumFractionDigits: 1 })} MB`;
  });
  return p;
}

function renderSkjema(u) {
  nalKilde.clear();
  nalKilde.addFeature(new Feature(new Point(fromLonLat([u.lon, u.lat]))));
  const k = formaterKoordinat(fromLonLat([u.lon, u.lat]));
  const bildeliste = el('div', { class: 'bildeliste' });
  const visBilder = () =>
    fyll(
      bildeliste,
      [...u.bilder.map((b) => ({ b, ny: false })), ...u.nyeBilder.map((b) => ({ b, ny: true }))].map(({ b, ny }) =>
        el(
          'div',
          { class: 'bildeminiatyr' },
          el('img', { src: urlFor(b.mini), alt: '', onclick: () => visBildeStort(b.full) }),
          el(
            'button',
            {
              class: 'fjernbilde',
              'aria-label': 'Fjern bilde',
              onclick: () => {
                if (ny) u.nyeBilder = u.nyeBilder.filter((x) => x !== b);
                else {
                  u.bilder = u.bilder.filter((x) => x !== b);
                  u.fjernBilder.push(b.id);
                }
                visBilder();
              },
            },
            '✕',
          ),
        ),
      ),
      el(
        'label',
        { class: 'leggtilbilde' },
        el('span', {}, '+'),
        el('span', { class: 'liten' }, 'Bilde'),
        el('input', {
          type: 'file',
          accept: 'image/*',
          multiple: true,
          hidden: true,
          onchange: async (e) => {
            const filer = [...e.target.files];
            e.target.value = '';
            for (const f of filer) {
              try {
                u.nyeBilder.push(await forberedBilde(f));
                visBilder();
              } catch {
                melding('Klarte ikke å lese bildet.');
              }
            }
          },
        }),
      ),
    );
  visBilder();

  return [
    el(
      'p',
      { class: 'liten dempet' },
      `${k.utm} (UTM${k.sone})${u.noyaktighet != null ? ` · ± ${Math.round(u.noyaktighet)} m` : ''}`,
      ' ',
      el(
        'button',
        {
          class: 'lenkeknapp liten',
          onclick: () => {
            [u.lon, u.lat] = toLonLat(view.getCenter());
            u.noyaktighet = null;
            render();
          },
        },
        'Flytt til midten av kartet',
      ),
    ),
    el('label', { class: 'bred' }, 'Tittel', el('input', { value: u.tittel, placeholder: kategori(u.kategori).navn, oninput: (e) => (u.tittel = e.target.value) })),
    el(
      'div',
      { class: 'kategorivalg', role: 'radiogroup', 'aria-label': 'Kategori' },
      KATEGORIER.map((kat) =>
        el(
          'button',
          {
            role: 'radio',
            'aria-checked': String(u.kategori === kat.id),
            class: u.kategori === kat.id ? 'valgt' : '',
            style: `--farge:${kat.farge}`,
            onclick: (e) => {
              u.kategori = kat.id;
              e.currentTarget.parentElement.querySelectorAll('button').forEach((b) => {
                b.classList.toggle('valgt', b === e.currentTarget);
                b.setAttribute('aria-checked', String(b === e.currentTarget));
              });
            },
          },
          el('span', { class: 'kategoriprikk' }),
          kat.navn,
        ),
      ),
    ),
    el('label', { class: 'bred' }, 'Notat', el('textarea', { rows: 4, oninput: (e) => (u.notat = e.target.value) }, u.notat)),
    el('div', { class: 'feltetikett' }, 'Bilder'),
    bildeliste,
    el(
      'div',
      { class: 'knapperad' },
      el(
        'button',
        {
          class: 'sekundaerknapp',
          onclick: () => {
            nalKilde.clear();
            visning = u.id ? { type: 'detalj', obs: observasjoner.find((o) => o.id === u.id) } : { type: 'liste' };
            tegn();
            render();
          },
        },
        'Avbryt',
      ),
      el('button', { class: 'hovedknapp', onclick: (e) => ((e.currentTarget.disabled = true), lagreUtkast(u)) }, 'Lagre'),
    ),
  ];
}

async function renderDetalj(innhold, o) {
  nalKilde.clear();
  const k = kategori(o.kategori);
  const koord = formaterKoordinat(fromLonLat([o.lon, o.lat]));
  const bilder = (await Promise.all(o.bilder.map((id) => lager.hent(lager.BILDER, id)))).filter(Boolean);
  if (visning.obs !== o) return;
  fyll(
    innhold,
    el('button', { class: 'lenkeknapp', onclick: () => ((visning = { type: 'liste' }), tegn(), render()) }, '‹ Alle observasjoner'),
    el('h3', { class: 'obstittel' }, o.tittel),
    el('div', { class: 'liten' }, el('span', { class: 'kategoriprikk', style: `--farge:${k.farge}` }), ` ${k.navn}`),
    el('div', { class: 'liten dempet' }, new Date(o.opprettet).toLocaleString('nb', { dateStyle: 'medium', timeStyle: 'short' })),
    el('div', { class: 'liten dempet' }, `${koord.utm} (UTM${koord.sone})${o.noyaktighet != null ? ` · ± ${Math.round(o.noyaktighet)} m` : ''}`),
    o.notat ? el('p', { class: 'obsnotat' }, o.notat) : null,
    bilder.length ? el('div', { class: 'bildeliste' }, bilder.map((b) => el('div', { class: 'bildeminiatyr' }, el('img', { src: urlFor(b.mini), alt: '', onclick: () => visBildeStort(b.full) })))) : null,
    el(
      'div',
      { class: 'smaa-knapper' },
      el('button', { class: 'sekundaerknapp liten', onclick: () => redigerObservasjon(o) }, 'Rediger'),
      el('button', { class: 'sekundaerknapp liten', onclick: () => delObservasjon(o) }, 'Del'),
      el('button', { class: 'sekundaerknapp liten', onclick: () => visOverPanel(fromLonLat([o.lon, o.lat]), Math.max(view.getZoom(), 16)) }, 'Vis i kartet'),
      el('button', { class: 'sekundaerknapp liten farlig', onclick: () => slettObservasjon(o) }, 'Slett'),
    ),
  );
}

vedApning('obspanel', render);
vedLukking('obspanel', () => {
  nalKilde.clear();
  if (visning.type === 'skjema' && !visning.utkast.id) visning = { type: 'liste' };
  if (visning.type === 'detalj') visning = { type: 'liste' };
  tegn();
  ryddUrler();
});

// Knapp i punktinfo
leggTilPunkthandling((koord) => el('button', { class: 'sekundaerknapp liten', onclick: () => nyObservasjon(koord, null) }, '+ Ny observasjon her'));

/** Leser observasjonene på nytt (etter synkronisering) */
export async function lastObsPaaNytt() {
  observasjoner = (await lager.alle(lager.OBS)).sort((a, b) => b.opprettet - a.opprettet);
  tegn();
  if (apentPanel() === 'obspanel') render();
}

// ---------- Oppstart ----------
(async () => {
  try {
    observasjoner = (await lager.alle(lager.OBS)).sort((a, b) => b.opprettet - a.opprettet);
    tegn();
  } catch (e) {
    console.warn('Kunne ikke lese observasjoner', e);
  }
})();

