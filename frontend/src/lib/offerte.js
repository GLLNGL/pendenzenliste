// Offerten (v7) -- Rechenlogik wie im bisherigen Blatt "Angebot" des Excel-Preiskalkulators.
import { preisProEinheit, LEISTUNGS_GRUPPEN, leistungsGruppe } from './preise.js';

const OFFERT_STATUS = ['Entwurf', 'Versendet', 'Angenommen', 'Abgelehnt'];

function runden(z) {
  return Math.round(z * 100) / 100;
}

function positionAusLeistung(leistung, ansaetze, menge = '') {
  // Ohne Menge: Standardmenge der Leistung vorschlagen (z.B. 4 Quartalsabrechnungen pro Jahr).
  const vorschlag = menge === '' || menge == null ? (leistung.standard_menge != null ? String(Number(leistung.standard_menge)) : '') : menge;
  return {
    leistung_id: leistung.id, abacus_modul_id: null, bezeichnung: leistung.name, einheit: leistung.einheit,
    turnus: leistung.turnus, menge: vorschlag, preis_pro_einheit: runden(preisProEinheit(leistung, ansaetze) ?? 0),
    minuten_pro_einheit: leistung.minuten_pro_einheit ?? null, angebot_gruppe: leistung.angebot_gruppe ?? null, ist_lizenz: false,
  };
}

function positionAusModul(modul, menge = 1) {
  return {
    leistung_id: null, abacus_modul_id: modul.id, bezeichnung: modul.name, einheit: 'Mt.', turnus: 'monatlich',
    menge, preis_pro_einheit: Number(modul.chf_pro_monat), minuten_pro_einheit: null, angebot_gruppe: null, ist_lizenz: true,
  };
}

// CHF pro Monat einer Position (jaehrliche Leistungen auf 12 Monate verteilt).
function betragMonat(pos) {
  const z = Number(pos.menge || 0) * Number(pos.preis_pro_einheit || 0);
  return pos.turnus === 'jaehrlich' ? z / 12 : z;
}

// Zeilen fuer das Dokument, nach Thema gegliedert (Finanzbuchhaltung, Lohn, MWST,
// Jahresabschluss ...): Ein Thema mit mehreren Positionen erhaelt eine Titelzeile mit
// Untertotal (art 'gruppe', Pos. 2) und darunter die Positionen (art 'unter', Pos. 2.1, 2.2) --
// auch bei nur einer Position, damit jeder Uebertitel (z.B. MWST) sichtbar summiert ist.
// Lizenzen folgen als eigener Titel "ABACUS-Lizenzen", Positionsnummern laufen durch.
function dokumentZeilen(positionen) {
  const reihenfolge = [...LEISTUNGS_GRUPPEN.map((g) => g.id), 'weitere'];
  const themen = new Map();
  for (const p of positionen.filter((x) => !x.ist_lizenz)) {
    // Eigene Dienstleistungen (ohne Katalogeintrag) koennen einer Hauptdienstleistung zugeordnet sein.
    const gewaehlt = !p.leistung_id ? LEISTUNGS_GRUPPEN.find((x) => x.id === p.angebot_gruppe) : null;
    const g = gewaehlt ?? leistungsGruppe({ name: p.bezeichnung });
    if (!themen.has(g.id)) themen.set(g.id, { name: g.name, positionen: [] });
    themen.get(g.id).positionen.push(p);
  }
  const zeile = (p) => ({ bezeichnung: p.bezeichnung, menge: p.menge, einheit: p.einheit, ePreis: Number(p.preis_pro_einheit), gPreis: betragMonat(p) });
  const leistungen = [];
  let nr = 0;
  for (const id of reihenfolge) {
    const t = themen.get(id);
    if (!t) continue;
    nr += 1;
    leistungen.push({ art: 'gruppe', pos: nr, bezeichnung: t.name, menge: '', einheit: '', ePreis: null, gPreis: t.positionen.reduce((s, p) => s + betragMonat(p), 0) });
    t.positionen.forEach((p, i) => {
      // "JAS – Kontenabstimmungen" steht unter "Jahresabschluss" als "Kontenabstimmungen".
      const z = zeile(p);
      z.bezeichnung = String(z.bezeichnung ?? '').replace(/^JAS\s*[–-]\s*/, '');
      leistungen.push({ art: 'unter', pos: `${nr}.${i + 1}`, ...z });
    });
  }
  // Lizenzen: ebenfalls mit Titelzeile "ABACUS-Lizenzen" und Untertotal.
  const lizPos = positionen.filter((x) => x.ist_lizenz);
  const lizenzen = [];
  if (lizPos.length) {
    nr += 1;
    lizenzen.push({ art: 'gruppe', pos: nr, bezeichnung: 'ABACUS-Lizenzen', menge: '', einheit: '', ePreis: null, gPreis: lizPos.reduce((sum, p) => sum + betragMonat(p), 0) });
    lizPos.forEach((p, i) => lizenzen.push({ art: 'unter', pos: `${nr}.${i + 1}`, ...zeile(p) }));
  }
  return { leistungen, lizenzen };
}

// Aufgabenteilung der Offerte: eine Zeile pro Aufgabe, "Kunde | Wir". Aenderbar unter Preise.
const STANDARD_AUFGABENTEILUNG = [
  'Offerten und Rechnungen erstellen | Buchhaltung führen und abstimmen',
  'Zahlungseingänge zuordnen, Mahnungen | Kreditoren und Löhne verarbeiten',
  'Belege und Lohnangaben rechtzeitig liefern | MWST, Jahresabschluss und Steuererklärung',
  'Zahlungen freigeben | Quartalsgespräche und laufende Betreuung',
].join('\n');

function aufgabenteilungZeilen(text) {
  return String(text ?? STANDARD_AUFGABENTEILUNG).split('\n').map((z) => z.split('|').map((x) => x.trim()))
    .filter((z) => z[0] || z[1]).map((z) => [z[0] ?? '', z[1] ?? '']);
}

function totale(positionen, offerte) {
  const netto = positionen.reduce((s, p) => s + betragMonat(p), 0);
  const rabatt = netto * (Number(offerte.rabatt_prozent || 0) / 100);
  const nettoNachRabatt = netto - rabatt;
  const mwst = offerte.mwst_pflichtig ? nettoNachRabatt * (Number(offerte.mwst_satz ?? 8.1) / 100) : 0;
  return { netto, rabatt, nettoNachRabatt, mwst, total: nettoNachRabatt + mwst, jahr: nettoNachRabatt * 12 };
}

// Planzeit pro Monat (nur Leistungen mit Zeit pro Einheit) und daraus der Satz pro Planstunde
// nach Rabatt -- zeigt schon beim Offerieren, ob der Preis die Zeit deckt.
function planung(positionen, offerte) {
  const faktor = 1 - Number(offerte.rabatt_prozent || 0) / 100;
  let minuten = 0;
  let ertrag = 0;
  let ohneZeit = 0;
  for (const p of positionen.filter((x) => !x.ist_lizenz)) {
    if (p.minuten_pro_einheit == null || p.minuten_pro_einheit === '') { ohneZeit += 1; continue; }
    const m = Number(p.menge || 0) * Number(p.minuten_pro_einheit);
    minuten += p.turnus === 'jaehrlich' ? m / 12 : m;
    ertrag += betragMonat(p) * faktor;
  }
  return { minuten, satz: minuten > 0 ? ertrag / (minuten / 60) : null, ohneZeit };
}

function naechsteNummer(offerten, jahr) {
  const praefix = `A-${jahr}-`;
  const hoechste = offerten.reduce((max, o) => {
    if (!o.nummer?.startsWith(praefix)) return max;
    const n = Number(o.nummer.slice(praefix.length));
    return Number.isFinite(n) ? Math.max(max, n) : max;
  }, 0);
  return `${praefix}${String(hoechste + 1).padStart(2, '0')}`;
}

// Pauschalen, die bei Annahme entstehen: eine pro Katalog-Position, Betrag nach Rabatt.
function pauschalenAusOfferte(offerte, positionen) {
  const faktor = 1 - Number(offerte.rabatt_prozent || 0) / 100;
  return positionen
    .filter((p) => p.leistung_id || p.abacus_modul_id)
    .map((p) => ({
      leistung_id: p.ist_lizenz ? null : p.leistung_id,
      abacus_modul_id: p.ist_lizenz ? p.abacus_modul_id : null,
      menge: p.menge === '' ? null : Number(p.menge),
      betrag_monat: runden(betragMonat(p) * faktor),
    }));
}

// Standardtext der Offert-Mail: warm, aber sachlich. Gruss und Absender kommen aus der Signatur. Wer den alten Standardtext nie angepasst
// hat, erhaelt automatisch den neuen (eigene Texte bleiben unveraendert).
const OFFERTE_MAILTEXT_ALT = 'Guten Tag {ansprechperson}\n\nBesten Dank für Ihr Interesse. Im Anhang erhalten Sie unser Angebot {nummer} für {mandant}. Es ist gültig bis {gueltigBis}.\n\nFür Fragen stehen wir Ihnen gerne zur Verfügung.\n\nFreundliche Grüsse\n{bearbeiter}\n{firma}';
const OFFERTE_MAILTEXT = [
  'Guten Tag {ansprechperson}',
  '',
  'Herzlichen Dank für Ihre Anfrage und das Vertrauen, das Sie uns damit entgegenbringen.',
  '',
  'Gerne senden wir Ihnen im Anhang unser Angebot {nummer} für {mandant}. Wir haben die Leistungen so zusammengestellt, wie wir sie aufgrund Ihrer Angaben einschätzen. Sollte etwas nicht ganz passen oder sich Ihre Situation anders darstellen, passen wir das Angebot selbstverständlich gerne an.',
  '',
  'Das Angebot ist gültig bis {gueltigBis}. Für Fragen oder ein persönliches Gespräch sind wir jederzeit gerne für Sie da.',
  '',
  'Wir freuen uns, von Ihnen zu hören.',
].join('\n');
function offerteMailText(gespeichert) {
  const t = String(gespeichert ?? '');
  const norm = (x) => x.replace(/\r/g, '').trim();
  return !t.trim() || norm(t) === norm(OFFERTE_MAILTEXT_ALT) ? OFFERTE_MAILTEXT : t;
}

// Platzhalter {name} in Mail-/Konditionen-Texten ersetzen.
function textErsetzen(vorlage, werte) {
  return String(vorlage ?? '').replace(/\{(\w+)\}/g, (_, k) => (werte[k] ?? ''));
}

// "CHF 1'234.50" -- Schweizer Format mit Apostroph wie im Excel.
function chf(betrag) {
  const s = Number(betrag || 0).toFixed(2);
  const [ganz, rappen] = s.replace('-', '').split('.');
  return `${Number(betrag) < 0 ? '-' : ''}CHF ${ganz.replace(/\B(?=(\d{3})+(?!\d))/g, "'")}.${rappen}`;
}

export {
  OFFERT_STATUS, positionAusLeistung, positionAusModul, betragMonat, dokumentZeilen, totale, planung,
  naechsteNummer, pauschalenAusOfferte, textErsetzen, chf, runden, OFFERTE_MAILTEXT, offerteMailText, STANDARD_AUFGABENTEILUNG, aufgabenteilungZeilen };
