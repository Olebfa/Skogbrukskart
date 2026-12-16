// Register over ting i kartet som kan trykkes på (tegninger, spor, grenser).
// Ligger i en egen fil uten andre avhengigheter, så alle moduler kan melde seg på
// uten sirkulære importer.
//
// def = {
//   kilde: VectorSource,
//   tittel: (feature) => 'Måling',              // overskrift i panelet
//   innhold: (feature, lukk) => [elementer],     // info og knapper
//   filter?: (feature) => boolean,               // hvilke objekter som kan trykkes på
// }
import LineString from 'ol/geom/LineString.js';

export const klikkbare = [];
export const leggTilKlikkbart = (def) => klikkbare.push(def);

/** Avstand fra koord til streken i geometrien (for flater: til kanten, ikke innsiden; for punkter: til punktet) */
function avstandTilStrek(geom, koord) {
  const type = geom.getType();
  if (type === 'Point') {
    const [x, y] = geom.getCoordinates();
    return Math.hypot(x - koord[0], y - koord[1]);
  }
  let linjer;
  if (type === 'Polygon') linjer = geom.getCoordinates();
  else if (type === 'MultiPolygon') linjer = geom.getCoordinates().flat();
  else if (type === 'LineString') linjer = [geom.getCoordinates()];
  else if (type === 'MultiLineString') linjer = geom.getCoordinates();
  else return Infinity;
  let min = Infinity;
  for (const l of linjer) {
    if (l.length < 2) continue;
    const p = new LineString(l).getClosestPoint(koord);
    min = Math.min(min, Math.hypot(p[0] - koord[0], p[1] - koord[1]));
  }
  return min;
}

/** Nærmeste klikkbare objekt innen `toleranse` (kartenheter), eller null */
export function finnKlikkbart(koord, toleranse) {
  let best = null;
  for (const def of klikkbare) {
    for (const f of def.kilde.getFeatures()) {
      if (def.filter && !def.filter(f)) continue;
      const g = f.getGeometry();
      if (!g) continue;
      const [x0, y0, x1, y1] = g.getExtent();
      if (koord[0] < x0 - toleranse || koord[0] > x1 + toleranse || koord[1] < y0 - toleranse || koord[1] > y1 + toleranse) continue;
      const d = avstandTilStrek(g, koord);
      // Punkter (veipunkter) får forrang foran linjer de ligger på
      const vekt = g.getType() === 'Point' ? d - toleranse : d;
      if (d <= toleranse && (!best || vekt < best.vekt)) best = { d, vekt, feature: f, def };
    }
  }
  return best;
}
