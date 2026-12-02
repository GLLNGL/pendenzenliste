import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, readFileSync, readdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { randomBytes } from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import http from 'node:http';
import { Segmentierer, musterPasst } from '../src/erfassung/segmente.js';
import { merkmale, dateiAusTitel, mailBetreffAusTitel, abacusAusTitel, seitentitelAusTitel } from '../src/erfassung/merkmale.js';
import { verschluessele, entschluessele, ladeOderErzeugeSchluessel } from '../src/erfassung/krypto.js';
import { ErfassungsSpeicher } from '../src/erfassung/speicher.js';
import { ErfassungsDienst } from '../src/erfassung/dienst.js';
import { erstelleApp } from '../src/app.js';

const MIN = 60000;
const T0 = new Date(2026, 11, 2, 8, 0, 0).getTime(); // 02.12.2026 08:00 lokal

function abfragen(seg, liste) {
  return liste.flatMap((a) => seg.abfrage(a));
}
function enden(ereignisse) {
  return ereignisse.filter((e) => e.typ === 'abschnitt_ende').map((e) => e.abschnitt);
}

describe('Segmentierer', () => {
  test('gleiches Fenster ergibt einen Abschnitt, Wechsel einen neuen', () => {
    const s = new Segmentierer({ inaktivGrenzeMs: 5 * MIN });
    const ev = abfragen(s, [
      { zeit: T0, programm: 'EXCEL', titel: 'A.xlsx - Excel', leerlaufMs: 0 },
      { zeit: T0 + 2000, programm: 'EXCEL', titel: 'A.xlsx - Excel', leerlaufMs: 0 },
      { zeit: T0 + 4000, programm: 'OUTLOOK', titel: 'Posteingang', leerlaufMs: 0 },
    ]);
    const e = enden(ev);
    assert.equal(e.length, 1);
    assert.equal(e[0].programm, 'EXCEL');
    assert.equal(e[0].start, T0);
    assert.equal(e[0].ende, T0 + 4000);
    assert.equal(s.abschnitt.programm, 'OUTLOOK');
  });

  test('Inaktivitaet: Abschnitt endet bei der letzten Eingabe, nicht bei Erreichen der Grenze', () => {
    const s = new Segmentierer({ inaktivGrenzeMs: 5 * MIN, lueckeMs: MIN });
    const liste = [];
    for (let t = 0; t <= 10 * MIN; t += 30000) {
      // Letzte Eingabe um 08:02, danach nichts mehr bis 08:10
      liste.push({ zeit: T0 + t, programm: 'EXCEL', titel: 'A', leerlaufMs: t <= 2 * MIN ? 0 : t - 2 * MIN });
    }
    const ev = abfragen(s, liste);
    const ab = enden(ev);
    assert.equal(ab.length, 1);
    assert.equal(ab[0].ende, T0 + 2 * MIN);
    const beginn = ev.find((e) => e.typ === 'inaktiv_beginn');
    assert.equal(beginn.start, T0 + 2 * MIN);
    // Rueckkehr um 08:20
    const zurueck = s.abfrage({ zeit: T0 + 20 * MIN, programm: 'EXCEL', titel: 'A', leerlaufMs: 1000 });
    const ende = zurueck.find((e) => e.typ === 'inaktiv_ende');
    assert.ok(ende);
    assert.equal(ende.start, T0 + 2 * MIN);
    // keine Abfragen zwischen 08:10 und 08:20 -> Luecke; Inaktivitaet bleibt dieselbe
    assert.equal(ende.ende, T0 + 20 * MIN - 1000);
    assert.equal(zurueck.find((e) => e.typ === 'abschnitt_start').abschnitt.start, T0 + 20 * MIN - 1000);
  });

  test('kurzer Leerlauf unter der Grenze bleibt Arbeitszeit', () => {
    const s = new Segmentierer({ inaktivGrenzeMs: 5 * MIN, lueckeMs: 10 * MIN });
    const ev = abfragen(s, [
      { zeit: T0, programm: 'X', titel: 'A', leerlaufMs: 0 },
      { zeit: T0 + 4 * MIN, programm: 'X', titel: 'A', leerlaufMs: 4 * MIN - 1 },
    ]);
    assert.equal(ev.filter((e) => e.typ.startsWith('inaktiv')).length, 0);
    assert.equal(s.abschnitt.ende, T0 + 4 * MIN);
  });

  test('Luecke zwischen Abfragen (Ruhezustand) zaehlt nie als Arbeit', () => {
    const s = new Segmentierer({ inaktivGrenzeMs: 5 * MIN, lueckeMs: MIN });
    const ev = abfragen(s, [
      { zeit: T0, programm: 'X', titel: 'A', leerlaufMs: 0 },
      { zeit: T0 + 30000, programm: 'X', titel: 'A', leerlaufMs: 0 },
      { zeit: T0 + 60 * MIN, programm: 'X', titel: 'A', leerlaufMs: 500 },
    ]);
    const ab = enden(ev);
    assert.equal(ab[0].ende, T0 + 30000);
    const ina = ev.find((e) => e.typ === 'inaktiv_ende');
    assert.equal(ina.start, T0 + 30000);
    assert.equal(ina.grund, 'luecke');
    assert.ok(ina.ende >= T0 + 60 * MIN - 500);
  });

  test('ausgeschlossene Programme ohne Titel und Pfad', () => {
    const s = new Segmentierer({ ausgeschlossen: ['whatsapp', '/banking/i'] });
    const ev = s.abfrage({ zeit: T0, programm: 'WhatsApp', titel: 'Chat mit X', pfad: 'C:\\x', leerlaufMs: 0 });
    const a = ev[0].abschnitt;
    assert.equal(a.ausgeschlossen, true);
    assert.equal(a.titel, '');
    assert.equal(a.pfad, '');
    const ev2 = s.abfrage({ zeit: T0 + 2000, programm: 'msedge', titel: 'E-Banking Login', leerlaufMs: 0 });
    assert.equal(ev2.find((e) => e.typ === 'abschnitt_start').abschnitt.ausgeschlossen, true);
  });

  test('Pause: keine Abschnitte, laufender wird beendet', () => {
    const s = new Segmentierer();
    s.abfrage({ zeit: T0, programm: 'X', titel: 'A', leerlaufMs: 0 });
    const p = s.pausieren(true, T0 + MIN);
    assert.equal(enden(p)[0].ende, T0 + MIN);
    assert.deepEqual(s.abfrage({ zeit: T0 + 2 * MIN, programm: 'X', titel: 'A', leerlaufMs: 0 }), []);
    s.pausieren(false, T0 + 3 * MIN);
    const ev = s.abfrage({ zeit: T0 + 3 * MIN + 2000, programm: 'X', titel: 'A', leerlaufMs: 0 });
    assert.equal(ev[0].typ, 'abschnitt_start');
  });

  test('Sperrbildschirm gilt sofort als inaktiv', () => {
    const s = new Segmentierer({ inaktivGrenzeMs: 5 * MIN });
    s.abfrage({ zeit: T0, programm: 'EXCEL', titel: 'A', leerlaufMs: 0 });
    const ev = s.abfrage({ zeit: T0 + 2000, programm: 'LockApp', titel: 'Windows-Standardsperrbildschirm', leerlaufMs: 1500 });
    assert.equal(enden(ev)[0].ende, T0 + 500);
    assert.equal(ev.find((e) => e.typ === 'inaktiv_beginn').grund, 'gesperrt');
  });

  test('Uhr rueckwaerts wird ignoriert', () => {
    const s = new Segmentierer();
    s.abfrage({ zeit: T0 + 10000, programm: 'X', titel: 'A', leerlaufMs: 0 });
    assert.deepEqual(s.abfrage({ zeit: T0, programm: 'Y', titel: 'B', leerlaufMs: 0 }), []);
  });

  test('musterPasst: Text und Regex', () => {
    assert.equal(musterPasst('excel', 'EXCEL'), true);
    assert.equal(musterPasst('/^ms(edge|chrome)$/', 'msedge'), true);
    assert.equal(musterPasst('/[ungueltig/', 'x'), false);
  });
});

describe('Merkmale aus Fenstertiteln', () => {
  test('Excel-Dateiname (Beispiel aus der Spezifikation)', () => {
    assert.equal(dateiAusTitel('EXCEL', 'Nordwind GmbH – Jahresabschluss 2026.xlsx - Excel'), 'Nordwind GmbH – Jahresabschluss 2026.xlsx');
    assert.equal(dateiAusTitel('WINWORD', 'Offerte Beispiel Personal AG.docx  -  Schreibgeschützt - Word'), 'Offerte Beispiel Personal AG.docx');
  });

  test('Outlook-Betreff ohne AW/WG', () => {
    assert.equal(mailBetreffAusTitel('OUTLOOK', 'AW: Beispiel Personal AG – Lohnabrechnung November - Nachricht (HTML)'), 'Beispiel Personal AG – Lohnabrechnung November');
    assert.equal(mailBetreffAusTitel('OUTLOOK', 'Posteingang - angelo@example.ch - Outlook'), null);
    assert.equal(mailBetreffAusTitel('EXCEL', 'x - Nachricht'), null);
  });

  test('Browser-Seitentitel', () => {
    assert.equal(seitentitelAusTitel('msedge', 'ESTV ePortal und 2 weitere Seiten - Persönlich – Microsoft\u200b Edge'), 'ESTV ePortal');
  });

  test('Abacus-Mandantennummer und Modul', () => {
    assert.deepEqual(abacusAusTitel('AbaClient', 'Abacus - Mandant 7777 Nordwind GmbH - Finanzbuchhaltung'), { mandantNr: '7777', modul: 'fibu', modulName: 'Finanzbuchhaltung' });
    assert.equal(abacusAusTitel('AbaClient', '[1234] Kreditoren').mandantNr, '1234');
    assert.equal(abacusAusTitel('AbaClient', '1234 - Muster AG').mandantNr, '1234');
    assert.equal(abacusAusTitel('AbaClient', 'Lohnbuchhaltung').modul, 'lohn');
    assert.equal(abacusAusTitel('EXCEL', 'Mappe1'), null);
  });

  test('Remote-Fenster erkannt, Titel bleibt nutzbar', () => {
    const m = merkmale('msrdc', 'Abacus - Mandant 4711 - Debitoren (Remote)');
    assert.equal(m.remote, true);
    assert.equal(m.abacusNr, '4711');
    assert.equal(m.abacusModul, 'debi');
  });
});

describe('Verschluesselung', () => {
  test('hin und zurueck, anderer Schluessel liefert null', () => {
    const k = randomBytes(32);
    const v = verschluessele(k, 'Nordwind GmbH – Jahresabschluss 2026.xlsx');
    assert.ok(v.startsWith('v1:'));
    assert.ok(!v.includes('Nordwind'));
    assert.equal(entschluessele(k, v), 'Nordwind GmbH – Jahresabschluss 2026.xlsx');
    assert.equal(entschluessele(randomBytes(32), v), null);
    assert.equal(verschluessele(k, ''), '');
    assert.equal(verschluessele(k, null), null);
  });

  test('Schluesseldatei: einmal erzeugt, danach gleich (mit Ersatz-DPAPI)', () => {
    const ordner = mkdtempSync(join(tmpdir(), 'ze-'));
    try {
      const dpapi = { schuetzen: (b) => Buffer.from(b).reverse().toString('base64'), entschuetzen: (t) => Buffer.from(t, 'base64').reverse() };
      const a = ladeOderErzeugeSchluessel(join(ordner, 'k'), { dpapi });
      const b = ladeOderErzeugeSchluessel(join(ordner, 'k'), { dpapi });
      assert.deepEqual(a, b);
      assert.ok(readFileSync(join(ordner, 'k'), 'utf8').startsWith('dpapi:'));
    } finally {
      rmSync(ordner, { recursive: true, force: true });
    }
  });
});

describe('Speicher', () => {
  test('Textfelder liegen verschluesselt in der Datenbank', () => {
    const ordner = mkdtempSync(join(tmpdir(), 'ze-'));
    const pfad = join(ordner, 'e.sqlite');
    try {
      const s = new ErfassungsSpeicher(pfad, randomBytes(32));
      const id = s.abschnittBeginnen({ start: T0, programm: 'EXCEL', titel: 'Geheim AG.xlsx - Excel', datei: 'Geheim AG.xlsx' });
      s.abschnittBeenden(id, T0 + 5 * MIN);
      assert.equal(s.tag('2026-12-02').aktivitaeten[0].titel, 'Geheim AG.xlsx - Excel');
      s.schliessen();
      const rohDb = new DatabaseSync(pfad);
      const roh = rohDb.prepare('SELECT titel, datei FROM aktivitaeten').get();
      rohDb.close();
      assert.ok(!roh.titel.includes('Geheim'));
      assert.ok(!roh.datei.includes('Geheim'));
    } finally {
      rmSync(ordner, { recursive: true, force: true });
    }
  });

  test('Wiederherstellung nach Absturz: offener Abschnitt endet am Lebenszeichen, Luecke als Inaktivitaet', () => {
    const ordner = mkdtempSync(join(tmpdir(), 'ze-'));
    const pfad = join(ordner, 'e.sqlite');
    const k = randomBytes(32);
    try {
      const s1 = new ErfassungsSpeicher(pfad, k);
      const id = s1.abschnittBeginnen({ start: T0, programm: 'EXCEL', titel: 'A' });
      s1.abschnittFortschreiben(id, T0 + 10 * MIN);
      s1.lebenszeichen(T0 + 10 * MIN);
      const i = s1.inaktivBeginnen(T0 + 10 * MIN, 'leerlauf');
      s1.db.close(); // "Absturz" ohne sauberes Beenden

      const s2 = new ErfassungsSpeicher(pfad, k);
      const r = s2.wiederherstellen(T0 + 40 * MIN);
      assert.equal(r.geschlossen, 2);
      const tag = s2.tag('2026-12-02');
      assert.equal(tag.aktivitaeten[0].offen, 0);
      assert.equal(tag.aktivitaeten[0].ende, T0 + 10 * MIN);
      assert.equal(tag.inaktivitaeten.find((x) => x.id === i).offen, 0);
      const neustart = tag.inaktivitaeten.find((x) => x.grund === 'neustart');
      assert.equal(neustart.start, T0 + 10 * MIN);
      assert.equal(neustart.ende, T0 + 40 * MIN);
      s2.schliessen();
    } finally {
      rmSync(ordner, { recursive: true, force: true });
    }
  });

  test('Inaktivitaet entscheiden: Pause und ignorieren werden verworfen', () => {
    const s = new ErfassungsSpeicher(':memory:', null);
    const a = s.inaktivitaetSpeichern(T0, T0 + 20 * MIN, 'leerlauf');
    const b = s.inaktivitaetSpeichern(T0 + 30 * MIN, T0 + 50 * MIN, 'leerlauf');
    assert.equal(s.offeneInaktivitaet(5 * MIN).id, b);
    s.inaktivitaetEntscheiden(a, { entscheid: 'pause' });
    s.inaktivitaetEntscheiden(b, { entscheid: 'telefonat', mandantId: 7 });
    assert.equal(s.inaktivitaet(a).status, 'verworfen');
    assert.equal(s.inaktivitaet(b).status, 'offen');
    assert.equal(s.inaktivitaet(b).mandant_id, 7);
    assert.equal(s.offeneInaktivitaet(5 * MIN), null);
    assert.throws(() => s.inaktivitaetEntscheiden(a, { entscheid: 'arbeit' }));
  });

  test('offene Minuten, markieren, Aufbewahrung, Tag loeschen', () => {
    const s = new ErfassungsSpeicher(':memory:', null);
    const a = s.abschnittBeginnen({ start: T0, programm: 'X' });
    s.abschnittBeenden(a, T0 + 30 * MIN);
    const b = s.abschnittBeginnen({ start: T0 + 30 * MIN, programm: 'Y' });
    s.abschnittBeenden(b, T0 + 45 * MIN);
    assert.equal(s.offeneMinuten('2026-12-02'), 45);
    s.markiere('aktivitaeten', [a], 'uebernommen', 99);
    assert.equal(s.offeneMinuten('2026-12-02'), 15);
    assert.equal(s.tag('2026-12-02').aktivitaeten[0].zeiteintrag_id, 99);
    assert.throws(() => s.markiere('sqlite_master', [1], 'offen'));
    const alt = s.abschnittBeginnen({ start: T0 - 100 * 24 * 60 * MIN, programm: 'Z' });
    s.abschnittBeenden(alt, T0 - 100 * 24 * 60 * MIN + MIN);
    assert.equal(s.aufraeumen(90, T0), 1);
    assert.equal(s.tagLoeschen('2026-12-02'), 2);
  });

  test('Einstellungen werden begrenzt', () => {
    const s = new ErfassungsSpeicher(':memory:', null);
    const e = s.speichereEinstellungen({ inaktivMinuten: 0, ausgeschlossen: [' whatsapp ', ''], erinnerungZeit: 'abc' });
    assert.equal(e.inaktivMinuten, 1);
    assert.deepEqual(e.ausgeschlossen, ['whatsapp']);
    assert.equal(e.erinnerungZeit, '17:30');
  });

  test('Sicherung legt Datei an und behaelt nur die letzten', () => {
    const ordner = mkdtempSync(join(tmpdir(), 'ze-'));
    try {
      const s = new ErfassungsSpeicher(join(ordner, 'e.sqlite'), null);
      for (const tag of ['2026-12-01', '2026-12-02', '2026-12-03']) s.sichern(join(ordner, 'sich'), tag, 2);
      assert.deepEqual(readdirSync(join(ordner, 'sich')).sort(), ['erfassung-2026-12-02.sqlite', 'erfassung-2026-12-03.sqlite']);
      s.schliessen();
    } finally {
      rmSync(ordner, { recursive: true, force: true });
    }
  });
});

describe('Erfassungsdienst', () => {
  function dienstMit(jetzt) {
    const speicher = new ErfassungsSpeicher(':memory:', null);
    const fenster = [];
    const befehle = [];
    const agent = { starten() {}, stoppen() {}, neuStarten() {}, senden: (b) => befehle.push(b), laeuft: true };
    const d = new ErfassungsDienst({ speicher, agent, oeffneFenster: (art, p) => fenster.push({ art, ...p }), jetzt: () => jetzt.t });
    return { d, speicher, fenster, befehle };
  }

  test('Abfragen landen als Abschnitte mit Merkmalen; Rueckkehr oeffnet den Dialog', () => {
    const jetzt = { t: T0 };
    const { d, speicher, fenster } = dienstMit(jetzt);
    d.starten();
    clearInterval(d.takt);
    for (let m = 0; m <= 10; m += 0.5) d.zeile({ t: 'abfrage', zeit: T0 + m * MIN, programm: 'EXCEL', titel: 'Nordwind GmbH – Jahresabschluss 2026.xlsx - Excel', leerlaufMs: 0 });
    // 10 Min. weg (Abfragen laufen weiter)
    for (let m = 11; m <= 20; m += 1) d.zeile({ t: 'abfrage', zeit: T0 + m * MIN, programm: 'EXCEL', titel: 'Nordwind GmbH – Jahresabschluss 2026.xlsx - Excel', leerlaufMs: (m - 10) * MIN });
    jetzt.t = T0 + 21 * MIN;
    d.zeile({ t: 'abfrage', zeit: T0 + 21 * MIN, programm: 'OUTLOOK', titel: 'Posteingang', leerlaufMs: 0 });
    const tag = speicher.tag('2026-12-02');
    assert.equal(tag.aktivitaeten[0].datei, 'Nordwind GmbH – Jahresabschluss 2026.xlsx');
    assert.equal(tag.aktivitaeten[0].ende, T0 + 10 * MIN);
    assert.equal(tag.inaktivitaeten.length, 1);
    assert.equal(fenster[0].art, 'rueckkehr');
    assert.equal(fenster[0].id, tag.inaktivitaeten[0].id);
    d.stoppen();
  });

  test('Kontext-Mandant gilt ab dem Setzen fuer neue Abschnitte', () => {
    const jetzt = { t: T0 };
    const { d, speicher } = dienstMit(jetzt);
    d.starten();
    clearInterval(d.takt);
    for (let m = 0; m <= 5; m += 0.5) d.zeile({ t: 'abfrage', zeit: T0 + m * MIN, programm: 'mstsc', titel: 'server - Remotedesktopverbindung', leerlaufMs: 0 });
    jetzt.t = T0 + 5 * MIN;
    d.setzeKontext({ mandantId: 12, name: 'Nordwind GmbH' });
    for (let m = 5.5; m <= 9; m += 0.5) d.zeile({ t: 'abfrage', zeit: T0 + m * MIN, programm: 'mstsc', titel: 'server - Remotedesktopverbindung', leerlaufMs: 0 });
    jetzt.t = T0 + 9 * MIN;
    d.stoppen();
    const a = speicher.tag('2026-12-02').aktivitaeten;
    assert.equal(a.length, 2);
    assert.equal(a[0].kontext_mandant_id, null);
    assert.equal(a[0].ende, T0 + 5 * MIN);
    assert.equal(a[1].kontext_mandant_id, 12);
    assert.equal(a[1].remote, 1);
  });

  test('Taskleistenaktionen: Pause, Schnellerfassung', () => {
    const jetzt = { t: T0 };
    const { d, fenster, befehle } = dienstMit(jetzt);
    d.starten();
    clearInterval(d.takt);
    d.zeile({ t: 'aktion', aktion: 'pausieren' });
    assert.equal(d.pausiert, true);
    assert.equal(befehle.at(-1).pausiert, true);
    d.zeile({ t: 'aktion', aktion: 'schnell' });
    assert.equal(fenster.at(-1).art, 'schnell');
    d.zeile({ t: 'aktion', aktion: 'fortsetzen' });
    assert.equal(d.pausiert, false);
    d.stoppen();
  });
});

describe('API /api/erfassung', () => {
  test('nur lokal, liefert Tag und nimmt Entscheide an', async () => {
    const db = new DatabaseSync(':memory:');
    db.exec(readFileSync(new URL('../src/schema.sql', import.meta.url), 'utf-8'));
    const speicher = new ErfassungsSpeicher(':memory:', null);
    const d = new ErfassungsDienst({ speicher, agent: null, oeffneFenster: () => {} });
    const id = speicher.inaktivitaetSpeichern(T0, T0 + 20 * MIN, 'leerlauf');
    const app = erstelleApp(db, { erfassung: d });
    const server = app.listen(0);
    const port = server.address().port;
    try {
      const tag = await (await fetch(`http://127.0.0.1:${port}/api/erfassung/tag?datum=2026-12-02`)).json();
      assert.equal(tag.inaktivitaeten.length, 1);
      const r = await fetch(`http://127.0.0.1:${port}/api/erfassung/inaktivitaet/${id}`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ entscheid: 'kundenbesprechung', mandantId: 3 }),
      });
      assert.equal((await r.json()).gespeichert, true);
      const fremd = await new Promise((ok) => http.get({ host: '127.0.0.1', port, path: '/api/erfassung/status', headers: { Host: 'boese.example' } }, (res) => { res.resume(); ok(res.statusCode); }));
      assert.equal(fremd, 403);
      const pf = await fetch(`http://127.0.0.1:${port}/api/erfassung/status`, { method: 'OPTIONS', headers: { Origin: 'https://gllngl.github.io' } });
      assert.equal(pf.status, 204);
      assert.equal(pf.headers.get('access-control-allow-origin'), 'https://gllngl.github.io');
    } finally {
      server.close();
    }
  });
});
