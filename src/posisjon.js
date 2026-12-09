// Min posisjon (GPS). Andre moduler kan lytte på posisjonen.
import VectorLayer from 'ol/layer/Vector.js';
import VectorSource from 'ol/source/Vector.js';
import Feature from 'ol/Feature.js';
import Point from 'ol/geom/Point.js';
import { circular } from 'ol/geom/Polygon.js';
import { Style, Fill, Stroke, Circle as CircleStyle } from 'ol/style.js';
import { fromLonLat } from 'ol/proj.js';

import { $, melding } from './felles.js';
import { map, view } from './kart.js';

const kilde = new VectorSource();
map.addLayer(new VectorLayer({ source: kilde, zIndex: 200 }));

const sirkelStil = new Style({
  fill: new Fill({ color: 'rgba(0,122,255,0.12)' }),
  stroke: new Stroke({ color: 'rgba(0,122,255,0.4)', width: 1 }),
});
const punktStil = new Style({
  image: new CircleStyle({ radius: 8, fill: new Fill({ color: '#007aff' }), stroke: new Stroke({ color: '#fff', width: 3 }) }),
});

let folger = false;
let vaktId = null;
let forste = true;
/** Siste kjente posisjon: { koord (EPSG:3857), lonlat, noyaktighet, tid } */
export let sistePosisjon = null;
const lyttere = [];
/** Kalles med sistePosisjon hver gang posisjonen oppdateres */
export const vedPosisjon = (fn) => lyttere.push(fn);

const knapp = $('#knapp-posisjon');

function oppdater(pos) {
  const { longitude, latitude, accuracy } = pos.coords;
  const punkt = fromLonLat([longitude, latitude]);
  sistePosisjon = { koord: punkt, lonlat: [longitude, latitude], noyaktighet: accuracy, tid: pos.timestamp, hoyde: pos.coords.altitude };
  lyttere.forEach((fn) => fn(sistePosisjon));
  const sirkel = new Feature(circular([longitude, latitude], accuracy, 48).transform('EPSG:4326', 'EPSG:3857'));
  sirkel.setStyle(sirkelStil);
  const prikk = new Feature(new Point(punkt));
  prikk.setStyle(punktStil);
  kilde.clear();
  kilde.addFeatures([sirkel, prikk]);
  if (forste) {
    view.animate({ center: punkt, zoom: Math.max(view.getZoom(), 15), duration: 500 });
    forste = false;
  } else if (folger) {
    view.animate({ center: punkt, duration: 300 });
  }
}

export function startPosisjon({ sentrer = true } = {}) {
  if (!('geolocation' in navigator)) {
    melding('Posisjon er ikke tilgjengelig på denne enheten.');
    return false;
  }
  if (vaktId != null) return true;
  forste = sentrer;
  folger = sentrer;
  vaktId = navigator.geolocation.watchPosition(
    oppdater,
    (e) => {
      // Bare manglende tillatelse stopper sporingen. Midlertidig tap av GPS-signal
      // (kode 2/3) er vanlig i skogen; da fortsetter vi og venter på neste posisjon.
      if (e.code === 1) {
        melding('Appen har ikke lov til å bruke posisjon. Sjekk Innstillinger → Personvern → Stedstjenester.');
        stoppPosisjon();
      } else if (!sistePosisjon) melding('Finner ikke posisjonen ennå …');
    },
    { enableHighAccuracy: true, maximumAge: 5000 },
  );
  knapp.classList.add('aktiv');
  return true;
}

export function stoppPosisjon() {
  if (vaktId != null) navigator.geolocation.clearWatch(vaktId);
  vaktId = null;
  folger = false;
  sistePosisjon = null;
  kilde.clear();
  knapp.classList.remove('aktiv');
}

knapp.addEventListener('click', () => (vaktId == null ? startPosisjon() : stoppPosisjon()));
map.on('pointerdrag', () => {
  folger = false;
});
