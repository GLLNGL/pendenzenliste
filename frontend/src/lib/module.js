// Navigation nach Aufgaben: oben die taeglichen Einstiege, darunter feste Bereiche, die immer
// sichtbar sind (ein Klick zu jeder Seite). Die frueheren Programmnummern (Modul.Programm,
// z.B. "50.32") bleiben als Suchbegriff erhalten, werden aber nicht mehr angezeigt.
// Die Pfade sind unveraendert -- Lesezeichen funktionieren weiter.

const OBEN = [
  { pfad: '/', label: 'Heute', symbol: '☀', nr: '10.11', stichworte: 'cockpit start tagesplan' },
  { pfad: '/eingang', label: 'Eingang', symbol: '✉', nr: '10.12', stichworte: 'notizen mails auftraege' },
  { pfad: '/erfassung/tag', label: 'Zeit bestätigen', symbol: '⏱', nr: '50.11', stichworte: 'tagesuebersicht automatische erfassung' },
];

const BEREICHE = [
  {
    id: 'arbeit', name: 'Arbeit', eintraege: [
      { pfad: '/pendenzen', label: 'Pendenzen', nr: '10.13', stichworte: 'alle pendenzen aufgaben' },
      { pfad: '/uebersicht', label: 'Kalender & Übersicht', nr: '10.24', stichworte: 'kalender planung fristen' },
      { pfad: '/regeln', label: 'Wiederkehrende Arbeiten', nr: '10.22', stichworte: 'regeln wiederkehrend' },
      { pfad: '/wochenrueckblick', label: 'Wochenrückblick', nr: '10.23' },
      { pfad: '/archiv', label: 'Archiv', nr: '10.31', stichworte: 'erledigt' },
    ],
  },
  {
    id: 'mandanten', name: 'Mandanten', eintraege: [
      { pfad: '/mandanten', label: 'Mandanten', nr: '20.11', stichworte: 'kunden kundenstamm' },
      { pfad: '/offerten', label: 'Offerten', nr: '30.11', stichworte: 'angebote preiskalkulation' },
      { pfad: '/preise', label: 'Preise & Katalog', nr: '30.21', stichworte: 'leistungen ansaetze katalog' },
      { pfad: '/onboarding-unterlagen', label: 'Onboarding-Unterlagen', nr: '20.12' },
    ],
  },
  {
    id: 'zeit', name: 'Zeit & Verrechnung', eintraege: [
      { pfad: '/zeit', label: 'Zeitjournal', nr: '10.41', stichworte: 'zeiteintraege stunden' },
      { pfad: '/zeit-verrechnung', label: 'Verrechnen', nr: '20.21', stichworte: 'zeit verrechnung offen' },
      { pfad: '/rapporte', label: 'Rapporte & Rechnungen', nr: '20.22', stichworte: 'detailrapport rechnung' },
    ],
  },
  {
    id: 'auswertungen', name: 'Auswertungen', eintraege: [
      { pfad: '/erfassung/dashboard', label: 'Übersicht', nr: '50.31', stichworte: 'dashboard auslastung kennzahlen' },
      { pfad: '/erfassung/controlling', label: 'Mandate & Marge', nr: '50.32', stichworte: 'mandatscontrolling rentabilitaet wirtschaftlichkeit' },
      { pfad: '/liquiditaet', label: 'Liquidität', nr: '40.21', stichworte: 'liquiditaetsplan' },
      { pfad: '/erfassung/export', label: 'Export Excel/CSV', nr: '50.33', stichworte: 'export power query' },
    ],
  },
  {
    id: 'buchhaltung', name: 'Buchhaltung', eintraege: [
      { pfad: '/kreditoren', label: 'Kreditoren', nr: '40.11', stichworte: 'belege rechnungen zahlungslauf' },
      { pfad: '/debitoren', label: 'Debitoren', nr: '40.12', stichworte: 'belege' },
      { pfad: '/abstimmung', label: 'Abstimmungen', nr: '40.31', stichworte: 'mwst ahv bvg uvg ktg sozialversicherungen jahresabschluss', ziel: '/abstimmung/mwst' },
    ],
  },
  {
    id: 'einstellungen', name: 'Einstellungen', unten: true, eintraege: [
      { pfad: '/einstellungen', label: 'Allgemein', nr: '90.12', stichworte: 'einstellungen firma' },
      { pfad: '/team', label: 'Team', nr: '90.11', stichworte: 'mitarbeitende benutzer' },
      { pfad: '/erfassung/einstellungen', label: 'Zeiterfassung & Diagnose', nr: '50.41', stichworte: 'agent autostart inaktivitaet' },
      { pfad: '/erfassung/regeln', label: 'Zuordnungsregeln', nr: '50.21', stichworte: 'erkennung regeln' },
      { pfad: '/erfassung/taetigkeiten', label: 'Tätigkeitscodes', nr: '50.22', stichworte: 'leistungscodes' },
      { pfad: '/erfassung/kostensaetze', label: 'Interne Kostensätze', nr: '50.23', stichworte: 'kostensatz pensum' },
    ],
  },
];

/** Alle Seiten flach (fuer Suche und Titel). */
const SEITEN = [
  ...OBEN.map((e) => ({ ...e, bereich: null })),
  ...BEREICHE.flatMap((b) => b.eintraege.map((e) => ({ ...e, bereich: b.name }))),
];

function passt(pfad, eintragPfad) {
  if (eintragPfad === '/') return pfad === '/';
  return pfad === eintragPfad || pfad.startsWith(`${eintragPfad}/`);
}

/** Bereich zum Pfad (fuer das automatische Aufklappen), null fuer die oberen Einstiege. */
function bereichFuerPfad(pfad) {
  return BEREICHE.find((b) => b.eintraege.some((e) => passt(pfad, e.pfad))) ?? null;
}

export { OBEN, BEREICHE, SEITEN, passt, bereichFuerPfad };
