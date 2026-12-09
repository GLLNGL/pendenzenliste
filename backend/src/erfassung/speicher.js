// Lokale Speicherung der Rohaktivitaeten (node:sqlite). Liegt bewusst NICHT im OneDrive-
// Projektordner, sondern unter %LOCALAPPDATA%\Auftragsmanagement -- Rohdaten bleiben auf dem PC
// und werden nicht in die Cloud synchronisiert. Textfelder sind verschluesselt (krypto.js).

import { DatabaseSync } from 'node:sqlite';
import { mkdirSync, readdirSync, rmSync, existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { homedir } from 'node:os';
import { verschluessele, entschluessele } from './krypto.js';

const DATEN_ORDNER = process.env.ERFASSUNG_ORDNER
  || join(process.env.LOCALAPPDATA || join(homedir(), '.local', 'share'), 'Auftragsmanagement');

const SCHEMA = `
CREATE TABLE IF NOT EXISTS aktivitaeten (
  id                    INTEGER PRIMARY KEY AUTOINCREMENT,
  start                 INTEGER NOT NULL,
  ende                  INTEGER NOT NULL,
  programm              TEXT,
  titel                 TEXT,
  pfad                  TEXT,
  datei                 TEXT,
  mail_betreff          TEXT,
  seite                 TEXT,
  abacus_nr             TEXT,
  abacus_modul          TEXT,
  remote                INTEGER NOT NULL DEFAULT 0,
  ausgeschlossen        INTEGER NOT NULL DEFAULT 0,
  kontext_mandant_id    INTEGER,
  kontext_taetigkeit_id INTEGER,
  kontext_name          TEXT,
  offen                 INTEGER NOT NULL DEFAULT 1,
  status                TEXT NOT NULL DEFAULT 'offen' CHECK (status IN ('offen', 'uebernommen', 'verworfen')),
  zeiteintrag_id        INTEGER,
  CHECK (ende >= start)
);
CREATE INDEX IF NOT EXISTS idx_aktivitaeten_start ON aktivitaeten (start);

CREATE TABLE IF NOT EXISTS inaktivitaeten (
  id             INTEGER PRIMARY KEY AUTOINCREMENT,
  start          INTEGER NOT NULL,
  ende           INTEGER NOT NULL,
  grund          TEXT,
  entscheid      TEXT CHECK (entscheid IN ('pause', 'telefonat', 'kundenbesprechung', 'interne_besprechung', 'administrativ', 'sonstige', 'ignorieren')),
  mandant_id     INTEGER,
  taetigkeit_id  INTEGER,
  notiz          TEXT,
  offen          INTEGER NOT NULL DEFAULT 1,
  status         TEXT NOT NULL DEFAULT 'offen' CHECK (status IN ('offen', 'uebernommen', 'verworfen')),
  zeiteintrag_id INTEGER,
  CHECK (ende >= start)
);
CREATE INDEX IF NOT EXISTS idx_inaktivitaeten_start ON inaktivitaeten (start);

CREATE TABLE IF NOT EXISTS werte (
  schluessel TEXT PRIMARY KEY,
  wert       TEXT
);
`;

const STANDARD_EINSTELLUNGEN = {
  inaktivMinuten: 5,
  abfrageSekunden: 2,
  ausgeschlossen: [],
  // Fenster, die als Telefon/Besprechung gelten (Programmname oder Titelteil, '/regex/' moeglich).
  telefonMuster: ['Swisscom', 'Telephony', 'Softphone', 'Teams', 'Anruf', 'Telefon'],
  tastenSchnell: 'Ctrl+Alt+Z',
  tastenMandant: 'Ctrl+Alt+M',
  erinnerungZeit: '17:30',
  aufbewahrungTage: 90,
  dialogBeiRueckkehr: true,
};

const TEXTFELDER = ['titel', 'pfad', 'datei', 'mail_betreff', 'seite'];

function tagesGrenzen(datumIso) {
  const [j, m, t] = datumIso.split('-').map(Number);
  return { von: new Date(j, m - 1, t).getTime(), bis: new Date(j, m - 1, t + 1).getTime() };
}

class ErfassungsSpeicher {
  /**
   * @param pfad Datei (oder ':memory:')
   * @param schluessel 32-Byte-Schluessel; null = unverschluesselt (nur Tests)
   */
  constructor(pfad, schluessel) {
    if (pfad !== ':memory:') mkdirSync(dirname(pfad), { recursive: true });
    this.pfad = pfad;
    this.db = new DatabaseSync(pfad);
    if (pfad !== ':memory:') this.db.exec('PRAGMA journal_mode = WAL');
    this.db.exec(SCHEMA);
    this.schluessel = schluessel;
  }

  #enc(text) { return this.schluessel ? verschluessele(this.schluessel, text) : (text ?? null); }
  #dec(text) { return this.schluessel ? entschluessele(this.schluessel, text) : (text ?? null); }
  #decZeile(z) {
    if (!z) return z;
    const r = { ...z };
    for (const f of TEXTFELDER) if (f in r) r[f] = this.#dec(r[f]);
    return r;
  }

  // ---- Werte / Einstellungen ----
  wert(schluessel, standard = null) {
    const z = this.db.prepare('SELECT wert FROM werte WHERE schluessel = ?').get(schluessel);
    if (!z) return standard;
    try { return JSON.parse(z.wert); } catch { return standard; }
  }

  setzeWert(schluessel, wert) {
    this.db.prepare('INSERT INTO werte (schluessel, wert) VALUES (?, ?) ON CONFLICT(schluessel) DO UPDATE SET wert = excluded.wert')
      .run(schluessel, JSON.stringify(wert));
  }

  einstellungen() {
    return { ...STANDARD_EINSTELLUNGEN, ...(this.wert('einstellungen', {}) ?? {}) };
  }

  speichereEinstellungen(neu) {
    const e = { ...this.einstellungen() };
    const zahl = (w, min, max) => { const n = Number(w); return Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : undefined; };
    if (neu.inaktivMinuten !== undefined) e.inaktivMinuten = zahl(neu.inaktivMinuten, 1, 120) ?? e.inaktivMinuten;
    if (neu.abfrageSekunden !== undefined) e.abfrageSekunden = zahl(neu.abfrageSekunden, 1, 30) ?? e.abfrageSekunden;
    if (neu.aufbewahrungTage !== undefined) e.aufbewahrungTage = zahl(neu.aufbewahrungTage, 7, 3650) ?? e.aufbewahrungTage;
    if (Array.isArray(neu.ausgeschlossen)) e.ausgeschlossen = neu.ausgeschlossen.map((s) => String(s).trim()).filter(Boolean).slice(0, 200);
    if (Array.isArray(neu.telefonMuster)) e.telefonMuster = neu.telefonMuster.map((s) => String(s).trim()).filter(Boolean).slice(0, 50);
    for (const k of ['tastenSchnell', 'tastenMandant']) if (typeof neu[k] === 'string') e[k] = neu[k].trim();
    if (typeof neu.erinnerungZeit === 'string' && /^(\d{1,2}:\d{2})?$/.test(neu.erinnerungZeit)) e.erinnerungZeit = neu.erinnerungZeit;
    if (neu.dialogBeiRueckkehr !== undefined) e.dialogBeiRueckkehr = !!neu.dialogBeiRueckkehr;
    this.setzeWert('einstellungen', e);
    return e;
  }

  // ---- Aktivitaeten ----
  abschnittBeginnen(a, kontext = null) {
    const r = this.db.prepare(`INSERT INTO aktivitaeten
      (start, ende, programm, titel, pfad, datei, mail_betreff, seite, abacus_nr, abacus_modul, remote, ausgeschlossen,
       kontext_mandant_id, kontext_taetigkeit_id, kontext_name, offen)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1)`).run(
      a.start, a.ende ?? a.start, a.programm ?? null, this.#enc(a.titel), this.#enc(a.pfad), this.#enc(a.datei),
      this.#enc(a.mailBetreff), this.#enc(a.seite), a.abacusNr ?? null, a.abacusModul ?? null, a.remote ? 1 : 0, a.ausgeschlossen ? 1 : 0,
      kontext?.mandantId ?? null, kontext?.taetigkeitId ?? null, kontext?.name ?? null,
    );
    return Number(r.lastInsertRowid);
  }

  abschnittFortschreiben(id, ende) {
    this.db.prepare('UPDATE aktivitaeten SET ende = MAX(start, ?) WHERE id = ?').run(ende, id);
  }

  abschnittBeenden(id, ende) {
    this.db.prepare('UPDATE aktivitaeten SET ende = MAX(start, ?), offen = 0 WHERE id = ?').run(ende, id);
  }

  // ---- Inaktivitaeten ----
  inaktivBeginnen(start, grund) {
    const r = this.db.prepare('INSERT INTO inaktivitaeten (start, ende, grund, offen) VALUES (?, ?, ?, 1)').run(start, start, grund ?? null);
    return Number(r.lastInsertRowid);
  }

  inaktivBeenden(id, ende) {
    this.db.prepare('UPDATE inaktivitaeten SET ende = MAX(start, ?), offen = 0 WHERE id = ?').run(ende, id);
    return this.db.prepare('SELECT * FROM inaktivitaeten WHERE id = ?').get(id);
  }

  inaktivitaetSpeichern(start, ende, grund) {
    const r = this.db.prepare('INSERT INTO inaktivitaeten (start, ende, grund, offen) VALUES (?, ?, ?, 0)').run(start, Math.max(start, ende), grund ?? null);
    return Number(r.lastInsertRowid);
  }

  inaktivitaet(id) {
    return this.db.prepare('SELECT * FROM inaktivitaeten WHERE id = ?').get(id) ?? null;
  }

  // Entscheid aus dem Rueckkehr-Dialog. Pause / ignorieren -> nie Arbeitszeit.
  inaktivitaetEntscheiden(id, { entscheid, mandantId = null, taetigkeitId = null, notiz = null }) {
    const erlaubt = ['pause', 'telefonat', 'kundenbesprechung', 'interne_besprechung', 'administrativ', 'sonstige', 'ignorieren'];
    if (!erlaubt.includes(entscheid)) throw new Error('Unbekannter Entscheid');
    const status = entscheid === 'pause' || entscheid === 'ignorieren' ? 'verworfen' : 'offen';
    const r = this.db.prepare('UPDATE inaktivitaeten SET entscheid = ?, mandant_id = ?, taetigkeit_id = ?, notiz = ?, status = ? WHERE id = ? AND status <> \'uebernommen\'')
      .run(entscheid, mandantId, taetigkeitId, notiz, status, id);
    return r.changes > 0;
  }

  // Laengste unentschiedene Inaktivitaet der letzten 24 h (fuer den Dialog).
  offeneInaktivitaet(abMs) {
    return this.db.prepare(`SELECT * FROM inaktivitaeten WHERE entscheid IS NULL AND offen = 0 AND status = 'offen'
      AND ende - start >= ? AND ende >= ? ORDER BY ende DESC LIMIT 1`).get(abMs, Date.now() - 24 * 3600 * 1000) ?? null;
  }

  // ---- Lebenszeichen / Wiederherstellung ----
  lebenszeichen(zeit) {
    this.setzeWert('lebenszeichen', zeit);
  }

  /**
   * Nach Neustart/Absturz: offene Abschnitte und Inaktivitaeten schliessen (Ende = letztes
   * Lebenszeichen bzw. zuletzt fortgeschriebenes Ende) und die Zeit bis jetzt als
   * Inaktivitaet "neustart" festhalten -- nie als Arbeit.
   * @returns { geschlossen, luecke: {start, ende} | null }
   */
  wiederherstellen(jetzt, minLueckeMs = 60 * 1000) {
    const leben = this.wert('lebenszeichen', null);
    const offeneA = this.db.prepare('SELECT id, start, ende FROM aktivitaeten WHERE offen = 1').all();
    for (const a of offeneA) this.abschnittBeenden(a.id, leben != null ? Math.min(Math.max(a.ende, a.start), Math.max(leben, a.start)) : a.ende);
    const offeneI = this.db.prepare('SELECT id, start, ende FROM inaktivitaeten WHERE offen = 1').all();
    for (const i of offeneI) this.inaktivBeenden(i.id, Math.max(i.ende, leben ?? i.ende));
    let luecke = null;
    if (leben != null && jetzt - leben >= minLueckeMs) {
      const id = this.inaktivitaetSpeichern(leben, jetzt, 'neustart');
      luecke = { id, start: leben, ende: jetzt };
    }
    this.lebenszeichen(jetzt);
    return { geschlossen: offeneA.length + offeneI.length, luecke };
  }

  // ---- Abfragen ----
  tag(datumIso) {
    const { von, bis } = tagesGrenzen(datumIso);
    const aktivitaeten = this.db.prepare('SELECT * FROM aktivitaeten WHERE start < ? AND ende >= ? ORDER BY start').all(bis, von).map((z) => this.#decZeile(z));
    const inaktivitaeten = this.db.prepare('SELECT * FROM inaktivitaeten WHERE start < ? AND ende >= ? ORDER BY start').all(bis, von);
    return { aktivitaeten, inaktivitaeten, von, bis };
  }

  // Nicht uebernommene Arbeitszeit (Minuten) eines Tages -- fuer die Erinnerung.
  offeneMinuten(datumIso) {
    const { von, bis } = tagesGrenzen(datumIso);
    const z = this.db.prepare(`SELECT COALESCE(SUM(MIN(ende, ?) - MAX(start, ?)), 0) AS ms FROM aktivitaeten
      WHERE status = 'offen' AND start < ? AND ende > ?`).get(bis, von, bis, von);
    return Math.round(Number(z.ms) / 60000);
  }

  markiere(tabelle, ids, status, zeiteintragId = null) {
    if (!['aktivitaeten', 'inaktivitaeten'].includes(tabelle)) throw new Error('Tabelle');
    if (!['offen', 'uebernommen', 'verworfen'].includes(status)) throw new Error('Status');
    const stmt = this.db.prepare(`UPDATE ${tabelle} SET status = ?, zeiteintrag_id = ? WHERE id = ?`);
    let n = 0;
    for (const id of ids ?? []) n += Number(stmt.run(status, zeiteintragId, Number(id)).changes);
    return n;
  }

  // Rohaktivitaeten eines Tages endgueltig loeschen (Datenschutz, auf Wunsch).
  tagLoeschen(datumIso) {
    const { von, bis } = tagesGrenzen(datumIso);
    const a = this.db.prepare('DELETE FROM aktivitaeten WHERE start >= ? AND start < ? AND offen = 0').run(von, bis).changes;
    const i = this.db.prepare('DELETE FROM inaktivitaeten WHERE start >= ? AND start < ? AND offen = 0').run(von, bis).changes;
    return Number(a) + Number(i);
  }

  // Aufbewahrungsfrist: aeltere Rohdaten loeschen.
  aufraeumen(tage, jetzt = Date.now()) {
    const grenze = jetzt - tage * 24 * 3600 * 1000;
    const a = this.db.prepare('DELETE FROM aktivitaeten WHERE ende < ? AND offen = 0').run(grenze).changes;
    const i = this.db.prepare('DELETE FROM inaktivitaeten WHERE ende < ? AND offen = 0').run(grenze).changes;
    return Number(a) + Number(i);
  }

  // Taegliche Sicherung (VACUUM INTO), die letzten `anzahl` bleiben liegen.
  sichern(ordner, datumIso, anzahl = 7) {
    if (this.pfad === ':memory:') return null;
    mkdirSync(ordner, { recursive: true });
    const ziel = join(ordner, `erfassung-${datumIso}.sqlite`);
    if (existsSync(ziel)) return ziel;
    this.db.exec(`VACUUM INTO '${ziel.replace(/'/g, "''")}'`);
    const alte = readdirSync(ordner).filter((f) => /^erfassung-\d{4}-\d{2}-\d{2}\.sqlite$/.test(f)).sort().reverse().slice(anzahl);
    for (const f of alte) rmSync(join(ordner, f), { force: true });
    return ziel;
  }

  schliessen() {
    this.db.close();
  }
}

export { ErfassungsSpeicher, STANDARD_EINSTELLUNGEN, DATEN_ORDNER, tagesGrenzen };
