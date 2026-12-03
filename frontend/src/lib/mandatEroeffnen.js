// "Mandat eroeffnen" nach Annahme einer Offerte: aus den offerierten Leistungen die passenden
// wiederkehrenden Arbeiten vorschlagen (MWST, Lohnlauf, Zahlungslauf, Mahnlauf, Jahresabschluss).
// Reine Logik -- die Vorlagen selbst kommen aus regelVorlagen.js.
import { vorlageFuerTyp } from './regelVorlagen.js';

// Reihenfolge = Anzeige. Muster gegen Leistungsname und Angebotsgruppe.
const ZUORDNUNG = [
  { typ: 'Zahlungslauf', muster: /kreditor|zahlungsl(a|ä)uf|zahlungsverkehr/i },
  { typ: 'Lohnlauf', muster: /lohn|salär|personaladmin/i },
  { typ: 'MWST', muster: /mwst|mehrwertsteuer/i },
  { typ: 'Mahnlauf', muster: /debitor|mahn/i },
  { typ: 'Jahresabschluss', muster: /jahresabschluss|abschluss/i },
];

const GRUND = {
  Zahlungslauf: 'Kreditoren/Zahlungen offeriert',
  Lohnlauf: 'Lohnbuchhaltung offeriert',
  MWST: 'MWST-Abrechnung offeriert',
  Mahnlauf: 'Debitoren offeriert',
  Jahresabschluss: 'Jahresabschluss offeriert',
};

/**
 * Vorschlaege fuer wiederkehrende Arbeiten.
 * positionen: Offertpositionen (leistung_id, bezeichnung, angebot_gruppe), leistungen: Katalog,
 * mandant: Mandantenzeile, regeln: bestehende Regeln (alle) -- vorhandene Typen fuer diesen
 * Mandanten werden nicht nochmals vorgeschlagen.
 * Ergebnis: [{ typ, grund, vorhanden, daten }] -- daten passt direkt auf api.regeln.erstellen.
 */
function regelVorschlaege({ positionen = [], leistungen = [], mandant, regeln = [] }) {
  const texte = positionen.map((p) => {
    const l = leistungen.find((x) => x.id === p.leistung_id);
    return [p.bezeichnung, p.angebot_gruppe, l?.name, l?.angebot_gruppe].filter(Boolean).join(' ');
  });
  const vorhandeneTypen = new Set(regeln.filter((r) => r.mandant_id === mandant?.id && r.aktiv !== false && r.aktiv !== 0).map((r) => r.typ));
  return ZUORDNUNG
    .filter((z) => texte.some((t) => z.muster.test(t)))
    .filter((z) => !(z.typ === 'MWST' && mandant?.mwst_periode === 'keine'))
    .map((z) => {
      const v = vorlageFuerTyp(z.typ, mandant);
      return {
        typ: z.typ,
        grund: GRUND[z.typ],
        vorhanden: vorhandeneTypen.has(z.typ),
        daten: {
          typ: z.typ,
          titelVorlage: v.titelVorlage,
          mandantId: mandant?.id ?? null,
          rhythmus: v.rhythmus,
          faelligkeitTyp: v.faelligkeitTyp,
          faelligkeitConfig: v.faelligkeitConfig,
          vorlaufTage: v.vorlaufTage,
          vorlaufEinheit: v.vorlaufEinheit,
          block: v.block,
          prioritaet: v.prioritaet,
          harteFrist: v.harteFrist,
          checkliste: v.checkliste,
          aktiv: 1,
        },
      };
    });
}

/** Soll-Stunden pro Monat aus der Planzeit der Offerte (Minuten), auf halbe Stunden gerundet. */
function sollStundenAusPlan(planMinuten) {
  if (!planMinuten || planMinuten <= 0) return null;
  return Math.round((planMinuten / 60) * 2) / 2;
}

export { regelVorschlaege, sollStundenAusPlan };
