// Fenstertitel der App als Signal fuer die automatische Zeiterfassung: Der lokale Agent liest
// den Titel des Vordergrundfensters. Ist eine Pendenz oder ein Mandant offen, steht das im
// Titel ("Structon GmbH · Geschaeftsfaelle verbuchen · #25 – Auftragsmanagement") -- so kann die
// Tagesuebersicht die Zeit direkt dieser Pendenz und diesem Mandanten zuordnen.
// Der Titel verlaesst den PC nicht (Rohaktivitaeten bleiben lokal).

import { useEffect } from 'react';

const APP = 'Auftragsmanagement';
const stapel = [];

function anwenden() {
  if (typeof document === 'undefined') return;
  const teil = stapel[stapel.length - 1]?.text;
  document.title = teil ? `${teil} – ${APP}` : APP;
}

/** Titelteil setzen; die zurueckgegebene Funktion nimmt ihn wieder weg (zuletzt gesetzter gilt). */
function fensterTitelSetzen(text) {
  const eintrag = { text };
  stapel.push(eintrag);
  anwenden();
  return () => {
    const i = stapel.indexOf(eintrag);
    if (i >= 0) stapel.splice(i, 1);
    anwenden();
  };
}

function useFensterTitel(text) {
  useEffect(() => (text ? fensterTitelSetzen(text) : undefined), [text]);
}

/** Titelteil fuer eine offene Pendenz: Mandant · Titel · #ID. */
function pendenzTitelTeil(pendenz, mandantName = null) {
  if (!pendenz?.id) return null;
  const titel = String(pendenz.titel ?? '').replace(/\s+/g, ' ').trim().slice(0, 80);
  return [mandantName, titel, `#${pendenz.id}`].filter(Boolean).join(' · ');
}

export { APP, fensterTitelSetzen, useFensterTitel, pendenzTitelTeil };
