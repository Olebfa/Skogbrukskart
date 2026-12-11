// Lagring på enheten (IndexedDB) for spor, observasjoner og bilder.
// localStorage er for lite og tåler ikke bilder, så alt feltarbeid ligger her.

const NAVN = 'skogbrukskart';
const VERSJON = 1;
export const SPOR = 'spor';
export const OBS = 'observasjoner';
export const BILDER = 'bilder';

let dbLofte = null;
function db() {
  dbLofte ||= new Promise((ok, feil) => {
    const req = indexedDB.open(NAVN, VERSJON);
    req.onupgradeneeded = () => {
      const d = req.result;
      for (const s of [SPOR, OBS, BILDER]) if (!d.objectStoreNames.contains(s)) d.createObjectStore(s, { keyPath: 'id' });
    };
    req.onsuccess = () => ok(req.result);
    req.onerror = () => feil(req.error);
  });
  return dbLofte;
}

async function kjor(lager, modus, fn) {
  const d = await db();
  return new Promise((ok, feil) => {
    const tx = d.transaction(lager, modus);
    const svar = fn(tx.objectStore(lager));
    tx.oncomplete = () => ok(svar?.result);
    tx.onerror = () => feil(tx.error);
    tx.onabort = () => feil(tx.error);
  });
}

// Varsler om endringer, så synkroniseringen kan lagre i skyen etterpå.
// Synkroniseringen selv skriver med { stille: true } for å ikke sette i gang seg selv.
export const endringer = new EventTarget();
export const varsleEndring = (hva) => endringer.dispatchEvent(new CustomEvent('endret', { detail: hva }));

export const alle = (lager) => kjor(lager, 'readonly', (s) => s.getAll());
export const nokler = (lager) => kjor(lager, 'readonly', (s) => s.getAllKeys());
export const hent = (lager, id) => kjor(lager, 'readonly', (s) => s.get(id));
export const lagre = async (lager, obj, { stille = false } = {}) => {
  await kjor(lager, 'readwrite', (s) => s.put(obj));
  if (!stille) varsleEndring(lager);
};
export const slett = async (lager, id, { stille = false } = {}) => {
  await kjor(lager, 'readwrite', (s) => s.delete(id));
  if (!stille) varsleEndring(lager);
};

export const nyId = () => crypto.randomUUID?.() || `${Date.now()}-${Math.random().toString(36).slice(2)}`;

/** Ber nettleseren om å ikke slette dataene ved lite lagringsplass */
export async function sikreLagring() {
  try {
    if (navigator.storage?.persisted && !(await navigator.storage.persisted())) await navigator.storage.persist();
  } catch {
    /* ikke støttet */
  }
}

/** Brukt og tilgjengelig plass, i byte (eller null) */
export async function plass() {
  try {
    const { usage, quota } = await navigator.storage.estimate();
    return { brukt: usage, totalt: quota };
  } catch {
    return null;
  }
}
