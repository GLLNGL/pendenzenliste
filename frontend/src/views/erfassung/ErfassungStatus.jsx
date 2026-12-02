import { useCallback, useEffect, useState } from 'react';
import api from '../../api.js';
import { dienstFehlerText } from './useStammdaten.js';

function uhr(ms) {
  if (!ms) return '–';
  const d = new Date(ms);
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}:${String(d.getSeconds()).padStart(2, '0')}`;
}

// Statuszeile der Hintergrund-Erfassung: laeuft / pausiert / aus, Kontext-Mandant, Pause-Knopf.
export default function ErfassungStatus({ kompakt = false }) {
  const [status, setStatus] = useState(null);
  const [fehler, setFehler] = useState(null);

  const laden = useCallback(() => {
    api.erfassung.status().then((s) => { setStatus(s); setFehler(null); }).catch((e) => { setStatus(null); setFehler(dienstFehlerText(e.message)); });
  }, []);

  useEffect(() => {
    laden();
    const id = setInterval(laden, 15000);
    return () => clearInterval(id);
  }, [laden]);

  async function ausfuehren(fn) {
    try { setStatus(await fn()); } catch (e) { setFehler(dienstFehlerText(e.message)); }
    laden();
  }

  if (fehler) return <div className="erfassung-status erfassung-status-aus">● Erfassung nicht erreichbar – {fehler}</div>;
  if (!status) return null;

  const aktuell = status.letzteAbfrage && Date.now() - status.letzteAbfrage < 60000;
  let zustand = 'läuft';
  let klasse = 'erfassung-status-an';
  if (status.pausiert) { zustand = 'pausiert'; klasse = 'erfassung-status-pause'; }
  else if (!status.agent) { zustand = 'ohne Windows-Agent (nur Anzeige)'; klasse = 'erfassung-status-aus'; }
  else if (status.beendetVomBenutzer || !status.agentLaeuft) { zustand = 'beendet'; klasse = 'erfassung-status-aus'; }
  else if (!aktuell) { zustand = 'startet …'; klasse = 'erfassung-status-pause'; }
  else if (status.inaktiv) { zustand = 'läuft (gerade inaktiv)'; }

  return (
    <div className={`erfassung-status ${klasse}`}>
      <span>● Automatische Erfassung {zustand}</span>
      {!kompakt && status.letzteAbfrage && <span className="text-gedaempft">letzte Abfrage {uhr(status.letzteAbfrage)}</span>}
      {status.kontext && (
        <span className="erfassung-kontext">
          Kontext: <strong>{status.kontext.name || 'Mandant gesetzt'}</strong>
          <button type="button" className="btn-klein" onClick={() => ausfuehren(async () => { await api.erfassung.kontextAufheben(); return api.erfassung.status(); })}>aufheben</button>
        </span>
      )}
      <span className="kopfzeile-aktionen">
        {(status.beendetVomBenutzer || (status.agent && !status.agentLaeuft)) && (
          <button type="button" className="btn-klein" onClick={() => ausfuehren(() => api.erfassung.starten())}>Erfassung starten</button>
        )}
        <button type="button" className="btn-klein" onClick={() => ausfuehren(() => api.erfassung.pausieren(!status.pausiert))}>
          {status.pausiert ? 'Fortsetzen' : 'Pausieren'}
        </button>
      </span>
    </div>
  );
}
