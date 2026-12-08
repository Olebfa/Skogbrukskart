// Alle kartkilder appen bruker. Legg til eller endre her.
//
// Bakgrunnskart er flisbaserte i Web Mercator: enten en XYZ-adresse (`url`)
// eller en WMTS-tjeneste (`wmts`) som leses automatisk.
// Kartlag er WMS-tjenester. Appen henter lagoversikten (GetCapabilities)
// fra hver tjeneste når den starter, så alle lag tjenesten har blir
// tilgjengelige. `forslag` er lagene som vises øverst i lagvelgeren, og
// som brukes alene hvis lagoversikten ikke kan hentes.
//
// MERK: Lagnavnene i `forslag` er ikke sjekket mot tjenestene ennå.
// Står et lag med ⚠️ i appen, finnes det ikke under det navnet:
// bytt det ut med et navn fra listen «Vis alle lag».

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
    // Ny adresse fra 2025 (opencache.statkart.no er stengt). Lag og rutenett
    // leses fra tjenestens GetCapabilities når appen starter.
    wmts: {
      capabilities: 'https://tilecache.norgeibilder.no/wmts/webmercator?SERVICE=WMTS&REQUEST=GetCapabilities',
      lag: null, // null = første lag i tjenesten
      matrisesett: ['webmercator', 'EPSG:3857'],
    },
    // Reserve hvis WMTS-oppsettet ikke kan leses: Norge i bilder som WMS
    wms: { url: 'https://wms.geonorge.no/skwms1/wms.nib', lag: 'ortofoto' },
    kilde: '© Norge i bilder',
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
      { lag: 'Grunnforhold', navn: 'Grunnforhold' },
    ],
  },
  {
    id: 'jordsmonn',
    navn: 'Jordsmonn',
    gruppe: 'Jordbruk',
    url: 'https://wms.nibio.no/cgi-bin/jordsmonn',
    kilde: '© NIBIO (Jordsmonn)',
    forslag: [],
  },
  {
    id: 'dyrkbarjord',
    navn: 'Dyrkbar jord',
    gruppe: 'Jordbruk',
    url: 'https://wms.nibio.no/cgi-bin/dyrkbarjord',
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
    forslag: [],
  },
  {
    id: 'mis',
    navn: 'Miljøregistreringer i skog (MiS)',
    gruppe: 'Skog',
    url: 'https://wms.nibio.no/cgi-bin/mis',
    kilde: '© NIBIO (MiS)',
    forslag: [],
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
