// Esri sitt flyfoto har ikke like høy oppløsning overalt. Der det mangler data
// for et zoomnivå, sender tjenesten en grå flis med teksten «Map data not yet
// available». Her kjennes den flisen igjen, og i stedet hentes nærmeste flis med
// data på et lavere zoomnivå, som forstørres. Da blir bildet bare uskarpt.

const MAKS_HOPP = 6; // går ikke lenger ned enn 6 zoomnivåer
const MANGLER = 'mangler';
const lagret = new Map(); // url -> Promise<Blob | 'mangler'>

// SHA-1 av plassholderen. Sjekker også størrelsen først, så de fleste fliser slipper hashing.
const PLASSHOLDER = { storrelse: 2521, sha1: '1660d86a87f57ef0ff580822e0e62f0feb48deee' };

async function erPlassholder(blob) {
  if (blob.size !== PLASSHOLDER.storrelse || !crypto?.subtle) return false;
  const hash = await crypto.subtle.digest('SHA-1', await blob.arrayBuffer());
  return [...new Uint8Array(hash)].map((b) => b.toString(16).padStart(2, '0')).join('') === PLASSHOLDER.sha1;
}

function hentFlis(mal, z, x, y) {
  const url = mal.replace('{z}', z).replace('{x}', x).replace('{y}', y);
  if (!lagret.has(url)) {
    const p = fetch(url)
      .then(async (svar) => {
        if (!svar.ok) throw new Error(`HTTP ${svar.status}`);
        const blob = await svar.blob();
        return (await erPlassholder(blob)) ? MANGLER : blob;
      })
      .catch((e) => {
        lagret.delete(url); // prøv igjen neste gang
        throw e;
      });
    lagret.set(url, p);
    if (lagret.size > 400) lagret.delete(lagret.keys().next().value);
  }
  return lagret.get(url);
}

/** tileLoadFunction for en XYZ-kilde med flyfoto fra Esri */
export function lagFlisLaster(mal) {
  return async (flis, src) => {
    const bilde = flis.getImage();
    const [z, x, y] = flis.getTileCoord();
    try {
      for (let hopp = 0; hopp <= Math.min(MAKS_HOPP, z); hopp++) {
        const f = 2 ** hopp;
        const kilde = await hentFlis(mal, z - hopp, Math.floor(x / f), Math.floor(y / f));
        if (kilde === MANGLER) continue;
        if (hopp === 0) {
          const adresse = URL.createObjectURL(kilde);
          bilde.onload = bilde.onerror = () => URL.revokeObjectURL(adresse);
          bilde.src = adresse;
          return;
        }
        const grov = await createImageBitmap(kilde);
        // Klipp ut den delen av den grovere flisen som dekker denne, og forstørr den
        const side = grov.width / f;
        const lerret = document.createElement('canvas');
        lerret.width = lerret.height = grov.width;
        const ctx = lerret.getContext('2d');
        ctx.imageSmoothingQuality = 'high';
        ctx.drawImage(grov, (x % f) * side, (y % f) * side, side, side, 0, 0, lerret.width, lerret.height);
        bilde.src = lerret.toDataURL('image/jpeg', 0.9);
        return;
      }
      bilde.src = src;
    } catch {
      bilde.src = src; // lar OpenLayers håndtere feilen som vanlig
    }
  };
}
