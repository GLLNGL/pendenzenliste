// Tagesuebersicht der automatischen Zeiterfassung -- reine Logik (Tests: tests/tagesuebersicht.test.js).
// Aus Rohaktivitaeten (lokal) werden Bloecke: zugeordnet, kurze Wechsel geglaettet, gleiche
// Zuordnungen zusammengefasst, Ueberschneidungen mit bereits erfassten Zeiten abgezogen.
// Ein Block kennt seine Zeitintervalle [[start, ende], ...] in ms -- Dauer = Summe der Intervalle.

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
 */
function bloeckeBilden({
  aktivitaeten = [], inaktivitaeten = [], zuordnen, taetigkeitFuerCode = () => null, tag = null,
  kurzMs = 60 * 1000, appKurzMs = 5 * MIN, lueckeMs = 3 * MIN, minInaktivMs = 5 * MIN,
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
      pendenzId: z.pendenzId ?? null, appOhneKontext: !!z.appOhneKontext,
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
  return zusammen.sort((x, y) => x.start - y.start);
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
    pendenzId: andererMandant || aenderung.art === 'intern' ? null : (aenderung.pendenzId ?? block.pendenzId ?? null),
  };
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

export {
  INAKTIV_ENTSCHEIDE, entscheidInfo, normalisiereIntervalle, dauerMs, minutenVon, abziehen, schnitt,
  bloeckeBilden, belegteIntervalle, ueberschneidungenAbziehen, aufteilen, zusammenfuehren, umordnen,
  eintragAusBlock, bestaetigbar, tagesSummen, uhrzeit, isoDatum,
};
