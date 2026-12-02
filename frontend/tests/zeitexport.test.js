import { test } from 'node:test';
import assert from 'node:assert/strict';
import { exportZeilen, alsCsv, alsXlsxBlatt, SPALTEN } from '../src/lib/zeitexport.js';
import { xlsxBytes } from '../src/lib/xlsx.js';

const ANSAETZE = [{ id: 1, name: 'Standard', chf_pro_stunde: 130, ist_standard: true }, { id: 2, name: 'Admin', chf_pro_stunde: 90 }];
const LEISTUNGEN = [{ id: 100, name: 'Kreditoren', stundenansatz_id: 2 }];
const start = new Date(2026, 11, 2, 8, 0).toISOString();
const ende = new Date(2026, 11, 2, 8, 35).toISOString();

const EINTRAEGE = [
  {
    id: 7, datum: '2026-12-02', minuten: 35, art: 'pauschal', mitarbeiter_id: 1, leistung_id: 100, start_zeit: start, ende_zeit: ende,
    mitarbeitende: { name: 'Angelo' }, mandanten: { name: 'Nordwind GmbH', kunden_nr: 'M-001' }, taetigkeiten: { code: '220', name: 'Kreditorenbuchhaltung' },
    beschreibung: 'Kreditoren; "Dezember"',
  },
  { id: 8, datum: '2026-12-01', minuten: 90, art: 'extra', stundenansatz_chf: 150, mitarbeiter_id: 2, timer_start: start, mitarbeitende: { name: 'Irina' }, mandanten: { name: 'Beispiel Personal AG', kunden_nr: 'M-002' }, rapport_id: 3 },
  { id: 9, datum: '2026-12-02', minuten: 15, art: 'intern', mitarbeiter_id: 1 },
  { id: 10, datum: '2026-12-02', minuten: null, art: 'pauschal' }, // laufend -> nicht exportiert
];

test('Exportzeilen: Reihenfolge, Werte, Kategorien, Status', () => {
  const z = exportZeilen(EINTRAEGE, { leistungen: LEISTUNGEN, ansaetze: ANSAETZE, kostensatzFuer: (id) => (id === 1 ? 98.09 : 72.55) });
  assert.equal(z.length, 3);
  assert.equal(z[0].id, 8); // nach Datum sortiert
  assert.equal(z[0].stunden, 1.5);
  assert.equal(z[0].ansatz, 150);
  assert.equal(z[0].wert, 225);
  assert.equal(z[0].kosten, 108.83);
  assert.equal(z[0].status, 'verrechnet');
  assert.equal(z[0].kategorie, 'Separat verrechenbare Zusatzleistung');
  assert.equal(z[0].ende, '09:30'); // aus Beginn + Dauer
  const s = z.find((x) => x.id === 7);
  assert.equal(s.code, '220');
  assert.equal(s.start, '08:00');
  assert.equal(s.ende, '08:35');
  assert.equal(s.ansatz, 90); // Zielansatz der Leistung
  assert.equal(s.wert, 52.5);
  assert.equal(s.kosten, 57.22);
  assert.equal(s.kategorie, 'In Monatspauschale enthalten');
  const i = z.find((x) => x.id === 9);
  assert.equal(i.ansatz, null);
  assert.equal(i.wert, null);
  assert.equal(i.start, '');
});

test('ohne Kostensaetze bleiben die Kostenspalten leer', () => {
  const z = exportZeilen([EINTRAEGE[0]], { leistungen: LEISTUNGEN, ansaetze: ANSAETZE });
  assert.equal(z[0].kostensatz, null);
  assert.equal(z[0].kosten, null);
});

test('CSV: BOM, Semikolon, Spaltenkoepfe, TT.MM.JJJJ, Quoting', () => {
  const csv = alsCsv(exportZeilen(EINTRAEGE, { leistungen: LEISTUNGEN, ansaetze: ANSAETZE }));
  assert.ok(csv.startsWith('﻿Datum;Benutzer;Mandantennummer;Mandant;Leistungscode;Dienstleistung;Startzeit;Endzeit;Dauer in Minuten;Dauer in Dezimalstunden;Verrechnungskategorie;Interner Kostensatz;Kalkulatorische Kosten;Verrechnungsansatz;Kalkulatorischer Leistungswert;Bemerkungen;Status;Zeiteintrags-ID\r\n'));
  const zeilen = csv.trim().split('\r\n');
  assert.equal(zeilen.length, 4);
  assert.ok(zeilen[1].startsWith('01.12.2026;Irina;M-002;Beispiel Personal AG;;;08:00;09:30;90;1.5;'));
  assert.ok(zeilen.some((l) => l.includes('"Kreditoren; ""Dezember"""')));
  assert.equal(zeilen[1].split(';').length, SPALTEN.length);
});

test('XLSX-Blatt: echtes Datum, Kopf, Filter; Datei ist ein ZIP', () => {
  const blatt = alsXlsxBlatt(exportZeilen(EINTRAEGE, { leistungen: LEISTUNGEN, ansaetze: ANSAETZE }));
  assert.equal(blatt.zeilen[0][0].wert, 'Datum');
  assert.deepEqual(blatt.zeilen[1][0], { wert: '2026-12-01', stil: 'datum' });
  assert.equal(blatt.filter, 'A1:R4');
  const bytes = xlsxBytes([blatt], new Date(2026, 11, 2));
  assert.equal(bytes[0], 0x50); // "PK"
  assert.equal(bytes[1], 0x4b);
});
