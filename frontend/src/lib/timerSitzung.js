// Timer-Sitzung auswerten -- reine Logik (Tests: tests/timerSitzung.test.js).
//
// Laeuft ein Timer (Start in der Pendenz), erfasst der lokale Dienst im Hintergrund weiter die
// Fensterwechsel. Beim Stoppen wird die Zeit zwischen Start und Stopp ausgewertet:
//  - Laengere Arbeit fuer einen ANDEREN Mandanten (z.B. Mail oder Abacus-Fenster eines anderen
//    Kunden) wird automatisch abgespalten und diesem Mandanten zugerechnet.
//  - Der Rest bleibt beim Timer-Mandanten; wesentliche Wechsel (E-Mail, Telefon, Abacus) werden
//    als Zusatz im Text vorgeschlagen ("davon E-Mail 12 Min., Telefon 8 Min.").

import { abziehen, dauerMs, minutenVon, normalisiereIntervalle } from './tagesuebersicht.js';
import { musterPasst } from './zuordnung.js';

const MIN = 60000;

// Standard-Muster fuer Telefon/Besprechung (Programmname oder Fenstertitel). Im Dienst unter
// Einstellungen & Diagnose anpassbar (Feld "telefonMuster").
const STANDARD_TELEFON_MUSTER = ['Swisscom', 'Telephony', 'Softphone', 'Teams', 'Anruf', 'Telefon'];

const EMAIL_PROGRAMM = /^(outlook|olk|thunderbird)$/i;
const BROWSER_PROGRAMM = /^(msedge|chrome|firefox|brave|opera)$/i;

const KATEGORIEN = {
  telefon: 'Telefon',
  email: 'E-Mail',
  abacus: 'Abacus',
};

function pad(n) { return String(n).padStart(2, '0'); }
export function uhrzeitKurz(ms) {
  const d = new Date(ms);
  return `${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

// Kategorie eines Fensters: 'email' | 'telefon' | 'abacus' | null (= normale Arbeit).
function kategorieVon(a, telefonMuster) {
  const programm = String(a.programm ?? '');
  if (EMAIL_PROGRAMM.test(programm)) return 'email';
  const text = `${programm} ${a.titel ?? ''}`;
  if (!BROWSER_PROGRAMM.test(programm) && (telefonMuster ?? []).some((m) => musterPasst(m, text))) return 'telefon';
  if (a.abacus_nr || a.abacus_modul || /^(abaclient|abacus|abaview)/i.test(programm)) return 'abacus';
  return null;
}

const ABACUS_MODULE = {
  fibu: 'Finanzbuchhaltung', debi: 'Debitoren', kredi: 'Kreditoren', lohn: 'Lohn', ebanking: 'E-Banking',
  mwst: 'MWST', abschluss: 'Jahresabschluss', anlagen: 'Anlagenbuchhaltung', reporting: 'Reporting',
};

/**
 * Tätigkeitstext fuer den Detailrapport aus dem, was erkannt wurde: bearbeitete Dateien, Abacus-
 * Module, E-Mails (Betreff), Telefonate. Nur Vorschlag -- der Text bleibt vor dem Speichern
 * aenderbar. Bewusst kurz (hoechstens `max` Teile), damit er im Rapport lesbar bleibt.
 * @param teile [{ a: aktivitaet, ms }] -- ms = Dauer im betrachteten Zeitraum
 */
function fragmenteVon(teile, telefonMuster = STANDARD_TELEFON_MUSTER, { max = 5, dateiMinMs = MIN, mailMinMs = 30 * 1000, telefonMinMs = 2 * MIN } = {}) {
  const dateien = new Map();
  const mails = new Map();
  const module = new Map();
  let telefon = 0;
  const addiere = (map, k, ms) => map.set(k, (map.get(k) ?? 0) + ms);
  for (const { a, ms } of teile) {
    const kategorie = kategorieVon(a, telefonMuster);
    if (kategorie === 'telefon') { telefon += ms; continue; }
    if (a.mail_betreff && EMAIL_PROGRAMM.test(String(a.programm ?? ''))) addiere(mails, String(a.mail_betreff).trim(), ms);
    else if (a.datei) addiere(dateien, String(a.datei).trim(), ms);
    if (a.abacus_modul && ABACUS_MODULE[a.abacus_modul]) addiere(module, ABACUS_MODULE[a.abacus_modul], ms);
  }
  const oben = (map, minMs, n) => [...map.entries()].filter(([, ms]) => ms >= minMs).sort((x, y) => y[1] - x[1]).slice(0, n).map(([k]) => k);
  const fragmente = [
    ...oben(dateien, dateiMinMs, 3).map((d) => `${d} bearbeitet`),
    ...(oben(module, dateiMinMs, 3).length ? [`Abacus: ${oben(module, dateiMinMs, 3).join(', ')}`] : []),
    ...oben(mails, mailMinMs, 3).map((m) => `E-Mail «${m}»`),
    ...(telefon >= telefonMinMs ? [`Telefonat (${Math.round(telefon / MIN)} Min.)`] : []),
  ];
  return fragmente.slice(0, max);
}

// "Lead: Teil; Teil; Teil" -- Lead = Titel der Pendenz bzw. bisheriger Text.
function beschreibungMit(lead, fragmente) {
  const l = String(lead ?? '').trim();
  if (!fragmente?.length) return l;
  return l ? `${l}: ${fragmente.join('; ')}` : fragmente.join('; ');
}

// Kurzer Text fuer ein abgespaltenes Stueck: aussagekraeftigstes Merkmal der laengsten Aktivitaet.
function textVon(a) {
  const roh = a.datei || a.mail_betreff || a.seite || a.titel || '';
  return String(roh).trim().slice(0, 120);
}

/**
 * @param start, ende  Timer-Beginn und -Ende in ms
 * @param mandantId    Mandant des Timers (null = intern -> es wird nichts abgespalten)
 * @param aktivitaeten Rohaktivitaeten des lokalen Dienstes (start, ende in ms, programm, titel ...)
 * @param zuordnen     (aktivitaet) => { mandantId, taetigkeitId, art, ignorieren, ausgeschlossen }
 * @param telefonMuster Muster fuer Telefon-/Besprechungsfenster
 * @param fremdMinMs   Mindestdauer einer Arbeit fuer einen anderen Mandanten zum Abspalten
 * @param lueckeMs     kurze Unterbrechungen innerhalb einer Fremd-Arbeit gelten als Teil davon
 * @param kategorieMinMs Kategorien (E-Mail, Telefon, Abacus) erst ab dieser Dauer nennen
 * @returns { teile: [{ mandantId, taetigkeitId, art, start, ende, minuten, text }],
 *            hauptIntervalle, hauptMinuten, kategorien: [{ key, label, minuten }], zusatzText }
 */
function sitzungAuswerten({
  start, ende, mandantId = null, aktivitaeten = [], zuordnen = () => ({}), telefonMuster = STANDARD_TELEFON_MUSTER,
  fremdMinMs = 3 * MIN, lueckeMs = 2 * MIN, kategorieMinMs = 2 * MIN,
}) {
  const gesamt = [[start, ende]];
  const leer = {
    teile: [], hauptIntervalle: gesamt, hauptMinuten: minutenVon(gesamt), kategorien: [], zusatzText: '', fragmente: [],
  };
  if (!(ende > start)) return leer;

  // Aktivitaeten auf den Timer-Zeitraum zuschneiden, Ausgeschlossenes/Ignoriertes weglassen.
  const acts = [];
  for (const a of aktivitaeten) {
    if (a.status && a.status !== 'offen') continue;
    const s = Math.max(Number(a.start), start);
    const e = Math.min(Number(a.ende), ende);
    if (!(e > s)) continue;
    const z = zuordnen(a) ?? {};
    if (a.ausgeschlossen || z.ausgeschlossen || z.ignorieren) continue;
    acts.push({ a, z, s, e });
  }
  acts.sort((x, y) => x.s - y.s);

  // Fremd-Arbeit: Zuordnung auf einen anderen Mandanten als der des Timers.
  const runs = [];
  if (mandantId != null) {
    let lauf = null;
    const schliesse = () => { if (lauf) { runs.push(lauf); lauf = null; } };
    for (const x of acts) {
      const fremd = x.z.mandantId != null && Number(x.z.mandantId) !== Number(mandantId);
      if (!fremd) continue;
      if (lauf && lauf.mandantId === Number(x.z.mandantId) && x.s - lauf.ende <= lueckeMs) {
        lauf.ende = Math.max(lauf.ende, x.e);
        lauf.acts.push(x);
      } else {
        schliesse();
        lauf = { mandantId: Number(x.z.mandantId), start: x.s, ende: x.e, acts: [x] };
      }
    }
    schliesse();
  }

  const teile = runs
    .filter((r) => r.ende - r.start >= fremdMinMs)
    .map((r) => {
      // Laengste Aktivitaet bestimmt Taetigkeit, Art und Text.
      const haupt = r.acts.reduce((m, x) => ((x.e - x.s) > (m.e - m.s) ? x : m), r.acts[0]);
      return {
        mandantId: r.mandantId,
        taetigkeitId: haupt.z.taetigkeitId ?? null,
        art: haupt.z.art && haupt.z.art !== 'intern' ? haupt.z.art : 'pauschal',
        start: r.start,
        ende: r.ende,
        minuten: Math.max(1, Math.round((r.ende - r.start) / MIN)),
        text: textVon(haupt.a),
        fragmente: fragmenteVon(r.acts.map((x) => ({ a: x.a, ms: x.e - x.s })), telefonMuster),
      };
    });

  const fremdIntervalle = teile.map((t) => [t.start, t.ende]);
  const rest = abziehen(normalisiereIntervalle(gesamt), fremdIntervalle);
  const hauptMinuten = minutenVon(rest);
  // Wuerde nichts uebrig bleiben, ist eher der Timer falsch gesetzt -- dann nichts abspalten.
  if (teile.length && hauptMinuten < 1) return leer;

  // Wesentliche Wechsel im verbleibenden Teil: E-Mail, Telefon, Abacus.
  const summen = { telefon: 0, email: 0, abacus: 0 };
  for (const x of acts) {
    const k = kategorieVon(x.a, telefonMuster);
    if (!k) continue;
    summen[k] += dauerMs(abziehen([[x.s, x.e]], fremdIntervalle));
  }
  const kategorien = Object.entries(summen)
    .filter(([, ms]) => ms >= kategorieMinMs)
    .map(([key, ms]) => ({ key, label: KATEGORIEN[key], minuten: Math.round(ms / MIN) }))
    .sort((x, y) => y.minuten - x.minuten);
  const zusatzText = kategorien.length
    ? `davon ${kategorien.map((k) => `${k.label} ${k.minuten} Min.`).join(', ')}`
    : '';

  // Tätigkeitstext fuer den verbleibenden Teil (ohne abgespaltene Zeit).
  const fragmente = fragmenteVon(
    acts.map((x) => ({ a: x.a, ms: dauerMs(abziehen([[x.s, x.e]], fremdIntervalle)) })).filter((x) => x.ms > 0),
    telefonMuster,
  );

  return { teile, hauptIntervalle: rest, hauptMinuten, kategorien, zusatzText, fragmente };
}

// Text mit Zusatz: "Pendenztitel (davon E-Mail 12 Min., Telefon 8 Min.)".
function mitZusatz(text, zusatzText) {
  const t = String(text ?? '').trim();
  if (!zusatzText) return t;
  return t ? `${t} (${zusatzText})` : zusatzText;
}

export { sitzungAuswerten, kategorieVon, mitZusatz, fragmenteVon, beschreibungMit, STANDARD_TELEFON_MUSTER };
