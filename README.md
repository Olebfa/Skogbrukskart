# Skogbrukskart

Kartapp for jord- og skogbruk, laget som en web-app du kan legge på hjemskjermen
på iPhone (PWA). Den bruker åpne karttjenester fra NIBIO (det samme som ligger i
Kilden) og Kartverket.

## Funksjoner
- Bakgrunnskart fra Kartverket: topografisk kart, gråtone og flyfoto (Norge i bilder)
- Kartlag fra NIBIO, gruppert som Jordbruk / Skog / Eiendom: AR5, jordsmonn,
  dyrkbar jord, SR16, MiS og eiendomsgrenser fra matrikkelen
- Lagoversikten hentes direkte fra tjenestene, så alle lagene deres kan velges
- Gjennomsiktighet og tegnforklaring for hvert lag
- Min posisjon (GPS)
- Eiendomsoppslag på kommune/gnr/bnr/fnr: viser grensene, areal og lenke til Gårdskart.
  Eiendommer kan lagres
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

## Kilder og lisens for data
Kartdata: © Kartverket, © NIBIO, © Norge i bilder. De fleste datasettene er åpne
(NLOD eller CC BY 4.0) og krever kildehenvisning, som appen viser nede til høyre.
