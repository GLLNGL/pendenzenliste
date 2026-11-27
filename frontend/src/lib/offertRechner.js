// Offert-Rechner (Preiskalkulation): zwei Hilfen, die Positionen aus dem Leistungskatalog
// vorschlagen. Reine Funktionen ohne Datenbankzugriff (testbar).
//
// 1) Aus Umsatz. Treuhandhonorare richten sich in der Schweiz nach Aufwand und Schwierigkeit;
//    der wichtigste Aufwandtreiber der Buchhaltung ist die Zahl der Belege. Der Umsatz allein
//    sagt darueber wenig -- er wird deshalb ueber die Branche in eine Belegmenge umgerechnet
//    (Umsatz / Ø Rechnungsbetrag = Debitorenrechnungen, dazu Kreditorenbelege und
//    Bankbewegungen), der Jahresabschluss nach Umsatzklasse geschaetzt und MWST nach den
//    gesetzlichen Grenzen (Pflicht ab CHF 100'000 Umsatz, Saldosteuersatz bis CHF 5'024'000).
//    Alle Annahmen werden angezeigt und sind im Rechner aenderbar.
// 2) Steuererklaerung Privatperson nach Preisliste (Grundpreis + Zuschlaege).

const MWST_PFLICHT_AB = 100000;
const SALDO_BIS = 5024000;

// Annahmen je Branche: Ø Betrag einer Ausgangsrechnung bzw. Tageseinnahme, Kreditorenbelege
// pro Ausgangsrechnung, Bankbewegungen pro Beleg (nicht mit Rechnungen abgeglichene Zahlungen,
// Gebuehren, Lastschriften), komplexe Buchhaltung (Lager, Kasse, Fremdwaehrung).
const BRANCHEN = [
  { id: 'beratung', name: 'Dienstleistung / Beratung', oeRechnung: 3000, krediProDebi: 0.8, bankAnteil: 0.25, komplex: false },
  { id: 'handwerk', name: 'Handwerk / Bau', oeRechnung: 5000, krediProDebi: 1.5, bankAnteil: 0.25, komplex: false },
  { id: 'handel', name: 'Handel (B2B)', oeRechnung: 1500, krediProDebi: 1.0, bankAnteil: 0.25, komplex: true },
  { id: 'kasse', name: 'Detailhandel / Gastro (Kasse)', oeRechnung: 1500, krediProDebi: 1.2, bankAnteil: 0.3, komplex: true },
  { id: 'immobilien', name: 'Immobilien / Holding', oeRechnung: 2000, krediProDebi: 0.5, bankAnteil: 0.2, komplex: false },
];

// Jahresabschluss: Stunden nach Umsatzklasse (GmbH/AG), Einzelfirma 75 %.
const JAS_KLASSEN = [
  { bis: 250000, stunden: 8 },
  { bis: 500000, stunden: 12 },
  { bis: 1000000, stunden: 16 },
  { bis: 2000000, stunden: 24 },
  { bis: 5000000, stunden: 32 },
  { bis: Infinity, stunden: 40 },
];
// Verteilung auf die JAS-Positionen des Katalogs (Lohnabstimmung nur mit Personal).
const JAS_ANTEILE = [
  { muster: /^JAS – Kontenabstimmungen/, name: 'JAS – Kontenabstimmungen', anteil: 0.35 },
  { muster: /^JAS – Lohnabstimmung/, name: 'JAS – Lohnabstimmung', anteil: 0.15, nurMitPersonal: true },
  { muster: /^JAS – Abschlussbuchungen/, name: 'JAS – Abschlussbuchungen', anteil: 0.25 },
  { muster: /^JAS – Jahresrechnung/, name: 'JAS – Jahresrechnung und Anhang', anteil: 0.15 },
  { muster: /^JAS – Mandatsbetreuung/, name: 'JAS – Mandatsbetreuung', anteil: 0.10 },
];

const RECHTSFORMEN = [
  { id: 'gmbh', name: 'GmbH / AG', jasFaktor: 1 },
  { id: 'einzelfirma', name: 'Einzelfirma', jasFaktor: 0.75 },
];

function zahl(w, ersatz = 0) {
  const z = Number(String(w ?? '').replace(/['’\s]/g, ''));
  return Number.isFinite(z) ? z : ersatz;
}

function jasStunden(umsatz, rechtsform) {
  const basis = JAS_KLASSEN.find((k) => umsatz <= k.bis).stunden;
  const f = RECHTSFORMEN.find((r) => r.id === rechtsform)?.jasFaktor ?? 1;
  return Math.max(4, Math.round(basis * f));
}

// Eingaben -> Mengengeruest (noch ohne Katalogbezug).
// eingaben: { umsatz, branche, rechtsform, mitarbeitende, oeRechnung?, krediProDebi?, bankAnteil?,
//             komplex?, mwst ('auto'|'saldo'|'effektiv'|'keine'), steuererklaerung (bool) }
function umsatzSchaetzen(eingaben) {
  const umsatz = Math.max(0, zahl(eingaben.umsatz));
  const b = BRANCHEN.find((x) => x.id === eingaben.branche) ?? BRANCHEN[0];
  const oeRechnung = zahl(eingaben.oeRechnung, b.oeRechnung) || b.oeRechnung;
  const krediProDebi = eingaben.krediProDebi === '' || eingaben.krediProDebi == null ? b.krediProDebi : zahl(eingaben.krediProDebi, b.krediProDebi);
  const bankAnteil = eingaben.bankAnteil === '' || eingaben.bankAnteil == null ? b.bankAnteil : zahl(eingaben.bankAnteil, b.bankAnteil);
  const komplex = eingaben.komplex ?? b.komplex;
  const mitarbeitende = Math.max(0, Math.round(zahl(eingaben.mitarbeitende)));

  const debitoren = umsatz / oeRechnung;
  const kreditoren = debitoren * krediProDebi;
  const belegeJahr = (debitoren + kreditoren) * (1 + bankAnteil);
  const belegeMonat = Math.max(umsatz > 0 ? 5 : 0, Math.round(belegeJahr / 12));

  let mwst = eingaben.mwst || 'auto';
  if (mwst === 'auto') mwst = umsatz < MWST_PFLICHT_AB ? 'keine' : umsatz <= SALDO_BIS ? 'saldo' : 'effektiv';
  if (mwst === 'saldo' && umsatz > SALDO_BIS) mwst = 'effektiv';

  return {
    umsatz, branche: b, rechtsform: eingaben.rechtsform || 'gmbh', mitarbeitende, oeRechnung, krediProDebi, bankAnteil, komplex,
    debitoren: Math.round(debitoren), kreditoren: Math.round(kreditoren), belegeMonat,
    jasStunden: umsatz > 0 ? jasStunden(umsatz, eingaben.rechtsform) : 0,
    mwst, mwstPflichtig: umsatz >= MWST_PFLICHT_AB,
    steuererklaerung: eingaben.steuererklaerung !== false,
  };
}

const finde = (leistungen, muster) => leistungen.find((l) => l.aktiv !== false && muster.test(l.name));

// Mengengeruest -> Vorschlag [{ leistung, menge, grund }] aus dem Katalog; fehlende Katalog-
// eintraege werden in `fehlt` gemeldet statt still weggelassen.
function umsatzVorschlag(s, leistungen) {
  const zeilen = [];
  const fehlt = [];
  const add = (muster, menge, grund, name) => {
    if (!(menge > 0)) return;
    const l = finde(leistungen, muster);
    if (l) zeilen.push({ leistung: l, menge, grund });
    else fehlt.push(name);
  };

  add(s.komplex ? /^Finanzbuchhaltung \(komplex\)/ : /^Finanzbuchhaltung \(Standard\)/, s.belegeMonat,
    `≈ ${s.debitoren} Ausgangs- und ${s.kreditoren} Eingangsbelege pro Jahr + ${Math.round(s.bankAnteil * 100)} % Bankbewegungen`,
    s.komplex ? 'Finanzbuchhaltung (komplex)' : 'Finanzbuchhaltung (Standard)');

  if (s.mitarbeitende > 0) {
    add(/^Lohnbuchhaltung$/, s.mitarbeitende, `${s.mitarbeitende} Mitarbeitende`, 'Lohnbuchhaltung');
    add(/^Lohnausweise$/, s.mitarbeitende, `${s.mitarbeitende} Lohnausweise pro Jahr`, 'Lohnausweise');
  }

  if (s.jasStunden > 0) {
    const anteile = JAS_ANTEILE.filter((a) => !a.nurMitPersonal || s.mitarbeitende > 0);
    const summe = anteile.reduce((x, a) => x + a.anteil, 0);
    let verteilt = 0;
    anteile.forEach((a, i) => {
      const std = i === anteile.length - 1
        ? Math.max(0.5, s.jasStunden - verteilt)
        : Math.max(0.5, Math.round((s.jasStunden * a.anteil / summe) * 2) / 2);
      verteilt += std;
      add(a.muster, std, `Jahresabschluss ${s.jasStunden} Std. (Umsatzklasse)`, a.name);
    });
  }

  if (s.mwst === 'saldo') add(/^MWST-Abrechnung Saldosteuersatz/, 2, 'Saldosteuersatz: 2 Abrechnungen pro Jahr', 'MWST-Abrechnung Saldosteuersatz');
  if (s.mwst === 'effektiv') {
    add(s.komplex ? /^MWST-Abrechnung effektiv \(komplex\)/ : /^MWST-Abrechnung effektiv \(Standard\)/, 4,
      'effektive Methode: 4 Quartalsabrechnungen', 'MWST-Abrechnung effektiv');
  }

  if (s.steuererklaerung) {
    if (s.rechtsform === 'einzelfirma') {
      add(/^Steuererklärung Einzelperson/, 1, 'Privatsteuererklärung der Inhaberin / des Inhabers', 'Steuererklärung Einzelperson');
      add(/^Selbständige Erwerbstätigkeit/, 1, 'Hilfsblatt A', 'Selbständige Erwerbstätigkeit / Hilfsblatt A');
    } else {
      add(/^Steuererklärung juristische Person/, 1, 'Steuererklärung der Gesellschaft', 'Steuererklärung juristische Person');
    }
  }
  return { zeilen, fehlt };
}

// --- Steuererklaerung Privatperson (Preisliste Stand Maerz 2026) ---------------------------
// Katalognamen (supabase/leistungen-steuern-np-v7.sql). `anzahl` = Menge waehlbar.
const NP_GRUND = [
  { id: 'einzel', name: 'Steuererklärung Einzelperson' },
  { id: 'paar', name: 'Steuererklärung Ehepaar / Partnerschaft' },
];
const NP_ZUSCHLAEGE = [
  { id: 'lsPauschal', name: 'Liegenschaft mit Pauschalabzug' },
  { id: 'lsEffektiv', name: 'Liegenschaft mit effektiven Unterhaltskosten' },
  { id: 'lsWeitere', name: 'Weitere Liegenschaft', anzahl: true },
  { id: 'depot', name: 'Wertschriften / Depot mit Steuerverzeichnis' },
  { id: 'depotGross', name: 'Umfangreiche Wertschriften / mehrere Depots', anzahl: true, einheitText: 'Std.' },
  { id: 'selbstaendig', name: 'Selbständige Erwerbstätigkeit / Hilfsblatt A' },
  { id: 'interkantonal', name: 'Interkantonale Steuerausscheidung' },
  { id: 'express', name: 'Expressbearbeitung' },
  { id: 'zusatz', name: 'Besonderer Zusatzaufwand', anzahl: true, einheitText: 'Std.' },
];

// Preisliste Steuern Privatpersonen (Flyer, Stand Maerz 2026, exkl. MWST) -- fest im Programm,
// damit die Leistungen per Klick in den Katalog uebernommen werden koennen.
const NP_PREISLISTE = [
  { name: 'Steuererklärung Einzelperson', einheit: 'Pauschale', preis: 250, menge: 1, hinweis: 'Grundpreis für einfache Steuerverhältnisse mit üblichen Abzügen. Bearbeitungszeit standardmässig 6 Wochen.' },
  { name: 'Steuererklärung Ehepaar / Partnerschaft', einheit: 'Pauschale', preis: 350, menge: 1, hinweis: 'Grundpreis für einfache Steuerverhältnisse mit üblichen Abzügen. Bearbeitungszeit standardmässig 6 Wochen.' },
  { name: 'Liegenschaft mit Pauschalabzug', einheit: 'Zuschlag', preis: 80, menge: 1, hinweis: 'Nutzung Eigenmietwert.' },
  { name: 'Liegenschaft mit effektiven Unterhaltskosten', einheit: 'Zuschlag', preis: 150, menge: 1, hinweis: 'Abrechnung nach effektiven Kosten.' },
  { name: 'Weitere Liegenschaft', einheit: 'Liegenschaft', preis: 80, menge: 1, hinweis: 'Pro zusätzliche Liegenschaft.' },
  { name: 'Wertschriften / Depot mit Steuerverzeichnis', einheit: 'Zuschlag', preis: 50, menge: 1, hinweis: 'Standarddepots, CH-Banken.' },
  { name: 'Umfangreiche Wertschriften / mehrere Depots', einheit: 'Std.', preis: 180, menge: null, hinweis: 'Nach Aufwand: ausländische Depots, Kryptowährungen, komplexe Sachverhalte.' },
  { name: 'Selbständige Erwerbstätigkeit / Hilfsblatt A', einheit: 'Zuschlag', preis: 150, menge: 1, hinweis: 'Inkl. Buchhaltungsauszug.' },
  { name: 'Interkantonale Steuerausscheidung', einheit: 'Zuschlag', preis: 180, menge: 1, hinweis: 'Wohnsitz und/oder Arbeit in mehreren Kantonen.' },
  { name: 'Expressbearbeitung', einheit: 'Zuschlag', preis: 200, menge: 1, hinweis: 'Fertigstellung innert 10 Tagen nach Eingang kompletter Unterlagen.' },
  { name: 'Besonderer Zusatzaufwand', einheit: 'Std.', preis: 180, menge: null, hinweis: 'Nicht vorhersehbare, zeitintensive Abklärungen.' },
];

// Daten fuer api.preise.leistungen.speichern: fehlende Eintraege der Preisliste anlegen, bestehende
// mit abweichendem Preis/Einheit/Hinweis aktualisieren. -> [{ id|null, daten }]
function npPreislisteAbgleich(leistungen, ansaetze) {
  const ansatz = ansaetze.find((a) => /^buchhaltung/i.test(a.name)) ?? ansaetze.find((a) => a.ist_standard);
  const aenderungen = [];
  NP_PREISLISTE.forEach((p, i) => {
    const l = leistungen.find((x) => x.name === p.name);
    const daten = {
      name: p.name, einheit: p.einheit, turnus: 'jaehrlich', preisArt: 'fix', festpreisProEinheit: p.preis,
      stundenansatzId: l?.stundenansatz_id ?? ansatz?.id ?? null, angebotGruppe: null, hinweis: p.hinweis,
      reihenfolge: l?.reihenfolge ?? 30 + i, aktiv: true, standardMenge: p.menge,
    };
    if (!l) aenderungen.push({ id: null, daten });
    else if (l.preis_art !== 'fix' || Number(l.festpreis_pro_einheit) !== p.preis || l.einheit !== p.einheit || l.turnus !== 'jaehrlich' || !l.aktiv) {
      aenderungen.push({ id: l.id, daten });
    }
  });
  return aenderungen;
}

// auswahl: { grund: 'einzel'|'paar', lsPauschal: 1, lsWeitere: 2, ... } -> { zeilen, fehlt }
function npVorschlag(auswahl, leistungen) {
  const zeilen = [];
  const fehlt = [];
  const g = NP_GRUND.find((x) => x.id === auswahl.grund) ?? NP_GRUND[0];
  const posten = [{ name: g.name, menge: 1 }, ...NP_ZUSCHLAEGE.map((z) => ({ name: z.name, menge: zahl(auswahl[z.id]) }))];
  for (const p of posten) {
    if (!(p.menge > 0)) continue;
    const l = leistungen.find((x) => x.aktiv !== false && x.name === p.name);
    if (l) zeilen.push({ leistung: l, menge: p.menge, grund: '' });
    else fehlt.push(p.name);
  }
  return { zeilen, fehlt };
}

export {
  BRANCHEN, RECHTSFORMEN, JAS_KLASSEN, MWST_PFLICHT_AB, SALDO_BIS, NP_GRUND, NP_ZUSCHLAEGE, NP_PREISLISTE,
  npPreislisteAbgleich, umsatzSchaetzen, umsatzVorschlag, npVorschlag, jasStunden,
};
