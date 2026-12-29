import { test } from 'node:test';
import assert from 'node:assert/strict';
import { suchen, normal } from '../src/lib/suche.js';
import { SEITEN, BEREICHE, bereichFuerPfad, bereichZiel, passt } from '../src/lib/module.js';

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
  assert.equal(BEREICHE[0].eintraege[0].pfad, '/');
  assert.ok(BEREICHE.filter((b) => !b.unten).length <= 10);
  assert.equal(bereichFuerPfad('/offerten/12').id, 'offerten');
  assert.equal(bereichFuerPfad('/rapporte/4').id, 'verrechnung');
  assert.equal(bereichFuerPfad('/eingang').id, 'pendenzen');
  assert.equal(bereichFuerPfad('/abstimmung/bvg').id, 'abstimmung');
  assert.equal(bereichFuerPfad('/kreditoren').id, 'kreditoren');
  assert.equal(bereichFuerPfad('/debitoren').id, 'debitoren');
  assert.equal(bereichFuerPfad('/team').id, 'team');
  assert.equal(bereichFuerPfad('/mandanten').id, 'mandanten');
  assert.equal(bereichFuerPfad('/erfassung/dashboard').id, 'verrechnung');
  assert.equal(bereichFuerPfad('/').id, 'heute');
  assert.equal(bereichFuerPfad('/erfassung/tag').id, 'verrechnung');
  assert.equal(bereichFuerPfad('/erfassung/regeln').id, 'einstellungen');
  assert.equal(bereichFuerPfad('/regeln').id, 'pendenzen');
  assert.equal(bereichFuerPfad('/uebersicht').id, 'pendenzen');
  assert.equal(bereichFuerPfad('/gibtsnicht'), null);
  assert.ok(passt('/rapporte/3', '/rapporte'));
  assert.ok(!passt('/zeit-verrechnung', '/zeit'));
  assert.ok(BEREICHE.at(-1).unten);
});

test('Navigation: Bereich oeffnet den zuletzt benutzten Reiter', () => {
  const zeit = BEREICHE.find((b) => b.id === 'verrechnung');
  const heute = BEREICHE.find((b) => b.id === 'heute');
  const buch = BEREICHE.find((b) => b.id === 'abstimmung');
  assert.equal(bereichZiel(zeit, {}), '/zeit-verrechnung');
  assert.equal(bereichZiel(zeit, { verrechnung: '/zeit' }), '/zeit');
  assert.equal(bereichZiel(zeit, { verrechnung: '/weg' }), '/zeit-verrechnung');
  assert.equal(bereichZiel(heute, { heute: '/uebersicht' }), '/');
  assert.equal(bereichZiel(buch, { abstimmung: '/abstimmung' }), '/abstimmung/mwst');
});

test('Suche: Rapporte/Rechnungen und zuletzt Geoeffnetes', () => {
  const r = suchen('Rechnung 106', { ...daten, rapporte: [{ id: 4, nummer: 'R-2026-04', mandant_name: 'Bergsicht AG', rechnung_nr: '106' }] });
  assert.equal(r[0].art, 'rapport');
  assert.equal(r[0].pfad, '/rapporte/4');
  const leer = suchen('', { ...daten, zuletzt: [{ art: 'offerte', key: 'o9', titel: 'Offerte OF-1', zusatz: '', pfad: '/offerten/9' }] });
  assert.equal(leer[0].titel, 'Offerte OF-1');
  assert.ok(leer[0].zuletzt);
});
