// Mandantenakte: Kennzahlen und "Braucht Aufmerksamkeit" fuer einen Mandanten aus den
// Daten der verbundenen Module (Pendenzen, Zeit, Verrechnung, Controlling). Reine Logik.
import { betragExtra } from './zeit.js';

const TAG_MS = 24 * 60 * 60 * 1000;

function tageZwischen(vonIso, bisIso) {
  return Math.round((Date.parse(`${bisIso}T00:00:00Z`) - Date.parse(`${vonIso}T00:00:00Z`)) / TAG_MS);
}

/**
 * Nicht verrechnete Extra-Zeit (ohne Rapport): Minuten, Betrag, aeltestes und juengstes Datum.
 * Grundlage fuer "Rapport erstellen" mit dem passenden Zeitraum.
 */
function offeneZusatzleistungen(eintraege) {
  const offen = eintraege.filter((e) => e.art === 'extra' && e.minuten != null && !e.rapport_id);
  if (!offen.length) return { anzahl: 0, minuten: 0, betrag: 0, von: null, bis: null };
  const daten = offen.map((e) => e.datum).sort();
  return {
    anzahl: offen.length,
    minuten: offen.reduce((s, e) => s + Number(e.minuten), 0),
    betrag: offen.reduce((s, e) => s + (betragExtra(e) ?? 0), 0),
    von: daten[0],
    bis: daten.at(-1),
  };
}

/**
 * Kennzahlen der Uebersicht.
 * pendenzen: offene Pendenzen des Mandanten; eintraege: Zeiteintraege (beliebiger Zeitraum);
 * extra: alle Extra-Eintraege des Mandanten (fuer "nicht verrechnet").
 */
function aktenKennzahlen({ pendenzen = [], eintraege = [], extra = [], heute }) {
  const monat = heute.slice(0, 7);
  const ueberfaellig = pendenzen.filter((p) => p.faelligkeit && p.faelligkeit < heute);
  const minutenMonat = eintraege.filter((e) => e.minuten != null && String(e.datum).startsWith(monat)).reduce((s, e) => s + Number(e.minuten), 0);
  return {
    offen: pendenzen.length,
    ueberfaellig: ueberfaellig.length,
    minutenMonat,
    zusatz: offeneZusatzleistungen(extra),
  };
}

/**
 * "Braucht Aufmerksamkeit" fuer einen Mandanten. Jeder Punkt hat eine Aktion (art), die die
 * Oberflaeche in einen Absprung oder Dialog uebersetzt.
 * auswertung: Zeile aus mandateAuswerten (oder null), onboarding: { offen } (oder null).
 */
function aktenHinweise({ kennzahlen, auswertung = null, mandant = {}, onboardingOffen = 0, heute }) {
  const punkte = [];
  if (kennzahlen.ueberfaellig > 0) {
    punkte.push({ key: 'ueberfaellig', stufe: 'kritisch', text: `${kennzahlen.ueberfaellig} Pendenz${kennzahlen.ueberfaellig === 1 ? '' : 'en'} überfällig`, aktion: 'pendenzen' });
  }
  const z = kennzahlen.zusatz;
  if (z.anzahl > 0) {
    const alt = z.von ? tageZwischen(z.von, heute) : 0;
    punkte.push({
      key: 'zusatz', stufe: alt > 60 ? 'kritisch' : 'warnung',
      text: `Zusatzleistungen nicht verrechnet: ${z.anzahl} Einträge`,
      detail: alt > 0 ? `ältester vor ${alt} Tagen` : null,
      aktion: 'rapport', betrag: z.betrag,
    });
  }
  for (const h of auswertung?.hinweise ?? []) {
    if (h.typ === 'offen') continue; // schon oben als Zusatzleistung
    punkte.push({
      key: `c-${h.typ}`, stufe: h.stufe === 'kritisch' ? 'kritisch' : h.stufe === 'warnung' ? 'warnung' : 'info',
      text: h.text, aktion: h.typ === 'pauschale' || h.typ === 'zielmarge' || h.typ === 'verlust' ? 'pauschale' : 'marge',
    });
  }
  if (onboardingOffen > 0 && mandant.aktiv !== false) {
    punkte.push({ key: 'onboarding', stufe: 'info', text: `Onboarding: ${onboardingOffen} Unterlage${onboardingOffen === 1 ? '' : 'n'} ausstehend`, aktion: 'onboarding' });
  }
  if (mandant.potenziell && !mandant.hatOfferte) {
    punkte.push({ key: 'offerte', stufe: 'info', text: 'Interessent ohne Offerte', aktion: 'offerte' });
  }
  const rang = { kritisch: 0, warnung: 1, info: 2 };
  return punkte.sort((a, b) => rang[a.stufe] - rang[b.stufe]);
}

export { offeneZusatzleistungen, aktenKennzahlen, aktenHinweise, tageZwischen };
