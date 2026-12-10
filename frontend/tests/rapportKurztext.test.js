import { test } from 'node:test';
import assert from 'node:assert/strict';
import { kurztextLokal } from '../src/lib/rapportKurztext.js';

test('kurztextLokal: erste Zeile bzw. erster Satz, sonst Titel', () => {
  assert.equal(kurztextLokal('', 'Jahresabschluss 2025'), 'Jahresabschluss 2025');
  assert.equal(kurztextLokal('- Kontenabstimmung Bank erledigt.\n- Differenz 12.50 geklärt', 'x'), 'Kontenabstimmung Bank erledigt');
  assert.equal(kurztextLokal('Telefon mit Kunde. Rückfrage zu Beleg 14. Danach Mail', 'x'), 'Telefon mit Kunde');
  const lang = kurztextLokal('Dies ist ein sehr langer erster Satz ohne Punkt der immer weiter geht und weiter geht und nicht mehr aufhört bis zum Ende', 'x');
  assert.ok(lang.length <= 95 && lang.endsWith('…'));
});
