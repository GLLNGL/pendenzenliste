import { test } from 'node:test';
import assert from 'node:assert/strict';
import { sitzungAuswerten, kategorieVon, mitZusatz, STANDARD_TELEFON_MUSTER } from '../src/lib/timerSitzung.js';

const MIN = 60000;
const T = (h, m = 0) => new Date(2026, 11, 9, h, m).getTime();

// Titel "A..." = Mandant 1 (Timer-Mandant), "B..." = Mandant 2 (fremd), sonst nichts.
const zuordnen = (a) => {
  if (a.titel?.startsWith('A')) return { mandantId: 1, taetigkeitId: 10, art: 'pauschal' };
  if (a.titel?.startsWith('B')) return { mandantId: 2, taetigkeitId: 12, art: 'extra' };
  return { mandantId: null };
};
const akt = (von, bis, titel, extra = {}) => ({ start: von, ende: bis, programm: 'EXCEL', titel, status: 'offen', ...extra });
const basis = { start: T(9), ende: T(10), mandantId: 1, zuordnen };

test('ohne Wechsel: nichts abgespalten, volle Dauer', () => {
  const r = sitzungAuswerten({ ...basis, aktivitaeten: [akt(T(9), T(10), 'A Abschluss')] });
  assert.equal(r.teile.length, 0);
  assert.equal(r.hauptMinuten, 60);
  assert.equal(r.zusatzText, '');
});

test('laengere Arbeit fuer anderen Mandanten wird abgespalten', () => {
  const r = sitzungAuswerten({
    ...basis,
    aktivitaeten: [akt(T(9), T(9, 20), 'A x'), akt(T(9, 20), T(9, 35), 'B Mail Kunde 2', { mail_betreff: 'Frage' }), akt(T(9, 35), T(10), 'A y')],
  });
  assert.equal(r.teile.length, 1);
  assert.equal(r.teile[0].mandantId, 2);
  assert.equal(r.teile[0].minuten, 15);
  assert.equal(r.teile[0].art, 'extra');
  assert.equal(r.teile[0].text, 'Frage');
  assert.equal(r.hauptMinuten, 45);
});

test('kurzer Ausflug (< 3 Min.) zu anderem Mandanten bleibt beim Timer', () => {
  const r = sitzungAuswerten({ ...basis, aktivitaeten: [akt(T(9), T(9, 30), 'A x'), akt(T(9, 30), T(9, 32), 'B kurz'), akt(T(9, 32), T(10), 'A y')] });
  assert.equal(r.teile.length, 0);
  assert.equal(r.hauptMinuten, 60);
});

test('Fremd-Arbeit mit kurzer Unterbrechung wird zu einem Stueck', () => {
  const r = sitzungAuswerten({
    ...basis,
    aktivitaeten: [akt(T(9, 10), T(9, 15), 'B eins'), akt(T(9, 15), T(9, 16), 'neutral'), akt(T(9, 16), T(9, 22), 'B zwei')],
  });
  assert.equal(r.teile.length, 1);
  assert.equal(r.teile[0].minuten, 12);
  assert.equal(r.hauptMinuten, 48);
});

test('zwei verschiedene Fremd-Mandanten ergeben zwei Teile', () => {
  const z = (a) => (a.titel === 'C' ? { mandantId: 3, art: 'pauschal' } : zuordnen(a));
  const r = sitzungAuswerten({
    ...basis, zuordnen: z,
    aktivitaeten: [akt(T(9, 5), T(9, 15), 'B'), akt(T(9, 15), T(9, 25), 'C')],
  });
  assert.deepEqual(r.teile.map((t) => [t.mandantId, t.minuten]), [[2, 10], [3, 10]]);
  assert.equal(r.hauptMinuten, 40);
});

test('Timer ohne Mandant (intern): nichts abspalten', () => {
  const r = sitzungAuswerten({ ...basis, mandantId: null, aktivitaeten: [akt(T(9), T(9, 30), 'B x')] });
  assert.equal(r.teile.length, 0);
});

test('Aktivitaeten ausserhalb des Timers werden zugeschnitten', () => {
  const r = sitzungAuswerten({ ...basis, aktivitaeten: [akt(T(8, 40), T(9, 10), 'B vorher')] });
  assert.equal(r.teile[0].minuten, 10);
  assert.equal(r.teile[0].start, T(9));
});

test('ganze Zeit fremd: keine Abspaltung (Timer wohl falsch gesetzt)', () => {
  const r = sitzungAuswerten({ ...basis, aktivitaeten: [akt(T(9), T(10), 'B alles')] });
  assert.equal(r.teile.length, 0);
  assert.equal(r.hauptMinuten, 60);
});

test('ausgeschlossene und ignorierte Aktivitaeten zaehlen nicht', () => {
  const z = (a) => (a.titel === 'I' ? { ignorieren: true } : zuordnen(a));
  const r = sitzungAuswerten({ ...basis, zuordnen: z, aktivitaeten: [akt(T(9), T(9, 30), 'B', { ausgeschlossen: 1 }), akt(T(9, 30), T(9, 50), 'I')] });
  assert.equal(r.teile.length, 0);
});

test('Kategorien: E-Mail, Telefon, Abacus -- nur ab 2 Minuten, ohne abgespaltene Zeit', () => {
  const r = sitzungAuswerten({
    ...basis,
    aktivitaeten: [
      akt(T(9), T(9, 12), 'Posteingang', { programm: 'OUTLOOK' }),
      akt(T(9, 12), T(9, 20), 'Anruf mit Kunde', { programm: 'Teams' }),
      akt(T(9, 20), T(9, 21), 'Abacus', { programm: 'AbaClient' }),
      akt(T(9, 21), T(9, 30), 'B Mail', { programm: 'OUTLOOK' }),
    ],
  });
  assert.deepEqual(r.kategorien.map((k) => [k.key, k.minuten]), [['email', 12], ['telefon', 8]]);
  assert.equal(r.zusatzText, 'davon E-Mail 12 Min., Telefon 8 Min.');
  assert.equal(r.teile[0].minuten, 9);
});

test('kategorieVon: Browser zaehlt nicht als Telefon, Muster auch als Regex', () => {
  assert.equal(kategorieVon({ programm: 'msedge', titel: 'Anruf-Tipps' }, STANDARD_TELEFON_MUSTER), null);
  assert.equal(kategorieVon({ programm: 'xyz', titel: 'Enterprise Telephony – 044 1' }, ['/telephony/i']), 'telefon');
  assert.equal(kategorieVon({ programm: 'EXCEL', titel: 'A.xlsx' }, STANDARD_TELEFON_MUSTER), null);
});

test('mitZusatz', () => {
  assert.equal(mitZusatz('Jahresabschluss', 'davon E-Mail 5 Min.'), 'Jahresabschluss (davon E-Mail 5 Min.)');
  assert.equal(mitZusatz('', 'davon E-Mail 5 Min.'), 'davon E-Mail 5 Min.');
  assert.equal(mitZusatz('Text', ''), 'Text');
});

import { fragmenteVon, beschreibungMit } from '../src/lib/timerSitzung.js';

test('Tätigkeitstext: Dateien, Abacus, E-Mail-Betreff, Telefonat -- nur ab Mindestdauer', () => {
  const teile = [
    { a: { programm: 'EXCEL', datei: 'Jahresabschluss 2025.xlsx' }, ms: 20 * MIN },
    { a: { programm: 'EXCEL', datei: 'Kurz.xlsx' }, ms: 20 * 1000 },
    { a: { programm: 'AbaClient', abacus_modul: 'kredi' }, ms: 5 * MIN },
    { a: { programm: 'OUTLOOK', mail_betreff: 'Frage zu Belegen' }, ms: 2 * MIN },
    { a: { programm: 'Teams', titel: 'Anruf' }, ms: 8 * MIN },
  ];
  assert.deepEqual(fragmenteVon(teile), [
    'Jahresabschluss 2025.xlsx bearbeitet', 'Abacus: Kreditoren', 'E-Mail «Frage zu Belegen»', 'Telefonat (8 Min.)',
  ]);
});

test('Tätigkeitstext: höchstens 5 Teile, mit Lead zusammengesetzt', () => {
  const teile = ['a', 'b', 'c'].map((n, i) => ({ a: { programm: 'EXCEL', datei: `${n}.xlsx` }, ms: (10 - i) * MIN }))
    .concat([{ a: { programm: 'AbaClient', abacus_modul: 'fibu' }, ms: 5 * MIN }, { a: { programm: 'OUTLOOK', mail_betreff: 'X' }, ms: MIN }, { a: { programm: 'OUTLOOK', mail_betreff: 'Y' }, ms: MIN }]);
  assert.equal(fragmenteVon(teile).length, 5);
  assert.equal(beschreibungMit('Buchhaltung Rödl', ['a.xlsx bearbeitet', 'Telefonat (8 Min.)']), 'Buchhaltung Rödl: a.xlsx bearbeitet; Telefonat (8 Min.)');
  assert.equal(beschreibungMit('Nur Lead', []), 'Nur Lead');
  assert.equal(beschreibungMit('', ['x']), 'x');
});

test('sitzungAuswerten liefert Fragmente fuer Haupt- und Fremdteil', () => {
  const r = sitzungAuswerten({
    start: T(9), ende: T(10), mandantId: 1, zuordnen: (a) => (a.titel?.startsWith('B') ? { mandantId: 2, art: 'pauschal' } : { mandantId: 1 }),
    aktivitaeten: [
      akt(T(9), T(9, 30), 'A', { datei: 'Abschluss.xlsx' }),
      akt(T(9, 30), T(9, 45), 'B Mail', { programm: 'OUTLOOK', mail_betreff: 'Anfrage Kunde 2' }),
      akt(T(9, 45), T(10), 'A', { datei: 'Abschluss.xlsx' }),
    ],
  });
  assert.deepEqual(r.fragmente, ['Abschluss.xlsx bearbeitet']);
  assert.deepEqual(r.teile[0].fragmente, ['E-Mail «Anfrage Kunde 2»']);
});
