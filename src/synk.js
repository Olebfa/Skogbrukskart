// Lagring i skyen: synkroniserer tegninger, lagrede eiendommer, GPS-spor,
// observasjoner og bilder med et privat GitHub-repo, i én mappe per brukernavn.
// Spor som er delt med alle, ligger i en felles mappe (felles/) som alle brukere
// synkroniserer.
//
// Tilgangen er en GitHub-nøkkel (fine-grained token) som bare gjelder lagringsrepoet.
// Nøkkelen krypteres med et felles passord (PBKDF2 + AES-GCM) og deles som en
// invitasjonslenke. Brukeren logger inn med brukernavn og passordet.
//
// Synkroniseringen er en treveis fletting: appen husker hvordan dataene så ut ved
// forrige synkronisering (som sjekksummer), og kan dermed skille mellom nye,
// endrede og slettede objekter på hver side. Endres samme objekt begge steder,
// vinner denne enheten.

import { $, el, fyll, melding, tilstand, lagre as lagreTilstand } from './felles.js';
import { visPanel, vedApning, apentPanel } from './panel.js';
import * as lager from './lager.js';
import { SYNK_REPO, GITHUB_API } from './kilder.js';
import { lastSporPaaNytt } from './spor.js';
import { lastObsPaaNytt } from './observasjoner.js';
import { lastTegningerPaaNytt } from './tegning.js';
import { renderFavoritter } from './eiendom.js';

const TILGANG = 'skogbrukskart:synk-tilgang'; // kryptert nøkkel fra invitasjonen
const KONTO = 'skogbrukskart:synk-konto'; // { bruker, token, auto, sist }
const BASE = 'skogbrukskart:synk-base:'; // + bruker → sjekksummer fra forrige synkronisering
const TEGNINGER = 'skogbrukskart:tegninger';
const GREN = 'main';
const ITERASJONER = 600000;

// ---------- Små hjelpere ----------
const tekstTilBytes = (t) => new TextEncoder().encode(t);
const bytesTilTekst = (b) => new TextDecoder().decode(b);

function tilBase64(bytes) {
  let s = '';
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
  return btoa(s);
}
function fraBase64(t) {
  const s = atob(t.replace(/\s/g, ''));
  const b = new Uint8Array(s.length);
  for (let i = 0; i < s.length; i++) b[i] = s.charCodeAt(i);
  return b;
}
const tilUrl64 = (b) => tilBase64(b).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const fraUrl64 = (t) => fraBase64(t.replace(/-/g, '+').replace(/_/g, '/'));

/** JSON med sorterte nøkler, så samme innhold alltid gir samme tekst */
function stabilJson(v) {
  if (Array.isArray(v)) return `[${v.map(stabilJson).join(',')}]`;
  if (v && typeof v === 'object')
    return `{${Object.keys(v)
      .filter((k) => v[k] !== undefined)
      .sort()
      .map((k) => `${JSON.stringify(k)}:${stabilJson(v[k])}`)
      .join(',')}}`;
  return JSON.stringify(v ?? null);
}
/** Rask 53-bits sjekksum (cyrb53) */
function sjekksum(obj) {
  const str = stabilJson(obj);
  let h1 = 0xdeadbeef;
  let h2 = 0x41c6ce57;
  for (let i = 0; i < str.length; i++) {
    const c = str.charCodeAt(i);
    h1 = Math.imul(h1 ^ c, 2654435761);
    h2 = Math.imul(h2 ^ c, 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return (4294967296 * (2097151 & h2) + (h1 >>> 0)).toString(36);
}

// ---------- Kryptering av tilgangen ----------
async function avledNokkel(passord, salt) {
  const ra = await crypto.subtle.importKey('raw', tekstTilBytes(passord), 'PBKDF2', false, ['deriveKey']);
  return crypto.subtle.deriveKey({ name: 'PBKDF2', salt, iterations: ITERASJONER, hash: 'SHA-256' }, ra, { name: 'AES-GCM', length: 256 }, false, [
    'encrypt',
    'decrypt',
  ]);
}

export async function krypter(tekst, passord) {
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const data = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, await avledNokkel(passord, salt), tekstTilBytes(tekst)));
  return tilUrl64(tekstTilBytes(JSON.stringify({ v: 1, s: tilUrl64(salt), i: tilUrl64(iv), c: tilUrl64(data) })));
}

/** Gir teksten, eller kaster en feil hvis passordet er feil */
export async function dekrypter(pakke, passord) {
  const { s, i, c } = JSON.parse(bytesTilTekst(fraUrl64(pakke)));
  try {
    const data = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: fraUrl64(i) }, await avledNokkel(passord, fraUrl64(s)), fraUrl64(c));
    return bytesTilTekst(new Uint8Array(data));
  } catch {
    throw new Error('Feil passord');
  }
}

// ---------- Konto ----------
const lesKonto = () => JSON.parse(localStorage.getItem(KONTO) || 'null');
const lagreKonto = (k) => (k ? localStorage.setItem(KONTO, JSON.stringify(k)) : localStorage.removeItem(KONTO));
const lesTilgang = () => localStorage.getItem(TILGANG);
export const innlogget = () => !!lesKonto();

/** Brukernavn blir mappenavn: små bokstaver, tall, æøå, punktum, bindestrek og understrek */
export function rensBrukernavn(navn) {
  const r = String(navn || '')
    .trim()
    .toLowerCase()
    .replace(/\s+/g, '-');
  return /^[a-z0-9æøå][a-z0-9æøå._-]{1,39}$/.test(r) ? r : null;
}

const invitasjonslenke = (pakke) => `${location.origin}${location.pathname}#tilgang=${pakke}`;

// ---------- GitHub ----------
class GithubFeil extends Error {
  constructor(status, tekst) {
    super(
      status === 401
        ? 'Tilgangsnøkkelen er ugyldig eller utløpt'
        : status === 403
          ? 'Nøkkelen har ikke tilgang (eller grensen for antall oppslag er nådd)'
          : status === 404
            ? 'Fant ikke lagringsrepoet (sjekk at nøkkelen gjelder det)'
            : `GitHub svarte ${status}${tekst ? `: ${tekst}` : ''}`,
    );
    this.status = status;
  }
}

async function gh(token, sti, { metode = 'GET', data } = {}) {
  const svar = await fetch(`${GITHUB_API}/repos/${SYNK_REPO}${sti}`, {
    method: metode,
    headers: {
      Authorization: `Bearer ${token}`,
      Accept: 'application/vnd.github+json',
      'X-GitHub-Api-Version': '2022-11-28',
      ...(data && { 'Content-Type': 'application/json' }),
    },
    body: data ? JSON.stringify(data) : undefined,
    cache: 'no-store',
  });
  if (!svar.ok) {
    let tekst = '';
    try {
      tekst = (await svar.json()).message || '';
    } catch {
      /* ingen tekst */
    }
    throw new GithubFeil(svar.status, tekst);
  }
  return svar.status === 204 ? null : svar.json();
}

/** Sjekker at nøkkelen virker mot lagringsrepoet */
async function testToken(token) {
  await gh(token, '');
}

const hentBlob = async (token, sha) => fraBase64((await gh(token, `/git/blobs/${sha}`)).content);
const lagBlob = async (token, bytes) => (await gh(token, '/git/blobs', { metode: 'POST', data: { content: tilBase64(bytes), encoding: 'base64' } })).sha;

// ---------- Lokale data ----------
const SAMLINGER = ['tegninger', 'eiendommer', 'spor', 'observasjoner'];
const FELLES = 'felles'; // mappe og nøkkel for spor som er delt med alle
const sporNokkel = (s) => s.id;
/** Delte spor uten det som bare gjelder denne enheten (skjult i kartet) */
const fellesSpor = ({ skjult, ...s }) => s;
const NOKKEL = { tegninger: (f) => String(f.id), eiendommer: (e) => e.tittel, spor: (s) => s.id, observasjoner: (o) => o.id };

async function lesLokalt() {
  const t = JSON.parse(localStorage.getItem(TEGNINGER) || 'null') || { type: 'FeatureCollection', features: [] };
  // Gamle tegninger kan mangle id
  if (t.features.some((f) => f.id == null)) {
    t.features.forEach((f) => (f.id ??= lager.nyId()));
    localStorage.setItem(TEGNINGER, JSON.stringify(t));
    lastTegningerPaaNytt();
  }
  const ferdige = (await lager.alle(lager.SPOR)).filter((s) => s.status === 'ferdig');
  return {
    tegninger: t.features,
    eiendommer: [...tilstand.eiendommer],
    spor: ferdige.filter((s) => !s.delt),
    observasjoner: await lager.alle(lager.OBS),
    [FELLES]: ferdige.filter((s) => s.delt).map(fellesSpor),
    skjultHer: new Set(ferdige.filter((s) => s.delt && s.skjult).map((s) => s.id)),
  };
}

const sjekksummer = (liste, nokkel) => Object.fromEntries(liste.map((o) => [nokkel(o), sjekksum(o)]));

/** Treveis fletting av én samling. Gir den flettede listen. */
export function flett(lokal, fjern, base, nokkel) {
  const L = new Map(lokal.map((o) => [nokkel(o), o]));
  const R = new Map(fjern.map((o) => [nokkel(o), o]));
  const resultat = [];
  for (const id of new Set([...L.keys(), ...R.keys()])) {
    const l = L.get(id);
    const r = R.get(id);
    const b = base[id];
    if (l && r) resultat.push(sjekksum(l) === b ? r : l); // uendret her → ta deres; ellers vinner denne enheten
    else if (l) {
      if (!(b && sjekksum(l) === b)) resultat.push(l); // fantes og var uendret → slettet et annet sted
    } else if (!(b && sjekksum(r) === b)) resultat.push(r); // fantes og var uendret → slettet her
  }
  return resultat;
}

const likeSamlinger = (a, b, nokkel) => stabilJson(sjekksummer(a, nokkel)) === stabilJson(sjekksummer(b, nokkel));

async function brukLokalt(lokal, flettet) {
  const endret = [];
  for (const navn of SAMLINGER) if (!likeSamlinger(lokal[navn], flettet[navn], NOKKEL[navn])) endret.push(navn);

  if (endret.includes('tegninger')) {
    localStorage.setItem(TEGNINGER, JSON.stringify({ type: 'FeatureCollection', features: flettet.tegninger }));
    lastTegningerPaaNytt();
  }
  if (endret.includes('eiendommer')) {
    tilstand.eiendommer = flettet.eiendommer;
    lagreTilstand();
    renderFavoritter();
  }
  for (const [navn, butikk] of [
    ['spor', lager.SPOR],
    ['observasjoner', lager.OBS],
  ]) {
    if (!endret.includes(navn)) continue;
    const gamle = new Map(lokal[navn].map((o) => [o.id, sjekksum(o)]));
    const nye = new Set(flettet[navn].map((o) => o.id));
    for (const o of flettet[navn]) {
      if (gamle.get(o.id) === sjekksum(o)) continue;
      // Om et delt spor er skjult, gjelder bare denne enheten
      await lager.lagre(butikk, o.delt && lokal.skjultHer?.has(o.id) ? { ...o, skjult: true } : o, { stille: true });
    }
    for (const id of gamle.keys()) if (!nye.has(id)) await lager.slett(butikk, id, { stille: true });
  }
  if (endret.includes('spor')) await lastSporPaaNytt();
  return endret;
}

// ---------- Synkronisering ----------
let pagaende = null;
let igjen = false;
let status = '';

function settStatus(t) {
  status = t;
  const s = $('#synk-status');
  if (s) s.textContent = t;
}

/** Synkroniserer nå. Kjører det allerede en, kjøres en ny rett etterpå. */
export function synkroniser({ manuell = false } = {}) {
  if (!lesKonto()) return Promise.resolve(false);
  if (pagaende) {
    igjen = true;
    return pagaende;
  }
  pagaende = (async () => {
    settStatus('Synkroniserer …');
    try {
      const res = await kjorSynk();
      const k = lesKonto();
      if (k) lagreKonto({ ...k, sist: Date.now() });
      settStatus(res.tekst);
      if (manuell) melding(res.tekst, 3500);
      return true;
    } catch (e) {
      console.warn('Synkronisering feilet', e);
      const tekst = e instanceof TypeError ? 'Fikk ikke kontakt med GitHub. Prøver igjen senere.' : `Synkroniseringen feilet: ${e.message}`;
      settStatus(tekst);
      if (manuell || e.status === 401) melding(tekst, 6000);
      return false;
    } finally {
      pagaende = null;
      if (apentPanel() === 'synkpanel') render();
      if (igjen) {
        igjen = false;
        planlegg(1000);
      }
    }
  })();
  return pagaende;
}

async function kjorSynk(forsok = 0) {
  const { bruker, token } = lesKonto();
  const mappe = `brukere/${bruker}`;

  // 1. Hva ligger i repoet nå?
  let forelder = null;
  let treSha = null;
  let dataSha = null;
  let fellesSha = null;
  const fjernBilder = new Map(); // sti i repoet (mappe/bilder/fil.jpg) → sha
  try {
    forelder = (await gh(token, `/git/ref/heads/${GREN}`)).object.sha;
  } catch (e) {
    if (e.status !== 404 && e.status !== 409) throw e; // tomt repo
  }
  if (forelder) {
    treSha = (await gh(token, `/git/commits/${forelder}`)).tree.sha;
    const tre = await gh(token, `/git/trees/${treSha}?recursive=1`);
    if (tre.truncated) throw new Error('lagringsrepoet har for mange filer');
    for (const e of tre.tree) {
      if (e.type !== 'blob') continue;
      if (e.path === `${mappe}/data.json`) dataSha = e.sha;
      else if (e.path === `${FELLES}/data.json`) fellesSha = e.sha;
      else if (e.path.startsWith(`${mappe}/bilder/`) || e.path.startsWith(`${FELLES}/bilder/`)) fjernBilder.set(e.path, e.sha);
    }
  }
  const fjernData = dataSha ? JSON.parse(bytesTilTekst(await hentBlob(token, dataSha))) : {};
  const fjern = Object.fromEntries(SAMLINGER.map((n) => [n, fjernData[n] || []]));
  const fjernFelles = fellesSha ? JSON.parse(bytesTilTekst(await hentBlob(token, fellesSha))).spor || [] : [];

  // 2. Flett med det som ligger her
  const lokal = await lesLokalt();
  const base = JSON.parse(localStorage.getItem(BASE + bruker) || '{}');
  const flettet = Object.fromEntries(SAMLINGER.map((n) => [n, flett(lokal[n], fjern[n], base[n] || {}, NOKKEL[n])]));
  flettet[FELLES] = flett(lokal[FELLES], fjernFelles, base[FELLES] || {}, sporNokkel).map((o) => ({ ...o, delt: true }));
  // Er et spor delt et annet sted, gjelder den delte utgaven
  const fellesIder = new Set(flettet[FELLES].map((o) => o.id));
  flettet.spor = flettet.spor.filter((o) => !fellesIder.has(o.id));

  // 3. Bilder: last opp de som mangler i repoet, hent de som mangler her, fjern de som ikke brukes.
  //    Bilder til observasjoner og egne spor ligger i brukerens mappe, bilder til delte spor i felles/.
  const iBruk = new Map(); // bilde-id → { mappe, eier: { obsId } | { sporId } }
  for (const o of flettet.observasjoner) for (const b of o.bilder || []) iBruk.set(b, { mappe, eier: { obsId: o.id } });
  for (const [liste, m] of [
    [flettet.spor, mappe],
    [flettet[FELLES], FELLES],
  ])
    for (const s of liste) for (const v of s.veipunkter || []) if (v.bilde) iBruk.set(v.bilde, { mappe: m, eier: { sporId: s.id } });
  const sti = (bid, m, mini = false) => `${m}/bilder/${bid}${mini ? '.mini' : ''}.jpg`;
  const lokaleBilder = new Set(await lager.nokler(lager.BILDER));
  const endringer = [];
  let opplastet = 0;
  for (const [bid, { mappe: m }] of iBruk) {
    if (!lokaleBilder.has(bid) || fjernBilder.has(sti(bid, m))) continue;
    const b = await lager.hent(lager.BILDER, bid);
    for (const [path, blob] of [
      [sti(bid, m), b.full],
      [sti(bid, m, true), b.mini],
    ]) {
      if (!blob) continue;
      endringer.push({ path, mode: '100644', type: 'blob', sha: await lagBlob(token, new Uint8Array(await blob.arrayBuffer())) });
    }
    opplastet++;
  }
  for (const [path] of fjernBilder) {
    const i = path.lastIndexOf('/bilder/');
    const m = path.slice(0, i);
    const bid = path.slice(i + 8).replace(/(\.mini)?\.jpg$/, '');
    if (iBruk.get(bid)?.mappe !== m) endringer.push({ path, mode: '100644', type: 'blob', sha: null });
  }
  const nyttInnhold = !SAMLINGER.every((n) => likeSamlinger(fjern[n], flettet[n], NOKKEL[n]));
  if (nyttInnhold || (!dataSha && SAMLINGER.some((n) => flettet[n].length))) {
    const data = { app: 'Skogbrukskart', versjon: 1, bruker, oppdatert: new Date().toISOString(), ...Object.fromEntries(SAMLINGER.map((n) => [n, flettet[n]])) };
    endringer.push({ path: `${mappe}/data.json`, mode: '100644', type: 'blob', content: JSON.stringify(data, null, 1) });
  }
  if (!likeSamlinger(fjernFelles, flettet[FELLES], sporNokkel) && (fellesSha || flettet[FELLES].length)) {
    const data = { app: 'Skogbrukskart', versjon: 1, type: 'felles', oppdatert: new Date().toISOString(), oppdatertAv: bruker, spor: flettet[FELLES] };
    endringer.push({ path: `${FELLES}/data.json`, mode: '100644', type: 'blob', content: JSON.stringify(data) });
  }

  // 4. Lagre i repoet som én commit
  if (endringer.length) {
    const tre = await gh(token, '/git/trees', { metode: 'POST', data: { ...(treSha && { base_tree: treSha }), tree: endringer } });
    const commit = await gh(token, '/git/commits', {
      metode: 'POST',
      data: { message: `Synkronisering for ${bruker}`, tree: tre.sha, parents: forelder ? [forelder] : [] },
    });
    try {
      if (forelder) await gh(token, `/git/refs/heads/${GREN}`, { metode: 'PATCH', data: { sha: commit.sha } });
      else await gh(token, '/git/refs', { metode: 'POST', data: { ref: `refs/heads/${GREN}`, sha: commit.sha } });
    } catch (e) {
      // Noen andre lagret i mellomtiden: begynn på nytt fra deres versjon
      if ((e.status === 422 || e.status === 409) && forsok < 3) return kjorSynk(forsok + 1);
      throw e;
    }
  }

  // 5. Hent bilder som mangler her, og rydd bort bilder som ikke brukes lenger
  let hentet = 0;
  for (const [bid, { mappe: m, eier }] of iBruk) {
    if (lokaleBilder.has(bid)) continue;
    // Et spor som nettopp er delt eller gjort privat, kan ha bildene i den andre mappen
    const fra = [m, m === FELLES ? mappe : FELLES].find((x) => fjernBilder.has(sti(bid, x)));
    if (!fra) continue;
    const full = new Blob([await hentBlob(token, fjernBilder.get(sti(bid, fra)))], { type: 'image/jpeg' });
    const mini = fjernBilder.has(sti(bid, fra, true)) ? new Blob([await hentBlob(token, fjernBilder.get(sti(bid, fra, true)))], { type: 'image/jpeg' }) : full;
    await lager.lagre(lager.BILDER, { id: bid, ...eier, full, mini }, { stille: true });
    hentet++;
  }
  // Bare bilder som hørte til observasjoner eller spor som er slettet eller endret et annet sted
  for (const o of lokal.observasjoner) for (const bid of o.bilder || []) if (!iBruk.has(bid)) await lager.slett(lager.BILDER, bid, { stille: true });
  for (const s of [...lokal.spor, ...lokal[FELLES]]) for (const v of s.veipunkter || []) if (v.bilde && !iBruk.has(v.bilde)) await lager.slett(lager.BILDER, v.bilde, { stille: true });

  // 6. Oppdater det som ligger her, og husk utgangspunktet til neste gang.
  //    Egne og delte spor ligger sammen på enheten, så de oppdateres samlet.
  const endretHer = await brukLokalt(
    { ...lokal, spor: [...lokal.spor, ...lokal[FELLES]] },
    { ...flettet, spor: [...flettet.spor, ...flettet[FELLES]] },
  );
  if (endretHer.includes('observasjoner') || hentet) await lastObsPaaNytt();
  if (hentet && !endretHer.includes('spor')) await lastSporPaaNytt();
  localStorage.setItem(
    BASE + bruker,
    JSON.stringify({
      ...Object.fromEntries(SAMLINGER.map((n) => [n, sjekksummer(flettet[n], NOKKEL[n])])),
      [FELLES]: sjekksummer(flettet[FELLES].map(fellesSpor), sporNokkel),
    }),
  );

  const bilder = (n) => (n === 1 ? '1 bilde' : `${n} bilder`);
  const deler = [];
  if (endringer.length) deler.push(`lagret i skyen${opplastet ? ` (${bilder(opplastet)})` : ''}`);
  if (endretHer.length || hentet) deler.push(`hentet endringer${hentet ? ` (${bilder(hentet)})` : ''}`);
  return { tekst: deler.length ? `Synkronisert: ${deler.join(', ')}.` : 'Alt er synkronisert.' };
}

// ---------- Automatisk synkronisering ----------
let tidtaker = null;
function planlegg(ms) {
  const k = lesKonto();
  if (!k || k.auto === false) return;
  clearTimeout(tidtaker);
  tidtaker = setTimeout(() => navigator.onLine !== false && synkroniser(), ms);
}
lager.endringer.addEventListener('endret', () => planlegg(10000));
addEventListener('online', () => planlegg(2000));
document.addEventListener('visibilitychange', () => {
  const k = lesKonto();
  if (document.visibilityState === 'visible' && k && Date.now() - (k.sist || 0) > 2 * 60000) planlegg(1000);
});

// ---------- Panel ----------
function render() {
  const innhold = $('#synkpanel-innhold');
  const konto = lesKonto();
  const pakke = lesTilgang();
  const deler = [];

  if (konto) {
    deler.push(
      el('p', {}, 'Innlogget som ', el('strong', {}, konto.bruker)),
      el(
        'p',
        { class: 'liten dempet', id: 'synk-status' },
        status || (konto.sist ? `Sist synkronisert ${new Date(konto.sist).toLocaleString('nb', { dateStyle: 'medium', timeStyle: 'short' })}.` : 'Ikke synkronisert ennå.'),
      ),
      el('div', { class: 'rad' }, el('button', { class: 'hovedknapp', disabled: !!pagaende, onclick: () => synkroniser({ manuell: true }) }, pagaende ? 'Synkroniserer …' : 'Synkroniser nå')),
      el(
        'label',
        { class: 'avkrysning' },
        el('input', {
          type: 'checkbox',
          id: 'synk-auto',
          checked: konto.auto !== false,
          onchange: (e) => {
            lagreKonto({ ...lesKonto(), auto: e.target.checked });
            if (e.target.checked) planlegg(1000);
          },
        }),
        ' Synkroniser automatisk',
        el('span', { class: 'liten dempet blokk' }, 'Når du endrer noe, når appen åpnes og når nettet kommer tilbake'),
      ),
      el(
        'p',
        { class: 'liten dempet' },
        'Lagres i skyen: tegninger og målinger, lagrede eiendommer, GPS-spor, observasjoner og bilder. Logg inn med samme brukernavn på en annen enhet for å hente dem der. Spor du deler med alle, blir synlige for alle som er logget inn.',
      ),
      el(
        'div',
        { class: 'smaa-knapper' },
        pakke && el('button', { class: 'sekundaerknapp liten', onclick: () => delInvitasjon(pakke) }, 'Del invitasjon'),
        el(
          'button',
          {
            class: 'sekundaerknapp liten',
            onclick: () => {
              if (!confirm('Logge ut? Dataene blir liggende på denne enheten, men synkroniseres ikke lenger.')) return;
              lagreKonto(null);
              status = '';
              render();
            },
          },
          'Logg ut',
        ),
      ),
    );
  } else if (pakke) {
    deler.push(
      el('p', { class: 'liten' }, 'Logg inn for å lagre dataene dine i skyen og hente dem på andre enheter. Bruk samme brukernavn overalt.'),
      el(
        'form',
        { id: 'synk-logginn', autocomplete: 'on', onsubmit: loggInn },
        el('label', { class: 'bred' }, 'Brukernavn', el('input', { name: 'bruker', autocomplete: 'username', autocapitalize: 'none', required: true })),
        el('label', { class: 'bred' }, 'Passord', el('input', { name: 'passord', type: 'password', autocomplete: 'current-password', required: true })),
        el('p', { class: 'liten dempet', id: 'synk-feil' }),
        el('div', { class: 'rad' }, el('button', { type: 'submit', class: 'hovedknapp' }, 'Logg inn')),
      ),
      el(
        'p',
        { class: 'liten dempet' },
        'Data som allerede ligger på denne enheten, slås sammen med det som er lagret på brukernavnet. Alle som har passordet, kan i prinsippet se hverandres data.',
      ),
    );
  } else {
    deler.push(
      el('p', {}, 'Lagring i skyen er ikke satt opp på denne enheten.'),
      el('p', { class: 'liten dempet' }, 'Åpne invitasjonslenken du har fått, så kan du logge inn med brukernavn og passord.'),
    );
  }

  deler.push(
    el(
      'details',
      { class: 'synk-oppsett', open: !pakke && !konto },
      el('summary', {}, pakke ? 'Endre tilgang (administrator)' : 'Sett opp tilgang (administrator)'),
      el(
        'p',
        { class: 'liten dempet' },
        `Lim inn en GitHub-nøkkel (fine-grained token) som bare har tilgang til ${SYNK_REPO}, med «Contents: Read and write». Velg et passord som de andre skal bruke. Appen lager en invitasjonslenke du kan dele.`,
      ),
      el(
        'form',
        { id: 'synk-oppsett', autocomplete: 'off', onsubmit: settOpp },
        el('label', { class: 'bred' }, 'GitHub-nøkkel', el('input', { name: 'token', type: 'password', autocomplete: 'off', required: true, placeholder: 'github_pat_…' })),
        el('label', { class: 'bred' }, 'Felles passord', el('input', { name: 'passord', type: 'password', autocomplete: 'new-password', required: true, minlength: 8 })),
        el('label', { class: 'bred' }, 'Gjenta passordet', el('input', { name: 'passord2', type: 'password', autocomplete: 'new-password', required: true })),
        el('p', { class: 'liten dempet', id: 'oppsett-feil' }),
        el('div', { class: 'rad' }, el('button', { type: 'submit', class: 'sekundaerknapp' }, 'Lag invitasjon')),
      ),
      el('div', { id: 'synk-invitasjon' }),
    ),
  );
  fyll(innhold, deler);
}

async function loggInn(e) {
  e.preventDefault();
  const f = new FormData(e.target);
  const feil = $('#synk-feil');
  const knapp = e.target.querySelector('button[type=submit]');
  const bruker = rensBrukernavn(f.get('bruker'));
  if (!bruker) return (feil.textContent = 'Brukernavnet må ha 2–40 tegn: bokstaver, tall, punktum, bindestrek eller understrek.');
  knapp.disabled = true;
  feil.textContent = 'Logger inn …';
  try {
    const token = await dekrypter(lesTilgang(), f.get('passord'));
    await testToken(token);
    lagreKonto({ bruker, token, auto: true });
    status = '';
    render();
    await synkroniser({ manuell: true });
  } catch (err) {
    feil.textContent = err instanceof TypeError ? 'Fikk ikke kontakt med GitHub.' : err.message;
    knapp.disabled = false;
  }
}

async function settOpp(e) {
  e.preventDefault();
  const f = new FormData(e.target);
  const feil = $('#oppsett-feil');
  const token = String(f.get('token')).trim();
  if (f.get('passord') !== f.get('passord2')) return (feil.textContent = 'Passordene er ikke like.');
  feil.textContent = 'Sjekker nøkkelen …';
  try {
    await testToken(token);
    const pakke = await krypter(token, f.get('passord'));
    localStorage.setItem(TILGANG, pakke);
    e.target.reset();
    feil.textContent = '';
    const konto = lesKonto();
    if (konto) lagreKonto({ ...konto, token }); // ny nøkkel gjelder også her
    render();
    $('#synkpanel .synk-oppsett').open = true;
    visInvitasjon(pakke);
  } catch (err) {
    feil.textContent = err instanceof TypeError ? 'Fikk ikke kontakt med GitHub.' : err.message;
  }
}

function visInvitasjon(pakke) {
  const lenke = invitasjonslenke(pakke);
  fyll(
    $('#synk-invitasjon'),
    el('p', { class: 'liten' }, 'Invitasjonen er klar. Send lenken til dem som skal bruke lagringen, og gi dem passordet på en annen måte (f.eks. muntlig eller SMS).'),
    el('input', { class: 'invitasjon', readonly: true, value: lenke, onfocus: (e) => e.target.select() }),
    el('div', { class: 'smaa-knapper' }, el('button', { class: 'sekundaerknapp liten', onclick: () => delInvitasjon(pakke) }, 'Del / kopier lenken')),
  );
  $('#synk-invitasjon').scrollIntoView({ behavior: 'smooth', block: 'nearest' });
}

async function delInvitasjon(pakke) {
  const url = invitasjonslenke(pakke);
  if (navigator.share) {
    try {
      await navigator.share({ title: 'Skogbrukskart – invitasjon til lagring', url });
      return;
    } catch (e) {
      if (e.name === 'AbortError') return;
    }
  }
  try {
    await navigator.clipboard.writeText(url);
    melding('Lenken er kopiert. Passordet må du gi dem på en annen måte.', 4000);
  } catch {
    prompt('Kopier lenken:', url);
  }
}

vedApning('synkpanel', render);

// ---------- Oppstart ----------
// Invitasjonslenke: …#tilgang=<kryptert nøkkel>
if (location.hash.startsWith('#tilgang=')) {
  localStorage.setItem(TILGANG, location.hash.slice(9));
  history.replaceState(null, '', location.pathname + location.search);
  setTimeout(() => {
    visPanel('synkpanel', { veksle: false });
    melding('Invitasjonen er lagret. Logg inn med brukernavn og passordet du har fått.', 5000);
  }, 300);
}
planlegg(3000);
