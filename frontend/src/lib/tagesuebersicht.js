// Tagesuebersicht der automatischen Zeiterfassung -- reine Logik (Tests: tests/tagesuebersicht.test.js).
// Aus Rohaktivitaeten (lokal) werden Bloecke: zugeordnet, kurze Wechsel geglaettet, gleiche
// Zuordnungen zusammengefasst, Ueberschneidungen mit bereits erfassten Zeiten abgezogen.
// Ein Block kennt seine Zeitintervalle [[start, ende], ...] in ms -- Dauer = Summe der Intervalle.

import { fragmenteVon, STANDARD_TELEFON_MUSTER } from './timerSitzung.js';

const MIN = 60000;

// Entscheide aus dem Rueckkehr-Dialog (Spez. 6). arbeit = als Arbeitszeit vorschlagen.
const INAKTIV_ENTSCHEIDE = [
  { wert: 'pause', label: 'Pause', arbeit: false },
  { wert: 'telefonat', label: 'Telefonat mit Mandant', arbeit: true, mitMandant: true, code: '100' },
  { wert: 'kundenbesprechung', label: 'Kundenbesprechung', arbeit: true, mitMandant: true, code: '820' },
  { wert: 'interne_besprechung', label: 'Interne Besprechung', arbeit: true, code: 'I30' },
  { wert: 'administrativ', label: 'Administrative Tätigkeit', arbeit: true, code: 'I90' },
  { wert: 'sonstige', label: 'Sonstige Arbeitszeit', arbeit: true },
  { wert: 'ignorieren', label: 'Zeit nicht berücksichtigen', arbeit: false },
];

function entscheidInfo(wert) {
  return INAKTIV_ENTSCHEIDE.find((e) => e.wert === wert) ?? null;
}

// ---- Intervalle ----
function normalisiereIntervalle(liste) {
  const s = liste.filter(([a, b]) => b > a).map(([a, b]) => [a, b]).sort((x, y) => x[0] - y[0]);
  const r = [];
  for (const iv of s) {
    const letzt = r[r.length - 1];
    if (letzt && iv[0] <= letzt[1]) letzt[1] = Math.max(letzt[1], iv[1]);
    else r.push(iv);
  }
  return r;
}

function dauerMs(intervalle) {
  return intervalle.reduce((s, [a, b]) => s + (b - a), 0);
}

function minutenVon(intervalle) {
  return Math.round(dauerMs(intervalle) / MIN);
}

// intervalle minus abzug (beide normalisiert)
function abziehen(intervalle, abzug) {
  let rest = intervalle.map((iv) => [...iv]);
  for (const [a, b] of normalisiereIntervalle(abzug)) {
    const neu = [];
    for (const [x, y] of rest) {
      if (b <= x || a >= y) { neu.push([x, y]); continue; }
      if (a > x) neu.push([x, a]);
      if (b < y) neu.push([b, y]);
    }
    rest = neu;
  }
  return rest;
}

function schnitt(intervalle, abzug) {
  return dauerMs(intervalle) - dauerMs(abziehen(intervalle, abzug));
}

// ---- Bloecke ----
function blockSchluessel(b) {
  return [b.typ, b.mandantId ?? '', b.taetigkeitId ?? '', b.art ?? '', b.pendenzId ?? '', b.ignorieren ? 1 : 0, b.ausgeschlossen ? 1 : 0, b.entscheid ?? ''].join('|');
}

function neuerBlock(teil) {
  const intervalle = normalisiereIntervalle(teil.intervalle);
  return {
    ...teil,
    intervalle,
    start: intervalle[0]?.[0] ?? null,
    ende: intervalle[intervalle.length - 1]?.[1] ?? null,
    minuten: minutenVon(intervalle),
  };
}

function vereinige(a, b, zuordnungVon = a) {
  // Details nach Dauer zusammenfuehren (fuer die Anzeige der wichtigsten Fenster).
  const details = new Map();
  for (const d of [...(a.details ?? []), ...(b.details ?? [])]) {
    const k = `${d.programm}|${d.text}`;
    const alt = details.get(k);
    details.set(k, alt ? { ...alt, ms: alt.ms + d.ms } : { ...d });
  }
  return neuerBlock({
    ...zuordnungVon,
    key: a.key,
    aktivitaetIds: [...new Set([...(a.aktivitaetIds ?? []), ...(b.aktivitaetIds ?? [])])],
    inaktivitaetIds: [...new Set([...(a.inaktivitaetIds ?? []), ...(b.inaktivitaetIds ?? [])])],
    intervalle: [...a.intervalle, ...b.intervalle],
    details: [...details.values()].sort((x, y) => y.ms - x.ms),
    manuell: a.manuell || b.manuell,
  });
}

/**
 * Bloecke eines Tages bilden.
 * @param aktivitaeten lokale Rohaktivitaeten (start, ende in ms, status)
 * @param inaktivitaeten lokale Inaktivitaeten (entscheid, mandant_id, taetigkeit_id, status)
 * @param zuordnen (aktivitaet) => Zuordnung (lib/zuordnung.js)
 * @param taetigkeitFuerCode (code) => taetigkeit (fuer Inaktivitaets-Entscheide)
 * @param tag { von, bis } Tagesgrenzen in ms
 * @param kurzMs kuerzere Aktivitaeten werden dem vorherigen Block zugeschlagen (Wechsel-Rauschen)
 * @param appKurzMs eigene App ohne offene Pendenz (Nachschauen, Planen): bis zu dieser Dauer dem
 *   vorherigen Block zugeschlagen -- kurz in der App nachsehen unterbricht die Arbeit nicht
 * @param lueckeMs gleiche Zuordnung mit kleinerer Luecke wird zusammengefasst
 * @param minInaktivMs unentschiedene Inaktivitaeten ab dieser Dauer anzeigen
 * @param minBlockMin automatisch erkannte Bloecke unter dieser Dauer (Minuten) werden nicht vorgeschlagen
 */
function bloeckeBilden({
  aktivitaeten = [], inaktivitaeten = [], zuordnen, taetigkeitFuerCode = () => null, tag = null,
  kurzMs = 60 * 1000, appKurzMs = 5 * MIN, lueckeMs = 3 * MIN, minInaktivMs = 5 * MIN, minBlockMin = 0,
}) {
  const klemme = (s, e) => (tag ? [Math.max(s, tag.von), Math.min(e, tag.bis)] : [s, e]);
  const teile = [];

  for (const a of aktivitaeten) {
    if (a.status && a.status !== 'offen') continue;
    const [s, e] = klemme(Number(a.start), Number(a.ende));
    if (e <= s) continue;
    const z = zuordnen(a);
    teile.push({
      typ: 'aktiv', key: `a${a.id}`, aktivitaetIds: [a.id], inaktivitaetIds: [],
      intervalle: [[s, e]],
      mandantId: z.mandantId ?? null, taetigkeitId: z.taetigkeitId ?? null, art: z.art ?? null,
      ignorieren: !!z.ignorieren, ausgeschlossen: !!z.ausgeschlossen,
      quelleMandant: z.quelleMandant ?? null, regelId: z.regelId ?? null,
      pendenzId: z.pendenzId ?? null, pendenzTitel: z.pendenzTitel ?? null, appOhneKontext: !!z.appOhneKontext,
      details: [{ programm: a.programm ?? '', text: a.ausgeschlossen ? 'Ausgeschlossenes Programm' : (a.datei || a.mail_betreff || a.seite || a.pfad || a.titel || ''), ms: e - s }],
      roh: [a],
    });
  }
  teile.sort((x, y) => x.intervalle[0][0] - y.intervalle[0][0]);

  // 1. Kurze Wechsel dem vorherigen Block zuschlagen (wenn direkt anschliessend).
  const geglaettet = [];
  for (const t of teile) {
    const vorher = geglaettet[geglaettet.length - 1];
    const dauer = dauerMs(t.intervalle);
    if (vorher && dauer < (t.appOhneKontext ? appKurzMs : kurzMs) && t.intervalle[0][0] - vorher.intervalle[vorher.intervalle.length - 1][1] <= lueckeMs && !vorher.ausgeschlossen && !t.ausgeschlossen) {
      geglaettet[geglaettet.length - 1] = { ...vereinige(vorher, t), roh: [...vorher.roh, ...t.roh] };
    } else {
      geglaettet.push(neuerBlock(t));
    }
  }

  // 2. Gleiche Zuordnung mit kleiner Luecke zusammenfassen.
  const zusammen = [];
  for (const t of geglaettet) {
    const vorher = zusammen[zusammen.length - 1];
    if (vorher && blockSchluessel(vorher) === blockSchluessel(t) && t.start - vorher.ende <= lueckeMs) {
      zusammen[zusammen.length - 1] = { ...vereinige(vorher, t), roh: [...vorher.roh, ...t.roh] };
    } else {
      zusammen.push(t);
    }
  }

  // 3. Inaktivitaeten: entschiedene als Arbeit vorschlagen, unentschiedene anzeigen.
  for (const i of inaktivitaeten) {
    if (i.status && i.status !== 'offen') continue;
    const [s, e] = klemme(Number(i.start), Number(i.ende));
    if (e <= s) continue;
    const info = entscheidInfo(i.entscheid);
    if (i.entscheid && !info?.arbeit) continue;
    if (!i.entscheid && e - s < minInaktivMs) continue;
    const t = info?.code ? taetigkeitFuerCode(info.code) : null;
    const taetigkeitId = i.taetigkeit_id ?? t?.id ?? null;
    const mandantId = i.mandant_id ?? null;
    zusammen.push(neuerBlock({
      typ: 'inaktiv', key: `i${i.id}`, aktivitaetIds: [], inaktivitaetIds: [i.id], intervalle: [[s, e]],
      entscheid: i.entscheid ?? null, notiz: i.notiz ?? null,
      mandantId, taetigkeitId,
      art: !i.entscheid ? null : mandantId ? 'pauschal' : (t?.intern || !mandantId ? 'intern' : null),
      ignorieren: false, ausgeschlossen: false, quelleMandant: i.mandant_id ? 'dialog' : null,
      details: [{ programm: '', text: info ? info.label : `Inaktiv (${i.grund === 'neustart' ? 'PC aus / Dienst gestoppt' : i.grund === 'gesperrt' ? 'gesperrt' : 'keine Eingabe'})`, ms: e - s }],
      roh: [],
    }));
  }
  return zusammen.filter((b) => b.typ !== 'aktiv' || b.minuten >= minBlockMin).sort((x, y) => x.start - y.start);
}

/** Bereits erfasste Zeiten (Supabase) als belegte Intervalle -- fuer Ueberschneidungen. */
function belegteIntervalle(zeiteintraege, jetzt = Date.now()) {
  const r = [];
  for (const e of zeiteintraege ?? []) {
    const startText = e.start_zeit ?? e.timer_start;
    if (!startText) continue;
    const s = new Date(startText).getTime();
    let ende;
    if (e.ende_zeit) ende = new Date(e.ende_zeit).getTime();
    else if (e.minuten == null) ende = jetzt; // laufender Timer / Schnellerfassung
    else ende = s + Number(e.minuten) * MIN;
    if (ende > s) r.push([s, ende]);
  }
  return normalisiereIntervalle(r);
}

/**
 * Ueberschneidungen abziehen: die Zeit ist schon erfasst (Timer, Schnellerfassung, anderer PC).
 * Bloecke ohne Restzeit fallen weg; ueberschneidungMinuten zeigt, wie viel abgezogen wurde.
 */
function ueberschneidungenAbziehen(bloecke, belegt) {
  if (!belegt?.length) return bloecke.map((b) => ({ ...b, ueberschneidungMinuten: 0 }));
  return bloecke.map((b) => {
    const rest = abziehen(b.intervalle, belegt);
    const ab = Math.round((dauerMs(b.intervalle) - dauerMs(rest)) / MIN);
    return { ...neuerBlock({ ...b, intervalle: rest }), ueberschneidungMinuten: ab };
  }).filter((b) => b.intervalle.length > 0);
}

/** Block an einem Zeitpunkt teilen -> [vorher, nachher] (oder [block], wenn ausserhalb). */
function aufteilen(block, zeitpunkt) {
  const vor = block.intervalle.map(([a, b]) => [a, Math.min(b, zeitpunkt)]).filter(([a, b]) => b > a);
  const nach = block.intervalle.map(([a, b]) => [Math.max(a, zeitpunkt), b]).filter(([a, b]) => b > a);
  if (!vor.length || !nach.length) return [block];
  return [
    neuerBlock({ ...block, intervalle: vor, manuell: true }),
    neuerBlock({ ...block, key: `${block.key}-${zeitpunkt}`, intervalle: nach, manuell: true }),
  ];
}

/** Zwei Bloecke zusammenfuehren (Zuordnung des ersten). */
function zusammenfuehren(a, b) {
  const [erster, zweiter] = a.start <= b.start ? [a, b] : [b, a];
  return { ...vereinige(erster, zweiter, a), manuell: true, roh: [...(erster.roh ?? []), ...(zweiter.roh ?? [])] };
}

/** Zuordnung eines Blocks aendern. */
function umordnen(block, aenderung) {
  // Anderer Mandant oder intern: die erkannte Pendenz gehoert nicht mehr dazu.
  const andererMandant = 'mandantId' in aenderung && aenderung.mandantId !== block.mandantId;
  return {
    ...block, ...aenderung, manuell: true, ignorieren: aenderung.ignorieren ?? false, ausgeschlossen: false,
    pendenzId: andererMandant || aenderung.art === 'intern' ? null : ('pendenzId' in aenderung ? aenderung.pendenzId : (block.pendenzId ?? null)),
  };
}

// ---- Beschreibung ----
/** Eigener Text eines Eintrags/Blocks ('' wenn leer oder nur der Name der Taetigkeit). */
function eigenerText(text, taetigkeitName = null) {
  const t = String(text ?? '').trim();
  return t && t !== taetigkeitName ? t : '';
}

function arbeitSchluessel(mandantId, taetigkeitId) {
  return taetigkeitId == null ? null : `${mandantId ?? ''}|${taetigkeitId}`;
}

function zeitpunkt(e) {
  const s = e.start_zeit ?? e.timer_start;
  return s ? new Date(s).getTime() : 0;
}

/**
 * Beschreibung fuer offene Bloecke vorschlagen, damit am Abend nicht alles neu getippt werden muss.
 * Reihenfolge: Notiz aus dem Rueckkehr-Dialog, Titel der offenen Pendenz, zuletzt verwendeter Text
 * derselben Arbeit (Mandant + Taetigkeit) am selben Tag -- bestaetigt oder in einem frueheren Block.
 * Vorschlaege sind markiert (beschreibungVorschlag) und werden beim Bestaetigen wie eigener Text uebernommen.
 */
function beschreibungenVorschlagen(bloecke, bestaetigt = [], taetigkeiten = []) {
  const name = (id) => taetigkeiten.find((x) => x.id === id)?.name ?? null;
  const letzte = new Map();
  for (const e of [...bestaetigt].sort((a, b) => zeitpunkt(a) - zeitpunkt(b))) {
    const k = arbeitSchluessel(e.mandant_id, e.taetigkeit_id);
    const text = eigenerText(e.beschreibung, e.taetigkeiten?.name ?? name(e.taetigkeit_id));
    if (k && text) letzte.set(k, text);
  }
  return bloecke.map((b) => {
    const k = arbeitSchluessel(b.mandantId, b.taetigkeitId);
    if (eigenerText(b.beschreibung)) {
      if (k) letzte.set(k, b.beschreibung.trim());
      return b;
    }
    const vorschlag = eigenerText(b.notiz) || eigenerText(b.pendenzTitel) || (k ? letzte.get(k) : '') || '';
    if (!vorschlag) return b;
    if (k) letzte.set(k, vorschlag);
    return { ...b, beschreibung: vorschlag, beschreibungVorschlag: true };
  });
}

function woerter(text) {
  return new Set(String(text ?? '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').split(/[^a-z0-9]+/).filter((w) => w.length >= 4));
}

/**
 * Bloecke mit Mandant, aber ohne erkannte Pendenz einer Pendenz/Teilaufgabe zuordnen:
 * 1. Zeitnah erfasste Zeit desselben Mandanten mit Pendenz (bestaetigt, z. B. von Hand oder per Timer):
 *    der Block gehoert zur selben Arbeit -- Pendenz und Verrechnung werden uebernommen.
 * 2. Sonst eine heute geplante Pendenz des Mandanten, deren Titel Woerter mit den erkannten Fenstern teilt.
 * Eine einzelne geplante Pendenz allein genuegt NICHT (sie kann zu etwas ganz anderem gehoeren).
 * @param pendenzen [{ id, titel, mandant_id, verrechnung, eltern_titel }]
 * @param zeitnah   [{ mandant_id, pendenz_id, titel, art, start, ende }] (ms)
 */
function pendenzenZuordnen(bloecke, pendenzen = [], zeitnah = [], nahMs = 15 * MIN) {
  return bloecke.map((b) => {
    if (b.typ !== 'aktiv' || !b.mandantId || b.pendenzId || b.manuell || b.ignorieren || b.ausgeschlossen || b.art === 'intern') return b;
    const abstand = (z) => Math.max(0, Math.max(b.start, z.start) - Math.min(b.ende, z.ende));
    const nah = zeitnah
      .filter((z) => Number(z.mandant_id) === Number(b.mandantId) && z.pendenz_id)
      .map((z) => ({ z, d: abstand(z) }))
      .filter((x) => x.d <= nahMs)
      .sort((x, y) => x.d - y.d || y.z.ende - x.z.ende)[0];
    if (nah) {
      const art = nah.z.art === 'extra' || nah.z.art === 'pauschal' ? nah.z.art : b.art;
      return { ...b, pendenzId: nah.z.pendenz_id, pendenzTitel: nah.z.titel ?? null, pendenzVorschlag: true, art };
    }
    const kandidaten = pendenzen.filter((p) => Number(p.mandant_id) === Number(b.mandantId));
    const fenster = woerter((b.details ?? []).map((d) => d.text).join(' '));
    let gewaehlt = null;
    let beste = 0;
    for (const p of kandidaten) {
      const treffer = [...woerter(`${p.titel} ${p.eltern_titel ?? ''}`)].filter((w) => fenster.has(w)).length;
      if (treffer > beste) { beste = treffer; gewaehlt = p; }
    }
    if (!gewaehlt) return b;
    const art = gewaehlt.verrechnung === 'extra' || gewaehlt.verrechnung === 'pauschal' ? gewaehlt.verrechnung : b.art;
    return { ...b, pendenzId: gewaehlt.id, pendenzTitel: gewaehlt.titel, pendenzVorschlag: true, art };
  });
}

/** Details fuer ein Zeitfenster [von, bis] (ms): was die automatische Erfassung in dieser Zeit erkannt hat. */
function detailsFuerIntervall(aktivitaeten = [], von, bis, telefonMuster = STANDARD_TELEFON_MUSTER) {
  const teile = [];
  for (const a of aktivitaeten) {
    if (a.status && a.status !== 'offen' && a.status !== 'uebernommen') continue;
    const ms = Math.min(Number(a.ende), bis) - Math.max(Number(a.start), von);
    if (ms > 0) teile.push({ a, ms });
  }
  return fragmenteVon(teile, telefonMuster, { max: 6 }).join('\n');
}

/** Interne Details eines Blocks: was die erkannten Fenster zeigen (Dateien, Mails, Abacus-Module, Telefon). */
function detailsAusBlock(block, telefonMuster = STANDARD_TELEFON_MUSTER) {
  const teile = (block.roh ?? []).map((a) => ({ a, ms: Math.max(0, Number(a.ende) - Number(a.start)) }));
  return fragmenteVon(teile, telefonMuster, { max: 6 }).join('\n');
}

/**
 * Bestaetigte Eintraege derselben Arbeit zusammenfassen (z. B. Jahresabschluss vor und nach der Pause):
 * gleicher Mandant, Taetigkeit, Art und Text. Eintraege ohne eigenen Text kommen zur groessten Gruppe
 * derselben Arbeit. Laufende Timer bleiben einzeln.
 */
function bestaetigteGruppieren(eintraege = []) {
  const sortiert = [...eintraege].sort((a, b) => zeitpunkt(a) - zeitpunkt(b) || a.id - b.id);
  const basis = (e) => `${e.mandant_id ?? ''}|${e.taetigkeit_id ?? ''}|${e.leistung_id ?? ''}|${e.art ?? ''}`;
  const text = (e) => eigenerText(e.beschreibung, e.taetigkeiten?.name ?? e.leistungen?.name ?? null);
  const gruppen = new Map();
  const dazu = (k, e) => { if (!gruppen.has(k)) gruppen.set(k, []); gruppen.get(k).push(e); };
  const ohneText = [];
  for (const e of sortiert) {
    if (e.minuten == null) dazu(`laeuft|${e.id}`, e);
    else if (text(e)) dazu(`${basis(e)}|${text(e).toLowerCase()}`, e);
    else ohneText.push(e);
  }
  const minutenVonListe = (l) => l.reduce((s, e) => s + (Number(e.minuten) || 0), 0);
  for (const e of ohneText) {
    const passend = [...gruppen.entries()].filter(([k]) => k.startsWith(`${basis(e)}|`));
    passend.sort((a, b) => minutenVonListe(b[1]) - minutenVonListe(a[1]));
    dazu(passend[0]?.[0] ?? `${basis(e)}|`, e);
  }
  return [...gruppen.entries()]
    .map(([key, liste]) => {
      liste.sort((a, b) => zeitpunkt(a) - zeitpunkt(b) || a.id - b.id);
      return { key, eintraege: liste, minuten: minutenVonListe(liste), laeuft: liste.some((e) => e.minuten == null), text: liste.map(text).find(Boolean) ?? '' };
    })
    .sort((a, b) => zeitpunkt(a.eintraege[0]) - zeitpunkt(b.eintraege[0]));
}

function pad(n) { return String(n).padStart(2, '0'); }
function isoDatum(ms) { const d = new Date(ms); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; }
function uhrzeit(ms) { const d = new Date(ms); return `${pad(d.getHours())}:${pad(d.getMinutes())}`; }

/**
 * Zeiteintrag (fuer api.zeit.speichern) aus einem Block.
 * Beschreibung = Taetigkeit (bzw. Entscheid) -- Fenstertitel gelangen nie in den Eintrag,
 * weil die Beschreibung im Detailrapport beim Kunden erscheinen kann.
 */
function eintragAusBlock(block, { taetigkeiten = [], geraet = null, beschreibung = null } = {}) {
  const t = taetigkeiten.find((x) => x.id === block.taetigkeitId) ?? null;
  const intern = block.art === 'intern' || !block.mandantId;
  // Eigene Beschreibung (vom Benutzer eingetippt) geht vor; sonst Name der Taetigkeit.
  const eigene = String(beschreibung ?? block.beschreibung ?? '').trim();
  const text = eigene || t?.name || entscheidInfo(block.entscheid)?.label || null;
  return {
    mandantId: intern ? null : block.mandantId,
    taetigkeitId: block.taetigkeitId ?? null,
    pendenzId: block.pendenzId ?? null,
    leistungId: t?.leistung_id ?? null,
    art: intern ? 'intern' : block.art,
    datum: isoDatum(block.start),
    minuten: Math.max(1, block.minuten),
    beschreibung: text,
    ...(block.detailsText ? { details: block.detailsText } : {}),
    startZeit: new Date(block.start).toISOString(),
    endeZeit: new Date(block.ende).toISOString(),
    beginn: new Date(block.start).toISOString(),
    quelle: block.typ === 'inaktiv' ? 'inaktiv' : 'auto',
    geraet,
  };
}

function bestaetigbar(block) {
  if (block.ignorieren || block.ausgeschlossen) return false;
  if (block.typ === 'inaktiv' && !block.entscheid) return false;
  if (block.minuten < 1) return false;
  if (block.art === 'intern') return !!block.taetigkeitId;
  return !!block.mandantId && !!block.art;
}

/** Summen fuer den Tageskopf (Minuten). */
function tagesSummen(bloecke, bestaetigt = []) {
  const s = { erfasst: 0, zugeordnet: 0, offen: 0, ignoriert: 0, inaktivOffen: 0, bestaetigt: 0, mandat: 0, intern: 0 };
  for (const b of bloecke) {
    if (b.typ === 'inaktiv' && !b.entscheid) { s.inaktivOffen += b.minuten; continue; }
    if (b.ignorieren || b.ausgeschlossen) { s.ignoriert += b.minuten; continue; }
    s.erfasst += b.minuten;
    if (bestaetigbar(b)) s.zugeordnet += b.minuten; else s.offen += b.minuten;
  }
  for (const e of bestaetigt) {
    if (e.minuten == null) continue;
    s.bestaetigt += e.minuten;
    if (e.art === 'intern') s.intern += e.minuten; else s.mandat += e.minuten;
  }
  return s;
}

/** Pausen des Tages: Inaktivitaeten mit Entscheid «Pause», auf den Tag begrenzt. -> { minuten, anzahl, liste: [{ start, ende, minuten }] } */
function pausenSumme(inaktivitaeten = [], tag = null) {
  const liste = [];
  for (const i of inaktivitaeten) {
    if (i.entscheid !== 'pause') continue;
    const s = tag ? Math.max(Number(i.start), tag.von) : Number(i.start);
    const e = tag ? Math.min(Number(i.ende), tag.bis) : Number(i.ende);
    if (e <= s) continue;
    liste.push({ start: s, ende: e, minuten: Math.round((e - s) / MIN) });
  }
  return { minuten: liste.reduce((t, p) => t + p.minuten, 0), anzahl: liste.length, liste };
}

export {
  pausenSumme,
  INAKTIV_ENTSCHEIDE, entscheidInfo, normalisiereIntervalle, dauerMs, minutenVon, abziehen, schnitt,
  bloeckeBilden, belegteIntervalle, ueberschneidungenAbziehen, aufteilen, zusammenfuehren, umordnen,
  eintragAusBlock, bestaetigbar, tagesSummen, uhrzeit, isoDatum,
  eigenerText, beschreibungenVorschlagen, bestaetigteGruppieren, pendenzenZuordnen, detailsAusBlock, detailsFuerIntervall,
};
