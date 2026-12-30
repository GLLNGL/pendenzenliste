import { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import api from '../api.js';
import ZeitModal from './ZeitModal.jsx';
import { useLaufenderTimer, timerStarten } from '../lib/timer.js';
import { aktivePauschalen } from '../lib/preise.js';
import { heutigesDatumISO } from '../format.js';
import { aufZeitAenderungHoeren, meldeZeitAenderung } from '../events.js';
import { formatiereDatum } from '../format.js';
import { textMitDatum } from '../lib/rapport.js';
import { verlaufZeilen } from '../lib/zeitVerlauf.js';
import { kurztextLokal } from '../lib/rapportKurztext.js';
import { formatiereDauer, formatiereStundenSumme, artLabel, laufendeMinuten, zusammenfassung, uhrzeitAus, leistungVorschlag, artVorschlag } from '../lib/zeit.js';

// Der Text, der fuer diesen Zeiteintrag im Detailrapport an den Kunden steht. Nur Extra-Arbeit
// kommt in den Rapport; ohne eigenen Text wird der Pendenztitel verwendet.
function RapportText({ e }) {
  if (e.art !== 'extra') {
    return <span className="pendenz-zeit-text pendenz-zeit-text-intern">{e.art === 'intern' ? 'Interne Zeit – nicht im Rapport' : 'Pauschal – nicht im Rapport'}</span>;
  }
  const eigener = (e.beschreibung ?? '').trim();
  return (
    <span className="pendenz-zeit-text" title="Dieser Text steht im Detailrapport an den Kunden">
      <span className="pendenz-zeit-text-label">Im Rapport: </span>
      {eigener ? textMitDatum(formatiereDatum(e.datum), eigener) : <em>{e.pendenzen?.titel ?? '–'} (kein eigener Text – Pendenztitel)</em>}
    </span>
  );
}

// Kopfbereich einer Teilaufgabe: welcher Text kommt in den Detailrapport an den Kunden?
export function RapportVorschau({ pendenz }) {
  const [eintraege, setEintraege] = useState([]);
  const [teilt, setTeilt] = useState(null);
  const [fehler, setFehler] = useState(null);
  // Alter langer Rapporttext (vor der Trennung in Details und Kurztext): Original in die Details, Kurztext neu.
  async function teilen(e) {
    setTeilt(e.id);
    setFehler(null);
    try {
      let kurz;
      try { kurz = await api.zeit.rapportText({ details: e.beschreibung, titel: pendenz.titel }); } catch { kurz = kurztextLokal(e.beschreibung, pendenz.titel); }
      await api.zeit.textTeilen(e.id, e.beschreibung, kurz);
      meldeZeitAenderung();
      laden();
    } catch (err) {
      setFehler(err.message);
    } finally {
      setTeilt(null);
    }
  }
  const laden = useCallback(() => {
    api.zeit.liste({ pendenzId: pendenz.id }).then(setEintraege).catch(() => setEintraege([]));
  }, [pendenz.id]);
  useEffect(() => {
    laden();
    return aufZeitAenderungHoeren(laden);
  }, [laden]);
  const extra = eintraege.filter((e) => e.minuten != null && e.art === 'extra');
  const istExtra = pendenz.verrechnung === 'extra' || extra.length > 0;
  if (!istExtra) {
    return <div className="rapport-vorschau rapport-vorschau-aus">Pauschal – diese Teilaufgabe erscheint <strong>nicht</strong> im Detailrapport.</div>;
  }
  return (
    <div className="rapport-vorschau">
      <div className="rapport-vorschau-titel">Im Detailrapport (Extra-Arbeit) – das liest der Kunde:</div>
      {extra.length === 0 ? (
        <p className="rapport-vorschau-leer">Noch keine Zeit erfasst. Beim Erfassen der Zeit schreibst du hin, was du gemacht hast – dieser Text kommt in den Rapport.</p>
      ) : (
        <ul>
          {extra.map((e) => (
            <li key={e.id}>
              {(e.beschreibung ?? '').trim()
                ? textMitDatum(formatiereDatum(e.datum), e.beschreibung)
                : <em>{formatiereDatum(e.datum)} – kein Text erfasst (es erscheint der Titel «{pendenz.titel}») – in der Zeit ergänzen</em>}
 {!e.rapport_id && !e.details && (e.beschreibung ?? '').trim().length > 90 && (
                <>{' '}<button type="button" className="link-knopf" disabled={teilt === e.id} onClick={() => teilen(e)} title="Der lange Text wird als interne Details gespeichert, im Rapport steht ein Kurztext">{teilt === e.id ? '…' : 'Zu lang: Kurztext erstellen, Text in Details'}</button></>
              )}
            </li>
          ))}
        </ul>
      )}
      {fehler && <div className="hinweis-fehler">{fehler}</div>}
    </div>
  );
}

// Abschnitt "Zeit" in der Detailansicht einer Pendenz: erfasste Zeit, Timer Start/Stopp,
// Zeit von Hand erfassen; Klick auf einen Eintrag korrigiert ihn.
export default function PendenzZeit({ pendenz, kompakt = false }) {
  const [eintraege, setEintraege] = useState([]);
  const [notizen, setNotizen] = useState([]);
  const [offen, setOffen] = useState(null); // { eintrag } | { neu: true }
  const [fehler, setFehler] = useState(null);
  const timer = useLaufenderTimer();
  // Pauschale oder Extra: vorgeschlagen aus Pendenz/Pauschalen des Mandanten, hier direkt waehlbar.
  const [art, setArt] = useState(pendenz.verrechnung === 'extra' ? 'extra' : 'pauschal');
  const artGewaehlt = useRef(!!pendenz.verrechnung);
  useEffect(() => {
    if (!pendenz.mandant_id || artGewaehlt.current) return undefined;
    let aktiv = true;
    api.pauschalen.liste(pendenz.mandant_id).then((p) => {
      if (!aktiv || artGewaehlt.current) return;
      const pa = aktivePauschalen(p, heutigesDatumISO());
      const v = artVorschlag(pendenz.mandant_id, leistungVorschlag(pendenz, pa), pa);
      setArt(v === 'extra' ? 'extra' : 'pauschal');
    }).catch(() => {});
    return () => { aktiv = false; };
  }, [pendenz]);
  const mitMandant = !!pendenz.mandant_id;

  const laden = useCallback(() => {
    api.zeit.liste({ pendenzId: pendenz.id }).then(setEintraege).catch(() => setEintraege([]));
    api.pendenzen.notizen(pendenz.id).then(setNotizen).catch(() => setNotizen([]));
  }, [pendenz.id]);
  useEffect(() => {
    laden();
    return aufZeitAenderungHoeren(laden);
  }, [laden]);

  const verlauf = verlaufZeilen(eintraege, notizen);
  const laeuftHier = timer && timer.pendenz_id === pendenz.id;
  const summe = zusammenfassung(eintraege);

  async function starten() {
    setFehler(null);
    try {
      await timerStarten(pendenz, mitMandant ? art : null);
    } catch (e) {
      setFehler(e.message);
    }
  }

  return (
    <div className={`pendenz-vorschau-fortschritt pendenz-zeit ${kompakt ? 'pendenz-zeit-kompakt' : ''}`} onClick={(e) => e.stopPropagation()}>
      <div className="pendenz-vorschau-teilaufgaben-titel">
        Zeit
        {summe.gesamt > 0 && (
          <span className="teilaufgaben-zaehler">
            {formatiereStundenSumme(summe.gesamt)}
            {summe.extra > 0 && ` · davon Extra ${formatiereStundenSumme(summe.extra)}`}
          </span>
        )}
      </div>
      <div className="pendenz-zeit-knoepfe">
        {mitMandant && !laeuftHier && (
          <span className="pendenz-zeit-art-wahl" role="group" aria-label="Art der Zeit">
            {[['pauschal', 'Pauschale', 'Im Preis inbegriffen, nicht separat verrechnet'], ['extra', 'Extra', 'Wird zusätzlich nach Aufwand verrechnet']].map(([w, l, t]) => (
              <button key={w} type="button" title={t} className={`pendenz-zeit-art-knopf ${art === w ? 'aktiv' : ''} art-${w}`} onClick={() => { artGewaehlt.current = true; setArt(w); }}>{l}</button>
            ))}
          </span>
        )}
        {laeuftHier ? (
          <button type="button" className="btn-klein btn-klein-primaer" onClick={() => setOffen({ eintrag: timer })}>
            ■ Stopp · {artLabel(timer.art)} · läuft seit {uhrzeitAus(timer.timer_start)} ({formatiereDauer(laufendeMinuten(timer.timer_start))})
          </button>
        ) : (
          <button type="button" className="btn-klein" onClick={starten} title={timer ? 'Der laufende Timer wird dabei gestoppt und gespeichert.' : undefined}>
            ▶ Timer starten
          </button>
        )}
        <button type="button" className="btn-klein" onClick={() => setOffen({ neu: true })}>+ Zeit erfassen</button>
      </div>
      {fehler && <div className="hinweis-fehler">{fehler}</div>}
      {verlauf.length === 0 ? (
        <p className="pendenz-vorschau-fortschritt-leer">Noch keine Zeit erfasst.</p>
      ) : (
        <div className="pendenz-zeit-liste pendenz-zeit-verlauf">
          {verlauf.map((z) => {
            const kopf = z.art === 'zeit' && z.echt ? `${formatiereDatum(z.eintrag.datum)} ${uhrzeitAus(z.von)} - ${uhrzeitAus(z.bis)}` : formatiereDatum(z.art === 'zeit' ? z.eintrag.datum : z.zeit.toISOString().slice(0, 10));
            if (z.art === 'notiz') {
              return (
                <div key={`n${z.notiz.id}`} className="pendenz-zeit-zeile pendenz-zeit-notiz">
                  <span className="pendenz-zeit-haupt"><strong>{kopf} {uhrzeitAus(z.zeit)}</strong>, {z.texte.join(' · ')}</span>
                  <span className="pendenz-zeit-meta text-gedaempft">Notiz</span>
                </div>
              );
            }
            const e = z.eintrag;
            const eigener = (e.beschreibung ?? '').trim();
            return (
              <button type="button" key={e.id} className="pendenz-zeit-zeile" onClick={() => setOffen({ eintrag: e })} title="Bearbeiten">
                <span className="pendenz-zeit-haupt">
                  <strong>{kopf}</strong>, {z.texte.length ? z.texte.join(' · ') : (eigener || <em className="text-gedaempft">kein Fortschritt vermerkt</em>)}
                </span>
                <span className="pendenz-zeit-meta">
                  <span className="pendenz-zeit-dauer">{formatiereDauer(e.minuten)}</span>
                  <span className={`zeit-art zeit-art-${e.art}`}>{artLabel(e.art)}</span>
                  {e.mitarbeitende?.name && <span className="pendenz-zeit-person">{e.mitarbeitende.name}</span>}
                </span>
                {e.art === 'extra' && <RapportText e={e} />}
                {e.details && <span className="pendenz-zeit-details" title="Interne Details (nicht im Rapport)">Details: {e.details.replace(/\n+/g, ' · ')}</span>}
              </button>
            );
          })}
        </div>
      )}
      {offen && createPortal(
        <ZeitModal
          eintrag={offen.eintrag ?? null}
          pendenz={offen.neu ? (mitMandant ? { ...pendenz, verrechnung: art } : pendenz) : null}
          onSchliessen={() => setOffen(null)}
          onGespeichert={() => setOffen(null)}
        />,
        document.body,
      )}
    </div>
  );
}
