// Kurze Kontakte (Telefon, WhatsApp/SMS, E-Mail, persoenlich): werden als Zeiteintrag mit einem
// Taetigkeitscode "K-..." gespeichert, damit die Zeit pro Mandant und Kanal auswertbar ist.
// Reine Funktionen (Tests: tests/kontakt.test.js).

const KANAELE = [
  { code: 'K-TEL', name: 'Telefon', symbol: '☎', kurz: 'Telefon' },
  { code: 'K-MSG', name: 'WhatsApp / SMS', symbol: '✆', kurz: 'WhatsApp/SMS' },
  { code: 'K-MAIL', name: 'E-Mail (kurz)', symbol: '✉', kurz: 'E-Mail' },
  { code: 'K-PERS', name: 'Persönliches Gespräch (kurz)', symbol: '☺', kurz: 'Persönlich' },
];
const KANAL_GRUPPE = 'Kurze Kontakte';
const DAUER_WAHL = [5, 10, 15, 20, 30, 45, 60];

const kanalFuerCode = (code) => KANAELE.find((k) => k.code === code) ?? null;

/**
 * Auswertung pro Mandant und Kanal aus Zeiteintraegen (mit taetigkeiten.code).
 * Rueckgabe: { zeilen: [{ mandantId, name, total: {n, minuten}, kanaele: { 'K-TEL': {n, minuten}, ... } }], summe }
 * sortiert nach Gesamtzeit (meiste zuerst).
 */
function kontakteAuswerten(eintraege) {
  const leer = () => ({ n: 0, minuten: 0 });
  const proMandant = new Map();
  const summe = { total: leer(), kanaele: Object.fromEntries(KANAELE.map((k) => [k.code, leer()])) };
  for (const e of eintraege) {
    const kanal = kanalFuerCode(e.taetigkeiten?.code);
    if (!kanal || e.minuten == null) continue;
    const id = e.mandant_id ?? 'intern';
    if (!proMandant.has(id)) {
      proMandant.set(id, { mandantId: id, name: e.mandanten?.name ?? 'Ohne Mandant', total: leer(), kanaele: Object.fromEntries(KANAELE.map((k) => [k.code, leer()])) });
    }
    const z = proMandant.get(id);
    for (const ziel of [z.total, z.kanaele[kanal.code], summe.total, summe.kanaele[kanal.code]]) {
      ziel.n += 1;
      ziel.minuten += e.minuten;
    }
  }
  const zeilen = [...proMandant.values()].sort((a, b) => b.total.minuten - a.total.minuten || a.name.localeCompare(b.name, 'de-CH'));
  return { zeilen, summe };
}

export { KANAELE, KANAL_GRUPPE, DAUER_WAHL, kanalFuerCode, kontakteAuswerten };
