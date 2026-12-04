import { MandantLink } from '../../components/Seite.jsx';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import api from '../../api.js';
import MandantSuche from '../../components/MandantSuche.jsx';
import { formatiereDatum, heutigesDatumISO, datumPlusTage } from '../../format.js';
import { ZEIT_ARTEN, artLabel, formatiereDauer, formatiereStundenSumme } from '../../lib/zeit.js';
import { regelVorschlag } from '../../lib/zuordnung.js';
import {
  INAKTIV_ENTSCHEIDE, bloeckeBilden, belegteIntervalle, ueberschneidungenAbziehen, aufteilen, zusammenfuehren, umordnen,
  eintragAusBlock, bestaetigbar, tagesSummen, uhrzeit,
} from '../../lib/tagesuebersicht.js';
import { meldeZeitAenderung, aufZeitAenderungHoeren } from '../../events.js';
import useStammdaten, { dienstFehlerText } from './useStammdaten.js';
import ErfassungStatus from './ErfassungStatus.jsx';
import SchnellErfassung from './SchnellErfassung.jsx';

const GERAET_SCHLUESSEL = 'erfassung-geraet';

function geraetName() {
  try {
    let g = localStorage.getItem(GERAET_SCHLUESSEL);
    if (!g) {
      g = `PC-${Math.random().toString(36).slice(2, 7).toUpperCase()}`;
      localStorage.setItem(GERAET_SCHLUESSEL, g);
    }
    return g;
  } catch {
    return null;
  }
}

function tagesGrenzen(datum) {
  const [j, m, t] = datum.split('-').map(Number);
  return { von: new Date(j, m - 1, t).getTime(), bis: new Date(j, m - 1, t + 1).getTime() };
}

// Programm "Tagesübersicht" (Modul Zeiterfassung): automatisch erfasste Zeit des Tages,
// zugeordnet nach Regeln -- kontrollieren, korrigieren, bestaetigen.
export default function ErfassungTag() {
  const [suche, setSuche] = useSearchParams();
  const datum = suche.get('datum') || heutigesDatumISO();
  const nurOffen = suche.get('filter') === 'offen';
  const { ctx, fehler: stammFehler, neuLaden: stammNeuLaden } = useStammdaten(datum);
  const [roh, setRoh] = useState(null);
  const [bestaetigt, setBestaetigt] = useState([]);
  const [bloecke, setBloecke] = useState([]);
  const [fehler, setFehler] = useState(null);
  const [meldung, setMeldung] = useState(null);
  const [beschaeftigt, setBeschaeftigt] = useState(false);
  const [schnell, setSchnell] = useState(false);
  const [details, setDetails] = useState(null);

  const laden = useCallback(() => {
    setFehler(null);
    Promise.all([api.erfassung.tag(datum), api.zeitTag(datum)])
      .then(([tag, eintraege]) => { setRoh(tag); setBestaetigt(eintraege ?? []); })
      .catch((e) => { setFehler(dienstFehlerText(e.message)); setRoh(null); });
  }, [datum]);

  useEffect(() => {
    laden();
    return aufZeitAenderungHoeren(laden);
  }, [laden]);

  // Bloecke neu bilden, wenn Rohdaten, bestaetigte Zeiten oder Stammdaten neu geladen sind.
  useEffect(() => {
    if (!roh || !ctx) return;
    const b = bloeckeBilden({
      aktivitaeten: roh.aktivitaeten, inaktivitaeten: roh.inaktivitaeten, zuordnen: ctx.zuordnen,
      taetigkeitFuerCode: ctx.taetigkeitFuerCode, tag: tagesGrenzen(datum),
      minInaktivMs: (roh.einstellungen?.inaktivMinuten ?? 5) * 60000,
    });
    const neu = ueberschneidungenAbziehen(b, belegteIntervalle(bestaetigt));
    // Bereits eingetippte Beschreibungen ueberleben das Neuladen (z. B. nach dem Bestaetigen eines anderen Blocks).
    setBloecke((alt) => {
      const texte = new Map(alt.filter((x) => x.beschreibung).map((x) => [x.key, x.beschreibung]));
      return texte.size ? neu.map((x) => (texte.has(x.key) ? { ...x, beschreibung: texte.get(x.key) } : x)) : neu;
    });
  }, [roh, bestaetigt, ctx, datum]);

  function datumWechseln(neu) {
    const p = new URLSearchParams(suche);
    p.set('datum', neu);
    setSuche(p);
  }

  function filterWechseln(offen) {
    const p = new URLSearchParams(suche);
    if (offen) p.set('filter', 'offen'); else p.delete('filter');
    setSuche(p);
  }

  function blockAendern(key, aenderung) {
    setBloecke((liste) => liste.map((b) => {
      if (b.key !== key) return b;
      const neu = umordnen(b, aenderung);
      // Mandant gewechselt -> Verrechnung neu vorschlagen.
      if ('mandantId' in aenderung && !('art' in aenderung)) {
        const t = ctx.taetigkeit(neu.taetigkeitId);
        if (!neu.mandantId) neu.art = 'intern';
        else if (t?.standard_art && t.standard_art !== 'intern') neu.art = t.standard_art;
        else if (neu.art === 'intern' || !neu.art) {
          const p = ctx.pauschalenFuer(neu.mandantId);
          neu.art = t?.leistung_id ? (p.some((x) => x.leistung_id === t.leistung_id) ? 'pauschal' : 'extra') : (p.length ? 'pauschal' : 'extra');
        }
      }
      if ('taetigkeitId' in aenderung && ctx.taetigkeit(aenderung.taetigkeitId)?.intern && !('mandantId' in aenderung)) {
        neu.mandantId = null;
        neu.art = 'intern';
      }
      return neu;
    }));
  }

  function teilen(block) {
    const vorschlag = uhrzeit(block.start + (block.ende - block.start) / 2);
    const eingabe = window.prompt(`Block ${uhrzeit(block.start)}–${uhrzeit(block.ende)} teilen um (HH:MM):`, vorschlag);
    if (!eingabe || !/^\d{1,2}:\d{2}$/.test(eingabe.trim())) return;
    const [h, m] = eingabe.trim().split(':').map(Number);
    const d = new Date(block.start);
    d.setHours(h, m, 0, 0);
    const teile = aufteilen(block, d.getTime());
    if (teile.length < 2) { setMeldung('Die Zeit liegt nicht innerhalb des Blocks.'); return; }
    setBloecke((liste) => liste.flatMap((b) => (b.key === block.key ? teile : [b])));
  }

  function mitNaechstemZusammenfuehren(block) {
    setBloecke((liste) => {
      const i = liste.findIndex((b) => b.key === block.key);
      const naechster = liste.slice(i + 1).find((b) => b.typ === block.typ || block.typ === 'aktiv');
      if (i < 0 || !naechster) return liste;
      const neu = zusammenfuehren(block, naechster);
      return liste.filter((b) => b.key !== naechster.key).map((b) => (b.key === block.key ? neu : b));
    });
  }

  async function markieren(bloeckeListe, status, zeiteintragId = null) {
    const aktivitaeten = bloeckeListe.flatMap((b) => b.aktivitaetIds ?? []);
    const inaktivitaeten = bloeckeListe.flatMap((b) => b.inaktivitaetIds ?? []);
    await api.erfassung.markieren({ aktivitaeten, inaktivitaeten, status, zeiteintragId });
  }

  async function verwerfen(block) {
    setBeschaeftigt(true);
    try {
      // Ein geteilter Block verwirft nur seinen Teil -- die Rohdaten bleiben fuer den anderen Teil offen.
      if (!bloecke.some((b) => b.key !== block.key && b.aktivitaetIds?.some((id) => block.aktivitaetIds.includes(id)))) {
        await markieren([block], 'verworfen');
      }
      setBloecke((liste) => liste.filter((b) => b.key !== block.key));
    } catch (e) {
      setMeldung(e.message);
    } finally {
      setBeschaeftigt(false);
    }
  }

  async function inaktivEntscheiden(block, entscheid) {
    setBeschaeftigt(true);
    try {
      await api.erfassung.inaktivitaetEntscheiden(block.inaktivitaetIds[0], { entscheid, mandantId: block.mandantId, taetigkeitId: block.taetigkeitId });
      laden();
    } catch (e) {
      setMeldung(e.message);
    } finally {
      setBeschaeftigt(false);
    }
  }

  async function bestaetigen(liste) {
    setBeschaeftigt(true);
    setMeldung(null);
    let ok = 0;
    const gelernt = [];
    try {
      const geraet = geraetName();
      for (const b of liste) {
        const eintrag = await api.zeit.speichern(null, eintragAusBlock(b, { taetigkeiten: ctx.taetigkeiten, geraet }));
        // Rohdaten nur markieren, wenn kein anderer (geteilter) Teil sie noch braucht.
        const andere = bloecke.filter((x) => x.key !== b.key && !liste.includes(x));
        const frei = { ...b, aktivitaetIds: b.aktivitaetIds.filter((id) => !andere.some((x) => x.aktivitaetIds?.includes(id))) };
        await markieren([frei], 'uebernommen', eintrag.id);
        ok += 1;
        if (b.merken) {
          const groesste = [...(b.roh ?? [])].sort((x, y) => (y.ende - y.start) - (x.ende - x.start))[0];
          const regel = groesste ? regelVorschlag(groesste, { mandantId: b.mandantId, taetigkeitId: b.taetigkeitId, art: b.art }) : null;
          if (regel) {
            await api.zuordnungsregeln.speichern(null, {
              prioritaet: regel.prioritaet, feld: regel.feld, muster: regel.muster, mandantId: regel.mandant_id,
              taetigkeitId: regel.taetigkeit_id, art: regel.art, gelernt: true, notiz: `Gelernt am ${formatiereDatum(heutigesDatumISO())}`,
            });
            gelernt.push(regel.muster);
          }
        }
      }
      setMeldung(`${ok} Eintrag${ok === 1 ? '' : 'e'} bestätigt${gelernt.length ? ` · ${gelernt.length} Regel${gelernt.length === 1 ? '' : 'n'} gelernt` : ''}.`);
      if (gelernt.length) stammNeuLaden();
      meldeZeitAenderung();
    } catch (e) {
      setMeldung(`${ok} bestätigt, dann Fehler: ${e.message}`);
      laden();
    } finally {
      setBeschaeftigt(false);
    }
  }

  const summen = useMemo(() => tagesSummen(bloecke, bestaetigt), [bloecke, bestaetigt]);
  const sichtbar = nurOffen ? bloecke.filter((b) => !bestaetigbar(b) && !b.ignorieren && !b.ausgeschlossen) : bloecke;
  const bereit = bloecke.filter((b) => bestaetigbar(b));
  const mandanten = ctx?.mandanten ?? [];
  const taetigkeiten = (ctx?.taetigkeiten ?? []).filter((t) => t.aktiv !== false);

  return (
    <div className="erfassung-seite">
      <div className="cockpit-kopfzeile">
        <h1 className="seiten-titel">Tagesübersicht</h1>
        <span className="erfassung-datum-wahl">
          <button type="button" className="btn-klein" onClick={() => datumWechseln(datumPlusTage(datum, -1))} aria-label="Vortag">‹</button>
          <input type="date" value={datum} onChange={(e) => e.target.value && datumWechseln(e.target.value)} aria-label="Datum" />
          <button type="button" className="btn-klein" onClick={() => datumWechseln(datumPlusTage(datum, 1))} aria-label="Folgetag">›</button>
          {datum !== heutigesDatumISO() && <button type="button" className="btn-klein" onClick={() => datumWechseln(heutigesDatumISO())}>Heute</button>}
        </span>
        <span className="kopfzeile-aktionen">
          <button type="button" className="btn-klein" onClick={() => setSchnell(true)}>+ Schnellerfassung</button>
          <button type="button" className="btn btn-primary" disabled={!bereit.length || beschaeftigt} onClick={() => bestaetigen(bereit)}>
            Alle zugeordneten bestätigen ({bereit.length})
          </button>
        </span>
      </div>

      <ErfassungStatus />

      <div className="zeit-summen">
        <span><strong>{formatiereStundenSumme(summen.bestaetigt)}</strong> bestätigt</span>
        <span><span className="zeit-art zeit-art-pauschal">Mandate</span> {formatiereStundenSumme(summen.mandat)}</span>
        <span><span className="zeit-art">Intern</span> {formatiereStundenSumme(summen.intern)}</span>
        <span>Vorschläge zugeordnet {formatiereStundenSumme(summen.zugeordnet)}</span>
        <span className={summen.offen ? 'erfassung-offen-text' : ''}>nicht zugeordnet {formatiereStundenSumme(summen.offen)}</span>
        {summen.inaktivOffen > 0 && <span className="erfassung-offen-text">Inaktiv offen {formatiereStundenSumme(summen.inaktivOffen)}</span>}
        <span className="zeit-zeitraum">{formatiereDatum(datum)}</span>
      </div>

      {(fehler || stammFehler) && <div className="hinweis-fehler">{fehler || stammFehler}</div>}
      {meldung && <div className="hinweis-info" role="status">{meldung}</div>}

      <div className="erfassung-tabs">
        <button type="button" className={`btn-klein ${!nurOffen ? 'btn-klein-primaer' : ''}`} onClick={() => filterWechseln(false)}>Alle Vorschläge ({bloecke.length})</button>
        <button type="button" className={`btn-klein ${nurOffen ? 'btn-klein-primaer' : ''}`} onClick={() => filterWechseln(true)}>
          Nicht zugeordnet ({bloecke.filter((b) => !bestaetigbar(b) && !b.ignorieren && !b.ausgeschlossen).length})
        </button>
      </div>

      <div className="karte">
        <table className="tabelle erfassung-tabelle">
          <thead>
            <tr>
              <th>Zeit</th><th>Mandant</th><th>Tätigkeit</th><th>Verrechnung</th><th className="zahl">Dauer</th><th>Erkannt aus</th><th />
            </tr>
          </thead>
          <tbody>
            {sichtbar.map((b) => {
              const ok = bestaetigbar(b);
              const inaktivOffen = b.typ === 'inaktiv' && !b.entscheid;
              const klasse = b.ignorieren || b.ausgeschlossen ? 'erfassung-ignoriert' : inaktivOffen ? 'erfassung-inaktiv' : ok ? '' : 'erfassung-offen';
              return (
                <tr key={b.key} className={klasse}>
                  <td className="erfassung-zeit">
                    {uhrzeit(b.start)}–{uhrzeit(b.ende)}
                    {b.intervalle.length > 1 && <div className="zeit-pendenz">{b.intervalle.length} Abschnitte</div>}
                  </td>
                  {inaktivOffen ? (
                    <td colSpan={3}>
                      <div className="erfassung-inaktiv-knoepfe">
                        <span className="text-gedaempft">{b.details[0]?.text} – was war das?</span>
                        {INAKTIV_ENTSCHEIDE.map((e) => (
                          <button key={e.wert} type="button" className="btn-klein" disabled={beschaeftigt} onClick={() => inaktivEntscheiden(b, e.wert)}>{e.label}</button>
                        ))}
                      </div>
                    </td>
                  ) : (
                    <>
                      <td className="erfassung-mandant">
                        {b.art === 'intern' ? <span className="tag-inaktiv">INTERN</span> : (
                          <MandantSuche mandanten={mandanten} wert={b.mandantId ? String(b.mandantId) : ''} onWahl={(w) => blockAendern(b.key, { mandantId: w ? Number(w) : null })} leerText="– Mandant –" />
                        )}
                        {b.quelleMandant && <div className="zeit-pendenz">{QUELLE[b.quelleMandant] ?? b.quelleMandant}</div>}
                      </td>
                      <td>
                        <select value={b.taetigkeitId ?? ''} onChange={(e) => blockAendern(b.key, { taetigkeitId: e.target.value ? Number(e.target.value) : null })} aria-label="Tätigkeit">
                          <option value="">– Tätigkeit –</option>
                          {taetigkeiten.map((t) => <option key={t.id} value={t.id}>{t.code} {t.name}</option>)}
                        </select>
                        <input
                          type="text" className="erfassung-beschreibung" value={b.beschreibung ?? ''} maxLength={500}
                          placeholder="Was genau gemacht? (Text im Rapport)" aria-label="Tätigkeitsbeschreibung"
                          title="Erscheint im Detailrapport an den Kunden. Leer = Name der Tätigkeit."
                          onChange={(e) => { const text = e.target.value; setBloecke((l) => l.map((x) => (x.key === b.key ? { ...x, beschreibung: text } : x))); }}
                        />
                      </td>
                      <td>
                        <select value={b.art ?? ''} onChange={(e) => blockAendern(b.key, e.target.value === 'intern' ? { art: 'intern', mandantId: null } : { art: e.target.value || null })} aria-label="Verrechnung">
                          <option value="">– wählen –</option>
                          {ZEIT_ARTEN.map((a) => <option key={a.wert} value={a.wert}>{a.label}</option>)}
                        </select>
                      </td>
                    </>
                  )}
                  <td className="zahl">
                    {formatiereDauer(b.minuten)}
                    {b.ueberschneidungMinuten > 0 && <div className="zeit-pendenz" title="Diese Zeit ist bereits erfasst (Timer, Schnellerfassung oder anderer PC)">−{b.ueberschneidungMinuten} Min. bereits erfasst</div>}
                  </td>
                  <td className="erfassung-details">
                    <button type="button" className="link-knopf" onClick={() => setDetails(details === b.key ? null : b.key)} title="Erkannte Fenster anzeigen">
                      {b.details.slice(0, 2).map((d) => d.text).filter(Boolean).join(' · ').slice(0, 90) || (b.typ === 'inaktiv' ? artLabel(b.art) : '–')}
                    </button>
                    {details === b.key && (
                      <ul className="erfassung-detail-liste">
                        {b.details.slice(0, 12).map((d) => <li key={`${d.programm}|${d.text}`}><strong>{d.programm}</strong> {d.text} <span className="text-gedaempft">({Math.max(1, Math.round(d.ms / 60000))} Min.)</span></li>)}
                      </ul>
                    )}
                    {b.manuell && b.typ === 'aktiv' && (b.mandantId || b.taetigkeitId) && (
                      <label className="erfassung-merken" title="Aus dieser Korrektur eine Zuordnungsregel anlegen">
                        <input type="checkbox" checked={!!b.merken} onChange={(e) => setBloecke((l) => l.map((x) => (x.key === b.key ? { ...x, merken: e.target.checked } : x)))} /> Immer so zuordnen
                      </label>
                    )}
                  </td>
                  <td className="erfassung-aktionen">
                    {!inaktivOffen && <button type="button" className="btn-klein btn-klein-primaer" disabled={!ok || beschaeftigt} onClick={() => bestaetigen([b])} title="Als Zeiteintrag übernehmen">✓</button>}
                    <button type="button" className="btn-klein" disabled={beschaeftigt || b.minuten < 2} onClick={() => teilen(b)} title="Block teilen">✂</button>
                    <button type="button" className="btn-klein" disabled={beschaeftigt} onClick={() => mitNaechstemZusammenfuehren(b)} title="Mit dem nächsten Block zusammenführen">⤓</button>
                    <button type="button" className="btn-klein" disabled={beschaeftigt} onClick={() => verwerfen(b)} title="Nicht als Arbeitszeit übernehmen">✕</button>
                  </td>
                </tr>
              );
            })}
            {roh && sichtbar.length === 0 && (
              <tr><td colSpan={7} className="leer-hinweis">{nurOffen ? 'Alles zugeordnet.' : 'Keine offenen Vorschläge für diesen Tag.'}</td></tr>
            )}
          </tbody>
        </table>
      </div>

      <h2 className="erfassung-unter-titel">Bestätigt</h2>
      <div className="karte">
        <table className="tabelle">
          <thead><tr><th>Zeit</th><th>Mandant</th><th>Tätigkeit</th><th>Art</th><th className="zahl">Dauer</th><th>Herkunft</th></tr></thead>
          <tbody>
            {bestaetigt.map((e) => {
              const beginn = e.start_zeit ?? e.timer_start;
              const laeuft = e.minuten == null;
              return (
                <tr key={e.id}>
                  <td>{beginn ? uhrzeit(new Date(beginn).getTime()) : '–'}{e.ende_zeit ? `–${uhrzeit(new Date(e.ende_zeit).getTime())}` : ''}</td>
                  <td>{e.mandant_id ? <MandantLink id={e.mandant_id} name={e.mandanten?.name} reiter="zeit" /> : <span className="tag-inaktiv">INTERN</span>}</td>
                  <td>
                    {e.taetigkeiten ? `${e.taetigkeiten.code} ${e.taetigkeiten.name}` : (e.leistungen?.name || '–')}
                    <BeschreibungNachtragen eintrag={e} />
                  </td>
                  <td><span className={`zeit-art zeit-art-${e.art}`}>{artLabel(e.art)}</span></td>
                  <td className="zahl">{laeuft ? <span className="zeit-laufend">läuft</span> : formatiereDauer(e.minuten)}</td>
                  <td className="text-gedaempft">{HERKUNFT[e.quelle] ?? e.quelle ?? ''}{e.geraet ? ` · ${e.geraet}` : ''}</td>
                </tr>
              );
            })}
            {bestaetigt.length === 0 && <tr><td colSpan={6} className="leer-hinweis">Noch nichts bestätigt.</td></tr>}
          </tbody>
        </table>
      </div>

      {schnell && <SchnellErfassung eingebettet onFertig={() => { setSchnell(false); laden(); }} />}
    </div>
  );
}

// Beschreibung eines bestaetigten Eintrags nachtragen: speichert beim Verlassen des Feldes bzw. Enter.
// Bewusst eigener Zustand -- ein Neuladen der bestaetigten Liste wuerde sonst die offenen Bloecke neu bilden.
function BeschreibungNachtragen({ eintrag }) {
  const standard = eintrag.taetigkeiten?.name ?? null;
  const anfang = eintrag.beschreibung && eintrag.beschreibung !== standard ? eintrag.beschreibung : '';
  const [text, setText] = useState(anfang);
  const [gespeichert, setGespeichert] = useState(anfang);
  const [status, setStatus] = useState(null);

  async function speichern() {
    const neu = text.trim();
    if (neu === gespeichert) return;
    setStatus('speichert');
    try {
      await api.zeit.beschreibungSetzen(eintrag.id, neu || standard);
      setGespeichert(neu);
      setStatus('ok');
    } catch (e) {
      setStatus(e.message);
    }
  }

  const gesperrt = !!eintrag.rapport_id;
  return (
    <div className="erfassung-beschreibung-zeile">
      <input
        type="text" className="erfassung-beschreibung" value={text} maxLength={500} disabled={gesperrt}
        placeholder={gesperrt ? 'verrechnet' : 'Beschreibung ergänzen …'} aria-label="Tätigkeitsbeschreibung"
        title={gesperrt ? 'Bereits in einem Rapport verrechnet' : 'Erscheint im Detailrapport an den Kunden. Speichert beim Verlassen des Feldes.'}
        onChange={(e) => { setText(e.target.value); setStatus(null); }}
        onBlur={speichern}
        onKeyDown={(e) => { if (e.key === 'Enter') e.currentTarget.blur(); if (e.key === 'Escape') { setText(gespeichert); setStatus(null); } }}
      />
      {status === 'speichert' && <span className="text-gedaempft">…</span>}
      {status === 'ok' && <span className="erfassung-gespeichert" aria-label="gespeichert">✓</span>}
      {status && status !== 'ok' && status !== 'speichert' && <div className="hinweis-fehler">{status}</div>}
    </div>
  );
}

const QUELLE = { app: 'Auftragsmanagement (offene Pendenz)', regel: 'Regel', kontext: 'Kontext (Tastenkürzel)', abacus: 'Abacus-Nr.', text: 'Name im Titel', dialog: 'Rückkehr-Dialog' };
const HERKUNFT = { auto: 'automatisch', schnell: 'Schnellerfassung', timer: 'Timer', manuell: 'von Hand', inaktiv: 'Rückkehr-Dialog' };

