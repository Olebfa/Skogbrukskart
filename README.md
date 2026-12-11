# Skogbrukskart

Kartapp for jord- og skogbruk, laget som en web-app du kan legge på hjemskjermen
på iPhone (PWA). Den bruker åpne karttjenester fra NIBIO (det samme som ligger i
Kilden) og Kartverket.

## Funksjoner
- Bakgrunnskart: topografisk kart og gråtone fra Kartverket, flyfoto fra Esri World Imagery, og hybridkart (flyfoto med veier og stedsnavn)
- Kartlag fra NIBIO, gruppert som Skog / Jordbruk / Eiendom: skogbruksplan, SR16, AR5, MiS,
  vernskog, dyrkbar jord, jordsmonn og matrikkelkart, med norske navn
- Lagoversikten hentes direkte fra tjenestene, så alle lagene deres kan velges
- Lagmeny med faner, søk, grupper og styring av aktive lag (rekkefølge, synlighet, tegnforklaring)
- Trykk i kartet: koordinater, høyde, eiendom (med knapp til Gårdskart) og informasjon fra kartlagene
- Mål avstand og areal i kartet, med høydeprofil langs linjer. Målingene lagres på enheten.
- Historiske flyfoto (Esri Wayback) med skillelinje for å sammenligne med i dag, og lenke til Norge i bilder
- Trykk på tegnede linjer, GPS-spor og eiendomsgrenser for informasjon og for å fjerne dem
- Min posisjon (GPS)
- Målestokk i kartet
- Avstand og retning til nærmeste eiendomsgrense, fra din posisjon eller et punkt i kartet
- GPS-spor med pause, høydeprofil og GPX-eksport (appen må være åpen mens du sporer på iPhone)
- Observasjoner med kategori, notat og bilder, vist som markører i kartet
- Eksport av observasjoner, bilder og spor som ZIP (GeoJSON, GPX og bilder), som også kan hentes inn igjen
- Eiendomsoppslag på kommune/gnr/bnr/fnr: viser grensene, areal og lenke til Gårdskart.
  Kan ta med alle tilknyttede eiendommer i landbrukseiendommen. Eiendommer kan lagres
- Husker valgte lag, kartutsnitt og lagrede eiendommer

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
