// Kompass: hvilken vei toppen av telefonen (eller kameraet, når telefonen
// holdes oppreist) peker, i grader fra nord. iPhone krever tillatelse, som må
// bes om direkte i et trykk fra brukeren.
//
// Merk: telefonens kompass viser magnetisk nord. I Norge er misvisningen
// noen få grader (mer i nord). Det er mindre enn vanlig usikkerhet i et
// mobilkompass, så det korrigeres ikke.

const lyttere = new Set();
let aktiv = false;
let hendelse = null;
let glattet = null; // [øst, nord] enhetsvektor, glattet
export let kurs = null; // grader 0–360, eller null
export let noyaktighet = null; // grader (bare iPhone), eller null
let ventende = false;

const rad = Math.PI / 180;

/** Retningen til toppen av skjermen ut fra alpha/beta/gamma (W3C, jordkoordinater) */
function kursFraVinkler(a, b, g) {
  const [cA, sA, cB, sB, cG, sG] = [Math.cos(a * rad), Math.sin(a * rad), Math.cos(b * rad), Math.sin(b * rad), Math.cos(g * rad), Math.sin(g * rad)];
  // Toppkanten (y-aksen) og kameraretningen (−z) projisert ned i horisontalplanet.
  // Liggende telefon: toppkanten. Oppreist: kameraet. Imellom: begge peker likt.
  const ost = -sA * cB + (-cA * sG - sA * sB * cG);
  const nord = cA * cB + (-sA * sG + cA * sB * cG);
  if (Math.hypot(ost, nord) < 1e-3) return null;
  return (Math.atan2(ost, nord) / rad + 360) % 360;
}

function skjermvinkel() {
  return screen.orientation?.angle ?? (typeof window.orientation === 'number' ? window.orientation : 0);
}

function vedOrientering(e) {
  let k = null;
  if (typeof e.webkitCompassHeading === 'number' && e.webkitCompassHeading >= 0) {
    k = e.webkitCompassHeading; // iPhone: allerede retningen til toppen av telefonen
    noyaktighet = typeof e.webkitCompassAccuracy === 'number' ? e.webkitCompassAccuracy : null;
  } else if ((e.absolute || e.type === 'deviceorientationabsolute') && e.alpha != null) {
    k = kursFraVinkler(e.alpha, e.beta ?? 0, e.gamma ?? 0);
    noyaktighet = null;
  }
  if (k == null) return;
  k = (k + skjermvinkel() + 360) % 360;
  // Glatt ut skjelving (på enhetssirkelen, så 359° → 1° ikke går baklengs)
  const v = [Math.sin(k * rad), Math.cos(k * rad)];
  glattet = glattet ? [glattet[0] * 0.7 + v[0] * 0.3, glattet[1] * 0.7 + v[1] * 0.3] : v;
  kurs = (Math.atan2(glattet[0], glattet[1]) / rad + 360) % 360;
  if (!ventende) {
    ventende = true;
    requestAnimationFrame(() => {
      ventende = false;
      lyttere.forEach((fn) => fn(kurs));
    });
  }
}

export const vedKurs = (fn) => lyttere.add(fn);

/**
 * Starter kompasset. Må kalles direkte fra et trykk (iPhone spør om lov).
 * Gir true hvis kompasset er startet, false hvis det ikke er tilgjengelig eller tillatt.
 */
export async function startKompass() {
  if (aktiv) return true;
  if (typeof DeviceOrientationEvent === 'undefined') return false;
  // Lytt med en gang: på iPhone kommer det ingen data før tillatelsen er gitt,
  // og i Chrome kan spørsmålet bli stående ubesvart selv om data kommer.
  hendelse = 'ondeviceorientationabsolute' in window ? 'deviceorientationabsolute' : 'deviceorientation';
  window.addEventListener(hendelse, vedOrientering);
  aktiv = true;
  if (typeof DeviceOrientationEvent.requestPermission === 'function') {
    let svar;
    try {
      svar = await DeviceOrientationEvent.requestPermission(); // iPhone: «granted» eller «denied»
    } catch {
      svar = 'denied'; // iPhone: ikke kalt fra et trykk
    }
    if (svar === 'denied') {
      stoppKompass();
      return false;
    }
  }
  return true;
}

export function stoppKompass() {
  if (hendelse) window.removeEventListener(hendelse, vedOrientering);
  aktiv = false;
  hendelse = null;
  kurs = null;
  glattet = null;
  noyaktighet = null;
  lyttere.forEach((fn) => fn(null));
}
