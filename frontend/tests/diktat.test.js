import { test } from 'node:test';
import assert from 'node:assert/strict';
import { diktatKorrigieren } from '../src/lib/diktat.js';

test('diktatKorrigieren: Satzzeichen und Fachbegriffe', () => {
  assert.equal(diktatKorrigieren('mehrwertsteuer abrechnung komma erstellt punkt'), 'MWST abrechnung, erstellt.');
  assert.equal(diktatKorrigieren('abakus buchung neuer absatz ahv prüfen'), 'Abacus buchung\nAHV prüfen');
  assert.equal(diktatKorrigieren('Telefon mit Kunde'), 'Telefon mit Kunde');
  assert.equal(diktatKorrigieren('ist das richtig fragezeichen'), 'ist das richtig?');
});
