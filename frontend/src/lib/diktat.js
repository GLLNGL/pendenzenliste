// Diktierten Text an bestehenden Text anhaengen (mit Leerzeichen, erster Buchstabe gross).
function textAnhaengen(bisher, neu) {
  const satz = neu.charAt(0).toUpperCase() + neu.slice(1);
  if (!bisher || !bisher.trim()) return satz;
  return `${bisher.replace(/\s+$/, '')} ${satz}`;
}

// Fachbegriffe, die die Browser-Erkennung regelmaessig falsch schreibt (Kleinschreibung, ganze Woerter).
const FACHBEGRIFFE = [
  [/\bmehrwertsteuer(abrechnung(en)?)?\b/gi, (m) => m.toLowerCase().includes('abrechnung') ? 'MWST-Abrechnung' : 'MWST'],
  [/\bm\.? ?w\.? ?s\.? ?t\.?(?=\W|$)/gi, 'MWST'],
  [/\b(abakus|abacus|abakos)\b/gi, 'Abacus'],
  [/\b(jahres ?abschluss)\b/gi, 'Jahresabschluss'],
  [/\bq ?r ?[- ]?(rechnung|iban|referenz|code)\b/gi, (m, w) => `QR-${w.charAt(0).toUpperCase()}${w.slice(1).toLowerCase()}`],
  [/\b(ahv|iv|bvg|suva|uvg|ktg|eo)\b/gi, (m) => m.toUpperCase()],
  [/\bgmbh\b/gi, 'GmbH'],
  [/\b(ag)\b(?=\W|$)/g, 'AG'],
  [/\boutlook\b/gi, 'Outlook'],
  [/\bonedrive\b/gi, 'OneDrive'],
  [/\bsteueramt\b/gi, 'Steueramt'],
];
// Gesprochene Satzzeichen («Komma», «Punkt», «neuer Absatz») und Fachbegriffe in einen diktierten Text uebernehmen.
function diktatKorrigieren(text) {
  let t = String(text ?? '');
  t = t.replace(/\s+(neuer absatz|neue zeile)\b/gi, '\n').replace(/\s+(doppelpunkt)\b/gi, ':')
    .replace(/\s+(fragezeichen)\b/gi, '?').replace(/\s+(ausrufezeichen)\b/gi, '!')
    .replace(/\s+(komma)\b/gi, ',').replace(/\s+(strichpunkt|semikolon)\b/gi, ';')
    .replace(/\s+punkt(?=\s|$)/gi, '.');
  for (const [re, ersatz] of FACHBEGRIFFE) t = t.replace(re, ersatz);
  return t.replace(/ +([,.;:?!])/g, '$1').replace(/[ \t]+\n[ \t]*/g, '\n').replace(/\n[ \t]+/g, '\n').trim();
}

export { textAnhaengen, diktatKorrigieren };
