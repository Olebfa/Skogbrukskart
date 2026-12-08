# Endringslogg

Alle endringer i Skogbrukskart føres her. Formatet følger
[Keep a Changelog](https://keepachangelog.com/no/1.1.0/), og versjonsnumrene
følger [semantisk versjonering](https://semver.org/lang/no/):
`MAJOR.MINOR.PATCH`, der MINOR økes for ny funksjonalitet og PATCH for rettinger.

## [Ikke utgitt]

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

[Ikke utgitt]: https://github.com/Olebfa/Skogbrukskart/compare/v0.1.0...HEAD
[0.1.0]: https://github.com/Olebfa/Skogbrukskart/releases/tag/v0.1.0
