import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  monateUeberlappung, kostensatzFuer, sollArbeitsMinuten, arbeitstage, kostenImZeitraum, ampelMarge,
  mandatSummen, summenAddieren, kennzahlen, hinweise, mandateAuswerten, zeitKennzahlen, letzteMonate, monatGrenzen,
} from '../src/lib/controlling.js';

// Kostensaetze aus der Spezifikation (Abschnitt 10). Personen-IDs frei gewaehlt.
const KOSTENSAETZE = [
  { mitarbeiter_id: 1, gueltig_ab: '2026-01-01', gueltig_bis: null, pensum: 100, vollzeit_stunden_woche: 42, kostensatz: 98.09, mindestansatz: 130.79 },
  { mitarbeiter_id: 2, gueltig_ab: '2026-01-01', gueltig_bis: null, pensum: 60, vollzeit_stunden_woche: 42, kostensatz: 72.55, mindestansatz: 96.73 },
];
const LEISTUNGEN = [{ id: 10, name: 'Finanzbuchhaltung (Standard)', turnus: 'monatlich', minuten_pro_einheit: 3, stundenansatz_id: 1 }];
const ANSAETZE = [{ id: 1, name: 'Standard', chf_pro_stunde: 130, ist_standard: true }];
const MODULE = [{ id: 5, name: 'Finanzbuchhaltung Medium', chf_pro_monat: 105, einkaufspreis_pro_monat: 70 }];
const MANDANT = { id: 1, name: 'Nordwind GmbH', zielmarge: 25, soll_stunden_monat: null };

function beispielNovember() {
  return {
    mandant: MANDANT,
    pauschalen: [
      { mandant_id: 1, leistung_id: 10, menge: 100, betrag_monat: 1000, gueltig_ab: '2026-01-01', gueltig_bis: null },
      { mandant_id: 1, abacus_modul_id: 5, betrag_monat: 105, einkauf_monat: 80, gueltig_ab: '2026-01-01', gueltig_bis: null },
    ],
    kosten: [{ mandant_id: 1, bezeichnung: 'Fremdleistung', betrag: 50, turnus: 'einmalig', gueltig_ab: '2026-11-10' }],
    eintraege: [
      { mandant_id: 1, mitarbeiter_id: 1, datum: '2026-11-05', minuten: 600, art: 'pauschal', leistung_id: 10 },
      { mandant_id: 1, mitarbeiter_id: 2, datum: '2026-11-12', minuten: 120, art: 'extra', stundenansatz_chf: 130, leistung_id: 10 },
      { mandant_id: 1, mitarbeiter_id: 1, datum: '2026-11-20', minuten: 30, art: 'intern' }, // zaehlt nicht zum Mandat
      { mandant_id: 1, mitarbeiter_id: 1, datum: '2026-10-31', minuten: 999, art: 'pauschal' }, // ausserhalb
    ],
    module: MODULE, leistungen: LEISTUNGEN, ansaetze: ANSAETZE,
    kostensatz: kostensatzFuer(KOSTENSAETZE),
  };
}

test('Monatsanteile: volle Monate = 1, angebrochene nach Kalendertagen', () => {
  assert.equal(monateUeberlappung({ gueltig_ab: '2026-01-01' }, '2026-11-01', '2026-11-30'), 1);
  assert.equal(monateUeberlappung({ gueltig_ab: '2026-01-01' }, '2026-02-01', '2026-02-28'), 1);
  assert.equal(monateUeberlappung({ gueltig_ab: '2026-11-16' }, '2026-11-01', '2026-11-30'), 0.5);
  assert.equal(monateUeberlappung({ gueltig_ab: '2026-01-01', gueltig_bis: '2026-03-31' }, '2026-01-01', '2026-12-31'), 3);
  assert.equal(monateUeberlappung({ gueltig_ab: '2027-01-01' }, '2026-01-01', '2026-12-31'), 0);
});

test('Kostensatz: historisch korrekt ab Gueltigkeitsdatum', () => {
  const saetze = [
    { mitarbeiter_id: 1, gueltig_ab: '2026-01-01', gueltig_bis: '2026-06-30', kostensatz: 98.09 },
    { mitarbeiter_id: 1, gueltig_ab: '2026-07-01', gueltig_bis: null, kostensatz: 105 },
  ];
  const satz = kostensatzFuer(saetze);
  assert.equal(satz(1, '2026-06-30'), 98.09);
  assert.equal(satz(1, '2026-07-01'), 105);
  assert.equal(satz(1, '2025-12-31'), null);
  assert.equal(satz(2, '2026-07-01'), null);
  // Ueberlappung ohne gueltig_bis: der juengere Satz gilt.
  const offen = kostensatzFuer([{ mitarbeiter_id: 1, gueltig_ab: '2026-01-01', kostensatz: 90 }, { mitarbeiter_id: 1, gueltig_ab: '2026-09-01', kostensatz: 100 }]);
  assert.equal(offen(1, '2026-08-31'), 90);
  assert.equal(offen(1, '2026-09-15'), 100);
});

test('Personalkosten verwenden den Satz am Datum des Eintrags', () => {
  const saetze = [
    { mitarbeiter_id: 1, gueltig_ab: '2026-01-01', gueltig_bis: '2026-06-30', kostensatz: 100 },
    { mitarbeiter_id: 1, gueltig_ab: '2026-07-01', kostensatz: 120 },
  ];
  const s = mandatSummen({
    mandant: MANDANT, pauschalen: [], kostensatz: kostensatzFuer(saetze), von: '2026-06-01', bis: '2026-07-31',
    eintraege: [
      { mandant_id: 1, mitarbeiter_id: 1, datum: '2026-06-15', minuten: 60, art: 'pauschal' },
      { mandant_id: 1, mitarbeiter_id: 1, datum: '2026-07-15', minuten: 60, art: 'pauschal' },
      { mandant_id: 1, mitarbeiter_id: 9, datum: '2026-07-15', minuten: 30, art: 'pauschal' }, // ohne Satz
    ],
  });
  assert.equal(s.personalkosten, 220);
  assert.equal(s.ohneKostensatzMinuten, 30);
});

test('Soll-Arbeitszeit aus Pensum und Vollzeit-Wochenstunden', () => {
  assert.equal(arbeitstage('2026-11-01', '2026-11-30'), 21);
  assert.equal(sollArbeitsMinuten(KOSTENSAETZE, 1, '2026-11-01', '2026-11-30'), 21 * 42 / 5 * 60);
  assert.equal(sollArbeitsMinuten(KOSTENSAETZE, 2, '2026-11-01', '2026-11-30'), Math.round(21 * 42 * 0.6 / 5 * 60));
});

test('Weitere Kosten: einmalig am Datum, monatlich anteilig', () => {
  assert.equal(kostenImZeitraum({ betrag: 50, turnus: 'einmalig', gueltig_ab: '2026-11-10' }, '2026-11-01', '2026-11-30'), 50);
  assert.equal(kostenImZeitraum({ betrag: 50, turnus: 'einmalig', gueltig_ab: '2026-10-10' }, '2026-11-01', '2026-11-30'), 0);
  assert.equal(kostenImZeitraum({ betrag: 40, turnus: 'monatlich', gueltig_ab: '2026-01-01' }, '2026-01-01', '2026-06-30'), 240);
});

test('Nachkalkulation nach Spez. 14 (Beispiel mit nachvollziehbaren Zahlen)', () => {
  const s = mandatSummen({ ...beispielNovember(), von: '2026-11-01', bis: '2026-11-30' });
  const k = kennzahlen(s, 25);
  assert.equal(k.minuten, 720);
  assert.equal(k.personalkosten, 1126); // 10 h x 98.09 + 2 h x 72.55
  assert.equal(k.honorarPauschal, 1000);
  assert.equal(k.zusatz, 260); // 2 h x 130
  assert.equal(k.zusatzOffen, 260);
  assert.equal(k.lizenzUmsatz, 105);
  assert.equal(k.lizenzKosten, 80); // einkauf_monat vor Katalog-Einkaufspreis
  assert.equal(k.weitereKosten, 50);
  assert.equal(k.umsatz, 1365);
  assert.equal(k.kosten, 1256);
  assert.equal(k.gewinn, 109);
  assert.equal(k.marge, 7.99);
  assert.equal(k.dienstUmsatz, 1260);
  assert.equal(k.dienstGewinn, 84);
  assert.equal(k.dienstMarge, 6.67);
  assert.equal(k.lizenzErgebnis, 25);
  assert.equal(k.realisierterSatz, 105); // 1260 / 12 h
  assert.equal(k.erforderlichesHonorar, 1568); // (1126 + 50) / 0.75
  assert.equal(k.honorarLuecke, 308);
  assert.equal(k.erforderlichePauschaleMonat, 1308); // 1568 - 260 Zusatz
  assert.equal(k.ampel, 'orange');
  assert.equal(k.sollMinuten, 300); // 100 Belege x 3 Min.
  assert.equal(k.abweichungMinuten, 420);
  assert.equal(k.abweichungProzent, 140);
  const fibu = k.leistungen.find((l) => l.leistungId === 10);
  assert.equal(fibu.istMinuten, 720);
  assert.equal(fibu.sollMinuten, 300);
  assert.equal(fibu.honorar, 1000);
});

test('Lizenzkosten: ohne einkauf_monat gilt der Einkaufspreis aus dem Modulkatalog', () => {
  const b = beispielNovember();
  b.pauschalen[1] = { ...b.pauschalen[1], einkauf_monat: null };
  const k = kennzahlen(mandatSummen({ ...b, von: '2026-11-01', bis: '2026-11-30' }));
  assert.equal(k.lizenzKosten, 70);
});

test('Historische Honoraraenderung: alte und neue Pauschale je nach Monat', () => {
  const pauschalen = [
    { mandant_id: 1, leistung_id: 10, menge: 100, betrag_monat: 1000, gueltig_ab: '2026-01-01', gueltig_bis: '2026-06-30' },
    { mandant_id: 1, leistung_id: 10, menge: 100, betrag_monat: 1200, gueltig_ab: '2026-07-01', gueltig_bis: null },
  ];
  const basis = { mandant: MANDANT, pauschalen, eintraege: [], leistungen: LEISTUNGEN, kostensatz: () => null };
  assert.equal(kennzahlen(mandatSummen({ ...basis, ...monatGrenzen('2026-06') })).honorarPauschal, 1000);
  assert.equal(kennzahlen(mandatSummen({ ...basis, ...monatGrenzen('2026-07') })).honorarPauschal, 1200);
  assert.equal(kennzahlen(mandatSummen({ ...basis, von: '2026-01-01', bis: '2026-12-31' })).honorarPauschal, 13200);
  // Pauschale beginnt Mitte Monat -> anteilig.
  const mitte = [{ mandant_id: 1, leistung_id: 10, menge: 100, betrag_monat: 1000, gueltig_ab: '2026-11-16' }];
  assert.equal(kennzahlen(mandatSummen({ ...basis, pauschalen: mitte, ...monatGrenzen('2026-11') })).honorarPauschal, 500);
});

test('Soll-Stunden am Mandanten haben Vorrang vor der Planzeit der Pauschalen', () => {
  const b = beispielNovember();
  const k = kennzahlen(mandatSummen({ ...b, mandant: { ...MANDANT, soll_stunden_monat: 8 }, von: '2026-10-01', bis: '2026-11-30' }));
  assert.equal(k.sollMinuten, 8 * 60 * 2);
});

test('Ampel nach Spez. 15', () => {
  assert.equal(ampelMarge(25), 'gruen');
  assert.equal(ampelMarge(40), 'gruen');
  assert.equal(ampelMarge(24.99), 'gelb');
  assert.equal(ampelMarge(10), 'gelb');
  assert.equal(ampelMarge(9.99), 'orange');
  assert.equal(ampelMarge(0), 'orange');
  assert.equal(ampelMarge(-0.01), 'rot');
  assert.equal(ampelMarge(null), null);
});

test('Kosten ohne Honorar: Marge -100 %, Ampel rot', () => {
  const k = kennzahlen(mandatSummen({
    mandant: MANDANT, pauschalen: [], kostensatz: () => 100, von: '2026-11-01', bis: '2026-11-30',
    eintraege: [{ mandant_id: 1, mitarbeiter_id: 1, datum: '2026-11-03', minuten: 60, art: 'nicht_verrechenbar' }],
  }));
  assert.equal(k.dienstMarge, -100);
  assert.equal(k.ampel, 'rot');
  assert.equal(k.marge, null);
});

test('Kulanz: Wert separat ausgewiesen, belastet die Kosten, kein Umsatz', () => {
  const k = kennzahlen(mandatSummen({
    mandant: MANDANT, pauschalen: [], kostensatz: () => 100, von: '2026-11-01', bis: '2026-11-30',
    eintraege: [{ mandant_id: 1, mitarbeiter_id: 1, datum: '2026-11-03', minuten: 90, art: 'kulanz', stundenansatz_chf: 130 }],
  }));
  assert.equal(k.kulanzWert, 195);
  assert.equal(k.personalkosten, 150);
  assert.equal(k.umsatz, 0);
});

test('Rollierend: Summen mehrerer Monate statt Durchschnitt der Margen', () => {
  const basis = { mandant: MANDANT, leistungen: LEISTUNGEN, kostensatz: () => 100, pauschalen: [{ mandant_id: 1, leistung_id: 10, menge: 0, betrag_monat: 1000, gueltig_ab: '2026-01-01' }] };
  // Oktober: 15 h (Jahresabschluss), November: 2 h.
  const okt = mandatSummen({ ...basis, ...monatGrenzen('2026-10'), eintraege: [{ mandant_id: 1, mitarbeiter_id: 1, datum: '2026-10-10', minuten: 900, art: 'pauschal' }] });
  const nov = mandatSummen({ ...basis, ...monatGrenzen('2026-11'), eintraege: [{ mandant_id: 1, mitarbeiter_id: 1, datum: '2026-11-10', minuten: 120, art: 'pauschal' }] });
  assert.equal(kennzahlen(okt).dienstMarge, -50);
  assert.equal(kennzahlen(nov).dienstMarge, 80);
  const zwei = kennzahlen(summenAddieren([okt, nov]));
  assert.equal(zwei.honorarPauschal, 2000);
  assert.equal(zwei.personalkosten, 1700);
  assert.equal(zwei.dienstMarge, 15);
});

test('Hinweise: Zielmarge einmalig vs. strukturell, Soll ueberschritten, Anstieg', () => {
  const basis = { mandant: MANDANT, leistungen: LEISTUNGEN, kostensatz: () => 100, pauschalen: [{ mandant_id: 1, leistung_id: 10, menge: 100, betrag_monat: 1000, gueltig_ab: '2026-01-01' }] };
  const monat = (mo, minuten) => mandatSummen({ ...basis, ...monatGrenzen(mo), eintraege: [{ mandant_id: 1, mitarbeiter_id: 1, datum: `${mo}-10`, minuten, art: 'pauschal' }] });
  // Fuenf gute Monate (4 h = 60 % Marge), dann ein schlechter (9 h = 10 % Marge).
  const einmalig = [...letzteMonate('2026-10', 5).map((m) => monat(m, 240)), monat('2026-11', 540)];
  const h1 = hinweise(einmalig, { zielmarge: 25 });
  const ziel1 = h1.find((h) => h.typ === 'zielmarge');
  assert.equal(ziel1.art, 'einmalig');
  assert.ok(h1.find((h) => h.typ === 'soll')); // 9 h statt 5 h
  assert.ok(h1.find((h) => h.typ === 'anstieg'));
  assert.ok(!h1.find((h) => h.typ === 'verlust'));
  // Sechs Monate mit Verlust (12 h = -20 %): strukturell, Pauschale pruefen.
  const strukturell = letzteMonate('2026-11', 6).map((m) => monat(m, 720));
  const h2 = hinweise(strukturell, { zielmarge: 25 });
  assert.equal(h2.find((h) => h.typ === 'zielmarge').art, 'strukturell');
  assert.ok(h2.find((h) => h.typ === 'verlust'));
  const pauschale = h2.find((h) => h.typ === 'pauschale');
  assert.match(pauschale.text, /CHF 1600\/Mt\./); // 1200 / 0.75
});

test('Hinweise: wiederholt nicht verrechneter Aufwand und alte offene Zusatzleistungen', () => {
  const basis = { mandant: MANDANT, kostensatz: () => 100, pauschalen: [{ mandant_id: 1, leistung_id: 10, menge: 0, betrag_monat: 5000, gueltig_ab: '2026-01-01' }] };
  const monat = (mo, art) => mandatSummen({ ...basis, ...monatGrenzen(mo), eintraege: [{ mandant_id: 1, mitarbeiter_id: 1, datum: `${mo}-10`, minuten: 60, art }] });
  const reihe = [monat('2026-09', 'kulanz'), monat('2026-10', 'pauschal'), monat('2026-11', 'nicht_verrechenbar')];
  const h = hinweise(reihe, { zielmarge: 25, offeneExtraAlt: 390 });
  assert.ok(h.find((x) => x.typ === 'zusatz'));
  assert.match(h.find((x) => x.typ === 'offen').text, /390\.00/);
});

test('mandateAuswerten: alle Mandanten, 12-Monats-Verlauf und Hinweise', () => {
  const b = beispielNovember();
  const zeilen = mandateAuswerten({
    mandanten: [MANDANT, { id: 2, name: 'Ohne Daten AG' }], eintraege: b.eintraege, pauschalen: b.pauschalen, module: MODULE,
    kosten: b.kosten, kostensaetze: KOSTENSAETZE, leistungen: LEISTUNGEN, ansaetze: ANSAETZE,
    zeitraum: monatGrenzen('2026-11'), reiheBis: '2026-11', heute: '2026-12-03',
  });
  assert.equal(zeilen.length, 1);
  const z = zeilen[0];
  assert.equal(z.name, 'Nordwind GmbH');
  assert.equal(z.dienstMarge, 6.67);
  assert.equal(z.verlauf.length, 12);
  assert.equal(z.verlauf[11].monat, '2026-11');
  assert.equal(z.verlauf[10].minuten, 999); // Oktober
  assert.ok(z.hinweise.find((h) => h.typ === 'zielmarge'));
  assert.ok(z.hinweise.find((h) => h.typ === 'soll'));
  assert.equal(z.rollierend[3].honorarPauschal, 3000);
});

test('Dashboard-Zeitkennzahlen: Mandat/intern, Auslastung, Verteilungen', () => {
  const eintraege = [
    { mitarbeiter_id: 1, datum: '2026-11-02', minuten: 300, art: 'pauschal', mandant_id: 1, mandanten: { name: 'Nordwind GmbH' }, taetigkeiten: { code: '200', name: 'Finanzbuchhaltung' }, mitarbeitende: { name: 'Person A' } },
    { mitarbeiter_id: 1, datum: '2026-11-02', minuten: 60, art: 'kulanz', stundenansatz_chf: 130, mandant_id: 1, mandanten: { name: 'Nordwind GmbH' }, mitarbeitende: { name: 'Person A' } },
    { mitarbeiter_id: 2, datum: '2026-11-03', minuten: 120, art: 'intern', mitarbeitende: { name: 'Person B' } },
    { mitarbeiter_id: 2, datum: '2026-11-03', minuten: null, art: 'pauschal' }, // laufender Timer
  ];
  const k = zeitKennzahlen({ eintraege, kostensaetze: KOSTENSAETZE, von: '2026-11-02', bis: '2026-11-02' });
  assert.equal(k.gesamt, 480);
  assert.equal(k.mandat, 360);
  assert.equal(k.intern, 120);
  assert.equal(k.kulanzWert, 130);
  assert.equal(k.kosten, 588.54); // 6 h x 98.09
  // Soll 2.11.: Person A 8.4 h + Person B 5.04 h = 806.4 Min.
  assert.equal(k.sollMinuten, 806);
  assert.equal(k.auslastung, 44.67);
  assert.equal(k.proMandant[0].name, 'Nordwind GmbH');
  assert.equal(k.proPerson.length, 2);
  assert.equal(k.proTaetigkeit[0].name, '200 Finanzbuchhaltung');
});

test('Export: interner Kostensatz und kalkulatorische Kosten je Datum', async () => {
  const { exportZeilen } = await import('../src/lib/zeitexport.js');
  const saetze = [
    { mitarbeiter_id: 1, gueltig_ab: '2026-01-01', gueltig_bis: '2026-06-30', kostensatz: 98.09 },
    { mitarbeiter_id: 1, gueltig_ab: '2026-07-01', kostensatz: 105 },
  ];
  const zeilen = exportZeilen([
    { id: 1, datum: '2026-06-30', minuten: 90, art: 'pauschal', mitarbeiter_id: 1 },
    { id: 2, datum: '2026-07-01', minuten: 90, art: 'pauschal', mitarbeiter_id: 1 },
  ], { kostensatzFuer: kostensatzFuer(saetze) });
  assert.equal(zeilen[0].kostensatz, 98.09);
  assert.equal(zeilen[0].kosten, 147.14); // 1.5 h x 98.09 = 147.135
  assert.equal(zeilen[1].kostensatz, 105);
  assert.equal(zeilen[1].kosten, 157.5);
});
