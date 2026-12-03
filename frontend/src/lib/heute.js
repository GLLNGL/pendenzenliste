// Startseite "Heute": was braucht Aufmerksamkeit -- quer ueber Pendenzen, Eingang, Offerten
// und Verrechnung. Reine Logik; jeder Punkt nennt eine Aktion, die die Oberflaeche umsetzt.

const TAG_MS = 24 * 60 * 60 * 1000;

function tageVor(iso, heute) {
  return Math.round((Date.parse(`${heute}T00:00:00Z`) - Date.parse(`${iso}T00:00:00Z`)) / TAG_MS);
}

const mehrzahl = (n, eins, mehr) => `${n} ${n === 1 ? eins : mehr}`;

/**
 * abgelaufen / zuPlanen: Pendenzlisten aus tagesplan.js, eingang: Anzahl,
 * offerten: alle Offerten, extra: Extra-Zeiteintraege (alle Mandanten).
 */
function heuteAufmerksamkeit({ abgelaufen = [], zuPlanen = [], eingang = 0, offerten = [], extra = [], heute }) {
  const punkte = [];
  if (abgelaufen.length) {
    punkte.push({ key: 'abgelaufen', stufe: 'kritisch', text: `${mehrzahl(abgelaufen.length, 'Aufgabe', 'Aufgaben')} abgelaufen`, detail: 'Frist, Bearbeitungstag oder Nachfassdatum vorbei', aktion: 'abgelaufen' });
  }
  if (eingang > 0) {
    punkte.push({ key: 'eingang', stufe: 'warnung', text: `${mehrzahl(eingang, 'Notiz', 'Notizen')} im Eingang`, detail: 'einplanen oder erledigen', aktion: 'eingang' });
  }
  const alteExtra = extra.filter((e) => e.art === 'extra' && e.minuten != null && !e.rapport_id && tageVor(e.datum, heute) > 60);
  if (alteExtra.length) {
    const mandanten = new Set(alteExtra.map((e) => e.mandant_id));
    const betrag = alteExtra.reduce((s, e) => s + (e.stundenansatz_chf != null ? (e.minuten / 60) * Number(e.stundenansatz_chf) : 0), 0);
    punkte.push({
      key: 'verrechnen', stufe: 'warnung',
      text: `Zusatzleistungen älter als 60 Tage nicht verrechnet (${mehrzahl(mandanten.size, 'Mandant', 'Mandanten')})`,
      detail: `rund CHF ${Math.round(betrag).toLocaleString('de-CH')}`, aktion: 'verrechnen',
    });
  }
  const offerteAbgelaufen = offerten.filter((o) => o.status === 'Versendet' && o.gueltig_bis && o.gueltig_bis < heute);
  if (offerteAbgelaufen.length) {
    punkte.push({ key: 'offerten', stufe: 'info', text: `${mehrzahl(offerteAbgelaufen.length, 'Offerte', 'Offerten')} versendet, Gültigkeit abgelaufen`, detail: 'nachfassen oder als abgelehnt markieren', aktion: 'offerten' });
  }
  if (zuPlanen.length) {
    punkte.push({ key: 'zuplanen', stufe: 'info', text: `${mehrzahl(zuPlanen.length, 'Aufgabe', 'Aufgaben')} noch ohne Bearbeitungstag`, aktion: 'zuplanen' });
  }
  return punkte;
}

export { heuteAufmerksamkeit, tageVor };
