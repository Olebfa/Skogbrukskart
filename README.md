# Skogbrukskart

Kartapp for jord- og skogbruk, laget som en web-app du kan legge på hjemskjermen
på iPhone (PWA). Den bruker åpne karttjenester fra NIBIO (det samme som ligger i
Kilden) og Kartverket.

## Funksjoner
- Bakgrunnskart: topografisk kart og gråtone fra Kartverket, flyfoto fra Esri World Imagery, og hybridkart (flyfoto med veier og stedsnavn)
- Kartlag fra NIBIO, gruppert som Skog / Jordbruk / Eiendom: skogbruksplan, SR16, AR5, MiS,
  vernskog, dyrkbar jord, jordsmonn og matrikkelkart, med norske navn
- Helningskart med fast skala (terrengklasser 1–5 for kjøring), beregnet fra Kartverkets terrengmodell,
  og helningspiler som viser hvilken vei terrenget heller
- Lagoversikten hentes direkte fra tjenestene, så alle lagene deres kan velges
- Lagmeny med faner, søk, grupper og styring av aktive lag (rekkefølge, synlighet, tegnforklaring)
- Trykk i kartet: koordinater, høyde, eiendom (med knapp til Gårdskart) og informasjon fra kartlagene
- Mål avstand og areal i kartet, med høydeprofil langs linjer. Målingene lagres på enheten.
- Høydeprofilen markerer stigning under 12 %, 12–18 % og over 18 % i diagrammet og i kartet. Grensene og målelengden kan justeres.
- Historiske flyfoto (Esri Wayback) med skillelinje for å sammenligne med i dag, og lenke til Norge i bilder
- Trykk på tegnede linjer, GPS-spor og eiendomsgrenser for informasjon og for å fjerne dem
- Min posisjon (GPS)
- Målestokk i kartet
- Avstand og retning til nærmeste eiendomsgrense, fra din posisjon eller et punkt i kartet
- GPS-spor med pause, høydeprofil og GPX-eksport (appen må være åpen mens du sporer på iPhone)
- Import av GPX-filer fra andre apper (spor, ruter og veipunkter med bilder), med farge, navn og høydeprofil
- Deling av spor med alle brukere via lagringen i skyen
- Oversikt over mange spor: søk, utvalg, sortering, mapper, avkrysning for å vise/skjule, og markering av ett spor om gangen med forrige/neste
- Observasjoner med kategori, notat og bilder, vist som markører i kartet
- Eksport av observasjoner, bilder og spor som ZIP (GeoJSON, GPX og bilder), som også kan hentes inn igjen
- Eiendomsoppslag på kommune/gnr/bnr/fnr: viser grensene, areal og lenke til Gårdskart.
  Kan ta med alle tilknyttede eiendommer i landbrukseiendommen. Eiendommer kan lagres
- Husker valgte lag, kartutsnitt og lagrede eiendommer
- Lagring i skyen: data lagres per brukernavn i et privat GitHub-repo og kan hentes på andre enheter

## Lagring i skyen
Dataene lagres i det private repoet `Olebfa/Skogbrukskart-data`, i mappen
`brukere/<brukernavn>/` (`data.json` og `bilder/`). Spor som er delt med alle,
ligger i `felles/` (`data.json` og `bilder/`) og synkroniseres til alle brukere.

Oppsett (én gang, av administratoren):
1. Lag en nøkkel på GitHub: Settings → Developer settings → Personal access tokens →
   Fine-grained tokens → Generate new token. Velg «Only select repositories» →
   `Skogbrukskart-data`, og under Permissions → Repository permissions: «Contents: Read and write».
2. Åpne appen → Verktøy → Lagring i skyen → «Sett opp tilgang». Lim inn nøkkelen og
   velg et felles passord. Appen lager en invitasjonslenke.
3. Send lenken til brukerne, og gi dem passordet på en annen måte.
4. Hver bruker åpner lenken én gang og logger inn med et brukernavn og passordet.

Nøkkelen krypteres med passordet (PBKDF2 og AES-GCM) og står aldri i klartekst i appen
eller lenken. Alle med passordet kan i prinsippet lese hverandres data. Når nøkkelen
går ut, lager administratoren en ny invitasjon. Er en enhet allerede innlogget, kan den
legge inn den nye nøkkelen under «Endre tilgang».

## Importere GPX
Verktøy → «Importer GPX-fil» (eller «Importer GPX-fil» i GPS-spor). Appen viser
en kort veiledning; trykk «Velg GPX-fil» og velg én eller flere `.gpx`-filer (på PC
kan de også dras inn på kartet). Lagre sporet som GPX i den andre appen først, f.eks.
i Topo GPS: Del → GPX → Arkiver i Filer. Lenker et veipunkt til et bilde (som i Topo GPS), velg bildene
sammen med GPX-filen, eller velg en ZIP-fil med både GPX og bilder. Trykk på sporet
i kartet for å endre navn og farge, se høydeprofil eller dele det med alle.

## Installere på iPhone
1. Åpne `https://olebfa.github.io/Skogbrukskart/` i **Safari**.
2. Trykk **Del** (firkanten med pil) → **Legg til på Hjem-skjerm**.

## Endre kartlag
Alle kilder står i [`src/kilder.js`](src/kilder.js). Står et lag med ⚠️ i appen,
finnes det ikke under det navnet i tjenesten. Velg da riktig lag under
«Vis alle lag», eller rett navnet i filen.

## Utvikling
```bash
npm install
npm run dev      # lokal server (også tilgjengelig på nettverket)
npm run build    # bygger til dist/
```
Hver gang noe sendes til `main`, publiseres appen automatisk til GitHub Pages
via `.github/workflows/deploy.yml`.

## Versjoner og utgivelser
- Planlagte versjoner ligger som [milepæler](https://github.com/Olebfa/Skogbrukskart/milestones),
  og hver funksjon er en [sak (issue)](https://github.com/Olebfa/Skogbrukskart/issues).
- Endringer føres i [CHANGELOG.md](CHANGELOG.md) under «Ikke utgitt».
- Ved utgivelse: flytt punktene til en ny versjonsseksjon i CHANGELOG.md og
  oppdater `version` i `package.json`. Når det sendes til `main`, lager GitHub
  Actions tagg og [utgivelse](https://github.com/Olebfa/Skogbrukskart/releases)
  automatisk.
- Versjonsnummeret vises under «Feilsøking» nederst i lagpanelet.

## Kilder og lisens for data
Kartdata: © Kartverket, © NIBIO, flyfoto © Esri m.fl. De fleste datasettene er åpne
(NLOD eller CC BY 4.0) og krever kildehenvisning, som appen viser nede til høyre.
