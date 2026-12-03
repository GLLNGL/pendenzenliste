import { test } from 'node:test';
import assert from 'node:assert/strict';
import { heuteAufmerksamkeit } from '../src/lib/heute.js';

const heute = '2026-12-03';

test('nichts los: leere Liste', () => {
  assert.deepEqual(heuteAufmerksamkeit({ heute }), []);
});

test('Reihenfolge und Inhalte', () => {
  const p = heuteAufmerksamkeit({
    heute,
    abgelaufen: [{ id: 1 }, { id: 2 }],
    zuPlanen: [{ id: 3 }],
    eingang: 1,
    offerten: [
      { status: 'Versendet', gueltig_bis: '2026-11-30' },
      { status: 'Versendet', gueltig_bis: '2026-12-31' },
      { status: 'Angenommen', gueltig_bis: '2026-01-01' },
    ],
    extra: [
      { art: 'extra', minuten: 60, stundenansatz_chf: 130, datum: '2026-09-01', mandant_id: 1 },
      { art: 'extra', minuten: 60, stundenansatz_chf: 130, datum: '2026-09-15', mandant_id: 2 },
      { art: 'extra', minuten: 60, stundenansatz_chf: 130, datum: '2026-11-20', mandant_id: 3 },
      { art: 'extra', minuten: 60, stundenansatz_chf: 130, datum: '2026-08-01', mandant_id: 1, rapport_id: 9 },
    ],
  });
  assert.deepEqual(p.map((x) => x.key), ['abgelaufen', 'eingang', 'verrechnen', 'offerten', 'zuplanen']);
  assert.equal(p[0].text, '2 Aufgaben abgelaufen');
  assert.equal(p[1].text, '1 Notiz im Eingang');
  assert.match(p[2].text, /2 Mandanten/);
  assert.equal(p[2].detail, 'rund CHF 260');
  assert.equal(p[3].text, '1 Offerte versendet, Gültigkeit abgelaufen');
});
