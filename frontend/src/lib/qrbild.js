// QR-Code als Bild (PNG-Data-URL) fuer die QR-Rechnung, ohne Ruhezone (der Zahlteil hat Rand).
import { qrMatrix } from './qrcode.js';

const zwischenspeicher = new Map();
function qrBildUrlSync(text, modulPx = 6) {
  const schluessel = `${modulPx}|${text}`;
  if (zwischenspeicher.has(schluessel)) return zwischenspeicher.get(schluessel);
  const m = qrMatrix(text);
  const g = m.length;
  const canvas = document.createElement('canvas');
  canvas.width = g * modulPx;
  canvas.height = g * modulPx;
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#fff';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.fillStyle = '#000';
  for (let y = 0; y < g; y++) for (let x = 0; x < g; x++) if (m[y][x]) ctx.fillRect(x * modulPx, y * modulPx, modulPx, modulPx);
  const url = canvas.toDataURL('image/png');
  zwischenspeicher.set(schluessel, url);
  return url;
}

async function qrBildUrl(text, modulPx) { return qrBildUrlSync(text, modulPx); }

export { qrBildUrl, qrBildUrlSync };
