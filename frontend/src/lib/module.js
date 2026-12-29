// Navigation nach Aufgaben (Bereiche stehen unter einklappbaren Modul-Ueberschriften: Pendenzen, Buchhaltung
// (Offerten, Kreditoren, Debitoren & Verrechnung), Abstimmungen; unten Stammdaten & Einstellungen):
// wenige feste Bereiche in der Seitenleiste,
// zusammengehoerige Seiten erscheinen als Reiter oben auf der Seite. Die frueheren
// Programmnummern (Modul.Programm, z.B. "50.32") bleiben als Suchbegriff erhalten.
// Die Pfade sind unveraendert -- Lesezeichen funktionieren weiter.
//
// Je Eintrag: gruppe (optional: fasst Reiter zu Hauptreitern mit Unterreitern zusammen), label (Suche, Seitentitel), reiter (kurze Reiterbeschriftung, sonst label).
// Je Bereich: merken = beim Klick in der Seitenleiste den zuletzt benutzten Reiter oeffnen.

const BEREICHE = [
  {
    id: 'heute', name: 'Heute', modul: 'Pendenzen', symbol: '☀', merken: false, eintraege: [
      { pfad: '/', label: 'Heute', nr: '10.11', stichworte: 'cockpit start tagesplan' },
      { pfad: '/wochenrueckblick', label: 'Wochenrückblick', nr: '10.23' },
    ],
  },
  {
    id: 'pendenzen', name: 'Pendenzen', modul: 'Pendenzen', symbol: '☑', merken: false, eintraege: [
      { pfad: '/uebersicht', label: 'Pendenzen-Übersicht & Kalender', reiter: 'Übersicht', nr: '10.24', stichworte: 'cockpit kalender planung fristen faellig nachfassen in arbeit' },
      { pfad: '/pendenzen', label: 'Alle Pendenzen', reiter: 'Alle (Liste)', nr: '10.13', stichworte: 'alle pendenzen aufgaben filter suche' },
      { pfad: '/eingang', label: 'Eingang', nr: '10.12', stichworte: 'notizen mails auftraege inbox' },
      { pfad: '/regeln', label: 'Wiederkehrende Arbeiten', reiter: 'Wiederkehrend', nr: '10.22', stichworte: 'regeln wiederkehrend' },
      { pfad: '/archiv', label: 'Archiv', nr: '10.31', stichworte: 'erledigt' },
    ],
  },
  {
    id: 'offerten', name: 'Offerten', modul: 'Buchhaltung', symbol: '✎', eintraege: [
      { pfad: '/offerten', label: 'Offerten', nr: '30.11', stichworte: 'angebote preiskalkulation' },
      { pfad: '/preise', label: 'Preise & Katalog', nr: '30.21', stichworte: 'leistungen ansaetze katalog' },
    ],
  },
  {
    id: 'kreditoren', name: 'Kreditoren', modul: 'Buchhaltung', symbol: '§', eintraege: [
      { pfad: '/kreditoren', label: 'Kreditoren', nr: '40.11', stichworte: 'belege rechnungen zahlungslauf' },
    ],
  },
  {
    id: 'debitoren', name: 'Debitoren & Verrechnung', modul: 'Buchhaltung', symbol: '§', eintraege: [
      { pfad: '/debitoren', gruppe: 'Debitoren', label: 'Debitoren', reiter: 'Belege', nr: '40.12', stichworte: 'belege' },
      { pfad: '/zeit-verrechnung', gruppe: 'Verrechnen', label: 'Verrechnen', reiter: 'Offene Leistungen', nr: '20.21', stichworte: 'zeit verrechnung offen' },
      { pfad: '/rapporte', gruppe: 'Verrechnen', label: 'Rapporte & Rechnungen', reiter: 'Rapporte & Rechnungen', nr: '20.22', stichworte: 'detailrapport rechnung' },
      { pfad: '/erfassung/tag', gruppe: 'Zeit', label: 'Zeit bestätigen', reiter: 'Bestätigen', nr: '50.11', stichworte: 'tagesuebersicht automatische erfassung' },
      { pfad: '/zeit', gruppe: 'Zeit', label: 'Zeitjournal', reiter: 'Journal', nr: '10.41', stichworte: 'zeiteintraege stunden' },
      { pfad: '/erfassung/dashboard', gruppe: 'Auswertung', label: 'Auswertung Übersicht', reiter: 'Übersicht', nr: '50.31', stichworte: 'dashboard auslastung kennzahlen auswertungen' },
      { pfad: '/erfassung/controlling', gruppe: 'Auswertung', label: 'Mandate & Marge', nr: '50.32', stichworte: 'mandatscontrolling rentabilitaet wirtschaftlichkeit' },
      { pfad: '/erfassung/kontakte', gruppe: 'Auswertung', label: 'Kurze Kontakte', nr: '50.34', stichworte: 'telefon anruf whatsapp sms nachricht kontakte zeit' },
      { pfad: '/liquiditaet', gruppe: 'Auswertung', label: 'Liquidität', nr: '40.21', stichworte: 'liquiditaetsplan' },
      { pfad: '/erfassung/export', gruppe: 'Auswertung', label: 'Export Excel/CSV', reiter: 'Export', nr: '50.33', stichworte: 'export power query' },
    ],
  },
  {
    id: 'abstimmung-mwst', name: 'MWST (Q1–Q4)', modul: 'Abstimmungen', symbol: '§', eintraege: [
      { pfad: '/abstimmung/mwst', label: 'Abstimmung MWST', nr: '40.31', stichworte: 'mwst abstimmung umsatzsteuer quartal q1 q2 q3 q4 jahresabschluss' },
    ],
  },
  {
    id: 'abstimmung-sv', name: 'Sozialversicherungen', modul: 'Abstimmungen', symbol: '§', eintraege: [
      { pfad: '/abstimmung/ahv', label: 'Abstimmung AHV', reiter: 'AHV', nr: '40.32', stichworte: 'ahv abstimmung sozialversicherungen' },
      { pfad: '/abstimmung/bvg', label: 'Abstimmung BVG', reiter: 'BVG', nr: '40.33', stichworte: 'bvg pensionskasse abstimmung sozialversicherungen' },
      { pfad: '/abstimmung/uvg', label: 'Abstimmung UVG', reiter: 'UVG', nr: '40.34', stichworte: 'uvg unfallversicherung abstimmung sozialversicherungen' },
      { pfad: '/abstimmung/ktg', label: 'Abstimmung KTG', reiter: 'KTG', nr: '40.35', stichworte: 'ktg krankentaggeld abstimmung sozialversicherungen' },
    ],
  },
  {
    id: 'mandanten', name: 'Mandanten', modul: 'Stammdaten & Einstellungen', unten: true, symbol: '◉', eintraege: [
      { pfad: '/mandanten', label: 'Mandanten', nr: '20.11', stichworte: 'kunden kundenstamm' },
      { pfad: '/onboarding-unterlagen', label: 'Onboarding-Unterlagen', nr: '20.12' },
    ],
  },
  {
    id: 'team', name: 'Team', modul: 'Stammdaten & Einstellungen', unten: true, symbol: '☺', eintraege: [
      { pfad: '/team', label: 'Team', nr: '90.11', stichworte: 'mitarbeitende benutzer' },
    ],
  },
  {
    id: 'einstellungen', name: 'Einstellungen', modul: 'Stammdaten & Einstellungen', symbol: '⚙', unten: true, eintraege: [
      { pfad: '/einstellungen', label: 'Allgemein', nr: '90.12', stichworte: 'einstellungen firma' },
      { pfad: '/erfassung/einstellungen', label: 'Zeiterfassung & Diagnose', reiter: 'Zeiterfassung', nr: '50.41', stichworte: 'agent autostart inaktivitaet' },
      { pfad: '/erfassung/regeln', label: 'Zuordnungsregeln', nr: '50.21', stichworte: 'erkennung regeln' },
      { pfad: '/erfassung/taetigkeiten', label: 'Tätigkeitscodes', nr: '50.22', stichworte: 'leistungscodes' },
      { pfad: '/erfassung/kostensaetze', label: 'Interne Kostensätze', reiter: 'Kostensätze', nr: '50.23', stichworte: 'kostensatz pensum' },
    ],
  },
];

/** Alle Seiten flach (fuer Suche und Titel). */
const SEITEN = BEREICHE.flatMap((b) => b.eintraege.map((e) => ({ ...e, bereich: b.eintraege.length > 1 ? b.name : null })));

function passt(pfad, eintragPfad) {
  if (eintragPfad === '/') return pfad === '/';
  return pfad === eintragPfad || pfad.startsWith(`${eintragPfad}/`);
}

/** Bereich zum Pfad, null wenn keiner passt. */
function bereichFuerPfad(pfad) {
  return BEREICHE.find((b) => b.eintraege.some((e) => passt(pfad, e.pfad))) ?? null;
}

/** Eintrag (Reiter) zum Pfad innerhalb seines Bereichs. */
function eintragFuerPfad(pfad) {
  for (const b of BEREICHE) {
    const e = b.eintraege.find((x) => passt(pfad, x.pfad));
    if (e) return e;
  }
  return null;
}

/** Ziel beim Klick auf einen Bereich: zuletzt benutzter Reiter (falls gemerkt), sonst der erste. */
function bereichZiel(bereich, letzte = {}) {
  const erster = bereich.eintraege[0];
  const gemerkt = bereich.merken !== false && letzte[bereich.id];
  const e = gemerkt ? bereich.eintraege.find((x) => x.pfad === gemerkt) : null;
  return (e ?? erster).ziel ?? (e ?? erster).pfad;
}

export { BEREICHE, SEITEN, passt, bereichFuerPfad, eintragFuerPfad, bereichZiel };
