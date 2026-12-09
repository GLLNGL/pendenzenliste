import { useCallback, useEffect, useState } from 'react';
import api from '../../api.js';
import { heutigesDatumISO, formatiereDatum } from '../../format.js';
import ErfassungStatus from './ErfassungStatus.jsx';
import { dienstFehlerText } from './useStammdaten.js';

function uhr(ms) {
  const d = new Date(ms);
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}:${String(d.getSeconds()).padStart(2, '0')}`;
}

// Programm "Einstellungen & Diagnose" der automatischen Erfassung. Alles hier gilt nur fuer
// diesen PC (lokaler Dienst).
export default function ErfassungEinstellungen() {
  const [e, setE] = useState(null);
  const [ausgeschlossen, setAusgeschlossen] = useState('');
  const [telefon, setTelefon] = useState('');
  const [diagnose, setDiagnose] = useState([]);
  const [fehler, setFehler] = useState(null);
  const [meldung, setMeldung] = useState(null);
  const [loeschDatum, setLoeschDatum] = useState(heutigesDatumISO());

  useEffect(() => {
    api.erfassung.einstellungen()
      .then((w) => { setE(w); setAusgeschlossen((w.ausgeschlossen ?? []).join('\n')); setTelefon((w.telefonMuster ?? []).join('\n')); })
      .catch((err) => setFehler(dienstFehlerText(err.message)));
  }, []);

  const diagnoseLaden = useCallback(() => {
    api.erfassung.diagnose().then((d) => setDiagnose(d.abfragen ?? [])).catch(() => {});
  }, []);
  useEffect(() => {
    diagnoseLaden();
    const id = setInterval(diagnoseLaden, 5000);
    return () => clearInterval(id);
  }, [diagnoseLaden]);

  async function speichern(ev) {
    ev.preventDefault();
    try {
      const neu = await api.erfassung.einstellungenSpeichern({ ...e, ausgeschlossen: ausgeschlossen.split('\n'), telefonMuster: telefon.split('\n') });
      setE(neu);
      setAusgeschlossen(neu.ausgeschlossen.join('\n'));
      setTelefon((neu.telefonMuster ?? []).join('\n'));
      setMeldung('Gespeichert.');
    } catch (err) {
      setFehler(err.message);
    }
  }

  async function tagLoeschen() {
    if (!window.confirm(`Alle lokalen Rohaktivitäten vom ${formatiereDatum(loeschDatum)} endgültig löschen? Bestätigte Zeiteinträge bleiben erhalten. Das kann nicht rückgängig gemacht werden.`)) return;
    try {
      const r = await api.erfassung.tagLoeschen(loeschDatum);
      setMeldung(`${r.geloescht} Rohdatensätze gelöscht.`);
    } catch (err) {
      setFehler(err.message);
    }
  }

  const feld = (name) => ({ value: e?.[name] ?? '', onChange: (ev) => setE({ ...e, [name]: ev.target.value }) });

  return (
    <div className="erfassung-seite">
      <div className="cockpit-kopfzeile">
        <h1 className="seiten-titel">Erfassung: Einstellungen &amp; Diagnose</h1>
        <span className="cockpit-kopf-hinweis">Gilt für diesen PC. Rohaktivitäten bleiben verschlüsselt auf diesem PC.</span>
      </div>
      <ErfassungStatus />
      {fehler && <div className="hinweis-fehler">{fehler}</div>}
      {meldung && <div className="erfassung-fertig" role="status">{meldung}</div>}

      {e && (
        <form className="karte erfassung-formular" onSubmit={speichern}>
          <label className="feld">Inaktivität ab (Minuten)<input type="number" min="1" max="120" {...feld('inaktivMinuten')} /></label>
          <label className="feld">Abfrage alle (Sekunden)<input type="number" min="1" max="30" {...feld('abfrageSekunden')} /></label>
          <label className="feld">Tastenkürzel Schnellerfassung<input type="text" {...feld('tastenSchnell')} placeholder="Ctrl+Alt+Z" /></label>
          <label className="feld">Tastenkürzel Mandant setzen<input type="text" {...feld('tastenMandant')} placeholder="Ctrl+Alt+M" /></label>
          <label className="feld">Erinnerung Tagesende (HH:MM, leer = aus)<input type="text" {...feld('erinnerungZeit')} placeholder="17:30" /></label>
          <label className="feld">Rohdaten aufbewahren (Tage)<input type="number" min="7" max="3650" {...feld('aufbewahrungTage')} /></label>
          <label className="feld erfassung-check">
            <input type="checkbox" checked={!!e.dialogBeiRueckkehr} onChange={(ev) => setE({ ...e, dialogBeiRueckkehr: ev.target.checked })} />
            Bei Rückkehr nach Inaktivität nachfragen
          </label>
          <label className="feld erfassung-breit">Ausgeschlossene Programme und Fenster (eine Zeile pro Eintrag, Text oder /Regex/) – werden ohne Titel erfasst
            <textarea rows={5} value={ausgeschlossen} onChange={(ev) => setAusgeschlossen(ev.target.value)} placeholder={'WhatsApp\n/e-?banking/i\nPrivat'} />
          </label>
          <label className="feld erfassung-breit">Telefon / Besprechung erkennen (eine Zeile pro Eintrag, Text oder /Regex/) – wird bei laufendem Timer als «davon Telefon x Min.» vorgeschlagen
            <textarea rows={4} value={telefon} onChange={(ev) => setTelefon(ev.target.value)} placeholder={'Swisscom\nTelephony\n/anruf|call/i'} />
          </label>
          <div className="modal-fuss erfassung-breit"><button type="submit" className="btn btn-primary">Speichern</button></div>
        </form>
      )}

      <h2 className="erfassung-unter-titel">Diagnose – zuletzt erkannte Fenster</h2>
      <p className="text-gedaempft">Nur auf diesem PC, nicht gespeichert. Hier siehst du, was die Erfassung aus Abacus, Outlook, Excel usw. liest – Grundlage für Regeln.</p>
      <div className="karte">
        <table className="tabelle">
          <thead><tr><th>Zeit</th><th>Programm</th><th>Fenstertitel</th><th>Erkannt</th><th className="zahl">Leerlauf</th></tr></thead>
          <tbody>
            {diagnose.map((d) => (
              <tr key={`${d.zeit}-${d.titel}`}>
                <td>{uhr(d.zeit)}</td>
                <td>{d.programm}{d.remote ? ' (Remote)' : ''}</td>
                <td className="erfassung-titel">{d.titel}</td>
                <td className="text-gedaempft">
                  {[d.datei && `Datei: ${d.datei}`, d.mailBetreff && `Betreff: ${d.mailBetreff}`, d.abacus && `Abacus${d.abacusNr ? ` Nr. ${d.abacusNr}` : ''}${d.abacusModul ? ` · ${d.abacusModul}` : ''}`].filter(Boolean).join(' · ')}
                </td>
                <td className="zahl">{Math.round((d.leerlaufMs ?? 0) / 1000)} s</td>
              </tr>
            ))}
            {diagnose.length === 0 && <tr><td colSpan={5} className="leer-hinweis">Noch keine Abfragen.</td></tr>}
          </tbody>
        </table>
      </div>

      <h2 className="erfassung-unter-titel">Datenschutz</h2>
      <div className="karte erfassung-formular">
        <label className="feld">Rohaktivitäten eines Tages löschen<input type="date" value={loeschDatum} onChange={(ev) => setLoeschDatum(ev.target.value)} /></label>
        <div><button type="button" className="btn" onClick={tagLoeschen}>Rohdaten löschen</button></div>
      </div>
    </div>
  );
}
