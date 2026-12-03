import { test } from 'node:test';
import assert from 'node:assert/strict';
import { regelVorschlaege, sollStundenAusPlan } from '../src/lib/mandatEroeffnen.js';

const leistungen = [
  { id: 1, name: 'Kreditorenbuchhaltung', angebot_gruppe: 'Finanzbuchhaltung' },
  { id: 2, name: 'Lohnabrechnung pro Mitarbeitende/n', angebot_gruppe: 'Lohnbuchhaltung' },
  { id: 3, name: 'MWST-Abrechnung effektiv', angebot_gruppe: 'MWST' },
  { id: 4, name: 'Jahresabschluss (ordentlich)', angebot_gruppe: 'Jahresabschluss' },
  { id: 5, name: 'Finanzbuchhaltung pro Beleg', angebot_gruppe: 'Finanzbuchhaltung' },
];
const mandant = { id: 7, mwst_periode: 'Semester', lohnzahltag: 20 };

test('Vorschlaege aus den offerierten Leistungen, in fester Reihenfolge', () => {
  const v = regelVorschlaege({ positionen: [{ leistung_id: 4 }, { leistung_id: 2 }, { leistung_id: 1 }, { leistung_id: 3 }, { leistung_id: 5 }], leistungen, mandant });
  assert.deepEqual(v.map((x) => x.typ), ['Zahlungslauf', 'Lohnlauf', 'MWST', 'Jahresabschluss']);
  const lohn = v.find((x) => x.typ === 'Lohnlauf');
  assert.equal(lohn.daten.mandantId, 7);
  assert.equal(lohn.daten.faelligkeitConfig.tag, 20);
  assert.equal(v.find((x) => x.typ === 'MWST').daten.rhythmus, 'halbjaehrlich');
});

test('ohne MWST-Pflicht kein MWST-Vorschlag; vorhandene Regeln markiert', () => {
  const v = regelVorschlaege({
    positionen: [{ leistung_id: 3 }, { leistung_id: 2 }], leistungen,
    mandant: { id: 7, mwst_periode: 'keine' }, regeln: [{ mandant_id: 7, typ: 'Lohnlauf', aktiv: true }, { mandant_id: 8, typ: 'MWST' }],
  });
  assert.deepEqual(v.map((x) => [x.typ, x.vorhanden]), [['Lohnlauf', true]]);
});

test('freie Positionen ueber die Bezeichnung', () => {
  const v = regelVorschlaege({ positionen: [{ leistung_id: null, bezeichnung: 'Debitorenbuchhaltung und Mahnwesen' }], leistungen, mandant });
  assert.deepEqual(v.map((x) => x.typ), ['Mahnlauf']);
});

test('Soll-Stunden aus Planzeit', () => {
  assert.equal(sollStundenAusPlan(0), null);
  assert.equal(sollStundenAusPlan(500), 8.5);
  assert.equal(sollStundenAusPlan(610), 10);
});
