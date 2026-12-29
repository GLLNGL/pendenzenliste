import test from 'node:test';
import assert from 'node:assert/strict';
import { kontakteAuswerten, kanalFuerCode } from '../src/lib/kontakt.js';

const e = (mandant_id, name, code, minuten) => ({ mandant_id, mandanten: { name }, taetigkeiten: code ? { code } : null, minuten });

test('Kontakte: Summen pro Mandant und Kanal, nur K-Codes, meiste Zeit zuerst', () => {
  const { zeilen, summe } = kontakteAuswerten([
    e(1, 'Alpha AG', 'K-TEL', 10), e(1, 'Alpha AG', 'K-TEL', 20), e(1, 'Alpha AG', 'K-MSG', 5),
    e(2, 'Beta GmbH', 'K-TEL', 45), e(2, 'Beta GmbH', '200', 60), e(3, 'Gamma', null, 30), e(2, 'Beta GmbH', 'K-MAIL', null),
  ]);
  assert.deepEqual(zeilen.map((z) => z.name), ['Beta GmbH', 'Alpha AG']);
  assert.deepEqual(zeilen[1].total, { n: 3, minuten: 35 });
  assert.deepEqual(zeilen[1].kanaele['K-TEL'], { n: 2, minuten: 30 });
  assert.deepEqual(summe.total, { n: 4, minuten: 80 });
  assert.equal(kanalFuerCode('K-MSG').kurz, 'WhatsApp/SMS');
  assert.equal(kanalFuerCode('200'), null);
});
