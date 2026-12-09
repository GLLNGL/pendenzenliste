import { test } from 'node:test';
import assert from 'node:assert/strict';
import { rapportDaten, extraGruppen, nachPendenz } from '../src/lib/rapport.js';

const e = (id, datum, minuten, pendenz_id, extra = {}) => ({
  id, datum, minuten, pendenz_id, art: 'extra', stundenansatz_chf: 130, beschreibung: `Text ${id}`, ...extra,
});
const pendenzen = [
  { id: 1, titel: 'Inkasso Obrist', uebergeordnete_pendenz_id: null },
  { id: 2, titel: 'Mail an GL', uebergeordnete_pendenz_id: 1, eltern_titel: 'Inkasso Obrist' },
  { id: 3, titel: 'Rödl Übernahme', uebergeordnete_pendenz_id: null },
];

test('Eintraege eines Projekts an verschiedenen Tagen werden eine Position', () => {
  const d = rapportDaten([e(1, '2026-12-01', 15, 1), e(2, '2026-12-07', 5, 2), e(3, '2026-12-03', 60, 3)]);
  const g = extraGruppen(d.extra, pendenzen);
  assert.equal(g.length, 2);
  const obrist = g.find((x) => x.titel === 'Inkasso Obrist');
  assert.equal(obrist.zeilen.length, 2);
  assert.equal(obrist.minuten, 20);
  assert.equal(obrist.ansatz, 130);
  assert.equal(obrist.betrag, 43.33);
});

test('von Hand zusammengefasste Pendenzen bilden eine Position mit eigenem Titel', () => {
  const d = rapportDaten([e(1, '2026-12-01', 30, 1, { rapport_gruppe: 'Debitoren-Inkasso' }), e(2, '2026-12-02', 30, 3, { rapport_gruppe: 'Debitoren-Inkasso' }), e(3, '2026-12-03', 30, 3)]);
  const g = extraGruppen(d.extra, pendenzen);
  assert.equal(g.length, 2);
  assert.equal(g.find((x) => x.titel === 'Debitoren-Inkasso').minuten, 60);
});

test('verschiedene Ansaetze in einer Position: ansatz null, Summe stimmt', () => {
  const d = rapportDaten([e(1, '2026-12-01', 30, 1), e(2, '2026-12-02', 30, 1, { stundenansatz_chf: 90 })]);
  const [g] = extraGruppen(d.extra, pendenzen);
  assert.equal(g.ansatz, null);
  assert.equal(g.betrag, d.summen.betragExtra);
});

test('Eintraege ohne Pendenz mit gleichem Text werden zusammengefasst', () => {
  const d = rapportDaten([e(1, '2026-12-07', 5, null, { beschreibung: 'Obrist Gerüste' }), e(2, '2026-12-07', 5, null, { beschreibung: 'obrist gerüste' }), e(3, '2026-12-07', 5, null, { beschreibung: 'Anderes' })]);
  assert.equal(extraGruppen(d.extra, []).length, 2);
});

test('Editor-Gruppierung beachtet rapport_gruppe', () => {
  const eintraege = [e(1, '2026-12-01', 30, 1, { rapport_gruppe: 'Sammel' }), e(2, '2026-12-02', 30, 3, { rapport_gruppe: 'Sammel' })];
  const g = nachPendenz(eintraege, pendenzen);
  assert.equal(g.length, 1);
  assert.equal(g[0].titel, 'Sammel');
  assert.equal(g[0].gruppe, 'Sammel');
  assert.equal(g[0].pendenzId, null);
});

test('Summen bleiben unveraendert durch die Gruppierung', () => {
  const d = rapportDaten([e(1, '2026-12-01', 15, 1), e(2, '2026-12-07', 5, 2), e(3, '2026-12-03', 60, 3)]);
  const g = extraGruppen(d.extra, pendenzen);
  assert.equal(g.reduce((s, x) => s + x.minuten, 0), d.summen.minutenExtra);
});

import { offeneTeilaufgabenEintraege } from '../src/lib/rapport.js';

test('nicht erledigte Teilaufgaben werden erkannt, Einzelpendenzen und Projekte nicht', () => {
  const pend = [
    { id: 1, titel: 'Projekt', uebergeordnete_pendenz_id: null, status: 'In Arbeit' },
    { id: 2, titel: 'Schritt offen', uebergeordnete_pendenz_id: 1, status: 'In Arbeit' },
    { id: 3, titel: 'Schritt erledigt', uebergeordnete_pendenz_id: 1, status: 'Erledigt' },
    { id: 4, titel: 'Einzel', uebergeordnete_pendenz_id: null, status: 'Offen' },
  ];
  const eintraege = [e(1, '2026-12-01', 10, 1), e(2, '2026-12-01', 10, 2), e(3, '2026-12-01', 10, 3), e(4, '2026-12-01', 10, 4), e(5, '2026-12-01', 10, null)];
  assert.deepEqual(offeneTeilaufgabenEintraege(eintraege, pend), [2]);
});

test('projekt-Flag: Pendenz und Handgruppe = Projekt, Eintrag ohne Pendenz nicht', () => {
  const d = rapportDaten([e(1, '2026-12-01', 10, 1), e(2, '2026-12-02', 10, null, { beschreibung: 'Lose Arbeit' }), e(3, '2026-12-03', 10, 3, { rapport_gruppe: 'Sammel' })]);
  const g = extraGruppen(d.extra, pendenzen);
  assert.deepEqual(g.map((x) => [x.titel, x.projekt]), [['Inkasso Obrist', true], ['Lose Arbeit', false], ['Sammel', true]]);
});
