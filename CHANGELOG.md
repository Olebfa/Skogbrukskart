# Endringslogg

Alle endringer i Skogbrukskart føres her. Formatet følger
[Keep a Changelog](https://keepachangelog.com/no/1.1.0/), og versjonsnumrene
følger [semantisk versjonering](https://semver.org/lang/no/):
`MAJOR.MINOR.PATCH`, der MINOR økes for ny funksjonalitet og PATCH for rettinger.

## [Ikke utgitt]

## [0.14.0] – 2026-12-18

### Lagt til
- Justerbare stigningsgrenser i høydeprofilen: under «Juster grensene» kan du
  endre nedre og øvre grense (standard 12 % og 18 %) og hvor langt stigningen
  måles over (10, 20, 30 eller 50 m). Diagrammet, forklaringen, tabellen og
  linjen i kartet oppdateres med en gang.
- Innstillingene huskes på enheten og gjelder alle høydeprofiler. «Tilbake til
  12 % og 18 %, 20 m» setter dem tilbake.

## [0.13.0] – 2026-12-18

### Lagt til
- Stigningsklasser i høydeprofilen: linjen og flaten er grønn under 12 %,
  gul/oransje fra 12 til 18 % og rød over 18 %. Stigningen måles over ca. 20 m
  og gjelder både opp- og nedover.
- Forklaring under diagrammet med lengde og andel i hver klasse, og en ny flis
  «Brattest».
- Avlesningen i diagrammet viser stigningen der du peker (opp, ned eller flatt).
- Tabellvisningen har fått en kolonne for stigning.
- Mens høydeprofilen er åpen, er sporet eller målelinjen farget etter de samme
  klassene i kartet.

### Endret
- Høydeprofilen bruker tettere punkter (ca. hver 10. m, opptil 400 punkter), slik
  at korte, bratte partier kommer med.

## [0.12.0] – 2026-12-16

### Lagt til
- Bedre oversikt over mange spor i GPS-spor:
  - Søk i navn, mapper og beskrivelser.
  - Utvalg: Alle, Mine, Delt og Synlige (med antall).
  - Sortering: nyeste, eldste, navn eller lengde.
  - «Vis alle» og «Skjul alle» for sporene i utvalget.
- Avkrysningsboks på hvert spor for å skru det av og på i kartet.
- Mapper: legg spor i mapper, skru en hel mappe av og på med én avkrysning,
  lukk og åpne mapper, og gi dem nytt navn. Lukkede mapper huskes.
- Markering av ett spor om gangen: trykk på et spor i listen (eller i kartet), så
  utheves det med gul kant, de andre tones ned, og kartet zoomer til det. Med
  «Forrige» og «Neste» blar du gjennom sporene ett og ett.
- «Vis bare dette» skjuler alle andre spor.
- «Vis i listen» fra sporinfo i kartet.

### Endret
- Detaljer og handlinger (navn, mappe, farge, høydeprofil, deling, GPX, sletting)
  vises under det markerte sporet i stedet for på hver rad.
- «Hold skjermen på» vises under sporingen i stedet for før den.
- Varighet i lister skrives som «12 min» i stedet for «12:13».
- «Eksporter alle spor» eksporterer sporene i listen (etter søk og utvalg).

## [0.11.1] – 2026-12-16

### Endret
- Importen av GPX-filer er lettere å finne og bruke: eget valg «Importer GPX-fil»
  i verktøymenyen, og en veiledning steg for steg (lagre som GPX i den andre appen,
  velg filen, eventuelt bilder) med en tydelig «Velg GPX-fil»-knapp.
- Veiledningen vises også i GPS-spor når det ikke finnes spor ennå, og lukkes
  av seg selv etter en vellykket import.

## [0.11.0] – 2026-12-16

### Lagt til
- Import av GPX-filer fra andre apper (Topo GPS, Garmin, Strava, Norgeskart m.fl.)
  under GPS-spor → «Importer GPX». Spor og ruter blir linjer, og veipunkter vises
  som punkter med navn. Flere filer kan velges på en gang, og på PC kan filene
  dras inn på kartet.
- Bilder til veipunkter: velg bildene sammen med GPX-filen, eller velg en ZIP-fil
  med GPX og bilder (også komprimerte ZIP-filer). Trykk på et veipunkt for navn,
  tid, høyde, koordinater og bilde.
- Importerte spor kan behandles som egne spor: gi nytt navn, velg farge, se
  høydeprofil, skjul, eksporter som GPX (med veipunktene) og slett. Enkeltveipunkter
  kan slettes.
- «Del med alle»: et spor kan deles med alle brukere av lagringen i skyen. Delte
  spor og bildene deres ligger i en felles mappe i lagringsrepoet, og vises under
  «Delt med alle» hos alle som er logget inn. Endringer og sletting gjelder for
  alle, mens det å skjule et delt spor bare gjelder egen enhet.
- Samme fil importeres ikke to ganger.

### Endret
- GPS-spor-panelet er delt i «Mine spor» og «Delt med alle», med fargeprikk for
  hvert spor.

## [0.10.2] – 2026-12-15

### Rettet
- Helningskartet og helningspilene lastet tregt, særlig på mobilnett. Hver kartrute
  hentet nesten 600 kB høydedata. Nå hentes høydene i blokker som passer med
  Kartverkets leveranse, med 2–5 m punktavstand når man har zoomet inn. Det er
  2–9 ganger mindre data per skjermbilde (ca. 0,5 MB ved zoom 15–16), og
  helningen måles fortsatt over 10 m.
- Pilene henter ikke lenger data utenfor skjermen, og deler alltid høydedata med
  helningskartet.
- Ny forespørsel ved feil (ustabilt nett), tidsavbrudd etter 25 s og en melding
  hvis høydedataene ikke kan hentes.

## [0.10.1] – 2026-12-15

### Endret
- Helningspilene har samme farge som helningsklassen der de står (grønn, gul,
  oransje, rød).
- Pilene tegnes på nytt når du zoomer, med fast størrelse og avstand på skjermen.
  Før ble de strukket sammen med kartrutene og ble store når man zoomet langt inn.
- Pilene er kortere, tynnere og mer diskrete.

## [0.10.0] – 2026-12-15
Helningspiler.

### Lagt til
- Kartlaget «Helningspiler (hvilken vei det heller)» under Kartlag → Skog, som eget
  lag ved siden av helningskartet. Pilene peker nedover skråningen.
  - Hver pil viser den generelle retningen i et lite område. Lengre pil betyr
    brattere, og mørk rød pil betyr over 33 % (klasse 4–5).
  - Flatere enn 5 % gir ingen pil.
  - Bruker de samme høydedataene som helningskartet, så begge lagene kan være på
    uten at dataene hentes to ganger.

### Endret
- Punktinfo for helningslagene viser også hvilken vei terrenget heller
  (for eksempel «Heller ned mot nordøst (46°)»).

## [0.9.0] – 2026-12-15
Helningskart.

### Lagt til
- Kartlaget «Helning (terrengklasser for kjøring)» under Kartlag → Skog. Det
  fargelegger terrenget etter hvor bratt det er, med fast skala etter
  helningsklassene i terrengklassifiseringen for skogsmaskiner:
  1 Lett 0–10 %, 2 Middels 10–20 %, 3 Krevende 20–33 %, 4 Svært bratt 33–50 %,
  5 Ikke kjørbart over 50 %.
  - Helningen regnes ut i appen fra Kartverkets terrengmodell (1 m), målt over
    10 m i terrenget så små knauser og grøfter ikke dominerer.
  - Vises fra zoomnivå 11 (kommunenivå) og innover.
  - Trykk i kartet viser helningen i prosent og grader, klasse og hva den betyr
    for kjøring.
  - Tegnforklaring under Aktive lag.

## [0.8.0] – 2026-12-11
Lagring i skyen.

### Lagt til
- Lagring i skyen (Verktøy → Lagring i skyen). Tegninger og målinger, lagrede
  eiendommer, GPS-spor, observasjoner og bilder lagres i et privat GitHub-repo
  (Olebfa/Skogbrukskart-data), i en egen mappe per brukernavn. Logg inn med samme
  brukernavn på en annen enhet for å hente dataene der.
  - Administratoren limer inn en GitHub-nøkkel som bare gjelder lagringsrepoet, og
    velger et felles passord. Appen krypterer nøkkelen med passordet og lager en
    invitasjonslenke. Nøkkelen ligger aldri ukryptert i appen eller i lenken.
  - Synkroniserer automatisk når noe endres, når appen åpnes og når nettet kommer
    tilbake, og med knappen «Synkroniser nå».
  - Sletting og endringer følger med mellom enhetene. Endres det samme objektet på
    to enheter, vinner den som synkroniserer.
  - Pågående GPS-sporing lagres først når sporet er avsluttet.

## [0.7.0] – 2026-12-11
Trykk på objekter i kartet, hybridkart og hele landbrukseiendommer.

### Lagt til
- Trykk på en tegnet linje eller et areal, et GPS-spor eller en eiendomsgrense i
  kartet for å se informasjon om den, med knapp for å fjerne den.
  - Linjer og arealer: lengde eller areal og omkrets, høydeprofil, endre og slett.
  - GPS-spor: dato, lengde, tid og antall punkter, høydeprofil, GPX, skjul og slett.
  - Eiendomsgrenser: eiendom, teigens og eiendommens areal, Gårdskart og «Fjern grensene».
  - Arealer og eiendommer reagerer bare på trykk nær kanten. Trykk inne i dem gir
    vanlig punktinfo, og «Vis punktinfo her i stedet» gjør det samme.
- Bakgrunnskartet «Hybridkart»: flyfoto med veier, grenser og stedsnavn.
- Avkrysningsboks «Ta med alle tilknyttede eiendommer» i eiendomssøket og i
  punktinfo. Da vises alle grunneiendommene i landbrukseiendommen (fra NIBIO), og
  Gårdskart åpnes med «Vis alle» slått på.
- Punktinfo viser hvilke grunneiendommer eiendommen er del av.

### Endret
- Når du zoomer lenger inn enn flyfotoet har oppløsning for, forstørres det
  nærmeste bildet i stedet for å vise en grå flis med «Map data not yet available».

## [0.6.1] – 2026-12-09

### Endret
- Avstand til grense fra din posisjon bruker nå telefonens kompass. Pila i merket
  peker mot grensen i forhold til hvor toppen av telefonen peker, og oppdateres
  når du snur deg. Teksten sier «rett fram», «til høyre», «bak deg» osv.
  - En blå synskjegle ved posisjonen viser hvilken vei telefonen peker.
  - Fungerer både med telefonen flatt og oppreist.
  - iPhone spør om tilgang til bevegelsesdata første gang. Uten kompass viser
    pila retningen i kartet som før.
  - Varsel når kompasset er unøyaktig, med råd om å bevege telefonen i et åttetall.

## [0.6.0] – 2026-12-09
Målestokk og eiendomsgrense.

### Lagt til
- Målestokk oppe til venstre i kartet. Den er liten og oppdateres når du zoomer.
- Avstand til nærmeste eiendomsgrense (Verktøy → Avstand til grense). Tar
  utgangspunkt i din posisjon og følger GPS-en mens du går. Kan også startes fra
  et punkt i kartet («Avstand til grense» i punktinfo).
  - Viser avstand og kompassretning, hvilken teig du står på, hvem du grenser
    mot og hvor nøyaktig grensen er registrert i matrikkelen.
  - Strek og pil i kartet til grensepunktet, og teigens grense uthevet.
  - Pil i kanten av skjermen når grensepunktet er utenfor bildet.
    Trykk på merket for å vise begge punktene.

### Rettet
- Posisjonen sluttet å oppdatere seg for godt hvis GPS-en et øyeblikk mistet
  signalet. Nå fortsetter den og venter på neste posisjon. Bare manglende
  tillatelse stopper den.

## [0.5.1] – 2026-12-08

### Rettet
- Høydeprofilen for et spor med pauser tegnet en rett strek over hoppet mellom
  delene, så lengden ble for lang. Nå følges bare delene du faktisk gikk.
- «Til sporene» i høydeprofilen går tilbake til GPS-spor (ikke til Mål og tegn).
- Spor som hentes inn fra en eksportfil vises med en gang, uten omstart.

## [0.5.0] – 2026-12-08
Feltarbeid.

### Lagt til
- GPS-spor (Verktøy → GPS-spor): start, pause og stopp. Sporet tegnes i kartet
  mens du går, med tid, lengde, antall punkter og GPS-nøyaktighet. Et merke oppe
  til venstre viser at sporingen pågår. Unøyaktige posisjoner (over 40 m) hoppes over.
- «Hold skjermen på» under sporing. iPhone stopper GPS-en når skjermen låses
  eller appen legges i bakgrunnen, så appen må være åpen mens du sporer.
- Lagrede spor kan vises og skjules, gis navn, vises med høydeprofil og
  eksporteres som GPX. Et spor som ble avbrutt (for eksempel ved at appen ble
  lukket) tas vare på og kan fortsettes.
- Observasjoner (Verktøy → Observasjoner): legg til på din posisjon, midt i kartet
  eller fra et punkt du trykker på. Med tittel, kategori, notat og bilder fra
  kamera eller bildebiblioteket. Vises som fargede markører i kartet.
- Observasjoner kan åpnes fra kartet eller listen, redigeres, deles og slettes.
- «Eksporter alt (ZIP)» med observasjonene som GeoJSON og GPX, sporene som GPX,
  bildene og en sikkerhetskopi som kan hentes inn igjen med «Hent inn».
- Spor, observasjoner og bilder lagres på enheten (IndexedDB).

## [0.4.2] – 2026-12-08

### Endret
- Verktøylinjen er samlet i én smal kolonne med tre knapper: Kartlag, Verktøy og
  Min posisjon. Verktøy åpner en meny med Eiendom, Mål og tegn og Historiske flyfoto.

### Rettet
- Målepanelet viste «null» når det ikke fantes målinger.

## [0.4.1] – 2026-12-08

### Rettet
- Når sammenligningen slås av, forsvinner det gamle flyfotoet og kartet viser
  dagens flyfoto igjen.

## [0.4.0] – 2026-12-08
Historiske flyfoto.

### Lagt til
- Ny knapp «Historiske flyfoto» i verktøylinjen.
- Finner alle bildeversjonene der kartet er (Esri Wayback, fra rundt 2010 til i dag),
  med dato bildet ble tatt, oppløsning og leverandør.
- Velg en versjon for å vise den i kartet. En merkelapp øverst viser hvilket år
  som vises, og skjuler det igjen.
- Sammenlign med dagens flyfoto: dra skillelinjen over kartet.
- Lenke som åpner samme utsnitt i Norge i bilder, for flyfoto tilbake til 1930-tallet.

## [0.3.4] – 2026-12-08
UTM-soner og eiendomsknapper.

### Lagt til
- Koordinater i riktig UTM-sone: 32, 33 eller 35 velges etter hvor punktet er,
  eller låses til en bestemt sone. Valget huskes, og kopiering tar med sonen.
- «Skjul grensene» i punktinfo fjerner eiendomsgrensene fra kartet igjen.

### Endret
- Gårdskart åpner landbrukseiendommen som standard, med egen lenke for bare
  grunneiendommen. Knappene er mindre.

## [0.3.3] – 2026-12-08
Lagmeny med underkategorier.

### Endret
- Hver tjeneste i lagmenyen kan foldes sammen, og viser hvor mange lag den har
  eller hvor mange som er på.
- Store tjenester er delt i underkategorier: SR16 (volum og biomasse, treslag og
  bonitet, høyde og diameter, tetthet), MiS (livsmiljøer og nøkkelbiotoper, død ved
  og trær, terreng og vegetasjon), dyrkbar jord og jordsmonn.
- Bokser med lag som er på, er åpne når menyen åpnes. Ellers er de lukket.

## [0.3.2] – 2026-12-08
Eiendom og Gårdskart fra et punkt.

### Lagt til
- Trykk i kartet viser eiendommen (gnr/bnr) i punktet, med knappene
  «Åpne i Gårdskart» og «Vis grensene», og lenke til landbrukseiendommen.

### Rettet
- Lenken til Gårdskart pekte til en adresse som ikke finnes. Den bruker nå
  Gårdskart sine egne adresser (grunneiendom og landbrukseiendom).

## [0.3.1] – 2026-12-08
Ryddigere kartlag, skogbruksplan og bedre paneler. Testet mot de ekte tjenestene.

### Lagt til
- Skogbruksplan fra NIBIO: hogstklasser per bestand og eldste skogen. Info om
  punkt viser hogstklasse, bonitet, treslag, bestandsalder og areal.
- Vernskog (vern mot fjell, kyst og nord).
- Alle SR16-lag, både som ruter (16 × 16 m) og som bestandsfigurer.
- Alle lag i MiS, dyrkbar jord, jordsmonn og matrikkelkartet.
- Panelene kan dras til tre høyder (lav, middels, nesten hele skjermen).
  Trykk på håndtaket for å bytte høyde.
- Skjermmål under «Feilsøking», for å finne årsaken til den hvite stripen nederst.

### Endret
- Alle kartlag har fått norske navn. Skog står først, deretter jordbruk og eiendom.
- Info om punkt bruker NIBIOs egne feltnavn, uten tekniske felt.
- SR16 viser verdien i punktet (f.eks. volum med konfidensintervall, treslag som
  gran/furu/lauv).
- Mens du tegner, krymper målepanelet til bare målet og knappene.

### Rettet
- Panelene kunne ikke åpnes høyere enn 70 % av skjermen.
- Hvit stripe nederst i web-app-modus på iPhone: appen bruker nå hele skjermhøyden,
  og et eventuelt mellomrom får kartfarge.

## [0.3.0] – 2026-12-08
Tegne og måle.

### Lagt til
- Ny knapp «Mål og tegn» i verktøylinjen.
- Mål avstand: sett punkter langs en linje og se lengden mens du tegner.
- Mål areal: tegn en flate og se arealet (m², daa, ha) og omkretsen.
- «Angre punkt», «Avbryt» og «Ferdig» mens du tegner.
- Målingene lagres på enheten, kan gis navn, zoomes til, endres (dra i punktene) og slettes.
- Høydeprofil langs en linje med høyder fra Kartverket: lengde, stigning, fall,
  laveste og høyeste punkt. Dra over diagrammet for å lese av høyden, og se
  punktet i kartet. Kan også vises som tabell.

### Endret
- Info om punkt: kode og beskrivelse slås sammen (f.eks. «Artype: Skog (30)»).

### Rettet
- Et trykk på en knapp rett etter et trykk i kartet kunne bli oversett.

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

[Ikke utgitt]: https://github.com/Olebfa/Skogbrukskart/compare/v0.14.0...HEAD
[0.14.0]: https://github.com/Olebfa/Skogbrukskart/compare/v0.13.0...v0.14.0
[0.13.0]: https://github.com/Olebfa/Skogbrukskart/compare/v0.12.0...v0.13.0
[0.12.0]: https://github.com/Olebfa/Skogbrukskart/compare/v0.11.1...v0.12.0
[0.11.1]: https://github.com/Olebfa/Skogbrukskart/compare/v0.11.0...v0.11.1
[0.11.0]: https://github.com/Olebfa/Skogbrukskart/compare/v0.10.2...v0.11.0
[0.10.2]: https://github.com/Olebfa/Skogbrukskart/compare/v0.10.1...v0.10.2
[0.10.1]: https://github.com/Olebfa/Skogbrukskart/compare/v0.10.0...v0.10.1
[0.10.0]: https://github.com/Olebfa/Skogbrukskart/compare/v0.9.0...v0.10.0
[0.9.0]: https://github.com/Olebfa/Skogbrukskart/compare/v0.8.0...v0.9.0
[0.8.0]: https://github.com/Olebfa/Skogbrukskart/compare/v0.7.0...v0.8.0
[0.7.0]: https://github.com/Olebfa/Skogbrukskart/compare/v0.6.1...v0.7.0
[0.4.2]: https://github.com/Olebfa/Skogbrukskart/compare/v0.4.1...v0.4.2
[0.4.1]: https://github.com/Olebfa/Skogbrukskart/compare/v0.4.0...v0.4.1
[0.4.0]: https://github.com/Olebfa/Skogbrukskart/compare/v0.3.4...v0.4.0
[0.3.4]: https://github.com/Olebfa/Skogbrukskart/compare/v0.3.3...v0.3.4
[0.3.3]: https://github.com/Olebfa/Skogbrukskart/compare/v0.3.2...v0.3.3
[0.3.2]: https://github.com/Olebfa/Skogbrukskart/compare/v0.3.1...v0.3.2
[0.3.1]: https://github.com/Olebfa/Skogbrukskart/compare/v0.3.0...v0.3.1
[0.3.0]: https://github.com/Olebfa/Skogbrukskart/compare/v0.2.0...v0.3.0
[0.2.0]: https://github.com/Olebfa/Skogbrukskart/compare/v0.1.0...v0.2.0
[0.1.0]: https://github.com/Olebfa/Skogbrukskart/releases/tag/v0.1.0
