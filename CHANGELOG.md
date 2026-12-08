# Endringslogg

Alle endringer i Skogbrukskart føres her. Formatet følger
[Keep a Changelog](https://keepachangelog.com/no/1.1.0/), og versjonsnumrene
følger [semantisk versjonering](https://semver.org/lang/no/):
`MAJOR.MINOR.PATCH`, der MINOR økes for ny funksjonalitet og PATCH for rettinger.

## [Ikke utgitt]

## [0.2.0] – 2026-12-08
Lagmeny og kartinfo.

### Lagt til
- Ny lagmeny med faner: Bakgrunn, Kartlag og Aktive.
- Søk i alle kartlag på tvers av tjenester.
- Grupper (Jordbruk, Skog, Eiendom) som kan foldes sammen, med antall lag som er på.
- Aktive lag: skjul/vis, rekkefølge (opp/ned), synlighet i prosent, tegnforklaring
  og «Slå av alle».
- Tall på lagknappen som viser hvor mange lag som er på.
- Trykk i kartet: markør, koordinater (UTM33 og grader) med kopiering, høyde over
  havet og informasjon om punktet fra alle synlige kartlag.
- Paneler kan dras opp og ned i håndtaket, eller ned for å lukkes.

### Endret
- Koden er delt i moduler (kart, kartlag, lagmeny, info, posisjon, eiendom, panel).
- Areal vises i m², dekar eller hektar etter størrelse.

## [0.1.0] – 2026-12-08
Første prototyp.

### Lagt til
- Kart som web-app (PWA) for iPhone og Android, publisert på GitHub Pages.
- Bakgrunnskart: topografisk og gråtone fra Kartverket, flyfoto fra Esri World Imagery.
- Kartlag fra NIBIO (AR5, SR16, MiS, jordsmonn, dyrkbar jord) og Kartverket
  (matrikkelkart). Lagoversikten leses fra tjenestene.
- Gjennomsiktighet og tegnforklaring per lag.
- Min posisjon med GPS.
- Eiendomsoppslag på kommune/gnr/bnr/fnr med grenser, areal, lenke til
  Gårdskart og lagrede eiendommer.
- Feilsøkingsdel i lagpanelet.
- Navigering med fingrene: dra, knip for zoom, vri for å rotere, kompass.

[Ikke utgitt]: https://github.com/Olebfa/Skogbrukskart/compare/v0.2.0...HEAD
[0.2.0]: https://github.com/Olebfa/Skogbrukskart/compare/v0.1.0...v0.2.0
[0.1.0]: https://github.com/Olebfa/Skogbrukskart/releases/tag/v0.1.0
