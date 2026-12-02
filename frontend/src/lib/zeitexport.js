// Export bestaetigter Zeiteintraege nach CSV und Excel (Spez. 17). Feste Spaltenreihenfolge und
// -namen, damit Power Query in der bestehenden Excel-Mandatskalkulation stabil darauf zugreift.
// Reine Logik (Tests: tests/zeitexport.test.js).

import { artLabel } from './zeit.js';
import { zielansatz } from './preise.js';

const SPALTEN = [
  { id: 'datum', titel: 'Datum', breite: 11 },
  { id: 'benutzer', titel: 'Benutzer', breite: 12 },
  { id: 'mandantNr', titel: 'Mandantennummer', breite: 14 },
  { id: 'mandant', titel: 'Mandant', breite: 28 },
  { id: 'code', titel: 'Leistungscode', breite: 11 },
  { id: 'dienstleistung', titel: 'Dienstleistung', breite: 28 },
  { id: 'start', titel: 'Startzeit', breite: 9 },
  { id: 'ende', titel: 'Endzeit', breite: 9 },
  { id: 'minuten', titel: 'Dauer in Minuten', breite: 10 },
  { id: 'stunden', titel: 'Dauer in Dezimalstunden', breite: 10 },
  { id: 'kategorie', titel: 'Verrechnungskategorie', breite: 18 },
  { id: 'kostensatz', titel: 'Interner Kostensatz', breite: 11 },
  { id: 'kosten', titel: 'Kalkulatorische Kosten', breite: 11 },
  { id: 'ansatz', titel: 'Verrechnungsansatz', breite: 11 },
  { id: 'wert', titel: 'Kalkulatorischer Leistungswert', breite: 12 },
  { id: 'bemerkungen', titel: 'Bemerkungen', breite: 36 },
  { id: 'status', titel: 'Status', breite: 11 },
  { id: 'id', titel: 'Zeiteintrags-ID', breite: 10 },
];

const KATEGORIE_EXPORT = {
  pauschal: 'In Monatspauschale enthalten',
  extra: 'Separat verrechenbare Zusatzleistung',
  kulanz: 'Kulanzleistung',
  nicht_verrechenbar: 'Nicht verrechenbarer Mandatsaufwand',
  intern: 'Interner Unternehmensaufwand',
};

const runden2 = (x) => Math.round(x * 100 + 1e-9) / 100;
const pad = (n) => String(n).padStart(2, '0');

function datumCH(iso) {
  const [j, m, t] = String(iso).slice(0, 10).split('-');
  return `${t}.${m}.${j}`;
}

function uhrzeit(zeit) {
  if (!zeit) return '';
  const d = new Date(zeit);
  return `${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

/**
 * Exportzeilen (Objekte mit den Spalten-IDs). Nur abgeschlossene Eintraege (Minuten gesetzt).
 * @param kostensatzFuer (mitarbeiterId, datumIso) => CHF/h oder null -- interne Kostensaetze
 *        (Phase 2); ohne Angabe bleiben Kostensatz und Kosten leer.
 */
function exportZeilen(eintraege, { leistungen = [], ansaetze = [], kostensatzFuer = () => null } = {}) {
  const leistungNach = new Map(leistungen.map((l) => [l.id, l]));
  return (eintraege ?? [])
    .filter((e) => e.minuten != null)
    .sort((a, b) => String(a.datum).localeCompare(String(b.datum)) || String(a.start_zeit ?? a.timer_start ?? '').localeCompare(String(b.start_zeit ?? b.timer_start ?? '')) || a.id - b.id)
    .map((e) => {
      const minuten = Number(e.minuten);
      const stunden = runden2(minuten / 60);
      const beginn = e.start_zeit ?? e.timer_start ?? null;
      const ende = e.ende_zeit ?? (beginn ? new Date(new Date(beginn).getTime() + minuten * 60000).toISOString() : null);
      const leistung = leistungNach.get(e.leistung_id) ?? null;
      let ansatz = e.stundenansatz_chf != null ? Number(e.stundenansatz_chf) : null;
      if (ansatz == null && e.art !== 'intern') ansatz = leistung || ansaetze.length ? zielansatz(leistung, ansaetze) : null;
      const kostensatz = kostensatzFuer(e.mitarbeiter_id, e.datum);
      return {
        datum: e.datum,
        benutzer: e.mitarbeitende?.name ?? '',
        mandantNr: e.mandanten?.kunden_nr ?? '',
        mandant: e.mandanten?.name ?? '',
        code: e.taetigkeiten?.code ?? '',
        dienstleistung: e.taetigkeiten?.name ?? e.leistungen?.name ?? leistung?.name ?? '',
        start: uhrzeit(beginn),
        ende: uhrzeit(ende),
        minuten,
        stunden,
        kategorie: KATEGORIE_EXPORT[e.art] ?? artLabel(e.art),
        kostensatz: kostensatz ?? null,
        kosten: kostensatz != null ? runden2((minuten / 60) * kostensatz) : null,
        ansatz,
        wert: ansatz != null && e.art !== 'intern' ? runden2((minuten / 60) * ansatz) : null,
        bemerkungen: e.beschreibung ?? '',
        status: e.rapport_id ? 'verrechnet' : 'bestätigt',
        id: e.id,
      };
    });
}

function csvFeld(wert) {
  if (wert == null) return '';
  const text = typeof wert === 'number' ? String(wert) : String(wert);
  return /[";\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

/** CSV: Semikolon, UTF-8 mit BOM (Excel erkennt Umlaute), CRLF, Datum TT.MM.JJJJ, Dezimalpunkt. */
function alsCsv(zeilen) {
  const kopf = SPALTEN.map((s) => csvFeld(s.titel)).join(';');
  const daten = zeilen.map((z) => SPALTEN.map((s) => csvFeld(s.id === 'datum' ? datumCH(z.datum) : z[s.id])).join(';'));
  return `﻿${[kopf, ...daten].join('\r\n')}\r\n`;
}

/** Blatt-Definition fuer lib/xlsx.js -- Datum als echtes Excel-Datum, Zahlen als Zahl. */
function alsXlsxBlatt(zeilen) {
  const kopf = SPALTEN.map((s) => ({ wert: s.titel, stil: 'kopf' }));
  const daten = zeilen.map((z) => SPALTEN.map((s) => {
    if (s.id === 'datum') return { wert: z.datum, stil: 'datum' };
    if (s.id === 'mandantNr' || s.id === 'code') return { wert: z[s.id] ?? '', stil: 'text' };
    return z[s.id] ?? null;
  }));
  return {
    name: 'Zeiteintraege',
    spalten: SPALTEN.map((s) => ({ breite: s.breite })),
    zeilen: [kopf, ...daten],
    fixiereZeilen: 1,
    filter: `A1:${String.fromCharCode(64 + SPALTEN.length)}${Math.max(1, daten.length + 1)}`,
  };
}

function exportDateiname(von, bis, endung) {
  return `Zeiteintraege_${von}_bis_${bis}.${endung}`;
}

export { SPALTEN, KATEGORIE_EXPORT, exportZeilen, alsCsv, alsXlsxBlatt, exportDateiname, datumCH };
