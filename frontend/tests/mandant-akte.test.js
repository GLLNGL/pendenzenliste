import { test } from 'node:test';
import assert from 'node:assert/strict';
import { aktenHinweise, aktenKennzahlen, offeneZusatzleistungen } from '../src/lib/mandantAkte.js';

const heute = '2026-12-03';

test('offene Zusatzleistungen: nur Extra ohne Rapport, Zeitraum und Betrag', () => {
  const z = offeneZusatzleistungen([
    { art: 'extra', minuten: 60, stundenansatz_chf: 130, datum: '2026-09-20' },
    { art: 'extra', minuten: 30, stundenansatz_chf: 130, datum: '2026-11-02' },
    { art: 'extra', minuten: 90, stundenansatz_chf: 130, datum: '2026-10-01', rapport_id: 4 },
    { art: 'pauschal', minuten: 45, datum: '2026-11-03' },
  ]);
  assert.deepEqual(z, { anzahl: 2, minuten: 90, betrag: 195, von: '2026-09-20', bis: '2026-11-02' });
});

test('Kennzahlen: offen, ueberfaellig, Zeit dieser Monat', () => {
  const k = aktenKennzahlen({
    pendenzen: [{ faelligkeit: '2026-12-01' }, { faelligkeit: '2026-12-10' }, { faelligkeit: null }],
    eintraege: [{ datum: '2026-12-02', minuten: 50 }, { datum: '2026-11-30', minuten: 99 }, { datum: '2026-12-03', minuten: null }],
    extra: [],
    heute,
  });
  assert.equal(k.offen, 3);
  assert.equal(k.ueberfaellig, 1);
  assert.equal(k.minutenMonat, 50);
  assert.equal(k.zusatz.anzahl, 0);
});

test('Hinweise: Reihenfolge kritisch vor Warnung vor Info, mit Aktionen', () => {
  const kennzahlen = { ueberfaellig: 2, zusatz: { anzahl: 1, von: '2026-11-20', betrag: 65 } };
  const auswertung = {
    hinweise: [
      { typ: 'anstieg', stufe: 'info', text: 'Zeitaufwand +40 %' },
      { typ: 'pauschale', stufe: 'warnung', text: 'Pauschale überprüfen' },
      { typ: 'offen', stufe: 'warnung', text: 'doppelt' },
    ],
  };
  const p = aktenHinweise({ kennzahlen, auswertung, mandant: { aktiv: true }, onboardingOffen: 3, heute });
  assert.deepEqual(p.map((x) => x.key), ['ueberfaellig', 'zusatz', 'c-pauschale', 'c-anstieg', 'onboarding']);
  assert.equal(p.find((x) => x.key === 'zusatz').aktion, 'rapport');
  assert.equal(p.find((x) => x.key === 'c-pauschale').aktion, 'pauschale');
  assert.equal(p.find((x) => x.key === 'zusatz').detail, 'ältester vor 13 Tagen');
});

test('Hinweise: alte Zusatzleistungen kritisch, Interessent ohne Offerte', () => {
  const p = aktenHinweise({
    kennzahlen: { ueberfaellig: 0, zusatz: { anzahl: 2, von: '2026-08-01', betrag: 300 } },
    mandant: { potenziell: true, hatOfferte: false }, heute,
  });
  assert.equal(p[0].stufe, 'kritisch');
  assert.ok(p.some((x) => x.aktion === 'offerte'));
});
