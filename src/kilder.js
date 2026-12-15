// Alle kartkilder appen bruker. Legg til eller endre her.
//
// Bakgrunnskart er enten en XYZ-adresse i Web Mercator (`url`) eller en
// WMS-tjeneste (`wms`) der lagnavn og projeksjon leses automatisk.
// Kartlag er WMS-tjenester. Appen henter lagoversikten (GetCapabilities)
// fra hver tjeneste når den starter, så alle lag tjenesten har blir
// tilgjengelige. `forslag` er lagene som vises øverst i lagvelgeren, og
// som brukes alene hvis lagoversikten ikke kan hentes.
//
// Står et lag med ⚠️ i appen, finnes det ikke under det navnet: bytt det ut
// med et navn fra «Feilsøking» nederst i lagpanelet.

export const BAKGRUNNSKART = [
  {
    id: 'topo',
    navn: 'Topografisk',
    url: 'https://cache.kartverket.no/v1/wmts/1.0.0/topo/default/webmercator/{z}/{y}/{x}.png',
    kilde: '© Kartverket',
    maksZoom: 18,
  },
  {
    id: 'graatone',
    navn: 'Gråtone',
    url: 'https://cache.kartverket.no/v1/wmts/1.0.0/topograatone/default/webmercator/{z}/{y}/{x}.png',
    kilde: '© Kartverket',
    maksZoom: 18,
  },
  {
    id: 'flyfoto',
    navn: 'Flyfoto',
    // Esri World Imagery. Norge i bilder er ikke lenger åpent:
    // tilecache.norgeibilder.no krever token, og wms.nib svarer med feil.
    url: 'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}',
    kilde: 'Flyfoto © Esri, Maxar, Earthstar Geographics m.fl.',
    maksZoom: 19,
  },
  {
    id: 'hybrid',
    navn: 'Hybridkart',
    // Samme flyfoto, med veier, veinavn og stedsnavn fra Esri sine referanselag over
    url: 'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}',
    overlegg: [
      'https://server.arcgisonline.com/ArcGIS/rest/services/Reference/World_Transportation/MapServer/tile/{z}/{y}/{x}',
      'https://server.arcgisonline.com/ArcGIS/rest/services/Reference/World_Boundaries_and_Places/MapServer/tile/{z}/{y}/{x}',
    ],
    kilde: 'Flyfoto med veier og stedsnavn © Esri, Maxar, HERE m.fl.',
    maksZoom: 19,
  },
];

export const GRUPPER = ['Skog', 'Jordbruk', 'Eiendom'];

const NIBIO = 'https://wms.nibio.no/cgi-bin/';

// Lagene i hver tjeneste med norske navn, i den rekkefølgen de vises.
// `under` samler lag i en underkategori som kan foldes sammen.
// Navnene i `lag` er sjekket mot tjenestene (des. 2026). Lag en tjeneste har
// som ikke står her, vises under «Andre lag» i tjenesten.
const SR16 = [
  ['VOLMB', 'Volum med bark', 'Volum og biomasse'],
  ['VOLUB', 'Volum uten bark', 'Volum og biomasse'],
  ['BMO', 'Biomasse over bakken', 'Volum og biomasse'],
  ['BMU', 'Biomasse under bakken', 'Volum og biomasse'],
  ['TRESLAG', 'Treslag', 'Treslag og bonitet'],
  ['BONITET', 'Bonitet', 'Treslag og bonitet'],
  ['HOYDEM', 'Middelhøyde', 'Høyde og diameter'],
  ['HOYDEO', 'Overhøyde', 'Høyde og diameter'],
  ['DIAMMIDDEL', 'Middeldiameter', 'Høyde og diameter'],
  ['DIAMMIDDEL_ge8', 'Middeldiameter, trær over 8 cm', 'Høyde og diameter'],
  ['GRFLATE', 'Grunnflate', 'Tetthet'],
  ['KRONEDEK', 'Kronedekning', 'Tetthet'],
  ['TREANTALL', 'Treantall', 'Tetthet'],
  ['TREANTALL_ge8', 'Treantall, trær over 8 cm', 'Tetthet'],
  ['TREANTALL_ge10', 'Treantall, trær over 10 cm', 'Tetthet'],
  ['TREANTALL_ge16', 'Treantall, trær over 16 cm', 'Tetthet'],
  ['LAI', 'Bladarealindeks (LAI)', 'Tetthet'],
];

export const TJENESTER = [
  // ---------- Skog ----------
  {
    id: 'skogbruksplan',
    navn: 'Skogbruksplan',
    gruppe: 'Skog',
    url: NIBIO + 'skogbruksplan',
    kilde: '© NIBIO (Skogbruksplan)',
    forslag: [
      { lag: 'hogstklasser', navn: 'Hogstklasser (bestand)' },
      { lag: 'aldersklasser_eldste_skogen', navn: 'Eldste skogen (aldersklasser)' },
    ],
  },
  {
    // Beregnes i appen fra Kartverkets terrengmodell (se helning.js)
    id: 'helning',
    navn: 'Terreng – helning og kjørbarhet',
    gruppe: 'Skog',
    url: 'beregnet:helning',
    kilde: 'Helning beregnet fra terrengmodell © Kartverket',
    beregnet: true,
    forslag: [
      { lag: 'helning', navn: 'Helning (terrengklasser for kjøring)' },
      { lag: 'fallretning', navn: 'Helningspiler (hvilken vei det heller)' },
    ],
  },
  {
    id: 'sr16',
    navn: 'SR16 skogressurskart – ruter 16 × 16 m',
    gruppe: 'Skog',
    url: NIBIO + 'sr16',
    kilde: '© NIBIO (SR16)',
    forslag: [...SR16.map(([k, navn, under]) => ({ lag: 'SRR' + k, navn, under })), { lag: 'SR16_STATUS', navn: 'Status og dekning', under: 'Om kartet' }],
  },
  {
    id: 'sr16v',
    navn: 'SR16 skogressurskart – bestandsfigurer',
    gruppe: 'Skog',
    url: NIBIO + 'sr16',
    kilde: '© NIBIO (SR16)',
    forslag: SR16.map(([k, navn, under]) => ({ lag: 'SRV' + k, navn, under })),
  },
  {
    id: 'ar5-skog',
    navn: 'AR5 – skog',
    gruppe: 'Skog',
    url: NIBIO + 'ar5',
    kilde: '© NIBIO (AR5)',
    forslag: [
      { lag: 'Skogbonitet', navn: 'Skogbonitet' },
      { lag: 'Treslag', navn: 'Treslag' },
    ],
  },
  {
    id: 'mis',
    navn: 'Miljøregistreringer i skog (MiS)',
    gruppe: 'Skog',
    url: NIBIO + 'mis',
    kilde: '© NIBIO (MiS)',
    forslag: [
      { lag: 'Livsmiljo', navn: 'Livsmiljøer (utvalgte)', under: 'Livsmiljøer og nøkkelbiotoper' },
      { lag: 'Livsmiljo_ikkeutvalgt', navn: 'Livsmiljøer (ikke utvalgte)', under: 'Livsmiljøer og nøkkelbiotoper' },
      { lag: 'Nokkelbiotop', navn: 'Nøkkelbiotoper', under: 'Livsmiljøer og nøkkelbiotoper' },
      { lag: 'Kartleggingsomr', navn: 'Kartleggingsområder', under: 'Livsmiljøer og nøkkelbiotoper' },
      { lag: 'Staende_dod_ved', navn: 'Stående død ved', under: 'Død ved og trær' },
      { lag: 'Liggende_dod_ved', navn: 'Liggende død ved', under: 'Død ved og trær' },
      { lag: 'Gamle_trar', navn: 'Gamle trær', under: 'Død ved og trær' },
      { lag: 'Hule_lauvtrar_punkt', navn: 'Hule lauvtrær', under: 'Død ved og trær' },
      { lag: 'Rikbarkstrar_alle', navn: 'Rikbarkstrær', under: 'Død ved og trær' },
      { lag: 'Trar_m_hengelav_alle', navn: 'Trær med hengelav', under: 'Død ved og trær' },
      { lag: 'Eldre_lauvsuksesjon', navn: 'Eldre lauvsuksesjon', under: 'Død ved og trær' },
      { lag: 'Rik_bakkevegetasjon', navn: 'Rik bakkevegetasjon', under: 'Terreng og vegetasjon' },
      { lag: 'Brannflater', navn: 'Brannflater', under: 'Terreng og vegetasjon' },
      { lag: 'Bergvegger_alle', navn: 'Bergvegger', under: 'Terreng og vegetasjon' },
      { lag: 'Bekkeklofter', navn: 'Bekkekløfter', under: 'Terreng og vegetasjon' },
      { lag: 'Leirraviner', navn: 'Leirraviner', under: 'Terreng og vegetasjon' },
    ],
    skjul: ['Bergvegger_flate', 'Bergvegger_linje', 'Trar_m_hengelav', 'Trar_m_hengelav_punkt', 'Rikbarkstrar', 'Rikbarkstrar_punkt',
      'Livsmiljo_flate', 'Livsmiljo_linje', 'Livsmiljo_punkt', 'Livsmiljo_flate_ikkeutvalgt', 'Livsmiljo_linje_ikkeutvalgt', 'Livsmiljo_punkt_ikkeutvalgt'],
  },
  {
    id: 'vernskog',
    navn: 'Vernskog',
    gruppe: 'Skog',
    url: NIBIO + 'vernskog2',
    kilde: '© NIBIO (Vernskog)',
    forslag: [
      { lag: 'vernskog_alle', navn: 'Vernskog' },
      { lag: 'vernskog_omriss_alle', navn: 'Vernskog, bare omriss' },
      { lag: 'Vernskog_fjell', navn: 'Vern mot fjell' },
      { lag: 'Vernskog_kyst', navn: 'Vern mot kyst' },
      { lag: 'Vernskog_nord', navn: 'Vern mot nord' },
    ],
    skjul: ['Vernskog_omriss_fjell', 'Vernskog_omriss_kyst', 'Vernskog_omriss_nord'],
  },

  // ---------- Jordbruk ----------
  {
    id: 'ar5',
    navn: 'AR5 arealressurskart',
    gruppe: 'Jordbruk',
    url: NIBIO + 'ar5',
    kilde: '© NIBIO (AR5)',
    forslag: [
      { lag: 'Arealtype', navn: 'Arealtype' },
      { lag: 'Jordbruksareal', navn: 'Jordbruksareal' },
      { lag: 'Grunnforhold', navn: 'Grunnforhold' },
      { lag: 'Bonitet', navn: 'Bonitet' },
      { lag: 'Hovedgrupper', navn: 'Hovedgrupper' },
      { lag: 'AR5grenser', navn: 'Bare grenser' },
    ],
    skjul: ['areal'],
  },
  {
    id: 'dyrkbarjord',
    navn: 'Dyrkbar jord',
    gruppe: 'Jordbruk',
    url: NIBIO + 'dyrkbarjord_2',
    kilde: '© NIBIO (Dyrkbar jord)',
    forslag: [
      { lag: 'dyrkbar_jord', navn: 'Dyrkbar jord', under: 'Dyrkbar jord' },
      { lag: 'uten_saerbestemmelser', navn: 'Uten særbestemmelser', under: 'Dyrkbar jord' },
      { lag: 'med_saerbestemmelser', navn: 'Med særbestemmelser', under: 'Dyrkbar jord' },
      { lag: 'Mineraljord', navn: 'Dyrkbar mineraljord', under: 'Etter jordtype' },
      { lag: 'Torvmark', navn: 'Dyrkbar torvmark', under: 'Etter jordtype' },
      { lag: 'Myr', navn: 'Dyrkbar myr', under: 'Etter jordtype' },
      { lag: 'Planeringsjord', navn: 'Planeringsjord', under: 'Annet' },
      { lag: 'Fulldyrka2008', navn: 'Fulldyrka i 2008', under: 'Annet' },
      { lag: 'Verneform', navn: 'Verneformer', under: 'Annet' },
    ],
    skjul: ['Utvalg', 'MyrTorv'],
  },
  {
    id: 'jordsmonn',
    navn: 'Jordsmonn',
    gruppe: 'Jordbruk',
    url: NIBIO + 'jordsmonn_harmonisert',
    kilde: '© NIBIO (Jordsmonn)',
    forslag: [
      { lag: 'Jordsmonnklassifikasjon', navn: 'Jordsmonnklassifikasjon', under: 'Jordegenskaper' },
      { lag: 'Tekstur', navn: 'Tekstur i overflaten', under: 'Jordegenskaper' },
      { lag: 'Drenering', navn: 'Naturlig drenering', under: 'Jordegenskaper' },
      { lag: 'Begrensning', navn: 'Mest begrensende egenskap', under: 'Jordegenskaper' },
      { lag: 'Organisk', navn: 'Organisk materiale', under: 'Jordegenskaper' },
      { lag: 'Forstyrrelser', navn: 'Forstyrrelser', under: 'Jordegenskaper' },
      { lag: 'Status_jordsmonnkartlegging', navn: 'Kartleggingsstatus', under: 'Kartleggingsstatus' },
      { lag: 'Planlagt_kartlegging', navn: 'Planlagt kartlegging', under: 'Kartleggingsstatus' },
      { lag: 'Dekning_kommune', navn: 'Dekning per kommune', under: 'Kartleggingsstatus' },
      { lag: 'Dekning_figur', navn: 'Dekning per figur', under: 'Kartleggingsstatus' },
      { lag: 'Dekning_rutenett', navn: 'Dekning i rutenett', under: 'Kartleggingsstatus' },
    ],
  },

  // ---------- Eiendom ----------
  {
    id: 'matrikkel',
    navn: 'Matrikkelkart (Kartverket)',
    gruppe: 'Eiendom',
    url: 'https://wms.geonorge.no/skwms1/wms.matrikkelkart',
    kilde: '© Kartverket (Matrikkelen)',
    forslag: [
      { lag: 'matrikkelkart', navn: 'Eiendomskart (alt)' },
      { lag: 'eiendomsgrense', navn: 'Eiendomsgrenser' },
      { lag: 'teig', navn: 'Matrikkelnummer' },
      { lag: 'grensepunkt', navn: 'Grensepunkter' },
      { lag: 'bygning_symbol', navn: 'Bygninger' },
      { lag: 'adresse', navn: 'Adresser' },
    ],
    skjul: ['teiger', 'hjelpelinje', 'anleggsprojeksjonsflater', 'anleggsprojeksjonsgrense', 'anleggsprojeksjonspunkt',
      'anleggsprojeksjonsflate', 'atkomst', 'bygninger', 'bygningsnummer'],
  },
];

/** Tjenesten (i listen over) som har laget, ellers den første med samme adresse */
export function tjenesteForLag(url, lag) {
  return TJENESTER.find((t) => t.url === url && t.forslag.some((f) => f.lag === lag)) || TJENESTER.find((t) => t.url === url);
}

/** Norsk navn på et lag, slik det står i listen over (eller null) */
export function lagnavn(url, lag) {
  for (const t of TJENESTER) if (t.url === url) for (const f of t.forslag) if (f.lag === lag) return f.navn;
  return null;
}

// Åpne API-er fra Kartverket for eiendomsoppslag
export const EIENDOM_API = 'https://ws.geonorge.no/eiendom/v1/geokoding';
export const KOMMUNE_API = 'https://ws.geonorge.no/kommuneinfo/v1/kommuner';

// Eiendom i et punkt (teig som dekker punktet)
export const EIENDOM_PUNKT_API = 'https://ws.geonorge.no/eiendom/v1/punkt';

// Gårdskart hos NIBIO. Adressene er hentet fra Gårdskart sin egen ruting:
// «grunneiendom» er én matrikkelenhet, «landbrukseiendom» er hele
// landbrukseiendommen den inngår i.
// `alle` slår på Gårdskart sin «Vis alle» (også arealer som er tilknyttet
// eiendommen, som sameier og festegrunn). Gårdskart ser bort fra den når
// eiendommen ikke har slike arealer.
export function gardskartLenke({ knr, gnr, bnr, fnr }, type = 'grunneiendom', { alle = false } = {}) {
  return `https://gardskart.nibio.no/${type}/${knr}/${gnr}/${bnr}/${fnr || 0}${alle ? '?alle=true' : ''}`;
}

// Grunneiendommene i landbrukseiendommen en grunneiendom hører til (NIBIO/Kilden).
// Svarer [] når eiendommen ikke er en landbrukseiendom.
export const KILDEN_EIENDOMMER = 'https://kilden.nibio.no/kilden_ws/rest/services/hentEiendommer';

// Esri Wayback: alle tidligere utgaver av World Imagery (fra 2014)
export const WAYBACK_KONFIG = 'https://s3-us-west-2.amazonaws.com/config.maptiles.arcgis.com/waybackconfig.json';
export const WAYBACK_TILEMAP = 'https://wayback.maptiles.arcgis.com/arcgis/rest/services/World_Imagery/MapServer/tilemap';

// Norge i bilder (Kartverket): utsnitt i UTM33 [xmin, ymin, xmax, ymax]
export function norgeIBilderLenke([xmin, ymin, xmax, ymax]) {
  return `https://norgeibilder.no/?xmin=${xmin}&ymin=${ymin}&xmax=${xmax}&ymax=${ymax}&wkid=25833`;
}

// Kartverkets høydedata (terrenghøyde i punkt)
export const HOYDE_API = 'https://ws.geonorge.no/hoydedata/v1/punkt';

// Lagring i skyen: et privat GitHub-repo der hver bruker har sin mappe (brukere/<navn>/)
export const SYNK_REPO = 'Olebfa/Skogbrukskart-data';
export const GITHUB_API = 'https://api.github.com';
