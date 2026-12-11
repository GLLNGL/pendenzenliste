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
  eintragAusBlock, bestaetigbar, tagesSummen, uhrzeit, eigenerText, beschreibungenVorschlagen, bestaetigteGruppieren,
  pendenzenZuordnen, detailsAusBlock, detailsFuerIntervall, pausenSumme,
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
  const [tagesPendenzen, setTagesPendenzen] = useState([]);

  const laden = useCallback(() => {
    setFehler(null);
    Promise.all([api.erfassung.tag(datum), api.zeitTag(datum), api.pendenzen.fuerTag(datum).catch(() => [])])
      .then(([tag, eintraege, pendenzen]) => { setRoh(tag); setBestaetigt(eintraege ?? []); setTagesPendenzen(pendenzen); })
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
      minBlockMin: 2, // Wechsel unter 2 Minuten sind Rauschen und werden nicht vorgeschlagen
    });
    // Mandant erkannt, Pendenz nicht: die heute geplante Pendenz/Teilaufgabe des Mandanten vorschlagen;
    // die erkannten Fenster werden zu internen Details (nicht im Rapport).
    const telefon = roh.einstellungen?.telefonMuster;
    const zeitnah = bestaetigt.filter((e) => e.pendenz_id && e.mandant_id && e.minuten != null && (e.start_zeit ?? e.timer_start)).map((e) => {
      const start = new Date(e.start_zeit ?? e.timer_start).getTime();
      return { mandant_id: e.mandant_id, pendenz_id: e.pendenz_id, titel: e.pendenzen?.titel ?? null, art: e.art, start, ende: e.ende_zeit ? new Date(e.ende_zeit).getTime() : start + Number(e.minuten) * 60000 };
    });
    const neu = pendenzenZuordnen(ueberschneidungenAbziehen(b, belegteIntervalle(bestaetigt)), tagesPendenzen, zeitnah)
      .map((x) => ({ ...x, detailsText: x.typ === 'aktiv' ? detailsAusBlock(x, telefon?.length ? telefon : undefined) : '' }));
    // Bereits eingetippte Beschreibungen ueberleben das Neuladen (z. B. nach dem Bestaetigen eines anderen Blocks).
    // Danach fehlende Beschreibungen vorschlagen (Pendenz, Rueckkehr-Notiz, gleiche Arbeit heute).
    setBloecke((alt) => {
      const texte = new Map(alt.filter((x) => x.beschreibung && !x.beschreibungVorschlag).map((x) => [x.key, x.beschreibung]));
      const mitText = neu.map((x) => (texte.has(x.key) ? { ...x, beschreibung: texte.get(x.key) } : x));
      return beschreibungenVorschlagen(mitText, bestaetigt, ctx.taetigkeiten);
    });
  }, [roh, bestaetigt, ctx, datum, tagesPendenzen]);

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

  // Text tippen: gilt auch fuer die anderen offenen Bloecke derselben Arbeit (Mandant + Taetigkeit),
  // solange dort noch nichts Eigenes steht -- einmal schreiben statt nach jeder Pause erneut.
  function beschreibungTippen(block, text) {
    const gleicheArbeit = (x) => x.key !== block.key && x.taetigkeitId != null && x.taetigkeitId === block.taetigkeitId && (x.mandantId ?? null) === (block.mandantId ?? null);
    setBloecke((liste) => liste.map((x) => {
      if (x.key === block.key) return { ...x, beschreibung: text, beschreibungVorschlag: false };
      if (gleicheArbeit(x) && (!eigenerText(x.beschreibung) || x.beschreibungVorschlag || x.beschreibung === block.beschreibung)) {
        return { ...x, beschreibung: text, beschreibungVorschlag: true };
      }
      return x;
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
  const pausen = useMemo(() => pausenSumme(roh?.inaktivitaeten ?? [], tagesGrenzen(datum)), [roh, datum]);
  const gruppen = useMemo(() => bestaetigteGruppieren(bestaetigt), [bestaetigt]);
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
        <span title={pausen.liste.map((p) => `${uhrzeit(p.start)}–${uhrzeit(p.ende)} (${p.minuten} Min.)`).join('\n') || 'Keine Pause erfasst'}>Pausen {formatiereStundenSumme(pausen.minuten)}{pausen.anzahl > 0 ? ` (${pausen.anzahl}×)` : ''}</span>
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
                          type="text" className={`erfassung-beschreibung${b.beschreibungVorschlag ? ' ist-vorschlag' : ''}`} value={b.beschreibung ?? ''} maxLength={500}
                          placeholder="Kurztext für den Rapport" aria-label="Tätigkeitsbeschreibung"
                          title={b.beschreibungVorschlag ? 'Vorschlag (offene Pendenz bzw. gleiche Arbeit heute) – wird so übernommen, kann überschrieben werden.' : 'Erscheint im Detailrapport an den Kunden. Leer = Name der Tätigkeit.'}
                          onChange={(e) => beschreibungTippen(b, e.target.value)}
                        />
                        {b.pendenzId && (
                          <div className="zeit-pendenz" title="Die Zeit wird dieser Pendenz zugeordnet – im Rapport erscheint sie unter dem Projekt.">
                            → {b.pendenzTitel}{b.pendenzVorschlag ? ' (vorgeschlagen)' : ''}
                            {' '}<button type="button" className="link-knopf" onClick={() => blockAendern(b.key, { pendenzId: null })} title="Pendenz nicht zuordnen">×</button>
                          </div>
                        )}
                        {b.detailsText && <div className="zeit-pendenz erfassung-details-intern" title="Interne Details – nicht im Rapport">Details: {b.detailsText.replace(/\n+/g, ' · ')}</div>}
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
            {gruppen.map((g) => {
              const e = g.eintraege[0];
              const herkunft = [...new Set(g.eintraege.map((x) => `${HERKUNFT[x.quelle] ?? x.quelle ?? ''}${x.geraet ? ` · ${x.geraet}` : ''}`))].join(', ');
              return (
                <tr key={g.key}>
                  <td className="erfassung-zeit">
                    {g.eintraege.map((x) => {
                      const beginn = x.start_zeit ?? x.timer_start;
                      return <div key={x.id}>{beginn ? uhrzeit(new Date(beginn).getTime()) : '–'}{x.ende_zeit ? `–${uhrzeit(new Date(x.ende_zeit).getTime())}` : ''}</div>;
                    })}
                  </td>
                  <td>{e.mandant_id ? <MandantLink id={e.mandant_id} name={e.mandanten?.name} reiter="zeit" /> : <span className="tag-inaktiv">INTERN</span>}</td>
                  <td>
                    {e.taetigkeiten ? `${e.taetigkeiten.code} ${e.taetigkeiten.name}` : (e.leistungen?.name || '–')}
                    <BeschreibungNachtragen gruppe={g} />
                    <ErkanntDetails gruppe={g} aktivitaeten={roh?.aktivitaeten ?? []} telefonMuster={roh?.einstellungen?.telefonMuster} onGespeichert={laden} />
                  </td>
                  <td><span className={`zeit-art zeit-art-${e.art}`}>{artLabel(e.art)}</span></td>
                  <td className="zahl">
                    {g.laeuft ? <span className="zeit-laufend">läuft</span> : formatiereDauer(g.minuten)}
                    {g.eintraege.length > 1 && <div className="zeit-pendenz">{g.eintraege.length} Abschnitte</div>}
                  </td>
                  <td className="text-gedaempft">{herkunft}</td>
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

// Was die automatische Erfassung in der Zeit eines bestaetigten Eintrags erkannt hat (Mails, Dateien, Abacus-Module,
// Telefon): als interne Details am Eintrag und damit an der Pendenz festhalten -- nicht im Rapport.
function ErkanntDetails({ gruppe, aktivitaeten, telefonMuster, onGespeichert }) {
  const [fehler, setFehler] = useState(null);
  const [laeuft, setLaeuft] = useState(false);
  const vorschlaege = gruppe.eintraege
    .filter((x) => x.minuten != null && !x.details && (x.start_zeit ?? x.timer_start))
    .map((x) => {
      const von = new Date(x.start_zeit ?? x.timer_start).getTime();
      const bis = x.ende_zeit ? new Date(x.ende_zeit).getTime() : von + Number(x.minuten) * 60000;
      return { id: x.id, text: detailsFuerIntervall(aktivitaeten, von, bis, telefonMuster?.length ? telefonMuster : undefined) };
    })
    .filter((v) => v.text);
  const vorhanden = gruppe.eintraege.map((x) => x.details).filter(Boolean);
  async function uebernehmen() {
    setLaeuft(true);
    setFehler(null);
    try {
      for (const v of vorschlaege) await api.zeit.detailsSetzen(v.id, v.text);
      onGespeichert?.();
    } catch (e) {
      setFehler(e.message);
    } finally {
      setLaeuft(false);
    }
  }
  if (!vorschlaege.length && !vorhanden.length) return null;
  return (
    <div className="zeit-pendenz erfassung-details-intern">
      {vorhanden.length > 0 && <div title="Interne Details – nicht im Rapport">Details: {vorhanden.join(' · ').replace(/\n+/g, ' · ')}</div>}
      {vorschlaege.length > 0 && (
        <div>
          Erkannt in dieser Zeit: {vorschlaege.map((v) => v.text.replace(/\n+/g, ' · ')).join(' · ')}{' '}
          <button type="button" className="link-knopf" disabled={laeuft} onClick={uebernehmen}>{laeuft ? '…' : 'Als Details übernehmen'}</button>
        </div>
      )}
      {fehler && <div className="hinweis-fehler">{fehler}</div>}
    </div>
  );
}

// Beschreibung einer Gruppe bestaetigter Eintraege (gleiche Arbeit, z. B. vor und nach der Pause):
// einmal schreiben, gilt fuer alle Abschnitte. Speichert beim Verlassen des Feldes bzw. Enter.
// Bewusst eigener Zustand -- ein Neuladen der bestaetigten Liste wuerde sonst die offenen Bloecke neu bilden.
function BeschreibungNachtragen({ gruppe }) {
  const offen = gruppe.eintraege.filter((x) => !x.rapport_id);
  const standard = (x) => x.taetigkeiten?.name ?? x.leistungen?.name ?? null;
  const [text, setText] = useState(gruppe.text);
  // Pro Eintrag der zuletzt gespeicherte eigene Text.
  const [stand, setStand] = useState(() => Object.fromEntries(gruppe.eintraege.map((x) => [x.id, eigenerText(x.beschreibung, standard(x))])));
  const [status, setStatus] = useState(null);
  const neu = text.trim();
  const abweichend = offen.filter((x) => stand[x.id] !== neu);

  async function speichern() {
    if (!abweichend.length) return;
    setStatus('speichert');
    try {
      for (const x of abweichend) {
        await api.zeit.beschreibungSetzen(x.id, neu || standard(x));
        setStand((alt) => ({ ...alt, [x.id]: neu }));
      }
      setStatus('ok');
    } catch (e) {
      setStatus(e.message);
    }
  }

  const gesperrt = !offen.length;
  // Abschnitte, die (noch) einen anderen Text haben als angezeigt -- z. B. nach der Pause ohne Text bestaetigt.
  const fehlend = neu && status !== 'speichert' ? abweichend.length : 0;
  return (
    <div className="erfassung-beschreibung-zeile">
      <input
        type="text" className="erfassung-beschreibung" value={text} maxLength={500} disabled={gesperrt}
        placeholder={gesperrt ? 'verrechnet' : 'Beschreibung ergänzen …'} aria-label="Tätigkeitsbeschreibung"
        title={gesperrt ? 'Bereits in einem Rapport verrechnet' : `Erscheint im Detailrapport an den Kunden${gruppe.eintraege.length > 1 ? ` – gilt für alle ${gruppe.eintraege.length} Abschnitte` : ''}. Speichert beim Verlassen des Feldes.`}
        onChange={(e) => { setText(e.target.value); setStatus(null); }}
        onBlur={speichern}
        onKeyDown={(e) => { if (e.key === 'Enter') e.currentTarget.blur(); if (e.key === 'Escape') { setText(gruppe.text); setStatus(null); } }}
      />
      {status === 'speichert' && <span className="text-gedaempft">…</span>}
      {status === 'ok' && <span className="erfassung-gespeichert" aria-label="gespeichert">✓</span>}
      {fehlend > 0 && status !== 'ok' && (
        <button type="button" className="link-knopf" onClick={speichern} title="Diesen Text auch für die übrigen Abschnitte speichern">
          für {fehlend === gruppe.eintraege.length ? 'alle' : fehlend} Abschnitt{fehlend === 1 ? '' : 'e'} übernehmen
        </button>
      )}
      {status && status !== 'ok' && status !== 'speichert' && <div className="hinweis-fehler">{status}</div>}
    </div>
  );
}

const QUELLE = { app: 'Auftragsmanagement (offene Pendenz)', regel: 'Regel', kontext: 'Kontext (Tastenkürzel)', abacus: 'Abacus-Nr.', text: 'Name im Titel', dialog: 'Rückkehr-Dialog' };
const HERKUNFT = { auto: 'automatisch', schnell: 'Schnellerfassung', timer: 'Timer', manuell: 'von Hand', inaktiv: 'Rückkehr-Dialog' };

