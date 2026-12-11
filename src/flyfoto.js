// Historiske flyfoto: bildeversjoner fra Esri Wayback (2014 → i dag) med
// skyvelinje for å sammenligne mot dagens flyfoto, og lenke til Norge i bilder
// for eldre bilder.
import TileLayer from 'ol/layer/Tile.js';
import XYZ from 'ol/source/XYZ.js';
import { toLonLat, transformExtent } from 'ol/proj.js';
import { getRenderPixel } from 'ol/render.js';

import { WAYBACK_KONFIG, WAYBACK_TILEMAP, norgeIBilderLenke } from './kilder.js';
import { $, el, tilstand, melding, fyll } from './felles.js';
import { map, view, velgBakgrunn } from './kart.js';
import { visPanel, vedApning } from './panel.js';

// ---------- Kartlag ----------
const historisk = new TileLayer({ zIndex: 5, visible: false });
map.addLayer(historisk);

let valgt = null; // { M, dato, tittel, url }
let sammenlign = false;
let andel = 0.5; // skyvelinjens plassering (andel av kartbredden)

// Klipp det historiske laget til venstre for skyvelinjen
historisk.on('prerender', (e) => {
  if (!sammenlign) return;
  const ctx = e.context;
  const bredde = map.getSize()[0] * andel;
  const [tl, tr, bl, br] = [
    [0, 0],
    [bredde, 0],
    [0, map.getSize()[1]],
    [bredde, map.getSize()[1]],
  ].map((p) => getRenderPixel(e, p));
  ctx.save();
  ctx.beginPath();
  ctx.moveTo(tl[0], tl[1]);
  ctx.lineTo(bl[0], bl[1]);
  ctx.lineTo(br[0], br[1]);
  ctx.lineTo(tr[0], tr[1]);
  ctx.closePath();
  ctx.clip();
});
historisk.on('postrender', (e) => {
  if (sammenlign) e.context.restore();
});

// ---------- Skyvelinje og merkelapp på kartet ----------
const skille = el(
  'div',
  { id: 'skyvelinje', hidden: true },
  el('span', { class: 'skyve-etikett venstre' }),
  el('span', { class: 'skyve-handtak', 'aria-hidden': 'true' }, '‹ ›'),
  el('span', { class: 'skyve-etikett hoyre' }, 'Nå'),
);
document.body.append(skille);

const merkelapp = el('div', { id: 'historikkmerke', hidden: true });
$('#merker').append(merkelapp);

function plasserSkille() {
  skille.style.left = `${andel * 100}%`;
}
skille.addEventListener('pointerdown', (e) => {
  skille.setPointerCapture(e.pointerId);
  skille.classList.add('dras');
});
skille.addEventListener('pointermove', (e) => {
  if (!skille.hasPointerCapture(e.pointerId)) return;
  andel = Math.min(0.98, Math.max(0.02, e.clientX / window.innerWidth));
  plasserSkille();
  map.render();
});
const slipp = () => skille.classList.remove('dras');
skille.addEventListener('pointerup', slipp);
skille.addEventListener('pointercancel', slipp);

function oppdaterKart() {
  historisk.setVisible(!!valgt);
  skille.hidden = !(valgt && sammenlign);
  skille.querySelector('.venstre').textContent = valgt ? valgt.kort : '';
  plasserSkille();
  merkelapp.hidden = !valgt;
  if (valgt) {
    fyll(merkelapp, 
      el('button', { class: 'merke-tekst', onclick: () => visPanel('historikkpanel', { veksle: false }) }, `Flyfoto ${valgt.kort}`),
      el('button', { class: 'merke-lukk', 'aria-label': 'Skjul historisk flyfoto', onclick: () => velg(null) }, '✕'),
    );
  }
  map.render();
}

function velg(versjon) {
  valgt = versjon;
  if (!versjon) sammenlign = false;
  if (versjon) {
    historisk.setSource(
      new XYZ({
        url: versjon.url,
        maxZoom: 19,
        attributions: `Historisk flyfoto (${versjon.kort}) © Esri Wayback`,
      }),
    );
  }
  oppdaterKart();
  renderPanel();
}

// ---------- Wayback-oppslag ----------
let utgivelser = null; // nyeste først: [{ M, publisert, url, metadata }]

async function hentUtgivelser() {
  if (utgivelser) return utgivelser;
  const data = await (await fetch(WAYBACK_KONFIG)).json();
  utgivelser = Object.entries(data)
    .map(([M, u]) => ({
      M: Number(M),
      publisert: (u.itemTitle.match(/(\d{4}-\d{2}-\d{2})/) || [])[1] || '',
      url: u.itemURL.replace('{level}', '{z}').replace('{row}', '{y}').replace('{col}', '{x}'),
      metadata: u.metadataLayerUrl,
    }))
    .filter((u) => u.publisert)
    .sort((a, b) => b.publisert.localeCompare(a.publisert));
  return utgivelser;
}

function flisFor(lon, lat, z) {
  const n = 2 ** z;
  const r = (lat * Math.PI) / 180;
  return {
    x: Math.floor(((lon + 180) / 360) * n),
    y: Math.floor(((1 - Math.log(Math.tan(r) + 1 / Math.cos(r)) / Math.PI) / 2) * n),
  };
}

/**
 * Finner de ulike bildeversjonene i et punkt. Tilemap-svaret sier hvilken
 * utgivelse flisen egentlig kommer fra, så vi hopper rett til utgivelsen før
 * den, i stedet for å sjekke alle 100+.
 */
export async function finnVersjoner(lon, lat, z, vedFremdrift) {
  const liste = await hentUtgivelser();
  const { x, y } = flisFor(lon, lat, z);
  const funnet = [];
  let i = 0;
  for (let kall = 0; i < liste.length && kall < 40; kall++) {
    const u = liste[i];
    const svar = await (await fetch(`${WAYBACK_TILEMAP}/${u.M}/${z}/${y}/${x}`)).json();
    if (!svar?.data?.[0]) break; // ingen bilder her i denne eller eldre utgivelser
    const kilde = svar.select?.[0] ?? u.M;
    const j = liste.findIndex((v) => v.M === kilde);
    const treff = j >= 0 ? liste[j] : u;
    funnet.push(treff);
    vedFremdrift?.(funnet.length);
    i = (j >= 0 ? j : i) + 1;
  }
  // Opptaksdato fra metadata for hver versjon
  const lag = Math.max(0, Math.min(13, 23 - z));
  const med = await Promise.all(
    funnet.map(async (u) => {
      try {
        const q = new URLSearchParams({
          f: 'json',
          where: '1=1',
          outFields: 'SRC_DATE2,SRC_RES,NICE_DESC',
          geometry: `${lon},${lat}`,
          geometryType: 'esriGeometryPoint',
          spatialRel: 'esriSpatialRelIntersects',
          inSR: '4326',
          returnGeometry: 'false',
        });
        const d = await (await fetch(`${u.metadata}/${lag}/query?${q}`)).json();
        const a = d.features?.[0]?.attributes;
        return { ...u, tatt: a?.SRC_DATE2 ?? null, opplosning: a?.SRC_RES ?? null, leverandor: a?.NICE_DESC ?? null };
      } catch {
        return { ...u, tatt: null };
      }
    }),
  );
  // Samme opptak kan gå igjen i flere utgivelser: behold den nyeste
  const sett = new Set();
  return med
    .filter((u) => {
      const nokkel = u.tatt ? String(u.tatt) : `p${u.M}`;
      if (sett.has(nokkel)) return false;
      sett.add(nokkel);
      return true;
    })
    .map((u) => ({ ...u, ...datotekst(u) }));
}

function datotekst(u) {
  if (u.tatt) {
    const d = new Date(u.tatt);
    const mnd = d.toLocaleDateString('nb', { month: 'long', year: 'numeric', timeZone: 'UTC' });
    return { tittel: mnd.charAt(0).toUpperCase() + mnd.slice(1), kort: d.toLocaleDateString('nb', { month: 'short', year: 'numeric', timeZone: 'UTC' }) };
  }
  return { tittel: `Publisert ${u.publisert}`, kort: u.publisert.slice(0, 7) };
}

// ---------- Panel ----------
let sistSok = null;
let versjoner = null;
let status = '';
let sokTeller = 0;

async function sokHer() {
  const id = ++sokTeller;
  const [lon, lat] = toLonLat(view.getCenter());
  const z = Math.min(18, Math.max(10, Math.round(view.getZoom())));
  versjoner = null;
  status = 'Leter etter bildeversjoner her …';
  renderPanel();
  try {
    const v = await finnVersjoner(lon, lat, z, (n) => {
      if (id !== sokTeller) return;
      status = `Leter etter bildeversjoner her … (${n} funnet)`;
      renderPanel();
    });
    if (id !== sokTeller) return;
    versjoner = v;
    status = v.length ? '' : 'Fant ingen bilder her.';
  } catch (e) {
    if (id !== sokTeller) return;
    console.warn('Wayback feilet', e);
    status = 'Klarte ikke å hente bildeversjoner. Sjekk nettforbindelsen.';
  }
  renderPanel();
}

function norgeIBilder() {
  const utsnitt = transformExtent(view.calculateExtent(map.getSize()), 'EPSG:3857', 'EPSG:25833');
  return norgeIBilderLenke(utsnitt.map(Math.round));
}

function renderPanel() {
  const innhold = $('#historikkpanel-innhold');
  if (!innhold) return;
  const kort = (v) =>
    el(
      'button',
      { class: `valgkort${valgt?.M === v?.M ? ' valgt' : ''}`, onclick: () => velg(v) },
      el('span', { class: 'radio' }),
      el(
        'span',
        { class: 'kort-tekst' },
        el('strong', {}, v ? v.tittel : 'Ingen (vanlig kart)'),
        v
          ? el(
              'span',
              { class: 'liten dempet' },
              [v.opplosning ? `${v.opplosning.toLocaleString('nb', { maximumFractionDigits: 2 })} m` : null, v.leverandor, `publisert ${v.publisert}`].filter(Boolean).join(' · '),
            )
          : null,
      ),
    );

  const deler = [
    el(
      'div',
      { class: 'rad' },
      el('p', { class: 'liten dempet' }, 'Bildeversjoner der kartet er nå, fra 2014 til i dag.'),
      el('button', { class: 'sekundaerknapp liten', onclick: sokHer }, 'Søk her'),
    ),
    status ? el('p', { class: 'liten dempet' }, status) : null,
    versjoner ? el('div', { class: 'kortliste' }, kort(null), versjoner.map(kort)) : null,
    valgt
      ? el(
          'label',
          { class: 'bryterrad' },
          el('input', {
            type: 'checkbox',
            class: 'bryter',
            checked: sammenlign,
            onchange: (e) => {
              // Av: tilbake til dagens flyfoto, uten det gamle bildet
              if (!e.target.checked) return velg(null);
              sammenlign = true;
              if (tilstand.bakgrunn !== 'flyfoto' && tilstand.bakgrunn !== 'hybrid') {
                velgBakgrunn('flyfoto');
                melding('Bakgrunnen er byttet til dagens flyfoto.');
              }
              oppdaterKart();
            },
          }),
          el('span', {}, 'Sammenlign med dagens flyfoto', el('span', { class: 'liten dempet blokk' }, 'Dra skillelinjen i kartet')),
        )
      : null,
    el('h3', {}, 'Eldre flyfoto'),
    el(
      'p',
      { class: 'liten dempet' },
      'Norge i bilder har flyfoto helt tilbake til 1930-tallet. Bildene kan ikke vises i appen, men lenken åpner samme sted der. Velg år og bildeprosjekt i Norge i bilder.',
    ),
    el(
      'a',
      {
        class: 'sekundaerknapp liten',
        href: norgeIBilder(),
        target: '_blank',
        rel: 'noopener',
        // Oppdater utsnittet i tilfelle kartet er flyttet siden panelet ble tegnet
        onclick: (e) => (e.currentTarget.href = norgeIBilder()),
      },
      'Åpne her i Norge i bilder ↗',
    ),
    el('p', { class: 'liten dempet' }, 'Datoen er når bildet ble tatt. Bilder © Esri Wayback og leverandørene.'),
  ];
  fyll(innhold, ...deler.filter(Boolean));
}

vedApning('historikkpanel', () => {
  renderPanel();
  // Søk på nytt hvis kartet er flyttet siden sist
  const senter = view.getCenter().map(Math.round).join(',') + '|' + Math.round(view.getZoom());
  if (senter !== sistSok) {
    sistSok = senter;
    sokHer();
  }
});
