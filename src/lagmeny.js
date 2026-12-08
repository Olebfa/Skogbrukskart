// Lagmenyen: faner for bakgrunn, kartlag (med søk og grupper) og aktive lag.
import { BAKGRUNNSKART, GRUPPER, TJENESTER, tjenesteForLag } from './kilder.js';
import { $, el, tilstand } from './felles.js';
import { velgBakgrunn, bakgrunnStatus } from './kart.js';
import { capsData, capsFeil, tjenesteStatus, lastLagoversikter, tomLagoversikter } from './wms.js';
import * as kartlag from './kartlag.js';
import { ikon } from './ikoner.js';
import { vedApning, apentPanel } from './panel.js';

let fane = tilstand.aktive.length ? 'aktive' : 'lag';
let sok = '';
const apneGrupper = new Set(GRUPPER.filter((g) => tjenesterIGruppe(g).some((t) => antallAktive(t))));
if (!apneGrupper.size) apneGrupper.add(GRUPPER[0]);

function tjenesterIGruppe(g) {
  return TJENESTER.filter((t) => t.gruppe === g);
}
function antallAktive(t) {
  const { forslag, ovrige } = lagForTjeneste(t);
  const egne = new Set([...forslag, ...ovrige].map((l) => l.lag));
  return tilstand.aktive.filter((a) => a.url === t.url && egne.has(a.lag)).length;
}

/**
 * Alle lag en tjeneste har: forslag først (med egne navn), så resten fra
 * tjenesten. Deler flere tjenester adresse (AR5 under både Jordbruk og Skog),
 * vises de øvrige lagene bare under den første.
 */
function lagForTjeneste(t) {
  const caps = capsData[t.url];
  const forslag = t.forslag.map((f) => ({ ...f, ukjent: caps && !caps.lag.some((l) => l.lag === f.lag) }));
  const sammeAdresse = TJENESTER.filter((u) => u.url === t.url);
  if (sammeAdresse[0] !== t) return { forslag, ovrige: [] };
  const brukt = new Set(sammeAdresse.flatMap((u) => u.forslag.map((f) => f.lag)));
  const skjult = new Set(sammeAdresse.flatMap((u) => u.skjul || []));
  const ovrige = (caps?.lag || []).filter((l) => !brukt.has(l.lag) && !skjult.has(l.lag) && !l.rot).map((l) => ({ lag: l.lag, navn: l.navn }));
  return { forslag, ovrige };
}

// ---------- Rendering ----------
export function renderLagmeny() {
  if (apentPanel() !== 'lagpanel') return;
  const innhold = $('#lagpanel-innhold');
  const rull = innhold.scrollTop;
  const fokusSok = document.activeElement?.id === 'lagsok';
  const [ekstraTopp, kropp] = fane === 'bakgrunn' ? [null, renderBakgrunn()] : fane === 'lag' ? renderKartlag() : [null, renderAktive()];
  innhold.replaceChildren(
    el(
      'div',
      { class: 'meny-topp' },
      el(
        'div',
        { class: 'faner', role: 'tablist' },
        fanknapp('bakgrunn', 'Bakgrunn'),
        fanknapp('lag', 'Kartlag'),
        fanknapp('aktive', `Aktive${tilstand.aktive.length ? ` (${tilstand.aktive.length})` : ''}`),
      ),
      ekstraTopp,
    ),
    kropp,
  );
  innhold.scrollTop = rull;
  if (fokusSok) $('#lagsok')?.focus();
  oppdaterMerke();
}

function fanknapp(id, tekst) {
  return el(
    'button',
    {
      role: 'tab',
      'aria-selected': fane === id ? 'true' : 'false',
      class: fane === id ? 'valgt' : '',
      onclick: () => {
        fane = id;
        $('#lagpanel-innhold').scrollTop = 0;
        renderLagmeny();
      },
    },
    tekst,
  );
}

function renderBakgrunn() {
  return el(
    'div',
    { class: 'kortliste' },
    BAKGRUNNSKART.map((b) =>
      el(
        'button',
        {
          class: `valgkort${b.id === tilstand.bakgrunn ? ' valgt' : ''}`,
          onclick: () => {
            velgBakgrunn(b.id);
            renderLagmeny();
          },
        },
        el('span', { class: 'radio' }),
        el('span', { class: 'kort-tekst' }, el('strong', {}, b.navn), el('span', { class: 'liten dempet' }, b.kilde)),
      ),
    ),
  );
}

function renderKartlag() {
  const resultat = el('div', { id: 'lagresultat' });
  const felt = el('input', {
    id: 'lagsok',
    type: 'search',
    placeholder: 'Søk i kartlag …',
    value: sok,
    autocomplete: 'off',
    oninput: (e) => {
      sok = e.target.value;
      resultat.replaceChildren(sok.trim() ? renderSokeresultat() : renderGrupper());
    },
  });
  resultat.append(sok.trim() ? renderSokeresultat() : renderGrupper());
  return [
    el('label', { class: 'sokefelt' }, ikon('sok'), felt),
    el(
    'div',
    {},
    resultat,
    el(
      'p',
      { class: 'liten dempet' },
      'Lagoversikten hentes fra tjenestene og lagres i en uke. ',
      el(
        'button',
        {
          class: 'lenkeknapp',
          onclick: () => {
            tomLagoversikter();
            renderLagmeny();
            lastLagoversikter(renderLagmeny);
          },
        },
        'Hent på nytt',
      ),
    ),
    renderFeilsoking(),
  ),
  ];
}

function lagrad(t, l, { visTjeneste = false } = {}) {
  const aktiv = kartlag.erAktiv(t.url, l.lag);
  return el(
    'label',
    { class: `lagrad${aktiv ? ' aktiv' : ''}` },
    el('input', {
      type: 'checkbox',
      class: 'bryter',
      checked: aktiv,
      onchange: () => kartlag.veksle(t, l.lag, l.navn),
    }),
    el(
      'span',
      { class: 'lagrad-tekst' },
      el('span', {}, l.navn, l.ukjent ? el('span', { class: 'advarsel', title: 'Finnes ikke i lagoversikten' }, ' ⚠️') : null),
      visTjeneste ? el('span', { class: 'liten dempet' }, t.navn) : null,
    ),
  );
}

function renderGrupper() {
  return el(
    'div',
    {},
    GRUPPER.map((g) => {
      const tjenester = tjenesterIGruppe(g);
      const aktive = tjenester.reduce((s, t) => s + antallAktive(t), 0);
      return el(
        'details',
        {
          class: 'gruppe',
          open: apneGrupper.has(g),
          ontoggle: (e) => (e.target.open ? apneGrupper.add(g) : apneGrupper.delete(g)),
        },
        el('summary', {}, el('span', {}, g), aktive ? el('span', { class: 'merke' }, `${aktive} på`) : null),
        tjenester.map(renderTjeneste),
      );
    }),
  );
}

/**
 * Åpen/lukket for tjenester og underkategorier. Det brukeren har valgt huskes;
 * ellers er en boks åpen hvis den har lag som er på.
 */
const valgtApen = new Map(); // nøkkel -> true/false
function folder(nokkel, harAktive, summary, innhold, klasse) {
  return el(
    'details',
    {
      class: klasse,
      open: valgtApen.has(nokkel) ? valgtApen.get(nokkel) : harAktive,
      ontoggle: (e) => valgtApen.set(nokkel, e.target.open),
    },
    summary,
    innhold,
  );
}

const telleMerke = (paa, totalt) =>
  el('span', { class: paa ? 'merke' : 'liten dempet antall' }, paa ? `${paa} på` : String(totalt));

function renderTjeneste(t) {
  const { forslag, ovrige } = lagForTjeneste(t);
  const status = tjenesteStatus[t.id];
  const alle = [...forslag, ...ovrige];
  const paa = alle.filter((l) => kartlag.erAktiv(t.url, l.lag)).length;

  // Lag uten underkategori først, så hver underkategori i rekkefølge
  const innhold = [];
  const kategorier = new Map();
  for (const l of forslag) {
    if (!l.under) innhold.push(lagrad(t, l));
    else (kategorier.get(l.under) || kategorier.set(l.under, []).get(l.under)).push(l);
  }
  for (const [navn, lag] of kategorier) {
    const n = lag.filter((l) => kartlag.erAktiv(t.url, l.lag)).length;
    innhold.push(
      folder(
        `${t.id}|${navn}`,
        n > 0,
        el('summary', {}, el('span', {}, navn), telleMerke(n, lag.length)),
        lag.map((l) => lagrad(t, l)),
        'underkategori',
      ),
    );
  }
  if (ovrige.length) {
    const n = ovrige.filter((l) => kartlag.erAktiv(t.url, l.lag)).length;
    innhold.push(
      folder(
        `${t.id}|ovrige`,
        n > 0,
        el('summary', {}, el('span', {}, forslag.length ? 'Andre lag' : 'Velg lag'), telleMerke(n, ovrige.length)),
        ovrige.map((l) => lagrad(t, l)),
        'underkategori',
      ),
    );
  }
  if (!alle.length && status === 'feil') innhold.push(el('p', { class: 'liten dempet' }, 'Tjenesten svarer ikke. Se «Feilsøking» nederst.'));

  return folder(
    t.id,
    paa > 0,
    el(
      'summary',
      {},
      el(
        'span',
        { class: 'tjeneste-navn' },
        t.navn,
        status === 'laster' ? el('span', { class: 'liten dempet' }, ' henter …') : null,
        status === 'feil' ? el('span', { class: 'liten advarsel-tekst' }, ' utilgjengelig') : null,
      ),
      telleMerke(paa, alle.length),
    ),
    innhold,
    'tjeneste',
  );
}

function renderSokeresultat() {
  const ord = sok.trim().toLowerCase().split(/\s+/);
  const treff = [];
  const sett = new Set();
  for (const t of TJENESTER) {
    const { forslag, ovrige } = lagForTjeneste(t);
    for (const l of [...forslag, ...ovrige]) {
      const k = t.url + '|' + l.lag;
      if (sett.has(k)) continue;
      const tekst = `${l.navn} ${l.lag} ${t.navn} ${t.gruppe}`.toLowerCase();
      if (ord.every((o) => tekst.includes(o))) {
        sett.add(k);
        treff.push(lagrad(t, l, { visTjeneste: true }));
      }
    }
  }
  return treff.length ? el('div', { class: 'sokeliste' }, treff) : el('p', { class: 'dempet' }, 'Ingen lag passer søket.');
}

function renderAktive() {
  if (!tilstand.aktive.length) {
    return el(
      'div',
      { class: 'tom' },
      el('p', {}, 'Ingen kartlag er slått på.'),
      el('button', { class: 'hovedknapp', onclick: () => ((fane = 'lag'), renderLagmeny()) }, 'Velg kartlag'),
    );
  }
  const liste = [...tilstand.aktive].reverse(); // øverste lag først
  return el(
    'div',
    {},
    el('p', { class: 'liten dempet' }, 'Øverste lag i listen tegnes øverst i kartet.'),
    liste.map((a, i) => {
      const t = tjenesteForLag(a.url, a.lag);
      const forklaring = el('img', { class: 'tegnforklaring', alt: 'Tegnforklaring', loading: 'lazy', src: kartlag.tegnforklaringUrl(a) });
      const forklaringBoks = el('details', { class: 'forklaring' }, el('summary', {}, 'Tegnforklaring'), forklaring);
      forklaring.onerror = () => forklaringBoks.remove();
      const prosent = el('span', { class: 'liten dempet prosent' }, `${Math.round(a.opasitet * 100)} %`);
      return el(
        'div',
        { class: `aktivt-lag${a.synlig === false ? ' skjult' : ''}` },
        el(
          'div',
          { class: 'rad' },
          el(
            'button',
            {
              class: 'ikonknapp',
              'aria-label': a.synlig === false ? 'Vis lag' : 'Skjul lag',
              onclick: () => kartlag.settSynlig(a, a.synlig === false),
            },
            ikon(a.synlig === false ? 'oyeAv' : 'oye'),
          ),
          el('span', { class: 'lagrad-tekst' }, el('strong', {}, a.navn), el('span', { class: 'liten dempet' }, t?.navn || '')),
          el('button', { class: 'ikonknapp', 'aria-label': 'Flytt opp', disabled: i === 0, onclick: () => kartlag.flytt(a, +1) }, ikon('opp')),
          el('button', { class: 'ikonknapp', 'aria-label': 'Flytt ned', disabled: i === liste.length - 1, onclick: () => kartlag.flytt(a, -1) }, ikon('ned')),
          el('button', { class: 'ikonknapp', 'aria-label': 'Fjern', onclick: () => kartlag.slaaAv(a.url, a.lag) }, ikon('kryss')),
        ),
        el(
          'label',
          { class: 'rad liten opasitet' },
          'Synlighet',
          el('input', {
            type: 'range',
            min: 0.05,
            max: 1,
            step: 0.05,
            value: a.opasitet,
            oninput: (e) => {
              kartlag.settOpasitet(a, +e.target.value);
              prosent.textContent = `${Math.round(a.opasitet * 100)} %`;
            },
          }),
          prosent,
        ),
        forklaringBoks,
      );
    }),
    el('button', { class: 'lenkeknapp', onclick: kartlag.fjernAlle }, 'Slå av alle lag'),
  );
}

function renderFeilsoking() {
  const linjer = [el('li', {}, el('strong', {}, 'Versjon: '), __VERSJON__)];
  const html = document.documentElement;
  linjer.push(
    el(
      'li',
      {},
      el('strong', {}, 'Skjerm: '),
      `${html.classList.contains('frittstaende') ? 'web-app' : 'nettleser'}, vindu ${innerWidth}×${innerHeight}, skjerm ${screen.width}×${screen.height}, ` +
        `appflate ${Math.round(document.body.getBoundingClientRect().height)} px, --apphoyde ${html.style.getPropertyValue('--apphoyde') || '–'}`,
    ),
  );
  for (const b of BAKGRUNNSKART) if (bakgrunnStatus[b.id]) linjer.push(el('li', {}, el('strong', {}, b.navn + ': '), bakgrunnStatus[b.id]));
  const sett = new Set();
  for (const t of TJENESTER) {
    if (sett.has(t.url)) continue;
    sett.add(t.url);
    const caps = capsData[t.url];
    linjer.push(
      el(
        'li',
        {},
        el('strong', {}, t.url.replace(/^https:\/\//, '') + ': '),
        caps
          ? `OK. ${caps.lag.length} lag: ${caps.lag.map((l) => l.lag).join(', ')}. Projeksjoner: ${caps.crs.filter((c) => /EPSG:(3857|258)/.test(c)).join(', ') || caps.crs.slice(0, 5).join(', ')}. Info-formater: ${caps.infoformater.join(', ') || 'ingen'}`
          : capsFeil[t.url] || 'henter …',
      ),
    );
  }
  return el('details', { class: 'feilsoking' }, el('summary', {}, 'Feilsøking'), el('ul', { class: 'liten' }, linjer));
}

/** Tall på lagknappen som viser hvor mange lag som er på */
function oppdaterMerke() {
  const knapp = document.querySelector('[data-panel="lagpanel"]');
  let merke = knapp.querySelector('.knappmerke');
  const n = tilstand.aktive.length;
  if (!n) return merke?.remove();
  if (!merke) knapp.append((merke = el('span', { class: 'knappmerke' })));
  merke.textContent = n;
}

// ---------- Oppstart ----------
export function startLagmeny() {
  kartlag.vedEndring(() => {
    oppdaterMerke();
    renderLagmeny();
  });
  vedApning('lagpanel', renderLagmeny);
  oppdaterMerke();
  lastLagoversikter(renderLagmeny);
}
