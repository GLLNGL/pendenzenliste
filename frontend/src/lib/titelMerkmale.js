// KOPIE von backend/src/erfassung/merkmale.js (fuer das Testfeld in den Zuordnungsregeln).
// Beide Dateien gleich halten -- tests/titelMerkmale.test.js prueft das.

// Merkmale aus Programm und Fenstertitel ableiten -- Dateiname, E-Mail-Betreff, Abacus-Mandant
// und -Modul, Remote-Fenster. Nur aus dem, was ohnehin im Titel steht; es werden keine
// Dokument- oder Mailinhalte gelesen.

const OFFICE = {
  excel: /\s[-–]\s(Microsoft\s)?Excel(\s.*)?$/i,
  winword: /\s[-–]\s(Microsoft\s)?Word(\s.*)?$/i,
  powerpnt: /\s[-–]\s(Microsoft\s)?PowerPoint(\s.*)?$/i,
};
const PDF_PROGRAMME = /^(acrord32|acrobat|foxitpdfreader|foxitphantompdf|pdfxedit|sumatrapdf|pdf24)/i;
const BROWSER = /^(msedge|chrome|firefox|brave|opera)$/i;
const DATEI_ENDUNG = /([^\\/:*?"<>|]+\.(xlsx|xlsm|xls|csv|docx|doc|pptx|pdf|txt|xml|zip|msg))\b/i;

function ohneRemote(titel) {
  return String(titel ?? '').replace(/\s*\((Remote|Remotedesktop)\)\s*$/i, '');
}

// Office-Titel: "Nordwind GmbH – Jahresabschluss 2026.xlsx - Excel" bzw. ohne Endung, wenn
// Windows die Endungen ausblendet. Bei "Gesperrt"/"Schreibgeschützt" etc. nur den Namen.
function dateiAusTitel(programm, titel) {
  const p = String(programm ?? '').toLowerCase();
  const t = ohneRemote(titel);
  const office = OFFICE[p];
  if (office && office.test(t)) {
    return t.replace(office, '').replace(/\s+\[[^\]]*\]\s*$/, '').replace(/\s+-\s+(Gespeichert|Wird gespeichert…?|Schreibgeschützt).*$/i, '').trim() || null;
  }
  if (PDF_PROGRAMME.test(p)) {
    const treffer = DATEI_ENDUNG.exec(t);
    if (treffer) return treffer[1].trim();
    return t.replace(/\s[-–]\s(Adobe|Foxit|PDF-XChange|Sumatra|PDF24).*$/i, '').trim() || null;
  }
  const treffer = DATEI_ENDUNG.exec(t);
  return treffer ? treffer[1].trim() : null;
}

// Outlook: geoeffnete Mail "Betreff - Nachricht (HTML)" / "Betreff  -  Nachricht"; das
// Hauptfenster ("Posteingang - name@firma.ch - Outlook") hat keinen Betreff.
function mailBetreffAusTitel(programm, titel) {
  if (!/^(outlook|olk)$/i.test(String(programm ?? ''))) return null;
  const t = ohneRemote(titel);
  const m = /^(.*?)\s+[-–]\s+(Nachricht|Message)\b/i.exec(t);
  if (m && m[1].trim()) return m[1].replace(/^(AW|RE|WG|FW|Fwd)\s*:\s*/gi, '').trim();
  return null;
}

// Website-Titel: "Seitentitel - Persönlich – Microsoft Edge" -> "Seitentitel".
function seitentitelAusTitel(programm, titel) {
  if (!BROWSER.test(String(programm ?? ''))) return null;
  return ohneRemote(titel)
    .replace(/\s[-–]\s(Microsoft​?\s?Edge|Google Chrome|Mozilla Firefox|Brave|Opera)$/i, '')
    .replace(/\s+(und \d+ weitere Seiten?|and \d+ more pages?)\b.*$/i, '')
    .replace(/\s[-–]\s(Persönlich|Arbeit|Geschäftlich|Profil \d+)$/i, '')
    .trim() || null;
}

const ABACUS_PROGRAMM = /^(abaclient|abacus|abaview|abastart|abaprog|abaweb)/i;

const ABACUS_MODULE = [
  { id: 'fibu', name: 'Finanzbuchhaltung', muster: /\b(finanzbuchhaltung|fibu|buchungen|hauptbuch)\b/i },
  { id: 'debi', name: 'Debitoren', muster: /\b(debitoren|debi|offene posten debitoren)\b/i },
  { id: 'kredi', name: 'Kreditoren', muster: /\b(kreditoren|kredi)\b/i },
  { id: 'lohn', name: 'Lohn', muster: /\b(lohn|personal|sal(ä|ae)r)/i },
  { id: 'ebanking', name: 'E-Banking', muster: /\b(e-banking|electronic banking|ebanking|zahlungsauftr)/i },
  { id: 'mwst', name: 'MWST', muster: /\b(mwst|mehrwertsteuer)\b/i },
  { id: 'abschluss', name: 'Jahresabschluss', muster: /\b(abschluss|jahresabschluss|bilanz)\b/i },
  { id: 'anlagen', name: 'Anlagenbuchhaltung', muster: /\b(anlagen|anlagenbuchhaltung)\b/i },
  { id: 'reporting', name: 'Reporting', muster: /\b(abareport|report|auswertung)/i },
];

// Abacus erkennen. Das genaue Titelformat haengt von Version und Einstellungen ab; darum
// mehrere Muster, Kontrolle in der Diagnose-Ansicht. Ergebnis null, wenn nicht Abacus.
function abacusAusTitel(programm, titel) {
  const t = ohneRemote(titel);
  const istAbacus = ABACUS_PROGRAMM.test(String(programm ?? '')) || /\babacus\b/i.test(t) || /\babaclient\b/i.test(t);
  if (!istAbacus) return null;
  let mandantNr = null;
  const muster = [
    /\bMandant(?:en)?(?:-?Nr\.?)?\s*[:#]?\s*(\d{1,7})\b/i,
    /\bMand\.?\s*[:#]?\s*(\d{1,7})\b/i,
    /\[\s*(\d{1,7})\s*\]/,
    /\(\s*(\d{1,7})\s*\)/,
    /^\s*(\d{1,7})\s*[-–:|]\s*\D/,
    /\s[-–|]\s*(\d{1,7})\s*[-–:|]\s*\D/,
  ];
  for (const m of muster) {
    const treffer = m.exec(t);
    if (treffer) { mandantNr = treffer[1]; break; }
  }
  const modul = ABACUS_MODULE.find((m) => m.muster.test(t));
  return { mandantNr, modul: modul?.id ?? null, modulName: modul?.name ?? null };
}

function istRemote(programm, titel) {
  return /^(mstsc|msrdc|wfica32|cdviewer)$/i.test(String(programm ?? '')) || /\((Remote|Remotedesktop)\)\s*$/i.test(String(titel ?? ''));
}

/** Alle Merkmale einer Abfrage. */
function merkmale(programm, titel) {
  const abacus = abacusAusTitel(programm, titel);
  return {
    datei: dateiAusTitel(programm, titel),
    mailBetreff: mailBetreffAusTitel(programm, titel),
    seite: seitentitelAusTitel(programm, titel),
    abacusNr: abacus?.mandantNr ?? null,
    abacusModul: abacus?.modul ?? null,
    abacus: !!abacus,
    remote: istRemote(programm, titel),
  };
}

export { merkmale, merkmale as merkmaleAusTitel, dateiAusTitel, mailBetreffAusTitel, seitentitelAusTitel, abacusAusTitel, istRemote, ABACUS_MODULE };
