// HTML-Element (A4-Dokument, 794 px breit) als PDF -- fuer Download und E-Mail-Anhang.
// Bibliotheken werden erst bei Bedarf geladen, damit die App beim Start nicht groesser wird.
// Die App skaliert per CSS-zoom (AuthGate); fuer die Aufnahme wird der Zoom kurz aufgehoben,
// sonst stimmen Masse und Schaerfe nicht.
async function elementZuCanvas(element) {
  const { default: html2canvas } = await import('html2canvas');
  const html = document.documentElement;
  const zoomVorher = html.style.zoom;
  // Die Vorschau ist verkleinert (transform: scale) -- aufgenommen wird eine unskalierte Kopie
  // ausserhalb des sichtbaren Bereichs, damit das PDF die volle Aufloesung hat.
  const huelle = document.createElement('div');
  huelle.style.cssText = 'position:fixed;left:-10000px;top:0;width:794px;background:#fff;';
  const kopie = element.cloneNode(true);
  kopie.style.transform = 'none';
  kopie.style.zoom = '1';
  kopie.style.boxShadow = 'none';
  huelle.appendChild(kopie);
  document.body.appendChild(huelle);
  html.style.zoom = '1';
  let canvas;
  try {
    canvas = await html2canvas(kopie, { scale: 2, backgroundColor: '#ffffff', useCORS: true, windowWidth: 794 });
  } finally {
    html.style.zoom = zoomVorher;
    huelle.remove();
  }
  return canvas;
}

// Mehrere aufgenommene Dokumente (Canvas) hintereinander in EIN PDF.
async function canvasListeZuPdf(canvases) {
  const { jsPDF } = await import('jspdf');
  const pdf = new jsPDF({ unit: 'mm', format: 'a4', orientation: 'portrait' });
  const breite = 210;
  const seitenHoehe = 297;
  let erste = true;
  for (const canvas of canvases) {
    const bildHoehe = (canvas.height * breite) / canvas.width;
    const bild = canvas.toDataURL('image/jpeg', 0.92);
    // Laenger als eine Seite: dasselbe Bild verschoben auf Folgeseiten.
    for (let y = 0; y < bildHoehe - 1; y += seitenHoehe) {
      if (!erste) pdf.addPage();
      erste = false;
      pdf.addImage(bild, 'JPEG', 0, -y, breite, bildHoehe);
    }
  }
  const blob = pdf.output('blob');
  const base64 = pdf.output('datauristring').split(',')[1];
  return { blob, base64 };
}

async function elementZuPdf(element) {
  return canvasListeZuPdf([await elementZuCanvas(element)]);
}

function herunterladen(blob, dateiname) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = dateiname;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}

export { elementZuPdf, elementZuCanvas, canvasListeZuPdf, herunterladen };
