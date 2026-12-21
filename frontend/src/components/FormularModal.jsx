import { Fragment, useEffect, useRef, useState } from 'react';
import { hintergrundSchliessen } from '../lib/modal.js';
import api from '../api.js';
import { Teiler, useBreite } from './Teiler.jsx';

// Mail-Fenster: die Signatur aus den Einstellungen, so wie sie unter der Mail erscheint.
function SignaturVorschau() {
  const [text, setText] = useState(null);
  useEffect(() => { api.buero.signatur().then(setText).catch(() => setText('')); }, []);
  if (!text) return null;
  return (
    <div className="mail-signatur-vorschau">
      <div className="mail-signatur-titel">Signatur (aus Einstellungen › E-Mail-Signatur, wird automatisch angehängt)</div>
      <div className="mail-signatur-text">{text}</div>
      <img src={`${import.meta.env.BASE_URL}logo-est-controlling.png`} alt="Logo" className="mail-signatur-logo" />
    </div>
  );
}

// Allgemeines Bearbeiten-Fenster fuer einfache Datensaetze (Preise, Pauschalen). Felder werden
// beschrieben statt einzeln ausprogrammiert:
//   { name, label, typ: 'text'|'zahl'|'datum'|'select'|'textarea'|'checkbox', optionen: [{wert, label}],
//     pflicht, hinweis, halb (zwei halbe Felder nebeneinander), sichtbar(formular), schritt, vorschlaege,
//     auswahl(formular) -> [{ label, wert }] = Knoepfe unter dem Feld zum Einsetzen }
// mail: grosses E-Mail-Fenster, unten rechts mit der Maus vergroesserbar.
// seitenansicht: optional links neben dem Formular angezeigt (z.B. die Rechnung als PDF).
// vorschau(formular) liefert optional eine berechnete Zeile (z.B. Preis pro Einheit).
// onAendern(name, wert, formular) darf weitere Felder mitsetzen (Rueckgabe: Teil-Objekt).
const GROESSE_SCHLUESSEL = 'mail-fenster-groesse-v2';

export default function FormularModal({ titel, felder, startwerte, vorschau, onAendern, onSpeichern, onLoeschen, loeschenText, onSchliessen, speichernText = 'Speichern', breit = false, seitenansicht = null, mail = false }) {
  const [formular, setFormular] = useState(startwerte);
  const [fehler, setFehler] = useState(null);
  const [ansichtBreite, setAnsichtBreite, ansichtStandard] = useBreite('beleg-ansicht', 640, 280, 1100);
  const [beschaeftigt, setBeschaeftigt] = useState(false);
  const ersterRef = useRef(null);
  // Mail-Fenster: Groesse per Regler (Prozent der Bildschirmgroesse), pro Geraet gemerkt.
  const [groesse, setGroesse] = useState(() => {
    try { return Number(localStorage.getItem(GROESSE_SCHLUESSEL)) || 75; } catch { return 75; }
  });
  function groesseAendern(wert) {
    setGroesse(wert);
    try { localStorage.setItem(GROESSE_SCHLUESSEL, String(wert)); } catch { /* ohne Speicher weiter */ }
  }

  useEffect(() => { ersterRef.current?.focus(); }, []);

  useEffect(() => {
    function onKeyDown(e) { if (e.key === 'Escape') onSchliessen(); }
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onSchliessen]);

  function aendern(name, wert) {
    setFormular((f) => {
      const neu = { ...f, [name]: wert };
      return onAendern ? { ...neu, ...(onAendern(name, wert, neu) || {}) } : neu;
    });
  }

  async function ausfuehren(aktion) {
    setBeschaeftigt(true);
    setFehler(null);
    try {
      await aktion();
    } catch (err) {
      setFehler(err.message);
      setBeschaeftigt(false);
    }
  }

  // Beschriftung darf vom Formular abhaengen (z.B. Einheit der gewaehlten Leistung).
  const labelVon = (feld) => (typeof feld.label === 'function' ? feld.label(formular) : feld.label);

  function speichern(e) {
    e.preventDefault();
    // Kann innerhalb eines anderen Formulars (z.B. Pendenz-Fenster) geoeffnet sein -- dessen
    // onSubmit darf nicht mitlaufen.
    e.stopPropagation();
    const fehlend = felder.filter((f) => f.pflicht && (!f.sichtbar || f.sichtbar(formular))
      && (formular[f.name] === '' || formular[f.name] == null));
    if (fehlend.length) { setFehler(`Bitte ausfüllen: ${fehlend.map((f) => labelVon(f)).join(', ')}`); return; }
    ausfuehren(() => onSpeichern(formular));
  }

  function loeschen() {
    if (!window.confirm(loeschenText || 'Wirklich löschen?')) return;
    ausfuehren(onLoeschen);
  }

  // Aufeinanderfolgende halbe Felder paarweise in eine Reihe legen.
  const sichtbare = felder.filter((f) => !f.sichtbar || f.sichtbar(formular));
  const zeilen = [];
  for (const feld of sichtbare) {
    const letzte = zeilen[zeilen.length - 1];
    if (feld.halb && letzte && letzte.length === 1 && letzte[0].halb) letzte.push(feld);
    else zeilen.push([feld]);
  }

  function eingabe(feld, index) {
    const id = `formular-${feld.name}`;
    const wert = formular[feld.name] ?? '';
    const gemeinsam = { id, ref: index === 0 ? ersterRef : undefined };
    if (feld.typ === 'checkbox') {
      return (
        <label className="feld-checkbox" htmlFor={id}>
          <input {...gemeinsam} type="checkbox" checked={!!formular[feld.name]} onChange={(e) => aendern(feld.name, e.target.checked)} />
          {labelVon(feld)}
        </label>
      );
    }
    let element;
    if (feld.typ === 'eigen') {
      // Eigenes Eingabeelement (z.B. Mandanten-Suche): render({ id, wert, setzen, formular })
      element = feld.render({ id, wert: formular[feld.name], setzen: (v) => aendern(feld.name, v), formular });
    } else if (feld.typ === 'select') {
      element = (
        <select {...gemeinsam} value={wert} onChange={(e) => aendern(feld.name, e.target.value)}>
          {feld.leer !== false && <option value="">{feld.leer || '– wählen –'}</option>}
          {feld.optionen.map((o) => <option key={o.wert} value={o.wert}>{o.label}</option>)}
        </select>
      );
    } else if (feld.typ === 'textarea') {
      element = <textarea {...gemeinsam} value={wert} onChange={(e) => aendern(feld.name, e.target.value)} />;
    } else {
      const typ = feld.typ === 'zahl' ? 'number' : feld.typ === 'datum' ? 'date' : feld.typ === 'uhrzeit' ? 'time' : 'text';
      element = (
        <input
          {...gemeinsam}
          type={typ}
          step={feld.typ === 'zahl' ? (feld.schritt ?? 'any') : undefined}
          min={feld.typ === 'zahl' ? 0 : undefined}
          value={wert}
          list={feld.vorschlaege ? `${id}-liste` : undefined}
          placeholder={feld.platzhalter}
          onChange={(e) => aendern(feld.name, e.target.value)}
        />
      );
    }
    return (
      <>
        <label htmlFor={id}>{labelVon(feld)}{feld.pflicht ? ' *' : ''}</label>
        {element}
        {feld.vorschlaege && (
          <datalist id={`${id}-liste`}>{feld.vorschlaege.map((v) => <option key={v} value={v} />)}</datalist>
        )}
        {feld.auswahl && (() => {
          // Knoepfe zum Einsetzen (z.B. die E-Mail-Adressen des gewaehlten Mandanten).
          const liste = feld.auswahl(formular) ?? [];
          if (!liste.length) return null;
          return (
            <div className="feld-auswahl">
              {liste.map((a) => (
                <button
                  key={`${a.label}-${a.wert}`}
                  type="button"
                  className={`btn-klein ${wert === a.wert ? 'aktiv' : ''}`}
                  onClick={() => aendern(feld.name, a.wert)}
                  title={a.wert}
                >
                  {a.label}: {a.wert}
                </button>
              ))}
            </div>
          );
        })()}
        {feld.hinweis && <p className="feld-hinweis">{feld.hinweis}</p>}
      </>
    );
  }

  let index = 0;
  const vorschauText = vorschau?.(formular);

  return (
    <div className="modal-hintergrund" {...hintergrundSchliessen(onSchliessen)}>
      <div className={`modal ${breit ? 'modal-mittel' : ''} ${seitenansicht ? 'modal-mit-ansicht mit-teiler' : ''} ${mail ? 'modal-mail' : ''}`}
        style={mail ? { width: `calc(${groesse}vw / var(--app-zoom))`, height: `calc(${groesse}vh / var(--app-zoom))` } : (seitenansicht ? { '--ansicht-breite': `${ansichtBreite}px` } : undefined)}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="modal-kopf">
          <span>{titel}</span>
          {mail && (
            <label className="mail-groesse" title="Fenstergrösse">
              <span aria-hidden="true">⤡</span>
              <input type="range" min="50" max="100" step="5" value={groesse} onChange={(e) => groesseAendern(Number(e.target.value))} aria-label="Fenstergrösse" />
            </label>
          )}
          <button type="button" className="modal-schliessen" onClick={onSchliessen} aria-label="Schliessen">×</button>
        </div>
        {seitenansicht && <div className="modal-ansicht">{seitenansicht}</div>}
        {seitenansicht && <Teiler breite={ansichtBreite} setzen={setAnsichtBreite} zuruecksetzen={ansichtStandard} />}
        <form onSubmit={speichern}>
          <div className="modal-koerper">
            {zeilen.map((zeile) => (
              zeile.length === 2 ? (
                <div className="feld-reihe" key={zeile[0].name}>
                  {zeile.map((f) => <div className="feld" key={f.name}>{eingabe(f, index++)}</div>)}
                </div>
              ) : (
                <Fragment key={zeile[0].name}>
                  <div className="feld">{eingabe(zeile[0], index++)}</div>
                  {/* Eigener Block unter dem Textfeld (nicht im mitwachsenden Textfeld-Block). */}
                  {mail && zeile[0].typ === 'textarea' && <SignaturVorschau />}
                </Fragment>
              )
            ))}
            {vorschauText && <div className="formular-vorschau">{vorschauText}</div>}
            {fehler && <div className="hinweis-fehler">{fehler}</div>}
          </div>
          <div className="modal-fuss">
            <div>
              {onLoeschen && <button type="button" className="btn btn-gefahr" onClick={loeschen} disabled={beschaeftigt}>Löschen</button>}
            </div>
            <div style={{ display: 'flex', gap: 8 }}>
              <button type="button" className="btn" onClick={onSchliessen}>Abbrechen</button>
              <button type="submit" className="btn btn-primary" disabled={beschaeftigt}>{beschaeftigt ? 'Bitte warten…' : speichernText}</button>
            </div>
          </div>
        </form>
      </div>
    </div>
  );
}
