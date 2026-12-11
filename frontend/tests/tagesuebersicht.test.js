import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  bloeckeBilden, belegteIntervalle, ueberschneidungenAbziehen, aufteilen, zusammenfuehren, eintragAusBlock,
  bestaetigbar, tagesSummen, abziehen, normalisiereIntervalle, minutenVon, beschreibungenVorschlagen, bestaetigteGruppieren,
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

test('Beschreibung vorschlagen: Pendenz, Rueckkehr-Notiz, gleiche Arbeit heute', () => {
  const bloecke = [
    { key: 'a1', mandantId: 1, taetigkeitId: 10, pendenzTitel: 'JAS 2025 finalisieren' },
    { key: 'a2', mandantId: 2, taetigkeitId: 12 },
    { key: 'a3', mandantId: 1, taetigkeitId: 10 },
    { key: 'i4', mandantId: null, taetigkeitId: 20, notiz: 'Anruf Herr Muster' },
    { key: 'a5', mandantId: 3, taetigkeitId: 10, beschreibung: 'eigener Text' },
  ];
  const bestaetigt = [{ mandant_id: 2, taetigkeit_id: 12, beschreibung: 'Telko EBICS', start_zeit: new Date(T(8)).toISOString() }];
  const r = beschreibungenVorschlagen(bloecke, bestaetigt, [{ id: 12, name: 'Mandatsadministration' }]);
  assert.equal(r[0].beschreibung, 'JAS 2025 finalisieren');
  assert.equal(r[0].beschreibungVorschlag, true);
  assert.equal(r[1].beschreibung, 'Telko EBICS');
  assert.equal(r[2].beschreibung, 'JAS 2025 finalisieren'); // nach der Pause dieselbe Arbeit
  assert.equal(r[3].beschreibung, 'Anruf Herr Muster');
  assert.equal(r[4].beschreibung, 'eigener Text');
  assert.equal(r[4].beschreibungVorschlag, undefined);
});

test('Bestaetigte Eintraege derselben Arbeit werden zusammengefasst', () => {
  const e = (id, h, m, min, extra) => ({ id, start_zeit: new Date(T(h, m)).toISOString(), minuten: min, mandant_id: 1, taetigkeit_id: 500, art: 'pauschal', taetigkeiten: { name: 'Jahresabschluss' }, ...extra });
  const g = bestaetigteGruppieren([
    e(1, 8, 38, 39, { beschreibung: 'JAS 2025 finalisieren' }),
    e(2, 9, 32, 24, { mandant_id: 2, taetigkeit_id: 100, beschreibung: 'Telko' }),
    e(3, 14, 17, 9, { beschreibung: 'JAS 2025 finalisieren' }),
    e(4, 14, 27, 25, { beschreibung: 'jas 2025 finalisieren' }),
    e(5, 15, 15, 120, { beschreibung: 'Jahresabschluss' }), // nur Taetigkeit -> ohne eigenen Text
    e(6, 16, 0, 10, { beschreibung: 'Anderes Thema' }),
    e(7, 17, 0, null, {}), // laeuft
  ]);
  assert.equal(g.length, 4);
  assert.deepEqual(g[0].eintraege.map((x) => x.id), [1, 3, 4, 5]);
  assert.equal(g[0].minuten, 193);
  assert.equal(g[0].text, 'JAS 2025 finalisieren');
  assert.equal(g[2].text, 'Anderes Thema');
  assert.equal(g[3].laeuft, true);
});

import { pendenzenZuordnen, bloeckeBilden as bloeckeBilden2, umordnen as umordnen2 } from '../src/lib/tagesuebersicht.js';

test('pendenzenZuordnen: zeitnah erfasste Zeit mit Pendenz desselben Mandanten gibt Pendenz und Verrechnung vor', () => {
  const M = 60000;
  const block = { typ: 'aktiv', mandantId: 5, pendenzId: null, art: 'extra', start: 100 * M, ende: 104 * M, details: [] };
  const zeitnah = [
    { mandant_id: 5, pendenz_id: 9, titel: 'Zahlungslauf erstellen', art: 'pauschal', start: 90 * M, ende: 100 * M },
    { mandant_id: 6, pendenz_id: 3, titel: 'Fremd', art: 'extra', start: 100 * M, ende: 104 * M },
  ];
  const [r] = pendenzenZuordnen([block], [{ id: 1, titel: 'Etwas anderes', mandant_id: 5, verrechnung: 'extra' }], zeitnah);
  assert.equal(r.pendenzId, 9);
  assert.equal(r.art, 'pauschal');
  const [weit] = pendenzenZuordnen([{ ...block, start: 300 * M, ende: 304 * M }], [], zeitnah);
  assert.equal(weit.pendenzId ?? null, null);
});

test('pendenzenZuordnen: eine einzelne geplante Pendenz ohne Wortbezug wird nicht geraten', () => {
  const block = { typ: 'aktiv', mandantId: 5, pendenzId: null, art: 'pauschal', start: 0, ende: 1, details: [{ text: 'Fakturen erfassen', ms: 1 }] };
  const [r] = pendenzenZuordnen([block], [{ id: 9, titel: 'Löhne auswerten', mandant_id: 5, verrechnung: 'extra' }]);
  assert.equal(r.pendenzId ?? null, null);
});

test('pendenzenZuordnen: mehrere Kandidaten nach Woertern der erkannten Fenster, sonst keine', () => {
  const pendenzen = [
    { id: 1, titel: 'Lohnabrechnung erstellen', mandant_id: 5, verrechnung: 'pauschal' },
    { id: 2, titel: 'Kreditorenbelege bearbeiten', mandant_id: 5, verrechnung: 'extra' },
  ];
  const mit = { typ: 'aktiv', mandantId: 5, art: null, details: [{ text: 'Kreditorenbelege erfassen/korrigieren', ms: 1 }] };
  const ohne = { typ: 'aktiv', mandantId: 5, art: null, details: [{ text: 'Posteingang', ms: 1 }] };
  assert.equal(pendenzenZuordnen([mit], pendenzen)[0].pendenzId, 2);
  assert.equal(pendenzenZuordnen([ohne], pendenzen)[0].pendenzId ?? null, null);
});

test('bloeckeBilden: minBlockMin blendet sehr kurze Bloecke aus', () => {
  const MINUTE = 60000;
  const akt = (id, s, e) => ({ id, start: s * MINUTE, ende: e * MINUTE, programm: 'x', status: 'offen' });
  const zuordnen = () => ({ mandantId: 1, taetigkeitId: 1, art: 'extra' });
  const b = bloeckeBilden2({ aktivitaeten: [akt(1, 0, 1), akt(2, 100, 110)], zuordnen, kurzMs: 0, lueckeMs: 0, minBlockMin: 2 });
  assert.equal(b.length, 1);
  assert.equal(b[0].minuten, 10);
});

test('umordnen: pendenzId null entfernt die Zuordnung', () => {
  assert.equal(umordnen2({ mandantId: 1, pendenzId: 7 }, { pendenzId: null }).pendenzId, null);
});

import { pausenSumme } from '../src/lib/tagesuebersicht.js';

test('pausenSumme: nur Entscheid «Pause», auf den Tag begrenzt', () => {
  const M = 60000;
  const tag = { von: 0, bis: 1000 * M };
  const r = pausenSumme([
    { entscheid: 'pause', start: 10 * M, ende: 25 * M },
    { entscheid: 'pause', start: 990 * M, ende: 1010 * M },
    { entscheid: 'telefonat', start: 30 * M, ende: 60 * M },
    { entscheid: null, start: 70 * M, ende: 80 * M },
  ], tag);
  assert.equal(r.minuten, 25);
  assert.equal(r.anzahl, 2);
});
