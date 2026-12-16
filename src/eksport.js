// Eksport: GPX, GeoJSON og ZIP (med bilder), og deling/nedlasting av filer.

// ---------- Filer ut av appen ----------
/** Deler filen (iPhone: «Lagre i Filer», AirDrop, e-post …) eller laster den ned */
export async function delFil(fil) {
  if (navigator.canShare?.({ files: [fil] })) {
    try {
      await navigator.share({ files: [fil], title: fil.name });
      return;
    } catch (e) {
      if (e.name === 'AbortError') return; // brukeren avbrøt
    }
  }
  const url = URL.createObjectURL(fil);
  const a = Object.assign(document.createElement('a'), { href: url, download: fil.name });
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10000);
}

export const filnavnDato = (d = new Date()) => d.toISOString().slice(0, 16).replace('T', '_').replace(':', '');

// ---------- GPX ----------
const xml = (t) => String(t ?? '').replace(/[<>&'"]/g, (c) => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', "'": '&apos;', '"': '&quot;' })[c]);
const tid = (ms) => (ms ? `<time>${new Date(ms).toISOString()}</time>` : '');
const ele = (z) => (z != null && Number.isFinite(z) ? `<ele>${z.toFixed(1)}</ele>` : '');

/**
 * spor: [{ navn, segmenter: [[{ lon, lat, z, t }]] }] (eller punkter: [...])
 * punkter: [{ navn, beskrivelse, type, lon, lat, z, t }]
 */
export function lagGpx({ spor = [], punkter = [] }) {
  const wpt = punkter
    .map(
      (p) =>
        `  <wpt lat="${p.lat}" lon="${p.lon}">${ele(p.z)}${tid(p.t)}<name>${xml(p.navn)}</name>` +
        `${p.beskrivelse ? `<desc>${xml(p.beskrivelse)}</desc>` : ''}${p.type ? `<type>${xml(p.type)}</type>` : ''}</wpt>`,
    )
    .join('\n');
  const trk = spor
    .map(
      (s) =>
        `  <trk><name>${xml(s.navn)}</name>\n` +
        (s.segmenter || [s.punkter])
          .map((seg) => `   <trkseg>\n` + seg.map((p) => `    <trkpt lat="${p.lat}" lon="${p.lon}">${ele(p.z)}${tid(p.t)}</trkpt>`).join('\n') + `\n   </trkseg>`)
          .join('\n') +
        `\n  </trk>`,
    )
    .join('\n');
  return (
    `<?xml version="1.0" encoding="UTF-8"?>\n` +
    `<gpx version="1.1" creator="Skogbrukskart" xmlns="http://www.topografix.com/GPX/1/1">\n` +
    [wpt, trk].filter(Boolean).join('\n') +
    `\n</gpx>\n`
  );
}

// ---------- ZIP (uten komprimering; bilder er allerede komprimert) ----------
const CRC = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c >>> 0;
  }
  return t;
})();
function crc32(bytes) {
  let c = 0xffffffff;
  for (let i = 0; i < bytes.length; i++) c = CRC[(c ^ bytes[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function dosTid(d) {
  return {
    tid: (d.getHours() << 11) | (d.getMinutes() << 5) | (d.getSeconds() >> 1),
    dato: ((d.getFullYear() - 1980) << 9) | ((d.getMonth() + 1) << 5) | d.getDate(),
  };
}

/** filer: [{ navn, data: Blob | string | Uint8Array }] → Blob (application/zip) */
export async function lagZip(filer) {
  const enc = new TextEncoder();
  const deler = [];
  const sentral = [];
  let pos = 0;
  const { tid: t, dato } = dosTid(new Date());
  for (const f of filer) {
    const navn = enc.encode(f.navn);
    const data =
      f.data instanceof Uint8Array ? f.data : typeof f.data === 'string' ? enc.encode(f.data) : new Uint8Array(await f.data.arrayBuffer());
    const crc = crc32(data);
    const lok = new DataView(new ArrayBuffer(30));
    lok.setUint32(0, 0x04034b50, true);
    lok.setUint16(4, 20, true);
    lok.setUint16(6, 0x0800, true); // UTF-8-navn
    lok.setUint16(8, 0, true); // ingen komprimering
    lok.setUint16(10, t, true);
    lok.setUint16(12, dato, true);
    lok.setUint32(14, crc, true);
    lok.setUint32(18, data.length, true);
    lok.setUint32(22, data.length, true);
    lok.setUint16(26, navn.length, true);
    deler.push(lok, navn, data);

    const s = new DataView(new ArrayBuffer(46));
    s.setUint32(0, 0x02014b50, true);
    s.setUint16(4, 20, true);
    s.setUint16(6, 20, true);
    s.setUint16(8, 0x0800, true);
    s.setUint16(10, 0, true);
    s.setUint16(12, t, true);
    s.setUint16(14, dato, true);
    s.setUint32(16, crc, true);
    s.setUint32(20, data.length, true);
    s.setUint32(24, data.length, true);
    s.setUint16(28, navn.length, true);
    s.setUint32(42, pos, true);
    sentral.push(s, navn);
    pos += 30 + navn.length + data.length;
  }
  const sentralStr = sentral.reduce((n, d) => n + d.byteLength, 0);
  const slutt = new DataView(new ArrayBuffer(22));
  slutt.setUint32(0, 0x06054b50, true);
  slutt.setUint16(8, filer.length, true);
  slutt.setUint16(10, filer.length, true);
  slutt.setUint32(12, sentralStr, true);
  slutt.setUint32(16, pos, true);
  return new Blob([...deler, ...sentral, slutt], { type: 'application/zip' });
}

/** Pakker ut deflate-komprimerte data (ZIP-metode 8) */
async function pakkUt(data) {
  if (typeof DecompressionStream === 'undefined') throw new Error('Nettleseren kan ikke pakke ut komprimerte ZIP-filer');
  const strom = new Blob([data]).stream().pipeThrough(new DecompressionStream('deflate-raw'));
  return new Uint8Array(await new Response(strom).arrayBuffer());
}

/** Leser en ZIP-fil (ukomprimert eller deflate) → Map(navn → Uint8Array) */
export async function lesZip(blob) {
  const buf = new Uint8Array(await blob.arrayBuffer());
  const dv = new DataView(buf.buffer);
  let e = buf.length - 22;
  while (e >= 0 && dv.getUint32(e, true) !== 0x06054b50) e--;
  if (e < 0) throw new Error('Ikke en ZIP-fil');
  const antall = dv.getUint16(e + 10, true);
  let p = dv.getUint32(e + 16, true);
  const ut = new Map();
  const dec = new TextDecoder();
  for (let i = 0; i < antall; i++) {
    const metode = dv.getUint16(p + 10, true);
    const str = dv.getUint32(p + 20, true); // komprimert størrelse
    const nl = dv.getUint16(p + 28, true);
    const el = dv.getUint16(p + 30, true);
    const kl = dv.getUint16(p + 32, true);
    const lok = dv.getUint32(p + 42, true);
    const navn = dec.decode(buf.subarray(p + 46, p + 46 + nl));
    if (metode !== 0 && metode !== 8) throw new Error(`«${navn}» er komprimert på en måte appen ikke kan lese`);
    const start = lok + 30 + dv.getUint16(lok + 26, true) + dv.getUint16(lok + 28, true);
    const data = buf.subarray(start, start + str);
    if (!navn.endsWith('/')) ut.set(navn, metode === 8 ? await pakkUt(data) : data);
    p += 46 + nl + el + kl;
  }
  return ut;
}
