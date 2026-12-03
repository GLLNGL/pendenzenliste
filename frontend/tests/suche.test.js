import { test } from 'node:test';
import assert from 'node:assert/strict';
import { suchen, normal } from '../src/lib/suche.js';
import { SEITEN, BEREICHE, OBEN, bereichFuerPfad, passt } from '../src/lib/module.js';

const daten = {
  seiten: SEITEN,
  mandanten: [
    { id: 1, name: 'Nordwind GmbH', kuerzel: 'NW', aktiv: true },
    { id: 2, name: 'Bergsicht AG', aktiv: true },
    { id: 3, name: 'Alt AG', aktiv: false },
  ],
  pendenzen: [{ id: 7, titel: 'MWST Q4 Nordwind', mandant_name: 'Nordwind GmbH' }],
  offerten: [{ id: 9, nummer: 'OF-2026-012', mandant_name: 'Bergsicht AG', status: 'Offen' }],
};

test('normal: Umlaute und Gross/Klein', () => {
  assert.equal(normal('Übersicht Größe'), 'ubersicht grosse');
});

test('ohne Text: Seiten als Schnellzugriff', () => {
  const t = suchen('', daten);
  assert.ok(t.length > 0 && t.every((x) => x.art === 'seite'));
  assert.equal(t[0].titel, 'Heute');
});

test('Mandant per Name und Kuerzel, inaktive nicht', () => {
  assert.equal(suchen('nord', daten)[0].key, 'm1');
  assert.ok(suchen('nw', daten).some((x) => x.key === 'm1'));
  assert.ok(!suchen('alt', daten).some((x) => x.key === 'm3'));
});

test('Pendenz und Offerte werden gefunden, Mandant zuerst', () => {
  const t = suchen('nordwind', daten);
  assert.deepEqual(t.map((x) => x.key), ['m1', 'p7']);
  assert.ok(suchen('bergsicht', daten).some((x) => x.art === 'offerte' && x.pfad === '/offerten/9'));
});

test('Seiten ueber alte Programmnummer und Stichworte', () => {
  assert.equal(suchen('50.32', daten)[0].pfad, '/erfassung/controlling');
  assert.equal(suchen('mandatscontrolling', daten)[0].titel, 'Mandate & Marge');
  assert.equal(suchen('mwst', daten).find((x) => x.art === 'seite').pfad, '/abstimmung/mwst');
});

test('alle Woerter muessen passen', () => {
  assert.equal(suchen('nordwind offerte', daten).length, 0);
});

test('Navigation: jede Seite genau einmal, Bereich zum Pfad', () => {
  const pfade = SEITEN.map((s) => s.pfad);
  assert.equal(new Set(pfade).size, pfade.length);
  assert.equal(OBEN[0].pfad, '/');
  assert.equal(bereichFuerPfad('/offerten/12').id, 'mandanten');
  assert.equal(bereichFuerPfad('/abstimmung/bvg').id, 'buchhaltung');
  assert.equal(bereichFuerPfad('/'), null);
  assert.ok(passt('/rapporte/3', '/rapporte'));
  assert.ok(!passt('/zeit-verrechnung', '/zeit'));
  assert.ok(BEREICHE.at(-1).unten);
});
