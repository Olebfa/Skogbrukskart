// Lesing av GPX-filer fra andre apper (Topo GPS, Garmin, Strava, Norgeskart …).
// Spor (trk) og ruter (rte) blir linjer, veipunkter (wpt) blir punkter med navn,
// beskrivelse og eventuelt bilde (lenke til en bildefil som følger med).

const ARSKILL = 6; // desimaler for lengde-/breddegrad (ca. 0,1 m)

/** Barn med gitt lokalt navn (uavhengig av navnerom) */
const barn = (node, navn) => [...node.children].filter((c) => c.localName === navn);
const tekst = (node, navn) => barn(node, navn)[0]?.textContent.replace(/\s+/g, ' ').trim() || '';

function tall(v) {
  const n = parseFloat(v);
  return Number.isFinite(n) ? n : null;
}
const rund = (v, d) => Math.round(v * 10 ** d) / 10 ** d;

function punkt(node) {
  const lat = tall(node.getAttribute('lat'));
  const lon = tall(node.getAttribute('lon'));
  if (lat == null || lon == null || Math.abs(lat) > 90 || Math.abs(lon) > 180) return null;
  const z = tall(tekst(node, 'ele'));
  const t = Date.parse(tekst(node, 'time'));
  return { lon: rund(lon, ARSKILL), lat: rund(lat, ARSKILL), z: z == null ? null : rund(z, 1), t: Number.isFinite(t) ? t : null };
}

/** Punktene i en trkseg/rte, uten like punkter etter hverandre */
function linje(noder, seg) {
  const ut = [];
  for (const n of noder) {
    const p = punkt(n);
    if (!p) continue;
    const f = ut.at(-1);
    if (f && f.lon === p.lon && f.lat === p.lat) continue;
    ut.push({ ...p, seg });
  }
  return ut;
}

/** Filnavnet i en bildelenke, f.eks. «/Grensegang_images/img_0001.jpg» → «img_0001.jpg» */
export function bildefilnavn(href) {
  if (!href) return null;
  let navn = href.split(/[?#]/)[0].split(/[\\/]/).pop();
  try {
    navn = decodeURIComponent(navn);
  } catch {
    /* behold som det er */
  }
  return /\.(jpe?g|png|heic|heif|webp|gif)$/i.test(navn) ? navn.toLowerCase() : null;
}

/** Aktiv tid i ms: summen av tiden innenfor hver del */
export function tidFraPunkter(punkter) {
  const per = new Map();
  for (const p of punkter) {
    if (p.t == null) continue;
    const d = per.get(p.seg) || { fra: p.t, til: p.t };
    d.fra = Math.min(d.fra, p.t);
    d.til = Math.max(d.til, p.t);
    per.set(p.seg, d);
  }
  let sum = 0;
  for (const d of per.values()) sum += d.til - d.fra;
  return sum;
}

/**
 * Leser GPX-tekst. Gir { navn, app, spor: [{ navn, beskrivelse, punkter, veipunkter }] }.
 * Hvert trk og rte blir ett spor. Veipunktene legges på det første sporet, eller
 * på et eget spor uten linje hvis filen bare har veipunkter.
 */
export function lesGpx(xml, filnavn = 'GPX') {
  const doc = new DOMParser().parseFromString(xml, 'application/xml');
  const rot = doc.documentElement;
  if (!rot || rot.localName !== 'gpx' || doc.getElementsByTagName('parsererror').length) throw new Error('Filen er ikke en gyldig GPX-fil');

  const meta = barn(rot, 'metadata')[0];
  const filtittel = (meta && tekst(meta, 'name')) || filnavn.replace(/\.gpx$/i, '');
  const spor = [];

  for (const trk of barn(rot, 'trk')) {
    const punkter = barn(trk, 'trkseg').flatMap((seg, i) => linje(barn(seg, 'trkpt'), i));
    if (punkter.length) spor.push({ navn: tekst(trk, 'name') || filtittel, beskrivelse: tekst(trk, 'desc'), punkter, veipunkter: [] });
  }
  for (const rte of barn(rot, 'rte')) {
    const punkter = linje(barn(rte, 'rtept'), 0);
    if (punkter.length) spor.push({ navn: tekst(rte, 'name') || filtittel, beskrivelse: tekst(rte, 'desc'), punkter, veipunkter: [] });
  }

  const veipunkter = barn(rot, 'wpt')
    .map((w) => {
      const p = punkt(w);
      if (!p) return null;
      const lenke = barn(w, 'link').map((l) => l.getAttribute('href')).find(bildefilnavn);
      return {
        ...p,
        navn: tekst(w, 'name'),
        beskrivelse: tekst(w, 'desc') || tekst(w, 'cmt'),
        ...(lenke && { bildefil: bildefilnavn(lenke) }),
      };
    })
    .filter(Boolean);

  if (veipunkter.length) {
    if (spor.length) spor[0].veipunkter = veipunkter;
    else spor.push({ navn: filtittel, beskrivelse: '', punkter: [], veipunkter });
  }
  if (!spor.length) throw new Error('Fant ingen spor, ruter eller veipunkter i filen');
  return { navn: filtittel, app: (rot.getAttribute('creator') || '').split(/\s+https?:/)[0], spor };
}
