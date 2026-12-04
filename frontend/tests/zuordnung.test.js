import { test } from 'node:test';
import assert from 'node:assert/strict';
import { zuordnen, istZugeordnet, regelVorschlag, musterPasst, mandantAusText, normalisiere, artVorschlagFuer } from '../src/lib/zuordnung.js';

const MANDANTEN = [
  { id: 1, name: 'Nordwind GmbH', kunden_nr: 'M-001', abacus_nr: '7001', aktiv: true },
  { id: 2, name: 'Beispiel Personal AG', kunden_nr: 'M-002', abacus_nr: '7002', email_domains: 'beispielpersonal.ch', aktiv: true },
  { id: 3, name: 'Müller Bau AG', kunden_nr: 'M-003', erkennung_stichworte: 'Baustelle Seefeld', aktiv: true },
  { id: 4, name: 'Alt AG', aktiv: false },
];
const TAETIGKEITEN = [
  { id: 10, code: '200', name: 'Finanzbuchhaltung', stichworte: 'Finanzbuchhaltung, FIBU, Buchungen', leistung_id: 100 },
  { id: 11, code: '220', name: 'Kreditorenbuchhaltung', stichworte: 'Kreditoren, KREDI', leistung_id: 102 },
  { id: 12, code: '300', name: 'Lohnbuchhaltung', stichworte: 'Lohn, Lohnabrechnung, Lohnlauf', leistung_id: 101 },
  { id: 13, code: '330', name: 'Personaladministration', stichworte: 'Personal, Arbeitsvertrag' },
  { id: 14, code: '500', name: 'Jahresabschluss', stichworte: 'Jahresabschluss, Abschluss, Bilanz' },
  { id: 15, code: '920', name: 'Kulanzleistungen', standard_art: 'kulanz' },
  { id: 16, code: 'I50', name: 'Weiterbildung', intern: true, standard_art: 'intern', stichworte: 'Webinar, Kurs' },
];
const PAUSCHALEN = { 1: [{ leistung_id: 100 }], 2: [{ leistung_id: 101 }] };
const ctx = (regeln = []) => ({ regeln, mandanten: MANDANTEN, taetigkeiten: TAETIGKEITEN, pauschalenFuer: (id) => PAUSCHALEN[id] ?? [] });

test('Beispiel Spezifikation: Excel-Datei Nordwind -> Nordwind / Jahresabschluss', () => {
  const z = zuordnen({ programm: 'EXCEL', titel: 'Nordwind GmbH – Jahresabschluss 2026.xlsx - Excel', datei: 'Nordwind GmbH – Jahresabschluss 2026.xlsx' }, ctx());
  assert.equal(z.mandantId, 1);
  assert.equal(z.taetigkeitId, 14);
  assert.equal(z.quelleMandant, 'text');
  // Jahresabschluss ist keine Pauschal-Leistung von Nordwind und hat keine Leistung -> Pauschale (Mandant hat Pauschalen)
  assert.equal(z.art, 'pauschal');
  assert.equal(istZugeordnet(z), true);
});

test('Beispiel Spezifikation: Mail Beispiel Personal -> Beispiel Personal AG / Lohnbuchhaltung (nicht Personaladministration)', () => {
  const z = zuordnen({ programm: 'OUTLOOK', titel: 'Beispiel Personal AG – Lohnabrechnung November - Nachricht (HTML)', mail_betreff: 'Beispiel Personal AG – Lohnabrechnung November' }, ctx());
  assert.equal(z.mandantId, 2);
  assert.equal(z.taetigkeitId, 12);
  assert.equal(z.art, 'pauschal'); // Lohn ist in der Pauschale von Beispiel Personal
});

test('Regel hat Vorrang und Prioritaet entscheidet', () => {
  const regeln = [
    { id: 1, prioritaet: 100, feld: 'stichwort', muster: 'Nordwind', mandant_id: 3, aktiv: true },
    { id: 2, prioritaet: 10, feld: 'datei', muster: 'Jahresabschluss 2026', mandant_id: 1, taetigkeit_id: 11, art: 'extra', aktiv: true },
  ];
  const z = zuordnen({ programm: 'EXCEL', datei: 'Nordwind GmbH – Jahresabschluss 2026.xlsx' }, ctx(regeln));
  assert.equal(z.regelId, 2);
  assert.equal(z.mandantId, 1);
  assert.equal(z.taetigkeitId, 11);
  assert.equal(z.art, 'extra');
});

test('inaktive Regel wird uebergangen; Ignorieren-Regel', () => {
  const regeln = [
    { id: 1, prioritaet: 1, feld: 'programm', muster: 'spotify', ignorieren: true, aktiv: true },
    { id: 2, prioritaet: 1, feld: 'stichwort', muster: 'Nordwind', mandant_id: 3, aktiv: false },
  ];
  assert.equal(zuordnen({ programm: 'Spotify', titel: 'Musik' }, ctx(regeln)).ignorieren, true);
  assert.equal(zuordnen({ programm: 'EXCEL', titel: 'Nordwind GmbH.xlsx - Excel' }, ctx(regeln)).mandantId, 1);
});

test('Abacus-Mandantennummer und -Modul', () => {
  const z = zuordnen({ programm: 'AbaClient', titel: 'Abacus 07002 Kreditoren', abacus_nr: '07002', abacus_modul: 'kredi' }, ctx());
  assert.equal(z.mandantId, 2);
  assert.equal(z.quelleMandant, 'abacus');
  assert.equal(z.taetigkeitId, 11);
  assert.equal(z.art, 'extra'); // Kreditoren nicht in der Pauschale von Beispiel Personal
});

test('Abacus-Regel ueber Mandantennummer', () => {
  const regeln = [{ id: 5, prioritaet: 1, feld: 'abacus_nr', muster: '7001', mandant_id: 1, aktiv: true }];
  assert.equal(zuordnen({ programm: 'AbaClient', abacus_nr: '007001' }, ctx(regeln)).regelId, 5);
});

test('Kontext-Mandant (Remote Desktop) und Stichworte/Domain', () => {
  const z = zuordnen({ programm: 'mstsc', titel: 'srv01 - Remotedesktopverbindung', kontext_mandant_id: 3 }, ctx());
  assert.equal(z.mandantId, 3);
  assert.equal(z.quelleMandant, 'kontext');
  assert.equal(zuordnen({ programm: 'msedge', seite: 'Baustelle Seefeld Pläne' }, ctx()).mandantId, 3);
  assert.equal(zuordnen({ programm: 'msedge', titel: 'Login beispielpersonal.ch' }, ctx()).mandantId, 2);
});

test('inaktive Mandanten werden nicht erkannt, interne Taetigkeit ohne Mandant', () => {
  assert.equal(zuordnen({ programm: 'EXCEL', titel: 'Alt AG Bilanz.xlsx - Excel' }, ctx()).mandantId, null);
  const z = zuordnen({ programm: 'msedge', seite: 'Webinar MWST-Praxis' }, ctx());
  assert.equal(z.art, 'intern');
  assert.equal(z.taetigkeitId, 16);
  assert.equal(istZugeordnet(z), true);
});

test('nicht zuordenbar', () => {
  const z = zuordnen({ programm: 'EXCEL', titel: 'Mappe1 - Excel' }, ctx());
  assert.equal(z.mandantId, null);
  assert.equal(istZugeordnet(z), false);
  assert.equal(zuordnen({ ausgeschlossen: true }, ctx()).ausgeschlossen, true);
});

test('Kulanz-Taetigkeit schlaegt Kulanz vor', () => {
  assert.equal(artVorschlagFuer({ mandantId: 1, taetigkeit: TAETIGKEITEN[5], pauschalenDesMandanten: [] }), 'kulanz');
});

test('Regelvorschlag (Lernen aus Korrektur)', () => {
  assert.deepEqual(regelVorschlag({ datei: 'Lohnliste Muster.xlsx' }, { mandantId: 3 }), {
    mandant_id: 3, taetigkeit_id: null, art: null, prioritaet: 50, gelernt: true, aktiv: true, feld: 'datei', muster: 'Lohnliste Muster',
  });
  assert.equal(regelVorschlag({ abacus_nr: '7003', datei: 'x.xlsx' }, { mandantId: 3 }).feld, 'abacus_nr');
  assert.equal(regelVorschlag({ titel: 'Mappe1' }, {}), null);
});

test('Muster: Text, Umlaute, Regex', () => {
  assert.equal(musterPasst('mueller', 'Müller Bau AG'), true);
  assert.equal(musterPasst('/^Lohn\\s+\\d{4}/', 'Lohn 2026 Dezember'), true);
  assert.equal(musterPasst('/(kaputt/', 'x'), false);
  assert.equal(normalisiere('Nordwind GmbH – Jahresabschluss_2026.xlsx'), 'nordwind gmbh - jahresabschluss 2026 xlsx');
  assert.equal(mandantAusText(normalisiere('Müller Bau Offerte'), MANDANTEN).mandant.id, 3);
});

test('Eigene App: offene Pendenz im Fenstertitel -> Mandant, Taetigkeit und Pendenz', async () => {
  const { appKontext } = await import('../src/lib/zuordnung.js');
  const T = [...TAETIGKEITEN, { id: 20, code: 'I90', name: 'Sonstige interne Tätigkeiten', intern: true, standard_art: 'intern' }];
  const c = { ...ctx(), taetigkeiten: T };
  const seite = 'Nordwind GmbH · Lohnlauf Dezember vorbereiten · #25 – Auftragsmanagement';
  assert.deepEqual(appKontext({ programm: 'msedge', seite }), { kontext: 'Nordwind GmbH · Lohnlauf Dezember vorbereiten · #25', pendenzId: 25, pendenzTitel: 'Lohnlauf Dezember vorbereiten' });
  const z = zuordnen({ programm: 'msedge', titel: `${seite} - Microsoft Edge`, seite }, c);
  assert.equal(z.mandantId, 1);
  assert.equal(z.pendenzId, 25);
  assert.equal(z.taetigkeitId, 12);
  assert.equal(z.pendenzTitel, 'Lohnlauf Dezember vorbereiten');
  assert.equal(z.quelleMandant, 'app');
  assert.equal(z.app, true);
  // Eine gelernte Regel auf den App-Titel darf die offene Pendenz nicht ueberstimmen.
  const regel = { id: 1, feld: 'titel', muster: 'Auftragsmanagement', mandant_id: 2, aktiv: true };
  assert.equal(zuordnen({ programm: 'msedge', titel: seite, seite }, { ...c, regeln: [regel] }).mandantId, 1);
});

test('Eigene App ohne offene Pendenz -> intern (I90), nicht als offener Einzelblock', () => {
  const T = [...TAETIGKEITEN, { id: 20, code: 'I90', name: 'Sonstige interne Tätigkeiten', intern: true, standard_art: 'intern' }];
  const z = zuordnen({ programm: 'msedge', titel: 'Auftragsmanagement - Microsoft Edge', seite: 'Auftragsmanagement' }, { ...ctx(), taetigkeiten: T });
  assert.equal(z.appOhneKontext, true);
  assert.equal(z.art, 'intern');
  assert.equal(z.taetigkeitId, 20);
  assert.equal(istZugeordnet(z), true);
  // Claude-Sitzung mit gleichem Namen ist nicht die App
  const c = zuordnen({ programm: 'claude', titel: 'Claude · Auftragsmanagement' }, { ...ctx(), taetigkeiten: T });
  assert.equal(c.appOhneKontext, false);
});
