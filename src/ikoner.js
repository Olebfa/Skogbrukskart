// Små SVG-ikoner (24×24, fyll = currentColor). Faste tekster, ikke brukerdata.
const STIER = {
  oye: 'M12 5C6.5 5 2.7 9.3 1.5 12c1.2 2.7 5 7 10.5 7s9.3-4.3 10.5-7C21.3 9.3 17.5 5 12 5Zm0 11.5a4.5 4.5 0 1 1 0-9 4.5 4.5 0 0 1 0 9Zm0-2.5a2 2 0 1 0 0-4 2 2 0 0 0 0 4Z',
  oyeAv: 'M2.3 3.7 3.7 2.3l18 18-1.4 1.4-3.3-3.3A11 11 0 0 1 12 19C6.5 19 2.7 14.7 1.5 12c.6-1.4 1.9-3.3 3.8-4.8L2.3 3.7Zm5.5 5.5A4.5 4.5 0 0 0 14.8 15l-1.6-1.6A2 2 0 0 1 10.6 11L7.8 9.2ZM12 5c5.5 0 9.3 4.3 10.5 7-.5 1.2-1.5 2.7-2.9 4l-3.3-3.3A4.5 4.5 0 0 0 11.3 7.5L9.2 5.4C10.1 5.1 11 5 12 5Z',
  opp: 'M12 6.5 5.5 13l1.4 1.4L12 9.3l5.1 5.1 1.4-1.4L12 6.5Z',
  ned: 'M12 17.5 18.5 11l-1.4-1.4L12 14.7 6.9 9.6 5.5 11l6.5 6.5Z',
  kryss: 'M6.4 5 5 6.4 10.6 12 5 17.6 6.4 19l5.6-5.6 5.6 5.6 1.4-1.4-5.6-5.6L19 6.4 17.6 5 12 10.6 6.4 5Z',
  sok: 'M10 3a7 7 0 0 1 5.6 11.2l5.1 5.1-1.4 1.4-5.1-5.1A7 7 0 1 1 10 3Zm0 2a5 5 0 1 0 0 10 5 5 0 0 0 0-10Z',
  kopier: 'M8 3h11a2 2 0 0 1 2 2v11h-2V5H8V3ZM5 7h10a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V9a2 2 0 0 1 2-2Zm0 2v10h10V9H5Z',
  nal: 'M12 2a7 7 0 0 1 7 7c0 5.2-7 13-7 13S5 14.2 5 9a7 7 0 0 1 7-7Zm0 4.5a2.5 2.5 0 1 0 0 5 2.5 2.5 0 0 0 0-5Z',
};

export function ikon(navn, klasse = 'ikon') {
  const span = document.createElement('span');
  span.className = klasse;
  span.setAttribute('aria-hidden', 'true');
  span.innerHTML = `<svg viewBox="0 0 24 24"><path d="${STIER[navn]}"/></svg>`;
  return span;
}
