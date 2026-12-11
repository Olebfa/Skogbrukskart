import 'ol/ol.css';
import './style.css';

import './felles.js';
import { lastWmsBakgrunner } from './kart.js';
import './panel.js';
import { lastAktiveLag } from './kartlag.js';
import { startLagmeny } from './lagmeny.js';
import './posisjon.js';
import './info.js';
import './eiendom.js';
import './tegning.js';
import './flyfoto.js';
import './spor.js';
import './observasjoner.js';
import './grense.js';
import './synk.js';

lastWmsBakgrunner();
lastAktiveLag();
startLagmeny();

if ('serviceWorker' in navigator && import.meta.env.PROD) {
  navigator.serviceWorker.register('./sw.js');
}
