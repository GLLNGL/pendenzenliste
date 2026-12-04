// Automatische Zuordnung von Aktivitaeten zu Mandant, Taetigkeit und Verrechnungskategorie.
// Reine Funktionen ohne Datenbankzugriff (Tests: tests/zuordnung.test.js).
//
// Reihenfolge:
//  1. Zuordnungsregeln nach Prioritaet (kleinste Zahl zuerst) -- erste passende gewinnt.
//  2. Kontext-Mandant (per Tastenkuerzel/Taskleiste gesetzt, z.B. fuer Remote Desktop).
//  3. Abacus-Mandantennummer = Mandanten-Stammdaten "Abacus-Nr.".
//  4. Mandantenname, Kunden-Nr., Erkennungs-Stichworte oder E-Mail-Domain im Titel/Dateinamen/
//     Betreff/Pfad (laengster Treffer gewinnt).
//  Taetigkeit: Regel, Kontext, sonst Abacus-Modul, sonst Stichworte der Taetigkeit (laengstes
//  Stichwort gewinnt; der erkannte Mandantenname wird vorher aus dem Text entfernt).

const TEXTFELDER = ['titel', 'datei', 'pfad', 'mail_betreff', 'seite'];

const RECHTSFORMEN = /\b(gmbh|ag|sa|sàrl|sarl|kg|klg|gesellschaft|genossenschaft|verein|stiftung|einzelfirma|ltd|inc)\b\.?/gi;

// Kleinbuchstaben, Umlaute zusaetzlich in ae/oe/ue-Form vergleichbar, Striche vereinheitlicht.
function normalisiere(text) {
  return String(text ?? '')
    .toLowerCase()
    .replace(/[–—‐]/g, '-')
    .replace(/ä/g, 'ae').replace(/ö/g, 'oe').replace(/ü/g, 'ue').replace(/é|è|ê/g, 'e').replace(/à|â/g, 'a')
    .replace(/[_.]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function escapeRegex(s) {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

// Wort beginnt an dieser Stelle (Praefix genuegt: "lohn" passt auf "Lohnabrechnung").
function enthaeltWort(textNorm, wortNorm) {
  if (!wortNorm || wortNorm.length < 2) return false;
  return new RegExp(`(^|[^a-z0-9])${escapeRegex(wortNorm)}`).test(textNorm);
}

function musterPasst(muster, text) {
  if (muster == null || text == null || text === '') return false;
  const m = String(muster).trim();
  if (!m) return false;
  if (m.length > 2 && m.startsWith('/') && m.lastIndexOf('/') > 0) {
    const ende = m.lastIndexOf('/');
    try {
      return new RegExp(m.slice(1, ende), m.slice(ende + 1) || 'i').test(String(text));
    } catch {
      return false;
    }
  }
  return normalisiere(text).includes(normalisiere(m));
}

function regelPasst(regel, a) {
  if (!regel.aktiv && regel.aktiv !== undefined) return false;
  switch (regel.feld) {
    case 'abacus_nr':
      return a.abacus_nr != null && String(a.abacus_nr).replace(/^0+/, '') === String(regel.muster).trim().replace(/^0+/, '');
    case 'stichwort':
      return TEXTFELDER.some((f) => musterPasst(regel.muster, a[f]));
    case 'programm':
      return musterPasst(regel.muster, a.programm);
    default:
      return TEXTFELDER.includes(regel.feld) && musterPasst(regel.muster, a[regel.feld]);
  }
}

function sortierteRegeln(regeln) {
  return [...(regeln ?? [])].filter((r) => r.aktiv !== false)
    .sort((x, y) => (x.prioritaet ?? 100) - (y.prioritaet ?? 100) || (x.id ?? 0) - (y.id ?? 0));
}

function liste(text) {
  return String(text ?? '').split(/[,;\n]/).map((s) => s.trim()).filter(Boolean);
}

// Kernname ohne Rechtsform: "Nordwind GmbH" -> "nordwind".
function kernname(name) {
  return normalisiere(String(name ?? '').replace(RECHTSFORMEN, ' '));
}

/** Gesamter durchsuchbarer Text einer Aktivitaet (normalisiert). */
function suchtext(a) {
  return normalisiere(TEXTFELDER.map((f) => a[f]).filter(Boolean).join(' | '));
}

/**
 * Mandant aus dem Text erkennen. -> { mandant, laenge, treffer } oder null.
 * Kandidaten: voller Name, Kernname (>= 4 Zeichen), Kunden-Nr., Stichworte, E-Mail-Domains.
 */
function mandantAusText(text, mandanten) {
  let bester = null;
  for (const m of mandanten ?? []) {
    if (m.aktiv === false) continue;
    const kandidaten = [normalisiere(m.name), kernname(m.name)].filter((k) => k.length >= 4);
    if (m.kunden_nr) kandidaten.push(normalisiere(m.kunden_nr));
    for (const s of liste(m.erkennung_stichworte)) kandidaten.push(normalisiere(s));
    for (const d of liste(m.email_domains)) kandidaten.push(normalisiere(d.replace(/^@/, '')));
    for (const k of kandidaten) {
      if (k.length < 3 || !enthaeltWort(text, k)) continue;
      if (!bester || k.length > bester.laenge) bester = { mandant: m, laenge: k.length, treffer: k };
    }
  }
  return bester;
}

const ABACUS_MODUL_CODE = {
  fibu: '200', debi: '240', kredi: '220', lohn: '300', ebanking: '230', mwst: '400', abschluss: '500', anlagen: '200', reporting: '700',
};

/** Taetigkeit aus Abacus-Modul oder Stichworten. -> taetigkeit oder null */
function taetigkeitAusText(text, taetigkeiten, abacusModul = null) {
  const aktiv = (taetigkeiten ?? []).filter((t) => t.aktiv !== false);
  if (abacusModul && ABACUS_MODUL_CODE[abacusModul]) {
    const t = aktiv.find((x) => x.code === ABACUS_MODUL_CODE[abacusModul]);
    if (t) return t;
  }
  let bester = null;
  for (const t of aktiv) {
    const woerter = [...liste(t.stichworte), t.name].map(normalisiere).filter((w) => w.length >= 3);
    for (const w of woerter) {
      if (!enthaeltWort(text, w)) continue;
      if (!bester || w.length > bester.laenge) bester = { t, laenge: w.length };
    }
  }
  return bester?.t ?? null;
}

/**
 * Verrechnungskategorie vorschlagen.
 * Regel > Taetigkeit (standard_art) > ohne Mandant intern > Leistung in Pauschale -> pauschal,
 * Leistung ohne Pauschale -> extra, sonst pauschal, sofern der Mandant Pauschalen hat.
 */
function artVorschlagFuer({ regelArt, mandantId, taetigkeit, pauschalenDesMandanten = [] }) {
  if (regelArt) return regelArt;
  if (taetigkeit?.intern) return 'intern';
  if (!mandantId) return taetigkeit ? 'intern' : null;
  if (taetigkeit?.standard_art && taetigkeit.standard_art !== 'intern') return taetigkeit.standard_art;
  const ids = new Set(pauschalenDesMandanten.filter((p) => p.leistung_id).map((p) => Number(p.leistung_id)));
  if (taetigkeit?.leistung_id) return ids.has(Number(taetigkeit.leistung_id)) ? 'pauschal' : 'extra';
  return pauschalenDesMandanten.length > 0 ? 'pauschal' : 'extra';
}

// Fenster der eigenen App (Auftragsmanagement): Der Titel nennt die offene Pendenz bzw. den
// Mandanten ("Structon GmbH · Geschaeftsfaelle verbuchen · #25 – Auftragsmanagement", siehe
// lib/fensterTitel.js). -> { kontext: Text vor dem App-Namen ('' = nichts offen), pendenzId } oder null.
// Andere Programme, deren Titel zufaellig so endet (z.B. Claude-Sitzung), zaehlen nicht.
const APP_TITEL = /^(?:(.*?)\s+[-–]\s+)?Auftragsmanagement$/;
function appKontext(a) {
  if (/claude/i.test(String(a.programm ?? ''))) return null;
  const text = String(a.seite || a.titel || '').trim();
  const m = APP_TITEL.exec(text);
  if (!m) return null;
  const kontext = (m[1] ?? '').trim();
  const nr = /(?:^|\s)#(\d+)$/.exec(kontext);
  // Titel der Pendenz (fuer die Beschreibung): "Mandant · Titel · #ID" bzw. "Titel · #ID".
  let pendenzTitel = null;
  if (nr) {
    const teile = kontext.slice(0, nr.index).split('·').map((x) => x.trim()).filter(Boolean);
    pendenzTitel = (teile.length > 1 ? teile.slice(1).join(' · ') : teile[0]) || null;
  }
  return { kontext, pendenzId: nr ? Number(nr[1]) : null, pendenzTitel };
}

const APP_OHNE_KONTEXT_CODE = 'I90';

/**
 * Eine Aktivitaet zuordnen.
 * @param a Aktivitaet (programm, titel, datei, pfad, mail_betreff, seite, abacus_nr, abacus_modul,
 *          kontext_mandant_id, kontext_taetigkeit_id, ausgeschlossen)
 * @param ctx { regeln, mandanten, taetigkeiten, pauschalenFuer: (mandantId) => aktive Pauschalen }
 * @returns { mandantId, taetigkeitId, art, ignorieren, quelleMandant, quelleTaetigkeit, regelId }
 */
function zuordnen(a, { regeln = [], mandanten = [], taetigkeiten = [], pauschalenFuer = () => [] } = {}) {
  const r = { mandantId: null, taetigkeitId: null, art: null, ignorieren: false, quelleMandant: null, quelleTaetigkeit: null, regelId: null, pendenzId: null, app: false, appOhneKontext: false };
  if (a.ausgeschlossen) return { ...r, ignorieren: false, ausgeschlossen: true };

  // Eigene App mit offener Pendenz/Mandant: geht Regeln vor -- der Titel sagt genau, woran gearbeitet wird.
  const app = appKontext(a);
  if (app?.kontext) {
    r.app = true;
    r.pendenzId = app.pendenzId;
    r.pendenzTitel = app.pendenzTitel;
    let text = normalisiere(app.kontext.replace(/#\d+$/, ''));
    const treffer = mandantAusText(text, mandanten);
    if (treffer) { r.mandantId = treffer.mandant.id; r.quelleMandant = 'app'; text = text.split(treffer.treffer).join(' '); }
    const t = taetigkeitAusText(text, taetigkeiten);
    if (t) { r.taetigkeitId = t.id; r.quelleTaetigkeit = 'app'; }
    r.art = artVorschlagFuer({ mandantId: r.mandantId, taetigkeit: t, pauschalenDesMandanten: r.mandantId ? pauschalenFuer(r.mandantId) : [] });
    if (r.art === 'intern' && r.mandantId && !t?.intern) r.art = 'pauschal';
    if (r.art === 'intern') r.mandantId = null;
    if (r.mandantId || r.pendenzId) return r;
    r.app = false; r.pendenzId = null; r.pendenzTitel = null; r.mandantId = null; r.taetigkeitId = null; r.art = null; r.quelleMandant = null; r.quelleTaetigkeit = null;
  }

  let regelArt = null;
  const regel = sortierteRegeln(regeln).find((x) => regelPasst(x, a));
  if (regel) {
    r.regelId = regel.id ?? null;
    if (regel.ignorieren) return { ...r, ignorieren: true, quelleMandant: 'regel' };
    if (regel.mandant_id) { r.mandantId = Number(regel.mandant_id); r.quelleMandant = 'regel'; }
    if (regel.taetigkeit_id) { r.taetigkeitId = Number(regel.taetigkeit_id); r.quelleTaetigkeit = 'regel'; }
    regelArt = regel.art ?? null;
  }

  if (!r.mandantId && a.kontext_mandant_id) { r.mandantId = Number(a.kontext_mandant_id); r.quelleMandant = 'kontext'; }
  if (!r.taetigkeitId && a.kontext_taetigkeit_id) { r.taetigkeitId = Number(a.kontext_taetigkeit_id); r.quelleTaetigkeit = 'kontext'; }

  let text = suchtext(a);
  if (!r.mandantId && a.abacus_nr) {
    const nr = String(a.abacus_nr).replace(/^0+/, '');
    const m = mandanten.find((x) => x.abacus_nr && String(x.abacus_nr).trim().replace(/^0+/, '') === nr);
    if (m) { r.mandantId = m.id; r.quelleMandant = 'abacus'; }
  }
  if (!r.mandantId) {
    const treffer = mandantAusText(text, mandanten);
    if (treffer) {
      r.mandantId = treffer.mandant.id;
      r.quelleMandant = 'text';
      text = text.split(treffer.treffer).join(' ');
    }
  } else {
    // Bekannten Mandantennamen trotzdem entfernen (z.B. "Beispiel Personal" ist kein Hinweis auf Personaladministration).
    const m = mandanten.find((x) => x.id === r.mandantId);
    for (const k of [normalisiere(m?.name), kernname(m?.name)]) if (k && k.length >= 4) text = text.split(k).join(' ');
  }

  if (!r.taetigkeitId) {
    const t = taetigkeitAusText(text, taetigkeiten, a.abacus_modul);
    if (t) { r.taetigkeitId = t.id; r.quelleTaetigkeit = a.abacus_modul && ABACUS_MODUL_CODE[a.abacus_modul] === t.code ? 'abacus' : 'text'; }
  }

  // Eigene App ohne offene Pendenz (Heute, Listen, Planung): interne Organisation statt
  // ungeordneter Einzelbloecke; kurze Abschnitte schlaegt die Tagesuebersicht dem Block davor zu.
  if (app && !r.mandantId && !r.taetigkeitId) {
    const t = taetigkeiten.find((x) => x.code === APP_OHNE_KONTEXT_CODE && x.aktiv !== false);
    return { ...r, app: true, appOhneKontext: true, taetigkeitId: t?.id ?? null, art: 'intern', quelleMandant: 'app', quelleTaetigkeit: t ? 'app' : null };
  }

  const taetigkeit = taetigkeiten.find((t) => t.id === r.taetigkeitId) ?? null;
  // Interne Taetigkeit ohne Mandant ist vollstaendig zugeordnet; mit Mandant hat der Mandant Vorrang.
  r.art = artVorschlagFuer({ regelArt, mandantId: r.mandantId, taetigkeit, pauschalenDesMandanten: r.mandantId ? pauschalenFuer(r.mandantId) : [] });
  if (r.art === 'intern' && r.mandantId && !taetigkeit?.intern && regelArt !== 'intern') r.art = 'pauschal';
  if (r.art === 'intern') r.mandantId = null;
  return r;
}

/** Ist die Zuordnung vollstaendig genug zum Bestaetigen? */
function istZugeordnet(z) {
  if (!z || z.ignorieren || z.ausgeschlossen) return false;
  if (z.art === 'intern') return !!z.taetigkeitId;
  return !!z.mandantId && !!z.art;
}

/**
 * Regelvorschlag aus einer manuellen Korrektur ("lernen"): das aussagekraeftigste Merkmal der
 * Aktivitaet wird zum Muster. null, wenn nichts Brauchbares vorhanden ist.
 */
function regelVorschlag(a, { mandantId = null, taetigkeitId = null, art = null } = {}) {
  if (!mandantId && !taetigkeitId) return null;
  const basis = { mandant_id: mandantId, taetigkeit_id: taetigkeitId, art: art === 'intern' ? 'intern' : null, prioritaet: 50, gelernt: true, aktiv: true };
  if (a.abacus_nr) return { ...basis, feld: 'abacus_nr', muster: String(a.abacus_nr) };
  if (a.datei) {
    const ohneEndung = String(a.datei).replace(/\.[a-z0-9]{2,5}$/i, '').trim();
    if (ohneEndung.length >= 4) return { ...basis, feld: 'datei', muster: ohneEndung };
  }
  if (a.mail_betreff && a.mail_betreff.length >= 4) return { ...basis, feld: 'mail_betreff', muster: a.mail_betreff };
  if (a.pfad && a.pfad.length >= 4) return { ...basis, feld: 'pfad', muster: a.pfad };
  if (a.seite && a.seite.length >= 4) return { ...basis, feld: 'seite', muster: a.seite };
  if (a.titel && a.titel.length >= 4) return { ...basis, feld: 'titel', muster: a.titel };
  return null;
}

// Kurzbeschreibung einer Aktivitaet fuer die Anzeige (nie an Kunden): Datei, Betreff, Seite, Titel.
function aktivitaetText(a) {
  if (a.ausgeschlossen) return 'Ausgeschlossenes Programm';
  return a.datei || a.mail_betreff || a.seite || a.pfad || a.titel || a.programm || '–';
}

const FELDER = [
  { wert: 'stichwort', label: 'Stichwort (überall)' },
  { wert: 'titel', label: 'Fenstertitel' },
  { wert: 'datei', label: 'Dateiname' },
  { wert: 'pfad', label: 'Ordnerpfad' },
  { wert: 'mail_betreff', label: 'E-Mail-Betreff' },
  { wert: 'seite', label: 'Webseite (Titel)' },
  { wert: 'programm', label: 'Programm' },
  { wert: 'abacus_nr', label: 'Abacus-Mandantennr.' },
];

export {
  normalisiere, musterPasst, regelPasst, sortierteRegeln, mandantAusText, taetigkeitAusText, artVorschlagFuer,
  zuordnen, istZugeordnet, regelVorschlag, appKontext, aktivitaetText, suchtext, kernname, FELDER, ABACUS_MODUL_CODE,
};
