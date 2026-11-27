import test from 'node:test';
import assert from 'node:assert/strict';
import { umsatzSchaetzen, umsatzVorschlag, npVorschlag, jasStunden } from '../src/lib/offertRechner.js';

const L = (id, name, extra = {}) => ({ id, name, aktiv: true, einheit: 'x', turnus: 'jaehrlich', ...extra });
const katalog = [
  L(1, 'Finanzbuchhaltung (Standard)', { turnus: 'monatlich' }), L(2, 'Finanzbuchhaltung (komplex)', { turnus: 'monatlich' }),
  L(3, 'Lohnbuchhaltung', { turnus: 'monatlich' }), L(4, 'Lohnausweise'),
  L(5, 'JAS – Kontenabstimmungen'), L(6, 'JAS – Lohnabstimmung (AHV, BVG, UVG, KTG)'), L(7, 'JAS – Abschlussbuchungen (Abgrenzungen)'),
  L(8, 'JAS – Jahresrechnung und Anhang'), L(9, 'JAS – Mandatsbetreuung und Rückfragen'),
  L(10, 'MWST-Abrechnung effektiv (Standard)'), L(11, 'MWST-Abrechnung effektiv (komplex)'), L(12, 'MWST-Abrechnung Saldosteuersatz'),
  L(13, 'Steuererklärung juristische Person'), L(14, 'Steuererklärung Einzelperson'), L(15, 'Steuererklärung Ehepaar / Partnerschaft'),
  L(16, 'Selbständige Erwerbstätigkeit / Hilfsblatt A'), L(17, 'Weitere Liegenschaft'), L(18, 'Expressbearbeitung'),
];
const menge = (v, name) => v.zeilen.find((z) => z.leistung.name.startsWith(name))?.menge;

test('Umsatz -> Belege, JAS und MWST (Beratung GmbH, 600k)', () => {
  const s = umsatzSchaetzen({ umsatz: "600'000", branche: 'beratung', rechtsform: 'gmbh', mitarbeitende: 3 });
  // 600k / 3000 = 200 Rechnungen, 160 Eingangsbelege, +25 % Bank = 450 / 12 = 37.5 -> 38
  assert.equal(s.debitoren, 200);
  assert.equal(s.kreditoren, 160);
  assert.equal(s.belegeMonat, 38);
  assert.equal(s.jasStunden, 16);
  assert.equal(s.mwst, 'saldo');
  const v = umsatzVorschlag(s, katalog);
  assert.deepEqual(v.fehlt, []);
  assert.equal(menge(v, 'Finanzbuchhaltung (Standard)'), 38);
  assert.equal(menge(v, 'Lohnbuchhaltung'), 3);
  assert.equal(menge(v, 'MWST-Abrechnung Saldosteuersatz'), 2);
  assert.equal(menge(v, 'Steuererklärung juristische Person'), 1);
  const jas = v.zeilen.filter((z) => z.leistung.name.startsWith('JAS')).reduce((x, z) => x + z.menge, 0);
  assert.equal(jas, 16);
});

test('MWST-Grenzen und Einzelfirma', () => {
  assert.equal(umsatzSchaetzen({ umsatz: 80000 }).mwst, 'keine');
  assert.equal(umsatzSchaetzen({ umsatz: 6000000 }).mwst, 'effektiv');
  assert.equal(umsatzSchaetzen({ umsatz: 6000000, mwst: 'saldo' }).mwst, 'effektiv');
  assert.equal(jasStunden(400000, 'einzelfirma'), 9);
  const s = umsatzSchaetzen({ umsatz: 150000, rechtsform: 'einzelfirma', mitarbeitende: 0 });
  const v = umsatzVorschlag(s, katalog);
  assert.equal(menge(v, 'Steuererklärung Einzelperson'), 1);
  assert.equal(menge(v, 'Selbständige Erwerbstätigkeit'), 1);
  assert.equal(menge(v, 'JAS – Lohnabstimmung'), undefined);
  assert.equal(menge(v, 'Lohnbuchhaltung'), undefined);
});

test('Komplexe Branche und fehlende Katalogeintraege', () => {
  const s = umsatzSchaetzen({ umsatz: 2000000, branche: 'kasse' });
  assert.equal(s.komplex, true);
  const v = umsatzVorschlag(s, katalog.filter((l) => l.id !== 2));
  assert.ok(v.fehlt.includes('Finanzbuchhaltung (komplex)'));
});

test('Steuererklaerung Privatperson nach Preisliste', () => {
  const v = npVorschlag({ grund: 'paar', lsWeitere: '2', express: 1, depot: 0 }, katalog);
  assert.deepEqual(v.zeilen.map((z) => [z.leistung.name, z.menge]), [
    ['Steuererklärung Ehepaar / Partnerschaft', 1], ['Weitere Liegenschaft', 2], ['Expressbearbeitung', 1],
  ]);
  assert.deepEqual(npVorschlag({ grund: 'einzel', zusatz: 2 }, katalog).fehlt, ['Besonderer Zusatzaufwand']);
});

test('Preisliste Privat: fehlende anlegen, abweichende aktualisieren', async () => {
  const { npPreislisteAbgleich, NP_PREISLISTE } = await import('../src/lib/offertRechner.js');
  const ansaetze = [{ id: 7, name: 'Buchhaltung', ist_standard: true }];
  const alle = npPreislisteAbgleich([], ansaetze);
  assert.equal(alle.length, NP_PREISLISTE.length);
  assert.ok(alle.every((a) => a.id === null && a.daten.stundenansatzId === 7 && a.daten.preisArt === 'fix'));
  const vorhanden = [
    { id: 1, name: 'Steuererklärung Einzelperson', einheit: 'Pauschale', turnus: 'jaehrlich', preis_art: 'fix', festpreis_pro_einheit: '250.00', aktiv: true },
    { id: 2, name: 'Expressbearbeitung', einheit: 'Zuschlag', turnus: 'jaehrlich', preis_art: 'fix', festpreis_pro_einheit: 150, aktiv: true },
  ];
  const r = npPreislisteAbgleich(vorhanden, ansaetze);
  assert.equal(r.length, NP_PREISLISTE.length - 1);
  assert.equal(r.find((a) => a.id === 2).daten.festpreisProEinheit, 200);
});

test('Leistungen nach Themen gruppiert', async () => {
  const { nachGruppen } = await import('../src/lib/preise.js');
  const g = nachGruppen(katalog.concat([L(99, 'Beratung (allgemein)'), L(98, 'Spezialauftrag')]));
  assert.deepEqual(g.map((x) => x.name), [
    'Finanzbuchhaltung', 'Lohnbuchhaltung', 'MWST', 'Jahresabschluss', 'Steuern Unternehmen',
    'Steuererklärung Privatpersonen', 'Controlling & Beratung', 'Weitere Leistungen',
  ]);
  assert.equal(g.find((x) => x.name === 'Jahresabschluss').leistungen.length, 5);
  assert.equal(g.find((x) => x.name === 'Steuererklärung Privatpersonen').leistungen.length, 5);
});
