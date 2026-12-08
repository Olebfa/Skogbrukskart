// Alle kartkilder appen bruker. Legg til eller endre her.
//
// Bakgrunnskart er enten en XYZ-adresse i Web Mercator (`url`) eller en
// WMS-tjeneste (`wms`) der lagnavn og projeksjon leses automatisk.
// Kartlag er WMS-tjenester. Appen henter lagoversikten (GetCapabilities)
// fra hver tjeneste når den starter, så alle lag tjenesten har blir
// tilgjengelige. `forslag` er lagene som vises øverst i lagvelgeren, og
// som brukes alene hvis lagoversikten ikke kan hentes.
//
// Lagnavnene for AR5, SR16, MiS og matrikkelkart er sjekket mot tjenestene
// (des. 2026). Står et lag med ⚠️ i appen, finnes det ikke under det navnet:
// bytt det ut med et navn fra «Feilsøking» nederst i lagpanelet.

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
];

export const GRUPPER = ['Jordbruk', 'Skog', 'Eiendom'];

export const TJENESTER = [
  {
    id: 'ar5',
    navn: 'AR5 arealressurskart',
    gruppe: 'Jordbruk',
    url: 'https://wms.nibio.no/cgi-bin/ar5',
    kilde: '© NIBIO (AR5)',
    forslag: [
      { lag: 'Arealtype', navn: 'Arealtype' },
      { lag: 'Jordbruksareal', navn: 'Jordbruksareal' },
      { lag: 'Grunnforhold', navn: 'Grunnforhold' },
    ],
  },
  {
    id: 'jordsmonn',
    navn: 'Jordsmonn',
    gruppe: 'Jordbruk',
    // De fleste jordsmonnlagene ble flyttet hit fra «jordsmonn» i 2023
    url: 'https://wms.nibio.no/cgi-bin/jordsmonn_harmonisert',
    kilde: '© NIBIO (Jordsmonn)',
    forslag: [],
  },
  {
    id: 'dyrkbarjord',
    navn: 'Dyrkbar jord',
    gruppe: 'Jordbruk',
    url: 'https://wms.nibio.no/cgi-bin/dyrkbarjord_2',
    kilde: '© NIBIO (Dyrkbar jord)',
    forslag: [],
  },
  {
    id: 'ar5-skog',
    navn: 'AR5 skog',
    gruppe: 'Skog',
    url: 'https://wms.nibio.no/cgi-bin/ar5',
    kilde: '© NIBIO (AR5)',
    forslag: [
      { lag: 'Skogbonitet', navn: 'Skogbonitet' },
      { lag: 'Treslag', navn: 'Treslag' },
    ],
  },
  {
    id: 'sr16',
    navn: 'SR16 skogressurskart',
    gruppe: 'Skog',
    url: 'https://wms.nibio.no/cgi-bin/sr16',
    kilde: '© NIBIO (SR16)',
    forslag: [
      { lag: 'SRRVOLMB', navn: 'Volum med bark' },
      { lag: 'SRRTRESLAG', navn: 'Treslag' },
      { lag: 'SRRBONITET', navn: 'Bonitet' },
      { lag: 'SRRHOYDEM', navn: 'Middelhøyde' },
      { lag: 'SRRKRONEDEK', navn: 'Kronedekning' },
    ],
  },
  {
    id: 'mis',
    navn: 'Miljøregistreringer i skog (MiS)',
    gruppe: 'Skog',
    url: 'https://wms.nibio.no/cgi-bin/mis',
    kilde: '© NIBIO (MiS)',
    forslag: [
      { lag: 'Livsmiljo', navn: 'Livsmiljøer' },
      { lag: 'Nokkelbiotop', navn: 'Nøkkelbiotoper' },
    ],
  },
  {
    id: 'matrikkel',
    navn: 'Eiendomsgrenser (matrikkelkart)',
    gruppe: 'Eiendom',
    url: 'https://wms.geonorge.no/skwms1/wms.matrikkelkart',
    kilde: '© Kartverket (Matrikkelen)',
    forslag: [{ lag: 'matrikkelkart', navn: 'Eiendomsgrenser' }],
  },
];

// Åpne API-er fra Kartverket for eiendomsoppslag
export const EIENDOM_API = 'https://ws.geonorge.no/eiendom/v1/geokoding';
export const KOMMUNE_API = 'https://ws.geonorge.no/kommuneinfo/v1/kommuner';

// Gårdskart hos NIBIO (adresseformatet er ikke bekreftet)
export function gardskartLenke({ knr, gnr, bnr, fnr }) {
  return `https://gardskart.nibio.no/landbruk/${knr}/${gnr}/${bnr}/${fnr || 0}`;
}

// Kartverkets høydedata (terrenghøyde i punkt)
export const HOYDE_API = 'https://ws.geonorge.no/hoydedata/v1/punkt';
