// Mandatscontrolling (Zeiterfassung Phase 2, Spez. 10, 13-16): interne Kostensaetze mit
// Gueltigkeit, Nachkalkulation pro Mandant, Ampel, Hinweise, rollierende Auswertung, Soll-Ist,
// Dashboard-Kennzahlen. Reine Funktionen (Tests: tests/controlling.test.js).
// Alle Formeln sind in docs/zeiterfassung.md beschrieben.
import { planMinutenMonat, zielansatz } from './preise.js';
import { betragExtra, kulanzWert, MANDATS_ARTEN } from './zeit.js';

const STANDARD_ZIELMARGE = 25;
const runden2 = (x) => Math.round(x * 100 + (x >= 0 ? 1e-9 : -1e-9)) / 100;
const pad = (n) => String(n).padStart(2, '0');

// ---------- Kalender ----------

function datumUtc(iso) {
  const [j, m, t] = String(iso).slice(0, 10).split('-').map(Number);
  return new Date(Date.UTC(j, m - 1, t));
}
function isoUtc(d) {
  return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`;
}

/** Monat 'JJJJ-MM' -> { von, bis } (ISO-Daten). */
function monatGrenzen(monat) {
  const [j, m] = monat.split('-').map(Number);
  return { von: `${monat}-01`, bis: isoUtc(new Date(Date.UTC(j, m, 0))) };
}

/** Alle Monate 'JJJJ-MM', die den Zeitraum beruehren. */
function monatsListe(von, bis) {
  const liste = [];
  let [j, m] = von.slice(0, 7).split('-').map(Number);
  const ende = bis.slice(0, 7);
  for (;;) {
    const monat = `${j}-${pad(m)}`;
    liste.push(monat);
    if (monat >= ende) break;
    m += 1;
    if (m > 12) { m = 1; j += 1; }
  }
  return liste;
}

/** Die n Monate bis und mit 'JJJJ-MM' (aelteste zuerst). */
function letzteMonate(monat, n) {
  const [j, m] = monat.split('-').map(Number);
  const liste = [];
  for (let i = n - 1; i >= 0; i -= 1) {
    const d = new Date(Date.UTC(j, m - 1 - i, 1));
    liste.push(`${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}`);
  }
  return liste;
}

/** Arbeitstage Mo-Fr im Zeitraum (inklusiv, ohne Feiertage). */
function arbeitstage(von, bis) {
  let n = 0;
  for (let d = datumUtc(von); isoUtc(d) <= bis; d.setUTCDate(d.getUTCDate() + 1)) {
    const tag = d.getUTCDay();
    if (tag !== 0 && tag !== 6) n += 1;
  }
  return n;
}

/**
 * Ueberlappung eines Gueltigkeitszeitraums (gueltig_ab/gueltig_bis) mit [von, bis] in Monaten:
 * volle Kalendermonate zaehlen 1, angebrochene anteilig nach Tagen des jeweiligen Monats --
 * eine Monatspauschale ergibt so in jedem Monat genau ihren Betrag.
 */
function monateUeberlappung(p, von, bis) {
  const a = p.gueltig_ab > von ? p.gueltig_ab : von;
  const b = p.gueltig_bis && p.gueltig_bis < bis ? p.gueltig_bis : bis;
  if (a > b) return 0;
  let summe = 0;
  for (const monat of monatsListe(a, b)) {
    const g = monatGrenzen(monat);
    const start = a > g.von ? a : g.von;
    const ende = b < g.bis ? b : g.bis;
    const tage = (datumUtc(ende) - datumUtc(start)) / 86400000 + 1;
    summe += tage / Number(g.bis.slice(8, 10));
  }
  return summe;
}

// ---------- Kostensaetze (Spez. 10) ----------

function gueltigAm(zeile, datum) {
  return zeile.gueltig_ab <= datum && (!zeile.gueltig_bis || zeile.gueltig_bis >= datum);
}

/** Massgebende Kostensatz-Zeile einer Person an einem Datum (bei Ueberschneidung die juengste). */
function kostensatzZeile(kostensaetze, mitarbeiterId, datum) {
  let beste = null;
  for (const k of kostensaetze ?? []) {
    if (Number(k.mitarbeiter_id) !== Number(mitarbeiterId) || !gueltigAm(k, datum)) continue;
    if (!beste || k.gueltig_ab > beste.gueltig_ab) beste = k;
  }
  return beste;
}

/** Funktion (mitarbeiterId, datum) => interner Kostensatz CHF/h oder null. */
function kostensatzFuer(kostensaetze) {
  return (mitarbeiterId, datum) => {
    const k = kostensatzZeile(kostensaetze, mitarbeiterId, String(datum).slice(0, 10));
    return k ? Number(k.kostensatz) : null;
  };
}

/** Soll-Arbeitszeit in Minuten: pro Arbeitstag Vollzeit-Wochenstunden x Pensum / 5. */
function sollArbeitsMinuten(kostensaetze, mitarbeiterId, von, bis) {
  let minuten = 0;
  for (let d = datumUtc(von); isoUtc(d) <= bis; d.setUTCDate(d.getUTCDate() + 1)) {
    const tag = d.getUTCDay();
    if (tag === 0 || tag === 6) continue;
    const k = kostensatzZeile(kostensaetze, mitarbeiterId, isoUtc(d));
    if (k) minuten += (Number(k.vollzeit_stunden_woche) * (Number(k.pensum) / 100) / 5) * 60;
  }
  return Math.round(minuten);
}

// ---------- Weitere direkte Mandatskosten ----------

/** Betrag einer Kostenzeile im Zeitraum: einmalig am Datum, monatlich anteilig (tagesgenau). */
function kostenImZeitraum(k, von, bis) {
  if (k.turnus === 'monatlich') return Number(k.betrag) * monateUeberlappung(k, von, bis);
  return k.gueltig_ab >= von && k.gueltig_ab <= bis ? Number(k.betrag) : 0;
}

// ---------- Ampel (Spez. 15) ----------

const AMPEL = {
  gruen: { label: 'Grün', symbol: '●', text: 'Marge ≥ 25 %' },
  gelb: { label: 'Gelb', symbol: '◐', text: 'Marge 10 bis < 25 %' },
  orange: { label: 'Orange', symbol: '◔', text: 'Marge 0 bis < 10 %' },
  rot: { label: 'Rot', symbol: '▲', text: 'negative Marge' },
};

function ampelMarge(marge) {
  if (marge == null || Number.isNaN(marge)) return null;
  if (marge >= 25) return 'gruen';
  if (marge >= 10) return 'gelb';
  if (marge >= 0) return 'orange';
  return 'rot';
}

// ---------- Nachkalkulation (Spez. 14) ----------

function leereSumme() {
  return {
    minuten: 0, minutenArt: { pauschal: 0, extra: 0, kulanz: 0, nicht_verrechenbar: 0 },
    personalkosten: 0, ohneKostensatzMinuten: 0, honorarPauschal: 0, zusatz: 0, zusatzOffen: 0,
    lizenzUmsatz: 0, lizenzKosten: 0, weitereKosten: 0, kulanzWert: 0, leistungswert: 0,
    sollMinuten: 0, planMinuten: 0, monate: 0, leistungen: new Map(),
  };
}

function leistungsZeile(s, leistungId, name) {
  const key = leistungId ?? 0;
  if (!s.leistungen.has(key)) {
    s.leistungen.set(key, { leistungId: leistungId ?? null, name, sollMinuten: 0, istMinuten: 0, personalkosten: 0, honorar: 0 });
  }
  return s.leistungen.get(key);
}

/**
 * Rohsummen eines Mandanten im Zeitraum [von, bis].
 * eintraege: Zeiteintraege dieses Mandanten (alle Personen) -- nur abgeschlossene, mandatsbezogene zaehlen.
 * pauschalen: mandant_pauschalen des Mandanten; module: abacus_module (Einkaufspreis als Rueckfall).
 */
function mandatSummen({ mandant, eintraege, pauschalen, module = [], kosten = [], kostensatz, leistungen = [], ansaetze = [], von, bis }) {
  const s = leereSumme();
  const leistungNach = new Map(leistungen.map((l) => [l.id, l]));
  const modulNach = new Map(module.map((m) => [m.id, m]));
  s.monate = monateUeberlappung({ gueltig_ab: von, gueltig_bis: bis }, von, bis);

  for (const p of pauschalen ?? []) {
    const monate = monateUeberlappung(p, von, bis);
    if (monate <= 0) continue;
    const betrag = Number(p.betrag_monat || 0) * monate;
    if (p.abacus_modul_id) {
      s.lizenzUmsatz += betrag;
      const einkauf = p.einkauf_monat ?? modulNach.get(p.abacus_modul_id)?.einkaufspreis_pro_monat ?? 0;
      s.lizenzKosten += Number(einkauf || 0) * monate;
    } else {
      const l = leistungNach.get(p.leistung_id);
      const plan = (planMinutenMonat(l, p.menge) ?? 0) * monate;
      s.honorarPauschal += betrag;
      s.planMinuten += plan;
      const z = leistungsZeile(s, p.leistung_id, l?.name ?? 'ohne Leistung');
      z.sollMinuten += plan;
      z.honorar += betrag;
    }
  }
  for (const k of kosten ?? []) s.weitereKosten += kostenImZeitraum(k, von, bis);

  for (const e of eintraege ?? []) {
    if (e.minuten == null || !MANDATS_ARTEN.includes(e.art) || e.datum < von || e.datum > bis) continue;
    const min = Number(e.minuten);
    s.minuten += min;
    s.minutenArt[e.art] += min;
    const satz = kostensatz(e.mitarbeiter_id, e.datum);
    const kostenEintrag = satz != null ? (min / 60) * satz : 0;
    if (satz == null) s.ohneKostensatzMinuten += min;
    s.personalkosten += kostenEintrag;
    if (e.art === 'extra') {
      const b = betragExtra(e) ?? 0;
      s.zusatz += b;
      if (!e.rapport_id) s.zusatzOffen += b;
    }
    s.kulanzWert += kulanzWert(e) ?? 0;
    const l = leistungNach.get(e.leistung_id);
    const ansatz = e.stundenansatz_chf != null ? Number(e.stundenansatz_chf) : (l || ansaetze.length ? zielansatz(l, ansaetze) : null);
    s.leistungswert += ansatz != null ? (min / 60) * ansatz : 0;
    const z = leistungsZeile(s, e.leistung_id, l?.name ?? e.leistungen?.name ?? 'ohne Leistung');
    z.istMinuten += min;
    z.personalkosten += kostenEintrag;
  }

  // Soll-Stunden: vereinbart am Mandanten (pro Monat), sonst Planzeit aus den Pauschalen.
  const sollMonat = mandant?.soll_stunden_monat != null && mandant.soll_stunden_monat !== '' ? Number(mandant.soll_stunden_monat) : null;
  s.sollMinuten = sollMonat != null ? sollMonat * 60 * s.monate : s.planMinuten;
  return s;
}

/** Summen mehrerer Zeitraeume (z.B. Monate) zusammenzaehlen -- fuer rollierende Auswertungen. */
function summenAddieren(liste) {
  const s = leereSumme();
  for (const t of liste) {
    for (const k of ['minuten', 'personalkosten', 'ohneKostensatzMinuten', 'honorarPauschal', 'zusatz', 'zusatzOffen', 'lizenzUmsatz', 'lizenzKosten', 'weitereKosten', 'kulanzWert', 'leistungswert', 'sollMinuten', 'planMinuten', 'monate']) s[k] += t[k];
    for (const a of Object.keys(s.minutenArt)) s.minutenArt[a] += t.minutenArt[a];
    for (const z of t.leistungen.values()) {
      const ziel = leistungsZeile(s, z.leistungId, z.name);
      ziel.sollMinuten += z.sollMinuten; ziel.istMinuten += z.istMinuten; ziel.personalkosten += z.personalkosten; ziel.honorar += z.honorar;
    }
  }
  return s;
}

/**
 * Kennzahlen aus den Rohsummen (Spez. 14):
 *   Personalkosten       = Σ Stunden x interner Kostensatz der Person (am Datum)
 *   Mandatskosten        = Personalkosten + effektive Lizenzkosten + weitere direkte Kosten
 *   Mandatsumsatz        = Pauschalhonorar + Zusatzleistungen + verrechnete Lizenzen
 *   Gewinn / Marge       = Umsatz - Kosten; Gewinn / Umsatz x 100 (Gesamtmarge inkl. Lizenzen)
 *   Dienstleistungsmarge = (Pauschalhonorar + Zusatz - Personalkosten - weitere Kosten) / (Pauschalhonorar + Zusatz)
 *   Realisierter Satz    = (Pauschalhonorar + Zusatz) / Stunden
 *   Erforderl. Honorar   = (Personalkosten + weitere Kosten) / (1 - Zielmarge)  -- Zielmarge auf dem Dienstleistungshonorar
 */
function kennzahlen(s, zielmarge = STANDARD_ZIELMARGE) {
  const z = (zielmarge ?? STANDARD_ZIELMARGE) / 100;
  const dienstUmsatz = s.honorarPauschal + s.zusatz;
  const dienstKosten = s.personalkosten + s.weitereKosten;
  const umsatz = dienstUmsatz + s.lizenzUmsatz;
  const kosten = dienstKosten + s.lizenzKosten;
  const gewinn = umsatz - kosten;
  const dienstGewinn = dienstUmsatz - dienstKosten;
  const stunden = s.minuten / 60;
  const erforderlich = z < 1 ? dienstKosten / (1 - z) : null;
  const leer = umsatz === 0 && kosten === 0;
  const dienstMarge = dienstUmsatz > 0 ? (dienstGewinn / dienstUmsatz) * 100 : (dienstKosten > 0 ? -100 : null);
  const leistungenListe = [...s.leistungen.values()].map((l) => ({
    ...l,
    sollMinuten: Math.round(l.sollMinuten),
    abweichungMinuten: Math.round(l.istMinuten - l.sollMinuten),
    abweichungProzent: l.sollMinuten > 0 ? runden2(((l.istMinuten - l.sollMinuten) / l.sollMinuten) * 100) : null,
    personalkosten: runden2(l.personalkosten),
    honorar: runden2(l.honorar),
    satz: l.istMinuten > 0 && l.honorar > 0 ? runden2(l.honorar / (l.istMinuten / 60)) : null,
  })).sort((a, b) => b.sollMinuten - a.sollMinuten || b.istMinuten - a.istMinuten);

  return {
    minuten: s.minuten,
    minutenArt: { ...s.minutenArt },
    monate: s.monate,
    personalkosten: runden2(s.personalkosten),
    ohneKostensatzMinuten: s.ohneKostensatzMinuten,
    lizenzUmsatz: runden2(s.lizenzUmsatz),
    lizenzKosten: runden2(s.lizenzKosten),
    lizenzErgebnis: runden2(s.lizenzUmsatz - s.lizenzKosten),
    weitereKosten: runden2(s.weitereKosten),
    honorarPauschal: runden2(s.honorarPauschal),
    zusatz: runden2(s.zusatz),
    zusatzOffen: runden2(s.zusatzOffen),
    kulanzWert: runden2(s.kulanzWert),
    leistungswert: runden2(s.leistungswert),
    dienstUmsatz: runden2(dienstUmsatz),
    umsatz: runden2(umsatz),
    kosten: runden2(kosten),
    gewinn: runden2(gewinn),
    marge: umsatz > 0 ? runden2((gewinn / umsatz) * 100) : null,
    dienstGewinn: runden2(dienstGewinn),
    dienstMarge: dienstMarge == null ? null : runden2(dienstMarge),
    realisierterSatz: stunden > 0 && dienstUmsatz > 0 ? runden2(dienstUmsatz / stunden) : null,
    erforderlichesHonorar: erforderlich == null ? null : runden2(erforderlich),
    honorarLuecke: erforderlich == null ? null : runden2(erforderlich - dienstUmsatz),
    erforderlichePauschaleMonat: erforderlich == null || !s.monate ? null : runden2(Math.max(0, erforderlich - s.zusatz) / s.monate),
    pauschaleMonat: s.monate ? runden2(s.honorarPauschal / s.monate) : null,
    sollMinuten: Math.round(s.sollMinuten),
    abweichungMinuten: Math.round(s.minuten - s.sollMinuten),
    abweichungProzent: s.sollMinuten > 0 ? runden2(((s.minuten - s.sollMinuten) / s.sollMinuten) * 100) : null,
    ampel: leer ? null : ampelMarge(dienstMarge),
    leer,
    leistungen: leistungenListe,
  };
}

// ---------- Hinweise (Spez. 15) ----------

/**
 * Wirtschaftlichkeitshinweise fuer einen Mandanten.
 * reihe: Monatssummen (Rohsummen aus mandatSummen) der letzten 12 Monate bis zum Auswertungsmonat,
 *        aelteste zuerst. Einmalige und strukturelle Abweichungen werden ueber den rollierenden
 *        Durchschnitt (3/6/12 Monate) unterschieden, damit periodische Arbeiten (Jahresabschluss,
 *        Steuern) nicht einen einzelnen Monat falsch beurteilen lassen.
 */
function hinweise(reihe, { zielmarge = STANDARD_ZIELMARGE, offeneExtraAlt = 0 } = {}) {
  const liste = [];
  if (!reihe.length) return liste;
  const ziel = zielmarge ?? STANDARD_ZIELMARGE;
  const aktuell = kennzahlen(reihe[reihe.length - 1], ziel);
  const roll = (n) => kennzahlen(summenAddieren(reihe.slice(-n)), ziel);
  const r6 = roll(6);
  const r12 = roll(12);
  const mitDaten = reihe.filter((s) => s.minuten > 0 || s.honorarPauschal > 0);

  if (!aktuell.leer && aktuell.dienstMarge != null && aktuell.dienstMarge < ziel) {
    const strukturell = r6.dienstMarge != null && r6.dienstMarge < ziel;
    liste.push({
      typ: 'zielmarge', stufe: aktuell.dienstMarge < 0 ? 'kritisch' : 'warnung', art: strukturell ? 'strukturell' : 'einmalig',
      text: `Zielmarge unterschritten: ${aktuell.dienstMarge.toFixed(1)} % statt ${ziel} %`
        + (strukturell ? ` – auch rollierend 6 Monate (${r6.dienstMarge.toFixed(1)} %).` : ' – rollierend 6 Monate im Ziel, vermutlich einmalig.'),
    });
  }
  if (aktuell.sollMinuten > 0 && aktuell.minuten > aktuell.sollMinuten * 1.1) {
    liste.push({ typ: 'soll', stufe: 'warnung', art: 'einmalig', text: `Soll-Stunden um ${aktuell.abweichungProzent.toFixed(0)} % überschritten (${(aktuell.minuten / 60).toFixed(1)} h statt ${(aktuell.sollMinuten / 60).toFixed(1)} h).` });
  }
  if (reihe.length >= 4) {
    const vor = reihe.slice(-4, -1).map((s) => s.minuten);
    const schnitt = vor.reduce((a, b) => a + b, 0) / vor.length;
    const jetzt = reihe[reihe.length - 1].minuten;
    if (schnitt > 0 && jetzt > schnitt * 1.3 && jetzt - schnitt >= 60) {
      liste.push({ typ: 'anstieg', stufe: 'info', art: 'einmalig', text: `Zeitaufwand +${Math.round(((jetzt - schnitt) / schnitt) * 100)} % gegenüber dem Durchschnitt der 3 Vormonate.` });
    }
  }
  const nichtVerrechnetMonate = reihe.slice(-3).filter((s) => s.minutenArt.kulanz + s.minutenArt.nicht_verrechenbar > 0).length;
  if (nichtVerrechnetMonate >= 2) {
    liste.push({ typ: 'zusatz', stufe: 'warnung', art: 'strukturell', text: `In ${nichtVerrechnetMonate} der letzten 3 Monate Kulanz oder nicht verrechneter Aufwand – Leistungsumfang bzw. Verrechnung prüfen.` });
  }
  if (offeneExtraAlt > 0) {
    liste.push({ typ: 'offen', stufe: 'warnung', art: 'einmalig', text: `Zusatzleistungen von CHF ${offeneExtraAlt.toFixed(2)} sind älter als 60 Tage und noch nicht verrechnet.` });
  }
  const verlustMonate = reihe.slice(-6).filter((s) => {
    const k = kennzahlen(s, ziel);
    return !k.leer && k.dienstMarge != null && k.dienstMarge < 0;
  }).length;
  if (verlustMonate >= 3) {
    liste.push({ typ: 'verlust', stufe: 'kritisch', art: 'strukturell', text: `In ${verlustMonate} der letzten 6 Monate unwirtschaftlich (negative Marge).` });
  }
  if (mitDaten.length >= 3 && r12.dienstMarge != null && r12.dienstMarge < ziel && r12.erforderlichePauschaleMonat != null && r12.pauschaleMonat) {
    liste.push({
      typ: 'pauschale', stufe: 'warnung', art: 'strukturell',
      text: `Pauschalhonorar überprüfen: rollierend 12 Monate ${r12.dienstMarge.toFixed(1)} % Marge; für ${ziel} % nötig ca. CHF ${r12.erforderlichePauschaleMonat.toFixed(0)}/Mt. (heute CHF ${r12.pauschaleMonat.toFixed(0)}/Mt.).`,
    });
  }
  return liste;
}

// ---------- Auswertung aller Mandanten ----------

function gruppiere(liste, schluessel) {
  const m = new Map();
  for (const x of liste ?? []) {
    const k = x[schluessel];
    if (k == null) continue;
    if (!m.has(k)) m.set(k, []);
    m.get(k).push(x);
  }
  return m;
}

/**
 * Nachkalkulation aller Mandanten fuer einen Auswertungsmonat bzw. Zeitraum.
 * zeitraum: { von, bis }; reiheBis: 'JJJJ-MM' (Monat, bis zu dem die 12-Monatsreihe laeuft).
 * eintraege muessen die 12 Monate vor reiheBis abdecken (fuer Hinweise und rollierende Werte).
 */
function mandateAuswerten({ mandanten, eintraege, pauschalen, module, kosten, kostensaetze, leistungen, ansaetze, zeitraum, reiheBis, heute }) {
  const satz = kostensatzFuer(kostensaetze);
  const eNach = gruppiere(eintraege, 'mandant_id');
  const pNach = gruppiere(pauschalen, 'mandant_id');
  const kNach = gruppiere(kosten, 'mandant_id');
  const monate = letzteMonate(reiheBis, 12);
  const grenzeAlt = heute ? isoUtc(new Date(datumUtc(heute).getTime() - 60 * 86400000)) : null;
  const ids = new Set([...eNach.keys(), ...pNach.keys(), ...kNach.keys()]);
  const mandantNach = new Map((mandanten ?? []).map((m) => [m.id, m]));

  const ergebnis = [];
  for (const id of ids) {
    const mandant = mandantNach.get(id) ?? { id, name: '–' };
    const basis = { mandant, eintraege: eNach.get(id) ?? [], pauschalen: pNach.get(id) ?? [], module, kosten: kNach.get(id) ?? [], kostensatz: satz, leistungen, ansaetze };
    const summe = mandatSummen({ ...basis, ...zeitraum });
    const zielmarge = mandant.zielmarge != null ? Number(mandant.zielmarge) : STANDARD_ZIELMARGE;
    const k = kennzahlen(summe, zielmarge);
    const reihe = monate.map((mo) => mandatSummen({ ...basis, ...monatGrenzen(mo) }));
    const offeneExtraAlt = grenzeAlt ? (eNach.get(id) ?? [])
      .filter((e) => e.art === 'extra' && !e.rapport_id && e.minuten != null && e.datum < grenzeAlt)
      .reduce((s, e) => s + (betragExtra(e) ?? 0), 0) : 0;
    if (k.leer && k.minuten === 0 && reihe.every((r) => r.minuten === 0 && r.honorarPauschal === 0)) continue;
    ergebnis.push({
      mandantId: id,
      name: mandant.name,
      kundenNr: mandant.kunden_nr ?? null,
      zielmarge,
      ...k,
      rollierend: { 3: kennzahlen(summenAddieren(reihe.slice(-3)), zielmarge), 6: kennzahlen(summenAddieren(reihe.slice(-6)), zielmarge), 12: kennzahlen(summenAddieren(reihe), zielmarge) },
      verlauf: monate.map((mo, i) => ({ monat: mo, ...pick(kennzahlen(reihe[i], zielmarge)) })),
      hinweise: hinweise(reihe, { zielmarge, offeneExtraAlt: runden2(offeneExtraAlt) }),
    });
  }
  return ergebnis.sort((a, b) => String(a.name).localeCompare(String(b.name), 'de-CH'));
}

function pick(k) {
  return { minuten: k.minuten, dienstUmsatz: k.dienstUmsatz, kosten: k.kosten, dienstMarge: k.dienstMarge, marge: k.marge, ampel: k.ampel, leer: k.leer };
}

function totale(zeilen) {
  const t = leereSumme();
  for (const z of zeilen) {
    t.minuten += z.minuten; t.personalkosten += z.personalkosten; t.honorarPauschal += z.honorarPauschal; t.zusatz += z.zusatz;
    t.zusatzOffen += z.zusatzOffen; t.lizenzUmsatz += z.lizenzUmsatz; t.lizenzKosten += z.lizenzKosten; t.weitereKosten += z.weitereKosten;
    t.kulanzWert += z.kulanzWert; t.leistungswert += z.leistungswert; t.sollMinuten += z.sollMinuten; t.ohneKostensatzMinuten += z.ohneKostensatzMinuten;
    for (const a of Object.keys(t.minutenArt)) t.minutenArt[a] += z.minutenArt[a];
    t.monate = Math.max(t.monate, z.monate);
  }
  return kennzahlen(t);
}

// ---------- Dashboard (Spez. 13) ----------

/**
 * Zeitkennzahlen fuer das Dashboard: Stunden nach Kategorie, Auslastung, Verteilung pro
 * Mandant / Taetigkeit / Person. eintraege: bereits gefiltert (Zeitraum, Person, Mandant, Leistung).
 */
function zeitKennzahlen({ eintraege, kostensaetze = [], mitarbeitende = [], von, bis }) {
  const satz = kostensatzFuer(kostensaetze);
  const r = { gesamt: 0, mandat: 0, intern: 0, extra: 0, kulanz: 0, nichtVerrechenbar: 0, pauschal: 0, kosten: 0, kulanzWert: 0, extraBetrag: 0 };
  const proMandant = new Map();
  const proTaetigkeit = new Map();
  const proPerson = new Map();
  const add = (map, key, name, min) => {
    if (!map.has(key)) map.set(key, { key, name, minuten: 0 });
    map.get(key).minuten += min;
  };
  for (const e of eintraege ?? []) {
    if (e.minuten == null) continue;
    const min = Number(e.minuten);
    r.gesamt += min;
    if (MANDATS_ARTEN.includes(e.art)) {
      r.mandat += min;
      const s = satz(e.mitarbeiter_id, e.datum);
      if (s != null) r.kosten += (min / 60) * s;
    } else r.intern += min;
    if (e.art === 'pauschal') r.pauschal += min;
    if (e.art === 'extra') { r.extra += min; r.extraBetrag += betragExtra(e) ?? 0; }
    if (e.art === 'kulanz') { r.kulanz += min; r.kulanzWert += kulanzWert(e) ?? 0; }
    if (e.art === 'nicht_verrechenbar') r.nichtVerrechenbar += min;
    add(proMandant, e.mandant_id ?? 'intern', e.mandanten?.name ?? (e.mandant_id ? '–' : 'Intern'), min);
    const tKey = e.taetigkeiten?.code ?? e.leistung_id ?? 'ohne';
    const tName = e.taetigkeiten ? `${e.taetigkeiten.code} ${e.taetigkeiten.name}` : (e.leistungen?.name ?? 'ohne Tätigkeit');
    add(proTaetigkeit, tKey, tName, min);
    add(proPerson, e.mitarbeiter_id ?? 0, e.mitarbeitende?.name ?? '–', min);
  }
  const personen = new Set((eintraege ?? []).map((e) => e.mitarbeiter_id).filter((x) => x != null));
  const ids = personen.size ? [...personen] : mitarbeitende.map((m) => m.id);
  const sollMinuten = von && bis ? ids.reduce((s, id) => s + sollArbeitsMinuten(kostensaetze, id, von, bis), 0) : 0;
  const sortiert = (map) => [...map.values()].sort((a, b) => b.minuten - a.minuten);
  return {
    ...r,
    kosten: runden2(r.kosten),
    kulanzWert: runden2(r.kulanzWert),
    extraBetrag: runden2(r.extraBetrag),
    sollMinuten,
    auslastung: sollMinuten > 0 ? runden2((r.mandat / sollMinuten) * 100) : null,
    anteilMandat: r.gesamt > 0 ? runden2((r.mandat / r.gesamt) * 100) : null,
    proMandant: sortiert(proMandant),
    proTaetigkeit: sortiert(proTaetigkeit),
    proPerson: sortiert(proPerson),
  };
}

export {
  STANDARD_ZIELMARGE, AMPEL, monatGrenzen, monatsListe, letzteMonate, arbeitstage,
  monateUeberlappung, kostensatzZeile, kostensatzFuer, sollArbeitsMinuten, kostenImZeitraum, ampelMarge,
  mandatSummen, summenAddieren, kennzahlen, hinweise, mandateAuswerten, totale, zeitKennzahlen,
};
