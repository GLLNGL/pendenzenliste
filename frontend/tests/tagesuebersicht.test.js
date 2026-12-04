import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  bloeckeBilden, belegteIntervalle, ueberschneidungenAbziehen, aufteilen, zusammenfuehren, eintragAusBlock,
  bestaetigbar, tagesSummen, abziehen, normalisiereIntervalle, minutenVon,
} from '../src/lib/tagesuebersicht.js';

const MIN = 60000;
const T = (h, m = 0) => new Date(2026, 11, 2, h, m).getTime();
const TAG = { von: T(0), bis: new Date(2026, 11, 3).getTime() };

// Einfache Zuordnung: Titel "S" = Nordwind (1), "A" = A4 (2), sonst nichts.
const zuordnen = (a) => {
  if (a.ausgeschlossen) return { ausgeschlossen: true };
  if (a.titel?.startsWith('S')) return { mandantId: 1, taetigkeitId: 10, art: 'pauschal' };
  if (a.titel?.startsWith('A')) return { mandantId: 2, taetigkeitId: 12, art: 'pauschal' };
  return { mandantId: null, taetigkeitId: null, art: null };
};
const akt = (id, von, bis, titel, extra = {}) => ({ id, start: von, ende: bis, programm: 'EXCEL', titel, status: 'offen', ...extra });

test('Intervalle: normalisieren, abziehen, Minuten', () => {
  assert.deepEqual(normalisiereIntervalle([[5, 10], [1, 3], [2, 6]]), [[1, 10]]);
  assert.deepEqual(abziehen([[0, 100]], [[10, 20], [50, 150]]), [[0, 10], [20, 50]]);
  assert.equal(minutenVon([[0, 90 * 1000]]), 2); // 1.5 Min. -> 2
});

test('gleiche Zuordnung wird zusammengefasst, kurze Wechsel geglaettet', () => {
  const b = bloeckeBilden({
    tag: TAG, zuordnen,
    aktivitaeten: [
      akt(1, T(8), T(8, 20), 'S Jahresabschluss'),
      akt(2, T(8, 20), T(8, 20) + 30000, 'Outlook kurz'), // 30 s -> geglaettet
      akt(3, T(8, 20) + 30000, T(8, 35), 'S Bilanz'),
      akt(4, T(8, 35), T(9, 0), 'A Lohn'),
    ],
  });
  assert.equal(b.length, 2);
  assert.equal(b[0].mandantId, 1);
  assert.equal(b[0].start, T(8));
  assert.equal(b[0].ende, T(8, 35));
  assert.equal(b[0].minuten, 35);
  assert.deepEqual(b[0].aktivitaetIds, [1, 2, 3]);
  assert.equal(b[1].mandantId, 2);
  assert.equal(b[1].minuten, 25);
});

test('grosse Luecke trennt trotz gleicher Zuordnung', () => {
  const b = bloeckeBilden({ tag: TAG, zuordnen, aktivitaeten: [akt(1, T(8), T(8, 30), 'S'), akt(2, T(10), T(10, 30), 'S')] });
  assert.equal(b.length, 2);
});

test('uebernommene Aktivitaeten erscheinen nicht mehr; Tagesgrenzen werden beachtet', () => {
  const b = bloeckeBilden({
    tag: TAG, zuordnen,
    aktivitaeten: [akt(1, T(8), T(9), 'S', { status: 'uebernommen' }), akt(2, TAG.bis - 10 * MIN, TAG.bis + 10 * MIN, 'A')],
  });
  assert.equal(b.length, 1);
  assert.equal(b[0].minuten, 10);
});

test('Inaktivitaet: Pause/ignorieren nie Arbeitszeit, Telefonat als Vorschlag, unentschieden nicht bestaetigbar', () => {
  const b = bloeckeBilden({
    tag: TAG, zuordnen, taetigkeitFuerCode: (c) => ({ id: c === '100' ? 20 : 21, code: c }),
    inaktivitaeten: [
      { id: 1, start: T(10), ende: T(10, 30), entscheid: 'pause', status: 'verworfen' },
      { id: 2, start: T(11), ende: T(11, 15), entscheid: 'telefonat', mandant_id: 2, status: 'offen' },
      { id: 3, start: T(12), ende: T(13), entscheid: null, status: 'offen', grund: 'leerlauf' },
      { id: 4, start: T(14), ende: T(14, 2), entscheid: null, status: 'offen' }, // unter 5 Min.
      { id: 5, start: T(15), ende: T(15, 30), entscheid: 'ignorieren', status: 'offen' },
    ],
  });
  assert.equal(b.length, 2);
  const tel = b.find((x) => x.key === 'i2');
  assert.equal(tel.mandantId, 2);
  assert.equal(tel.taetigkeitId, 20);
  assert.equal(bestaetigbar(tel), true);
  const offen = b.find((x) => x.key === 'i3');
  assert.equal(bestaetigbar(offen), false);
  assert.equal(tagesSummen(b).inaktivOffen, 60);
});

test('Ueberschneidung mit Timer/Schnellerfassung/anderem PC wird abgezogen (keine Doppelerfassung)', () => {
  const bloecke = bloeckeBilden({ tag: TAG, zuordnen, aktivitaeten: [akt(1, T(8), T(9), 'S'), akt(2, T(9), T(9, 20), 'A')] });
  const belegt = belegteIntervalle([
    { start_zeit: new Date(T(8, 30)).toISOString(), ende_zeit: new Date(T(8, 45)).toISOString(), minuten: 15 },
    { timer_start: new Date(T(9)).toISOString(), minuten: 20 }, // altes Format ohne Ende
    { timer_start: new Date(T(9, 50)).toISOString(), minuten: null }, // laeuft
  ], T(10));
  const r = ueberschneidungenAbziehen(bloecke, belegt);
  assert.equal(r.length, 1); // A ganz belegt
  assert.equal(r[0].minuten, 45);
  assert.equal(r[0].ueberschneidungMinuten, 15);
  assert.deepEqual(r[0].intervalle, [[T(8), T(8, 30)], [T(8, 45), T(9)]]);
});

test('aufteilen und zusammenfuehren', () => {
  const [b] = bloeckeBilden({ tag: TAG, zuordnen, aktivitaeten: [akt(1, T(8), T(9), 'S')] });
  const [x, y] = aufteilen(b, T(8, 40));
  assert.equal(x.minuten, 40);
  assert.equal(y.minuten, 20);
  assert.notEqual(x.key, y.key);
  assert.deepEqual(aufteilen(b, T(7)), [b]);
  const z = zusammenfuehren({ ...y, mandantId: 2 }, x);
  assert.equal(z.minuten, 60);
  assert.equal(z.mandantId, 2); // Zuordnung des angeklickten Blocks
  assert.equal(z.start, T(8));
});

test('Zeiteintrag aus Block: ohne Fenstertitel, mit Beginn/Ende', () => {
  const [b] = bloeckeBilden({ tag: TAG, zuordnen, aktivitaeten: [akt(1, T(8), T(8, 35), 'S geheimer Titel')] });
  const e = eintragAusBlock(b, { taetigkeiten: [{ id: 10, name: 'Finanzbuchhaltung', leistung_id: 100 }], geraet: 'PC-BUERO' });
  assert.deepEqual(e, {
    mandantId: 1, taetigkeitId: 10, pendenzId: null, leistungId: 100, art: 'pauschal', datum: '2026-12-02', minuten: 35,
    beschreibung: 'Finanzbuchhaltung', startZeit: new Date(T(8)).toISOString(), endeZeit: new Date(T(8, 35)).toISOString(),
    beginn: new Date(T(8)).toISOString(), quelle: 'auto', geraet: 'PC-BUERO',
  });
  const intern = eintragAusBlock({ ...b, art: 'intern', mandantId: 5 }, {});
  assert.equal(intern.mandantId, null);
  assert.equal(intern.art, 'intern');
});

test('Tagessummen', () => {
  const b = bloeckeBilden({ tag: TAG, zuordnen, aktivitaeten: [akt(1, T(8), T(9), 'S'), akt(2, T(9), T(9, 30), 'X'), akt(3, T(9, 30), T(9, 40), 'Y', { ausgeschlossen: 1 })] });
  const s = tagesSummen(b.map((x) => (x.key === 'a3' ? { ...x, ausgeschlossen: true } : x)), [{ minuten: 30, art: 'intern' }, { minuten: 15, art: 'pauschal' }]);
  assert.equal(s.zugeordnet, 60);
  assert.equal(s.offen, 30);
  assert.equal(s.ignoriert, 10);
  assert.equal(s.bestaetigt, 45);
  assert.equal(s.intern, 30);
});

test('Kurz in der App nachsehen (ohne Pendenz) unterbricht den Block nicht; Pendenz geht in den Eintrag', () => {
  const z = (a) => {
    if (a.titel === 'APP') return { mandantId: null, taetigkeitId: 99, art: 'intern', appOhneKontext: true };
    if (a.titel === 'P') return { mandantId: 1, taetigkeitId: 10, art: 'pauschal', pendenzId: 25 };
    return zuordnen(a);
  };
  const b = bloeckeBilden({
    aktivitaeten: [akt(1, T(9), T(9, 20), 'S1'), akt(2, T(9, 20), T(9, 23), 'APP'), akt(3, T(9, 23), T(9, 40), 'S2'),
      akt(4, T(10), T(10, 30), 'P'), akt(5, T(10, 30), T(10, 45), 'APP')],
    zuordnen: z, tag: TAG,
  });
  assert.equal(b.length, 3);
  assert.equal(b[0].mandantId, 1);
  assert.equal(b[0].minuten, 40);
  assert.equal(b[1].pendenzId, 25);
  assert.equal(eintragAusBlock(b[1]).pendenzId, 25);
  // 15 Min. App ohne Pendenz bleiben ein eigener interner Block
  assert.equal(b[2].art, 'intern');
});

test('Eigene Beschreibung geht in den Eintrag, leer = Taetigkeit', () => {
  const [b] = bloeckeBilden({ tag: TAG, zuordnen, aktivitaeten: [akt(1, T(8), T(8, 35), 'S')] });
  const taetigkeiten = [{ id: 10, name: 'Finanzbuchhaltung' }];
  assert.equal(eintragAusBlock({ ...b, beschreibung: '  Kontoauszuege Maerz verbucht ' }, { taetigkeiten }).beschreibung, 'Kontoauszuege Maerz verbucht');
  assert.equal(eintragAusBlock({ ...b, beschreibung: '   ' }, { taetigkeiten }).beschreibung, 'Finanzbuchhaltung');
});
