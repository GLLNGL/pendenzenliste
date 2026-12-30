import test from 'node:test';
import assert from 'node:assert/strict';
import { verlaufZeilen } from '../src/lib/zeitVerlauf.js';

const lokal = (h, m) => new Date(2026, 11, 11, h, m).toISOString();
const zeit = (id, h, m, minuten) => ({ id, datum: '2026-12-11', timer_start: lokal(h, m), minuten, art: 'pauschal' });
const notiz = (id, h, m, text) => ({ id, erstellt_am: lokal(h, m), text });

test('Verlauf: Notizen werden den Zeiteintraegen zugeordnet, aelteste zuerst', () => {
  const z = verlaufZeilen(
    [zeit(2, 10, 1, 106), zeit(1, 8, 32, 88)],
    [notiz(2, 11, 48, 'bearbeitung Mappe 1'), notiz(1, 10, 0, 'korrektur des Excel Steueroptimierung')],
  );
  assert.deepEqual(z.map((x) => x.eintrag?.id), [1, 2]);
  assert.deepEqual(z[0].texte, ['korrektur des Excel Steueroptimierung']);
  assert.deepEqual(z[1].texte, ['bearbeitung Mappe 1']);
  assert.equal(z[0].bis.getHours(), 10);
});

test('Verlauf: Notiz ohne Zeiteintrag am selben Tag steht als eigene Zeile', () => {
  const z = verlaufZeilen([zeit(1, 8, 0, 60)], [notiz(1, 9, 30, 'x'), { id: 2, erstellt_am: new Date(2026, 11, 14, 9, 0).toISOString(), text: 'spaeter' }]);
  assert.equal(z.length, 2);
  assert.equal(z[1].art, 'notiz');
  assert.deepEqual(z[0].texte, ['x']); // kurz nach Ende (davor, gleicher Tag)
});
