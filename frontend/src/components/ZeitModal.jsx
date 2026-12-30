import { useEffect, useRef, useState } from 'react';
import api from '../api.js';
import FormularModal from './FormularModal.jsx';
import MandantSuche from './MandantSuche.jsx';
import MandantModal from './MandantModal.jsx';
import { meldeZeitAenderung, meldeAenderung, meldeMandantenAenderung } from '../events.js';
import { heutigesDatumISO } from '../format.js';
import { aktivePauschalen } from '../lib/preise.js';
import {
  ZEIT_ARTEN, laufendeMinuten, formatiereDauer, parseDauer, leistungVorschlag, artVorschlag, ansatzFuer,
  pauschalLeistungIds, uhrzeitAus, minutenZwischen, uhrzeitPlus,
} from '../lib/zeit.js';
import { chf } from '../lib/offerte.js';
import { hintergrundSchliessen } from '../lib/modal.js';
import useTimerSitzung from './useTimerSitzung.js';
import { uhrzeitKurz } from '../lib/timerSitzung.js';
import { kurztextLokal } from '../lib/rapportKurztext.js';

const wert = (w) => (w == null ? '' : String(w));

// Zeit erfassen, korrigieren oder einen laufenden Timer stoppen.
//   eintrag: bestehender Zeiteintrag (laufend = minuten null) oder null fuer neu
//   pendenz: optional -- neue Zeit zu dieser Pendenz (Mandant/Leistung/Text vorgeschlagen)
// Der Mandant muss bewusst gewaehlt werden; interne Zeit nur per Haekchen.
export default function ZeitModal({ eintrag = null, pendenz = null, onSchliessen, onGespeichert }) {
  const [daten, setDaten] = useState(null);
  const [fehler, setFehler] = useState(null);
  const [neuerMandant, setNeuerMandant] = useState(null); // { name }
  const mandantSetzen = useRef(null);
  const rapportTextSetzen = useRef(null);
  const rapportTextManuell = useRef(!!eintrag?.beschreibung && eintrag.minuten != null);
  const detailsAktuell = useRef(null);
  const [kiLaeuft, setKiLaeuft] = useState(false);
  const [kiHinweis, setKiHinweis] = useState('');
  // Laufender Timer: was hat der Erfassungsdienst waehrenddessen gesehen (andere Mandanten, E-Mail, Telefon)?
  const { bereit, sitzung } = useTimerSitzung(eintrag);

  function laden() {
    const mandantFuerListe = eintrag?.mandant_id ?? pendenz?.mandant_id ?? null;
    return Promise.all([
      api.mandanten.liste(), api.preise.leistungen.liste(), api.preise.ansaetze.liste(), api.pauschalen.liste(),
      api.pendenzen.fuerZeit(mandantFuerListe, eintrag?.pendenz_id ?? pendenz?.id ?? null).catch(() => []),
    ])
      .then(([mandanten, leistungen, ansaetze, pauschalen, pendenzenListe]) => setDaten({ mandanten, leistungen, ansaetze, pauschalen, pendenzenListe }))
      .catch((e) => setFehler(e.message));
  }
  useEffect(() => { laden(); }, []);

  if (fehler) {
    return (
      <div className="modal-hintergrund" {...hintergrundSchliessen(onSchliessen)}>
        <div className="modal modal-klein" onClick={(e) => e.stopPropagation()}><div className="modal-koerper"><div className="hinweis-fehler">{fehler}</div></div></div>
      </div>
    );
  }
  if (!daten || !bereit) return null;

  const { mandanten, leistungen, ansaetze, pauschalen, pendenzenListe } = daten;
  const heute = heutigesDatumISO();
  const laeuft = eintrag && eintrag.minuten == null;
  const pauschalenVon = (mandantId) => (mandantId ? aktivePauschalen(pauschalen.filter((p) => String(p.mandant_id) === String(mandantId)), heute) : []);
  const leistungVon = (id) => leistungen.find((l) => String(l.id) === String(id));

  async function rapportTextErstellen() {
    const details = detailsAktuell.current ?? start.details ?? '';
    const titel = pendenz?.titel ?? eintrag?.pendenzen?.titel ?? '';
    if (!details.trim()) { setKiHinweis('Bitte zuerst Details eintragen.'); return; }
    setKiLaeuft(true);
    setKiHinweis('');
    try {
      rapportTextSetzen.current?.(await api.zeit.rapportText({ details, titel }));
      rapportTextManuell.current = true;
    } catch (e) {
      rapportTextSetzen.current?.(kurztextLokal(details, titel));
      setKiHinweis(`KI nicht verfügbar (${e.message}) – einfacher Vorschlag eingesetzt.`);
    } finally {
      setKiLaeuft(false);
    }
  }

  const langerAlterText = !!eintrag && !laeuft && !eintrag.details && String(eintrag.beschreibung ?? '').trim().length > 90;
  let start;
  if (eintrag) {
    const minuten = laeuft ? laufendeMinuten(eintrag.timer_start) : eintrag.minuten;
    const von = eintrag.timer_start ? uhrzeitAus(eintrag.timer_start) : '';
    start = {
      datum: eintrag.datum, von, bis: laeuft ? uhrzeitAus(new Date()) : uhrzeitPlus(von, minuten), dauer: formatiereDauer(minuten),
      intern: eintrag.art === 'intern', mandantId: wert(eintrag.mandant_id), leistungId: wert(eintrag.leistung_id),
      art: eintrag.art === 'intern' ? 'pauschal' : eintrag.art,
      stundenansatzChf: wert(eintrag.stundenansatz_chf ?? (eintrag.art === 'extra' ? ansatzFuer(leistungVon(eintrag.leistung_id), ansaetze) : '')),
      // Laufender Timer: erkannte Tätigkeiten kommen in die internen Details, der Rapporttext bleibt kurz.
      // Alter langer Rapporttext ohne Details: das Original wird zu den Details, im Rapport steht ein Kurztext.
      beschreibung: langerAlterText ? kurztextLokal(eintrag.beschreibung, eintrag.pendenzen?.titel ?? '') : (eintrag.beschreibung ?? eintrag.pendenzen?.titel ?? ''),
      details: laeuft ? [eintrag.details, ...(sitzung?.fragmente ?? [])].filter(Boolean).join('\n') : (langerAlterText ? eintrag.beschreibung : (eintrag.details ?? '')),
      ansatzManuell: eintrag.stundenansatz_chf != null, teilen: false, pendenzId: wert(eintrag.pendenz_id),
    };
  } else {
    const mandantId = pendenz?.mandant_id ?? '';
    const leistungId = leistungVorschlag(pendenz, pauschalenVon(mandantId));
    // Verrechnung des Teilschritts (Pauschal/Extra) geht vor; sonst Vorschlag aus den Pauschalen.
    const art = pendenz?.verrechnung && mandantId ? pendenz.verrechnung : artVorschlag(mandantId, leistungId, pauschalenVon(mandantId));
    start = {
      datum: heute, von: '', bis: '', dauer: '', intern: !!pendenz && !pendenz.mandant_id,
      mandantId: wert(mandantId), leistungId: wert(leistungId), art: art === 'intern' ? 'pauschal' : art,
      stundenansatzChf: wert(ansatzFuer(leistungVon(leistungId), ansaetze)), beschreibung: pendenz?.titel ?? '', details: '', ansatzManuell: false, pendenzId: wert(pendenz?.id),
    };
  }

  // Art und Ansatz neu vorschlagen, wenn Mandant oder Leistung wechselt.
  function vorschlag(f, patch = {}) {
    const g = { ...f, ...patch };
    const p = pauschalenVon(g.mandantId);
    let leistungId = g.leistungId;
    if (patch.mandantId !== undefined && !leistungId) leistungId = wert(leistungVorschlag({ leistung_id: pendenz?.leistung_id }, p));
    const art = artVorschlag(g.mandantId, leistungId, p);
    const neu = { ...patch, leistungId, art: art === 'intern' ? 'pauschal' : art };
    if (!g.ansatzManuell) neu.stundenansatzChf = wert(ansatzFuer(leistungVon(leistungId), ansaetze));
    return neu;
  }

  return (
    <>
      <FormularModal
        titel={laeuft ? 'Timer stoppen' : eintrag ? 'Zeit bearbeiten' : `Zeit erfassen${pendenz ? ` · ${pendenz.titel}` : ''}`}
        speichernText={laeuft ? 'Stoppen & speichern' : 'Speichern'}
        breit
        startwerte={start}
        felder={[
          { name: 'mandantId', label: 'Mandant', typ: 'eigen', sichtbar: (f) => !f.intern,
            render: ({ id, wert: w, setzen }) => {
              mandantSetzen.current = setzen;
              return (
                <MandantSuche
                  id={id}
                  mandanten={mandanten}
                  wert={w}
                  onWahl={setzen}
                  onNeu={(text) => setNeuerMandant({ name: text.trim() })}
                />
              );
            } },
          { name: 'intern', label: 'Interne Zeit (eigenes Büro, ohne Mandant)', typ: 'checkbox' },
          { name: 'datum', label: 'Datum', typ: 'datum', pflicht: true, halb: true },
          { name: 'dauer', label: 'Dauer', typ: 'text', pflicht: true, halb: true, platzhalter: 'z.B. 1:00, 1.5 oder 45',
            hinweis: 'Wird aus Von/Bis berechnet – oder direkt eingeben.' },
          { name: 'von', label: 'Von', typ: 'uhrzeit', halb: true },
          { name: 'bis', label: 'Bis', typ: 'uhrzeit', halb: true },
          { name: 'leistungId', label: 'Leistung', typ: 'select', leer: '– keine –', halb: true, sichtbar: (f) => !f.intern,
            optionen: leistungen.filter((l) => l.aktiv || String(l.id) === start.leistungId).map((l) => ({ wert: String(l.id), label: l.name })) },
          { name: 'art', label: 'Art', typ: 'select', leer: false, halb: true, sichtbar: (f) => !f.intern,
            optionen: ZEIT_ARTEN.filter((a) => a.wert !== 'intern').map((a) => ({ wert: a.wert, label: a.lang })) },
          { name: 'stundenansatzChf', label: 'Ansatz CHF/Std.', typ: 'zahl', schritt: '0.05', sichtbar: (f) => !f.intern && f.art === 'extra' },
          { name: 'teilen', typ: 'checkbox', sichtbar: () => !!sitzung?.teile.length,
            label: `Optional abspalten (andere Mandanten während des Timers gesehen): ${(sitzung?.teile ?? []).map((t) => `${t.mandantName} ${t.minuten} Min. (${uhrzeitKurz(t.start)}–${uhrzeitKurz(t.ende)})`).join(', ')}`,
            hinweis: 'Standard: die gesamte Zeit gehört zu diesem Mandanten und dieser Aufgabe. Nur anhaken, wenn ein Teil wirklich für einen anderen Mandanten war – er wird dann von der Dauer abgezogen.' },
          { name: 'pendenzId', label: 'Pendenz / Teilaufgabe', typ: 'select', leer: '– keine Pendenz –', sichtbar: (f) => !f.intern && pendenzenListe.length > 0 && String(f.mandantId) === String(start.mandantId),
            optionen: pendenzenListe.map((p) => ({ wert: String(p.id), label: `${p.eltern_titel && p.uebergeordnete_pendenz_id ? `${p.eltern_titel} › ` : ''}${p.titel}` })),
            hinweis: 'Ordnet die Zeit einer Pendenz zu – im Rapport erscheint sie dann unter dem zugehörigen Projekt.' },
          { name: 'details', label: 'Details (intern – kommt nicht in den Rapport)', typ: 'textarea',
            hinweis: 'Hier hältst du ausführlich fest, was du gemacht hast. Daraus entsteht der kurze Rapporttext – und bei einer Rückfrage des Kunden findest du hier die Einzelheiten.' },
          { name: 'beschreibung', label: 'Text im Rapport (kurz, für den Kunden)', typ: 'eigen',
            render: ({ id, wert: w, setzen }) => {
              rapportTextSetzen.current = setzen;
              return (
                <>
                  <textarea id={id} rows={2} value={w} onChange={(e) => { rapportTextManuell.current = true; setzen(e.target.value); }} />
                  <div className="rapport-text-aktion">
                    <button type="button" className="btn-klein" disabled={kiLaeuft} onClick={() => rapportTextErstellen()}>{kiLaeuft ? 'Erstelle …' : '✨ Aus Details vorschlagen'}</button>
                    {kiHinweis && <span className="feld-hinweis">{kiHinweis}</span>}
                  </div>
                  <p className="feld-hinweis">So erscheint die Arbeit im Detailrapport an den Kunden – kurz, ein Titel genügt.</p>
                </>
              );
            } },
        ]}
        onAendern={(name, neuerWert, f) => {
          if (name === 'stundenansatzChf') return { ansatzManuell: neuerWert !== '' };
          if (name === 'von' || name === 'bis') {
            const m = minutenZwischen(f.von, f.bis);
            return m == null ? null : { dauer: formatiereDauer(m) };
          }
          if (name === 'dauer') {
            const m = parseDauer(neuerWert);
            return f.von && m != null ? { bis: uhrzeitPlus(f.von, m) } : null;
          }
          if (name === 'details') {
            detailsAktuell.current = neuerWert;
            // Solange der Rapporttext nicht von Hand angepasst wurde, folgt er den Details (lokaler Kurzvorschlag).
            return rapportTextManuell.current ? null : { beschreibung: kurztextLokal(neuerWert, pendenz?.titel ?? eintrag?.pendenzen?.titel ?? '') };
          }
          if (name === 'intern') return neuerWert ? { mandantId: '' } : null;
          if (name === 'mandantId') return vorschlag(f, { mandantId: neuerWert });
          if (name === 'leistungId') return vorschlag(f, { leistungId: neuerWert });
          return null;
        }}
        vorschau={(f) => {
          if (eintrag?.rapport_id) return 'Diese Zeit ist bereits in einem Detailrapport verrechnet – Änderungen erst nach einem Storno des Rapports.';
          const minuten = parseDauer(f.dauer);
          if (f.intern) return 'Interne Zeit – zählt nicht in die Rentabilität eines Mandanten.';
          if (!f.mandantId) return 'Bitte den Mandanten wählen (oder «Interne Zeit» ankreuzen).';
          const inPauschale = pauschalLeistungIds(pauschalenVon(f.mandantId)).has(Number(f.leistungId));
          if (f.art === 'extra') {
            const betrag = minuten != null && f.stundenansatzChf !== '' ? (minuten / 60) * Number(f.stundenansatzChf) : null;
            return `Extra: ${minuten != null ? formatiereDauer(minuten) : '–'} h × ${chf(f.stundenansatzChf || 0)} = ${betrag == null ? '–' : chf(betrag)} (exkl. MWST) – erscheint im Rapport zum Verrechnen.`
              + (inPauschale ? ' Achtung: Diese Leistung ist in der Pauschale des Mandanten enthalten.' : '');
          }
          return 'In der Pauschale – erscheint im Rapport mit Zeit, ohne Betrag.'
            + (f.leistungId && !inPauschale ? ' Hinweis: Für diese Leistung hat der Mandant keine Pauschale.' : '');
        }}
        onSpeichern={async (f) => {
          if (!f.intern && !f.mandantId) throw new Error('Bitte den Mandanten wählen – oder «Interne Zeit» ankreuzen.');
          const minuten = parseDauer(f.dauer);
          if (minuten == null) throw new Error('Dauer nicht erkannt – z.B. 1:00, 1.5 oder 60 eingeben, oder Von/Bis ausfüllen.');
          const beginn = f.von ? new Date(`${f.datum}T${f.von}`).toISOString() : (eintrag?.timer_start ?? null);
          const teilen = !!(laeuft && f.teilen && sitzung?.teile.length);
          const fremdMinuten = teilen ? sitzung.teile.reduce((summe, t) => summe + t.minuten, 0) : 0;
          await api.zeit.speichern(eintrag?.id ?? null, {
            ...((f.details || eintrag?.details) ? { details: f.details } : {}),
            datum: f.datum, minuten: teilen ? Math.max(1, minuten - fremdMinuten) : minuten, beginn, mandantId: f.intern ? null : f.mandantId, leistungId: f.intern ? null : (f.leistungId || null),
            art: f.art, stundenansatzChf: f.art === 'extra' ? f.stundenansatzChf : null, beschreibung: f.beschreibung, pendenzId: f.intern ? null : (f.pendenzId || null),
            mitarbeiterId: eintrag?.mitarbeiter_id,
            // Der ganze Zeitraum bleibt belegt (auch die abgespaltenen Stuecke): keine Doppelerfassung.
            ...(teilen ? { startZeit: eintrag.timer_start, endeZeit: new Date().toISOString() } : {}),
          });
          if (teilen) {
            const fehlgeschlagen = [];
            for (const t of sitzung.teile) {
              try {
                await api.zeit.speichern(null, {
                  datum: f.datum, minuten: t.minuten, mandantId: t.mandantId, art: t.art, taetigkeitId: t.taetigkeitId,
                  beginn: new Date(t.start).toISOString(), startZeit: new Date(t.start).toISOString(), endeZeit: new Date(t.ende).toISOString(),
                  beschreibung: t.taetigkeitName, ...(t.fragmente?.length ? { details: t.fragmente.join('\n') } : {}), quelle: 'timer', mitarbeiterId: eintrag?.mitarbeiter_id,
                });
              } catch (err) {
                fehlgeschlagen.push(`${t.mandantName}: ${err.message}`);
              }
            }
            if (fehlgeschlagen.length) window.alert(`Der Timer ist gespeichert, aber nicht alles konnte abgespalten werden – bitte im Zeitjournal nachtragen:\n${fehlgeschlagen.join('\n')}`);
          }
          meldeZeitAenderung();
          if (f.pendenzId || eintrag?.pendenz_id) meldeAenderung();
          onGespeichert?.();
        }}
        onLoeschen={eintrag ? async () => {
          await api.zeit.loeschen(eintrag.id);
          meldeZeitAenderung();
          onGespeichert?.();
        } : undefined}
        loeschenText={laeuft ? 'Timer verwerfen (keine Zeit speichern)?' : 'Diesen Zeiteintrag löschen?'}
        onSchliessen={onSchliessen}
      />
      {neuerMandant && (
        <MandantModal
          mandant={null}
          alleMandanten={mandanten}
          vorgabeName={neuerMandant.name}
          onSchliessen={() => setNeuerMandant(null)}
          onGespeichert={async (m) => {
            setNeuerMandant(null);
            meldeMandantenAenderung();
            await laden();
            mandantSetzen.current?.(String(m.id));
          }}
        />
      )}
    </>
  );
}
