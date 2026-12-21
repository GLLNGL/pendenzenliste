import { useEffect, useRef, useState } from 'react';
import api from '../api.js';
import { meldeAenderung } from '../events.js';
import { useAuth } from '../AuthContext.jsx';
import { useModalBreite } from './ModalRand.jsx';
import { useAblageGrund, useLeistungen } from '../hooks.js';
import { STATUS_WERTE, PRIORITAETEN, PRIORITAET_BESCHREIBUNG, AUFWAND_MINUTEN, formatiereAufwand, formatiereStunden } from '../constants.js';
import AblageKnoepfe from './AblageKnoepfe.jsx';
import DateienListe from './DateienListe.jsx';
import BelegKnoepfe from './BelegKnoepfe.jsx';
import { relativerOrdner, segmente } from '../lib/ablage.js';
import { unterstuetzt, grundOrdnerHolen, zielOrdnerWaehlen, dateiInOrdnerSchreiben } from '../lib/ablageOrdner.js';
import DiktatKnopf from './DiktatKnopf.jsx';
import { textAnhaengen } from '../lib/diktat.js';
import { Link } from 'react-router-dom';
import { PendenzDetailModal } from './PendenzModal.jsx';
import { hintergrundSchliessen } from '../lib/modal.js';

const INTERN = 'intern';
const VERRECHNUNG = [
  { wert: 'pauschal', label: 'Pauschal' },
  { wert: 'extra', label: 'Extra (Spezialtarif)' },
];
let zaehler = 0;
const neueZeile = (verrechnung = 'pauschal', bearbeitungstag = '') => ({
  _k: `neu-${++zaehler}`, id: null, titel: '', bearbeitungstag, aufwandMinuten: '', verrechnung, status: 'Offen',
});

// Projekt-Fenster (v7): eine neue Pendenz ist ein Projekt. Im Projekt nur Mandant, Bearbeiter,
// Prioritaet, Frist (abschliessen bis) und Verrechnung; die Arbeit steckt in den Teilschritten --
// je eine Zeile mit eigenem Bearbeitungsdatum, Aufwand und Verrechnung. Der Aufwand des Projekts
// ist die Summe der Teilschritte.
export default function ProjektModal({ pendenz, mandanten, mitarbeitende = [], vorgabe, onSchliessen, onGespeichert, onGeloescht, onArbeitsfenster, onTeilOeffnen, onZurueck, zurueckText }) {
  const { benutzer } = useAuth();
  const modalBreite = useModalBreite('modal-projekt', 1040);
  const leistungen = useLeistungen();
  const [kopf, setKopf] = useState(() => ({
    titel: pendenz?.titel ?? '',
    mandantId: pendenz ? (pendenz.mandant_id == null ? INTERN : String(pendenz.mandant_id)) : (vorgabe?.mandantId ? String(vorgabe.mandantId) : ''),
    bearbeiterId: pendenz ? String(pendenz.bearbeiter_id ?? '') : String(benutzer?.id ?? ''),
    prioritaet: pendenz?.prioritaet ?? 'B',
    faelligkeit: pendenz?.faelligkeit ?? vorgabe?.faelligkeit ?? '',
    harteFrist: !!pendenz?.harte_frist,
    verrechnung: pendenz?.verrechnung ?? 'pauschal',
    leistungId: pendenz?.leistung_id == null ? '' : String(pendenz.leistung_id),
    beschreibung: pendenz?.beschreibung ?? '',
    // Status auf Projektebene (bleibt so, bis du ihn aenderst oder alle Teilschritte erledigt sind).
    status: pendenz?.status ?? 'Offen',
    wartenAufPerson: pendenz?.warten_auf_person ?? '',
    wiedervorlage: pendenz?.wiedervorlage ?? '',
  }));
  const [schritte, setSchritte] = useState(() => (pendenz ? [] : [neueZeile('pauschal', vorgabe?.bearbeitungstag ?? '')]));
  const [geloescht, setGeloescht] = useState([]);
  const [geladen, setGeladen] = useState(!pendenz);
  const [fehler, setFehler] = useState(null);
  const [speichert, setSpeichert] = useState(false);
  const [details, setDetails] = useState(false);
  // Teilschritte in ein anderes (neues oder bestehendes) Projekt verschieben -- z.B. wenn aus
  // einer Mail zwei Auftraege in einem Projekt gelandet sind. Wird beim Speichern ausgefuehrt.
  const [auswahl, setAuswahl] = useState(() => new Set());
  const [zielWahl, setZielWahl] = useState('neu');
  const [neuTitel, setNeuTitel] = useState('');
  const [projekte, setProjekte] = useState([]);
  const titelRef = useRef(null);

  useEffect(() => { titelRef.current?.focus(); }, []);

  // Noch nicht abgelegte Anhaenge -- werden beim Speichern in den Ordner des Mandanten gelegt.
  const grund = useAblageGrund();
  const [grundHandle, setGrundHandle] = useState(null);
  const [abzulegen, setAbzulegen] = useState([]);
  useEffect(() => {
    if (!pendenz || !unterstuetzt()) return;
    grundOrdnerHolen().then(setGrundHandle);
    api.dateien.liste({ pendenzIds: [pendenz.id] }).then((l) => setAbzulegen(l.filter((d) => !d.abgelegt_am))).catch(() => {});
  }, [pendenz]);

  useEffect(() => {
    if (!pendenz) return;
    api.pendenzen.teilaufgaben(pendenz.id).then((liste) => {
      setSchritte(liste.map((t) => ({
        _k: `id-${t.id}`, id: t.id, titel: t.titel, bearbeitungstag: t.bearbeitungstag ?? '',
        aufwandMinuten: t.aufwand_minuten == null ? '' : String(t.aufwand_minuten), verrechnung: t.verrechnung ?? 'pauschal',
        status: t.status, original: t,
      })));
      setGeladen(true);
    }).catch((e) => { setFehler(e.message); setGeladen(true); });
  }, [pendenz]);

  useEffect(() => {
    function onKeyDown(e) { if (e.key === 'Escape' && !details) onSchliessen(); }
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onSchliessen, details]);

  const veraendert = useRef(false);
  const teilOeffnen = async (s) => {
    if (veraendert.current && !window.confirm('Änderungen am Projekt sind noch nicht gespeichert und gehen verloren. Teilaufgabe trotzdem öffnen?')) return;
    try { onTeilOeffnen(await api.pendenzen.holen(s.id)); } catch (err) { setFehler(err.message); }
  };
  const feld = (name, wert) => { veraendert.current = true; setKopf((k) => ({ ...k, [name]: wert })); };
  const schrittAendern = (k, patch) => { veraendert.current = true; setSchritte((liste) => liste.map((s) => (s._k === k ? { ...s, ...patch } : s))); };
  function schrittEntfernen(s) {
    veraendert.current = true;
    if (s.id) setGeloescht((g) => [...g, s.id]);
    setSchritte((liste) => liste.filter((x) => x._k !== s._k));
  }
  const schrittHinzufuegen = () => { veraendert.current = true; setSchritte((liste) => [...liste, neueZeile(kopf.verrechnung)]); };

  const auswahlAktiv = auswahl.size > 0;
  useEffect(() => {
    if (!auswahlAktiv || !kopf.mandantId) return;
    api.pendenzen.offeneProjekte(kopf.mandantId === INTERN ? null : Number(kopf.mandantId))
      .then((l) => setProjekte(l.filter((p) => p.id !== pendenz?.id))).catch(() => setProjekte([]));
  }, [auswahlAktiv, kopf.mandantId, pendenz]);
  function auswahlUmschalten(k) {
    const n = new Set(auswahl);
    if (n.has(k)) n.delete(k); else n.add(k);
    // Vorschlag fuer den Titel des neuen Projekts: der erste angewaehlte Schritt.
    if (auswahl.size === 0 && n.size === 1) setNeuTitel(schritte.find((s) => s._k === k)?.titel ?? '');
    setAuswahl(n);
  }
  function verschiebenVormerken() {
    let ziel;
    if (zielWahl === 'neu') {
      if (!neuTitel.trim()) { setFehler('Bitte einen Titel für das neue Projekt eingeben.'); return; }
      ziel = { schluessel: `neu:${neuTitel.trim()}`, neu: true, titel: neuTitel.trim() };
    } else {
      const p = projekte.find((x) => String(x.id) === zielWahl);
      if (!p) return;
      ziel = { schluessel: `id:${p.id}`, id: p.id, titel: p.titel };
    }
    setFehler(null);
    setSchritte((liste) => liste.map((s) => (auswahl.has(s._k) ? { ...s, ziel } : s)));
    setAuswahl(new Set());
    setZielWahl('neu');
  }
  const verschoben = schritte.filter((s) => s.ziel);

  const summe = schritte.filter((s) => s.status !== 'Erledigt' && !s.ziel).reduce((t, s) => t + (Number(s.aufwandMinuten) || 0), 0);
  const ohneAufwand = schritte.filter((s) => s.titel.trim() && s.status !== 'Erledigt' && !s.aufwandMinuten).length;

  async function speichern(e) {
    e.preventDefault();
    e.stopPropagation();
    if (!kopf.titel.trim()) { setFehler('Bitte einen Titel für das Projekt eingeben.'); return; }
    if (!kopf.mandantId) { setFehler('Bitte den Mandanten wählen (oder «Intern»).'); return; }
    if (kopf.status === 'Warten auf' && (!kopf.wartenAufPerson.trim() || !kopf.wiedervorlage)) {
      setFehler('Status «Warten auf»: bitte Person und Nachfassdatum angeben.'); return;
    }
    const leereBestehende = schritte.filter((s) => s.id && !s.titel.trim());
    if (leereBestehende.length) { setFehler('Ein bestehender Teilschritt hat keinen Text mehr – Text ergänzen oder mit × entfernen.'); return; }
    if (geloescht.length && !window.confirm(`${geloescht.length} Teilschritt(e) werden gelöscht. Fortfahren?`)) return;

    // Ablage: Du waehlst den Ablageordner selbst (Start im Mail-Ordner des Mandanten). Die
    // Ordnerauswahl muss im Klick selbst kommen (vor allen anderen Wartezeiten), sonst blockiert
    // der Browser sie. Abbrechen = speichern, Anhaenge bleiben in der App.
    let ablage = null;
    if (abzulegen.length && unterstuetzt()) {
      try {
        const mitMail = abzulegen.some((d) => d.quelle === 'mail');
        const ziel = await zielOrdnerWaehlen([...(relativerOrdner(mandant, grund) ?? []), ...(mitMail ? segmente(grund.unterordnerMail) : [])]);
        if (ziel) ablage = { dateien: abzulegen, ziel };
      } catch (err) {
        setFehler(err.message);
        return;
      }
    }

    setSpeichert(true);
    setFehler(null);
    try {
      const mandantId = kopf.mandantId === INTERN ? null : Number(kopf.mandantId);
      const bearbeiterId = kopf.bearbeiterId ? Number(kopf.bearbeiterId) : null;
      const gemeinsam = {
        titel: kopf.titel.trim(), mandantId, bearbeiterId, prioritaet: kopf.prioritaet, faelligkeit: kopf.faelligkeit || null,
        harteFrist: kopf.harteFrist, verrechnung: kopf.verrechnung, leistungId: kopf.leistungId || null, beschreibung: kopf.beschreibung.trim() || null,
      };
      // Status nur mitschicken, wenn er geaendert wurde (sonst bleiben Erledigt-Datum und
      // Warten-Angaben unberuehrt).
      const wartenGeaendert = kopf.status === 'Warten auf'
        && (kopf.wartenAufPerson !== (pendenz?.warten_auf_person ?? '') || kopf.wiedervorlage !== (pendenz?.wiedervorlage ?? ''));
      const statusDaten = !pendenz || kopf.status !== pendenz.status || wartenGeaendert
        ? { status: kopf.status, wartenAufPerson: kopf.wartenAufPerson, wiedervorlage: kopf.wiedervorlage || null, warteSeit: pendenz?.warte_seit ?? null }
        : {};
      const projekt = pendenz
        ? await api.pendenzen.aktualisieren(pendenz.id, { ...gemeinsam, ...statusDaten })
        : await api.pendenzen.erstellen({ ...gemeinsam, ...statusDaten });

      for (const id of geloescht) await api.pendenzen.loeschen(id);

      // Zielprojekte fuer verschobene Teilschritte: neue Projekte uebernehmen Mandant,
      // Bearbeiter, Prioritaet, Frist, Verrechnung und Leistung dieses Projekts.
      const zielIds = new Map();
      for (const s of schritte) {
        if (!s.ziel || zielIds.has(s.ziel.schluessel)) continue;
        if (s.ziel.neu) {
          const neu = await api.pendenzen.erstellen({
            ...gemeinsam, titel: s.ziel.titel, status: 'Offen',
            beschreibung: `Abgespalten aus Projekt #${projekt.id} «${gemeinsam.titel}».`,
          });
          zielIds.set(s.ziel.schluessel, neu.id);
        } else {
          zielIds.set(s.ziel.schluessel, s.ziel.id);
        }
      }
      const zuVerschieben = new Map();

      // Nacheinander, damit die Reihenfolge der Teilschritte erhalten bleibt.
      for (const s of schritte) {
        const zielId = s.ziel ? zielIds.get(s.ziel.schluessel) : null;
        const daten = {
          titel: s.titel.trim(), bearbeitungstag: s.bearbeitungstag || null, aufwandMinuten: s.aufwandMinuten === '' ? null : Number(s.aufwandMinuten),
          verrechnung: s.verrechnung, mandantId, bearbeiterId, prioritaet: kopf.prioritaet,
        };
        if (s.id) {
          const o = s.original;
          const geaendert = o.titel !== daten.titel || (o.bearbeitungstag ?? null) !== daten.bearbeitungstag
            || (o.aufwand_minuten ?? null) !== daten.aufwandMinuten || (o.verrechnung ?? 'pauschal') !== daten.verrechnung
            || (o.mandant_id ?? null) !== mandantId || (o.bearbeiter_id ?? null) !== bearbeiterId || o.prioritaet !== kopf.prioritaet;
          if (geaendert) await api.pendenzen.aktualisieren(s.id, daten);
          if (zielId) zuVerschieben.set(zielId, [...(zuVerschieben.get(zielId) ?? []), s.id]);
        } else if (daten.titel) {
          await api.pendenzen.erstellen({ ...daten, uebergeordnetePendenzId: zielId ?? projekt.id, leistungId: kopf.leistungId || null, status: 'Offen' });
        }
      }
      for (const [zielId, ids] of zuVerschieben) await api.pendenzen.schritteVerschieben(ids, zielId);
      meldeAenderung();

      // Anhaenge (z.B. aus der Auftrags-Mail) in den OneDrive-Ordner des Mandanten legen.
      if (ablage) {
        const fehlgeschlagen = [];
        for (const d of ablage.dateien) {
          try {
            if (d.mandant_id !== mandantId) await api.dateien.mandantSetzen(d.id, mandantId);
            const ziel = await dateiInOrdnerSchreiben(await api.dateien.blob(d), d.dateiname, ablage.ziel);
            await api.dateien.abgelegt(d, { ziel, entfernen: true });
          } catch (err) {
            fehlgeschlagen.push(`${d.dateiname}: ${err.message}`);
          }
        }
        if (fehlgeschlagen.length) {
          setFehler(`Gespeichert, aber nicht alle Anhänge abgelegt: ${fehlgeschlagen.join(' · ')}`);
          setSpeichert(false);
          return;
        }
      }
      onGespeichert?.(projekt);
      setSpeichert(false); // bleibt das Fenster offen, ist der Knopf wieder frei
    } catch (err) {
      setFehler(err.message);
      setSpeichert(false);
    }
  }

  async function loeschen() {
    if (!window.confirm(`Projekt «${pendenz.titel}» mit allen Teilschritten löschen?`)) return;
    try {
      await api.pendenzen.loeschen(pendenz.id);
      meldeAenderung();
      onGeloescht?.();
    } catch (err) {
      setFehler(err.message);
    }
  }

  const mandant = mandanten.find((m) => String(m.id) === kopf.mandantId);

  return (
    <div className="modal-hintergrund" {...hintergrundSchliessen(onSchliessen)}>
      <div className="modal modal-breit projekt-modal mit-rand" style={modalBreite.style} onClick={(e) => e.stopPropagation()}>
        {modalBreite.griff}
        {onZurueck && (
          <button type="button" className="projekt-zurueck" onClick={onZurueck} title="Ohne zu speichern zurück in die Teilaufgabe">{zurueckText || '← Zurück'}</button>
        )}
        <div className="modal-kopf">
          <span>{!pendenz ? 'Neues Projekt' : pendenz.geplant === false ? 'Aus dem Eingang einplanen' : `Projekt ${pendenz.id} bearbeiten`}</span>
          <button type="button" className="modal-schliessen" onClick={onSchliessen} aria-label="Schliessen">×</button>
        </div>
        <form onSubmit={speichern} noValidate>
          <div className="modal-koerper">
            <div className="feld">
              <label htmlFor="pr-titel" className="label-mit-diktat">
                Projekt *
                <DiktatKnopf titel="Titel diktieren" onText={(t) => setKopf((k) => ({ ...k, titel: textAnhaengen(k.titel, t) }))} />
              </label>
              <input id="pr-titel" ref={titelRef} value={kopf.titel} onChange={(e) => feld('titel', e.target.value)} placeholder="z.B. Jahresabschluss 2026" />
              {/* Belege des Projekts und seiner Teilschritte -- Klick oeffnet sie direkt. */}
              {pendenz && <BelegKnoepfe pendenzIds={[pendenz.id, ...schritte.filter((s) => s.id).map((s) => s.id)]} />}
            </div>

            <div className="feld-reihe projekt-reihe-3">
              <div className="feld">
                <label htmlFor="pr-mandant">Mandant *</label>
                <select id="pr-mandant" value={kopf.mandantId} onChange={(e) => feld('mandantId', e.target.value)}>
                  <option value="">– bitte wählen –</option>
                  <option value={INTERN}>Intern (eigenes Büro)</option>
                  {mandanten.filter((m) => m.aktiv || String(m.id) === kopf.mandantId).map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}
                </select>
                <AblageKnoepfe mandant={mandant} />
              </div>
              <div className="feld">
                <label htmlFor="pr-bearbeiter">Bearbeiter/in</label>
                <select id="pr-bearbeiter" value={kopf.bearbeiterId} onChange={(e) => feld('bearbeiterId', e.target.value)}>
                  <option value="">– niemand –</option>
                  {mitarbeitende.filter((m) => m.aktiv || String(m.id) === kopf.bearbeiterId).map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}
                </select>
              </div>
              <div className="feld">
                <label htmlFor="pr-prio">Priorität</label>
                <select id="pr-prio" value={kopf.prioritaet} onChange={(e) => feld('prioritaet', e.target.value)}>
                  {PRIORITAETEN.map((p) => <option key={p} value={p}>{PRIORITAET_BESCHREIBUNG[p]}</option>)}
                </select>
              </div>
            </div>

            <div className="feld-reihe projekt-reihe-3">
              <div className="feld">
                <label htmlFor="pr-status">Status des Projekts</label>
                <select id="pr-status" value={kopf.status} onChange={(e) => feld('status', e.target.value)}>
                  {STATUS_WERTE.map((s) => <option key={s} value={s}>{s}</option>)}
                </select>
                {kopf.status === 'Erledigt' && pendenz?.status !== 'Erledigt' && <p className="feld-hinweis">Beim Speichern werden alle offenen Teilschritte erledigt.</p>}
              </div>
              {kopf.status === 'Warten auf' && (
                <>
                  <div className="feld">
                    <label htmlFor="pr-warten">Warten auf *</label>
                    <input id="pr-warten" value={kopf.wartenAufPerson} onChange={(e) => feld('wartenAufPerson', e.target.value)} placeholder="z.B. Kunde, Steueramt" />
                  </div>
                  <div className="feld">
                    <label htmlFor="pr-nachfassen">Nachfassen am *</label>
                    <input id="pr-nachfassen" type="date" value={kopf.wiedervorlage} onChange={(e) => feld('wiedervorlage', e.target.value)} />
                  </div>
                </>
              )}
            </div>

            <div className="feld-reihe projekt-reihe-3">
              <div className="feld">
                <label htmlFor="pr-frist">Abschliessen bis</label>
                <input id="pr-frist" type="date" value={kopf.faelligkeit} onChange={(e) => feld('faelligkeit', e.target.value)} />
                <label className="feld-checkbox">
                  <input type="checkbox" checked={kopf.harteFrist} onChange={(e) => feld('harteFrist', e.target.checked)} />
                  Harte Frist (Behörde/Zahlung)
                </label>
              </div>
              <div className="feld">
                <label htmlFor="pr-verrechnung">Verrechnung</label>
                <select id="pr-verrechnung" value={kopf.verrechnung} onChange={(e) => feld('verrechnung', e.target.value)}>
                  {VERRECHNUNG.map((v) => <option key={v.wert} value={v.wert}>{v.label}</option>)}
                </select>
                <p className="feld-hinweis">Vorgabe für neue Teilschritte.</p>
              </div>
              <div className="feld">
                <label htmlFor="pr-leistung">Leistung</label>
                <select id="pr-leistung" value={kopf.leistungId} onChange={(e) => feld('leistungId', e.target.value)}>
                  <option value="">– keine –</option>
                  {leistungen.filter((l) => l.aktiv || String(l.id) === kopf.leistungId).map((l) => <option key={l.id} value={String(l.id)}>{l.name}</option>)}
                </select>
              </div>
            </div>

            <div className="projekt-schritte">
              <div className="projekt-schritte-kopf">
                <span>Teilschritte</span>
                <span className="projekt-schritte-summe">
                  Aufwand Projekt: <strong>{summe ? formatiereStunden(summe) : '–'}</strong>
                  {ohneAufwand > 0 && ` (${ohneAufwand} ohne Schätzung)`}
                </span>
              </div>
              <table className="tabelle projekt-schritte-tabelle">
                <thead>
                  <tr><th className="projekt-auswahl" title="Auswählen, um in ein anderes Projekt zu verschieben">⇄</th><th>Teilschritt</th><th>Bearbeiten am</th><th>Aufwand</th><th>Verrechnung</th><th>Status</th><th></th></tr>
                </thead>
                <tbody>
                  {schritte.map((s, i) => (
                    <tr key={s._k} className={`${s.status === 'Erledigt' ? 'erledigt' : ''} ${s.ziel ? 'projekt-verschoben' : ''}`}>
                      <td className="projekt-auswahl">
                        {!s.ziel && <input type="checkbox" checked={auswahl.has(s._k)} onChange={() => auswahlUmschalten(s._k)} aria-label="Zum Verschieben auswählen" />}
                      </td>
                      <td>
                        <input
                          value={s.titel}
                          onChange={(e) => schrittAendern(s._k, { titel: e.target.value })}
                          onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); if (i === schritte.length - 1) schrittHinzufuegen(); } }}
                          placeholder="Was ist zu tun?"
                          aria-label="Teilschritt"
                        />
                      </td>
                      <td><input type="date" value={s.bearbeitungstag} onChange={(e) => schrittAendern(s._k, { bearbeitungstag: e.target.value })} aria-label="Bearbeiten am" /></td>
                      <td>
                        <select value={s.aufwandMinuten} onChange={(e) => schrittAendern(s._k, { aufwandMinuten: e.target.value })} aria-label="Aufwand">
                          <option value="">–</option>
                          {AUFWAND_MINUTEN.map((m) => <option key={m} value={m}>{formatiereAufwand(m)}</option>)}
                          {s.aufwandMinuten && !AUFWAND_MINUTEN.includes(Number(s.aufwandMinuten)) && <option value={s.aufwandMinuten}>{formatiereAufwand(Number(s.aufwandMinuten))}</option>}
                        </select>
                      </td>
                      <td>
                        <select value={s.verrechnung} onChange={(e) => schrittAendern(s._k, { verrechnung: e.target.value })} aria-label="Verrechnung">
                          {VERRECHNUNG.map((v) => <option key={v.wert} value={v.wert}>{v.label}</option>)}
                        </select>
                      </td>
                      <td className="projekt-schritt-status">
                        {s.ziel
                          ? <span className="projekt-ziel" title={s.ziel.neu ? 'Neues Projekt – wird beim Speichern angelegt' : `Projekt #${s.ziel.id}`}>→ {s.ziel.neu ? 'neu: ' : ''}{s.ziel.titel}</span>
                          : s.id ? s.status : 'neu'}
                      </td>
                      <td>
                        {s.ziel
                          ? <button type="button" className="btn-symbol" onClick={() => schrittAendern(s._k, { ziel: null })} title="Hier behalten">↶</button>
                          : (
                            <>
                              {s.id && onTeilOeffnen && <button type="button" className="btn-symbol" onClick={() => teilOeffnen(s)} title="Teilaufgabe öffnen (alle Felder, Zeit, Verlauf)">›</button>}
                              <button type="button" className="btn-symbol" onClick={() => schrittEntfernen(s)} title="Teilschritt entfernen">×</button>
                            </>
                          )}
                      </td>
                    </tr>
                  ))}
                  {geladen && schritte.length === 0 && <tr><td colSpan={7} className="leer-hinweis">Noch keine Teilschritte.</td></tr>}
                </tbody>
              </table>
              {auswahlAktiv && (
                <div className="projekt-verschieben-leiste">
                  <strong>{auswahl.size} {auswahl.size === 1 ? 'Teilschritt' : 'Teilschritte'} verschieben nach</strong>
                  <select value={zielWahl} onChange={(e) => setZielWahl(e.target.value)} aria-label="Zielprojekt">
                    <option value="neu">neues Projekt …</option>
                    {projekte.map((p) => <option key={p.id} value={String(p.id)}>#{p.id} {p.titel}</option>)}
                  </select>
                  {zielWahl === 'neu' && (
                    <input value={neuTitel} onChange={(e) => setNeuTitel(e.target.value)} placeholder="Titel des neuen Projekts" aria-label="Titel des neuen Projekts"
                      onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); verschiebenVormerken(); } }} />
                  )}
                  <button type="button" className="btn-klein btn-klein-primaer" onClick={verschiebenVormerken}>Verschieben</button>
                  <button type="button" className="btn-klein" onClick={() => setAuswahl(new Set())}>Abbrechen</button>
                </div>
              )}
              {verschoben.length > 0 && (
                <p className="feld-hinweis projekt-verschieben-hinweis">
                  {verschoben.length} {verschoben.length === 1 ? 'Teilschritt wird' : 'Teilschritte werden'} beim Speichern verschoben (erfasste Zeit und Notizen gehen mit). ↶ behält einen Schritt hier.
                </p>
              )}
              <button type="button" className="btn-klein" onClick={schrittHinzufuegen}>+ Teilschritt</button>
            </div>

            <div className="feld">
              <label htmlFor="pr-beschreibung" className="label-mit-diktat">
                Beschreibung
                <DiktatKnopf titel="Beschreibung diktieren" onText={(t) => setKopf((k) => ({ ...k, beschreibung: textAnhaengen(k.beschreibung, t) }))} />
              </label>
              <textarea id="pr-beschreibung" value={kopf.beschreibung} onChange={(e) => feld('beschreibung', e.target.value)} />
            </div>
            {pendenz && (
              <DateienListe
                pendenzIds={[pendenz.id]}
                mandant={mandant}
                hochladenFuer={{ pendenzId: pendenz.id, mandantId: pendenz.mandant_id ?? null }}
              />
            )}
            {abzulegen.length > 0 && (() => {
              const ziel = relativerOrdner(mandant, grund);
              const n = abzulegen.length === 1 ? '1 Anhang' : `${abzulegen.length} Anhänge`;
              let text;
              if (!unterstuetzt()) text = `${n} noch nicht abgelegt – direktes Ablegen geht nur mit Edge/Chrome am PC.`;
              else if (!grundHandle) text = <>{n} noch nicht abgelegt – beim Speichern wählst du den Ablageordner (zuerst einmal <Link to="/einstellungen" onClick={onSchliessen}>Einstellungen › Ablage</Link> verbinden).</>;
              else text = <>Beim Speichern wählst du den Ablageordner für {n}{ziel?.length ? <> – die Auswahl startet in <code>{[grundHandle.name, ...ziel, ...(grund.unterordnerMail ? segmente(grund.unterordnerMail) : [])].join('\\')}</code></> : ''}. «Abbrechen» in der Ordnerauswahl speichert ohne Ablage.</>;
              return <p className="feld-hinweis ablage-hinweis">📁 {text}</p>;
            })()}
            {fehler && <div className="hinweis-fehler">{fehler}</div>}
          </div>
          <div className="modal-fuss">
            <div style={{ display: 'flex', gap: 8 }}>
              {pendenz && <button type="button" className="btn btn-gefahr" onClick={loeschen} disabled={speichert}>Löschen</button>}
              {pendenz && <button type="button" className="btn" onClick={() => setDetails(true)} title="Status, Warten auf, Notizen, E-Mail, Zeit">Details…</button>}
              {pendenz && onArbeitsfenster && <button type="button" className="btn" onClick={onArbeitsfenster} title="Arbeitsfenster mit Timer, Zeiterfassung und Verlauf öffnen (ohne zu speichern)">Arbeitsfenster ▶</button>}
            </div>
            <div style={{ display: 'flex', gap: 8 }}>
              <button type="button" className="btn" onClick={onSchliessen}>Abbrechen</button>
              <button type="submit" className="btn btn-primary" disabled={speichert}>{speichert ? 'Speichert…' : pendenz?.geplant === false ? 'Einplanen' : 'Speichern'}</button>
            </div>
          </div>
        </form>
      </div>
      {details && (
        <div onClick={(e) => e.stopPropagation()}>
          <PendenzDetailModal
            pendenz={pendenz}
            mandanten={mandanten}
            mitarbeitende={mitarbeitende}
            onSchliessen={() => setDetails(false)}
            onGespeichert={() => { setDetails(false); onGespeichert?.(); }}
            onGeloescht={() => { setDetails(false); onGeloescht?.(); }}
          />
        </div>
      )}
    </div>
  );
}
