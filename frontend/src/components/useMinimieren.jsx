import { useCallback, useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { laufendeMinuten, formatiereDauer } from '../lib/zeit.js';
import { useLaufenderTimer } from '../lib/timer.js';

// Laeuft fuer diese Pendenz (bzw. eines ihrer Schritte) ein Timer, schliesst Wegklicken (Hintergrund,
// ×, Esc) das Fenster nicht, sondern minimiert es: Es bleibt im Hintergrund geoeffnet (mit allem,
// was schon getippt ist), unten rechts steht ein Knopf zum Wiederoeffnen. Ohne laufenden Timer
// schliesst es wie gewohnt. `ids`: Pendenz-IDs, zu denen das Fenster gehoert.
export default function useMinimieren(ids, onSchliessen) {
  const timer = useLaufenderTimer();
  const laeuftHier = !!timer?.pendenz_id && ids.filter(Boolean).map(Number).includes(Number(timer.pendenz_id));
  const [minimiert, setMinimiert] = useState(false);
  // Timer gestoppt: das Fenster wieder zeigen, damit man es abschliessen kann.
  useEffect(() => { if (!laeuftHier && minimiert) setMinimiert(false); }, [laeuftHier, minimiert]);
  const schliessen = useCallback(() => (laeuftHier ? setMinimiert(true) : onSchliessen()), [laeuftHier, onSchliessen]);
  const chip = minimiert && timer ? createPortal(
    <button type="button" className="modal-minimiert" onClick={() => setMinimiert(false)} title="Fenster wieder öffnen – der Timer läuft weiter">
      <span className="timer-punkt" aria-hidden="true" />
      <span className="modal-minimiert-text">
        <strong>{timer.pendenzen?.titel || 'Aufgabe'}</strong>
        <span>{timer.mandanten?.name ? `${timer.mandanten.name} · ` : ''}läuft {formatiereDauer(laufendeMinuten(timer.timer_start))}</span>
      </span>
      <span className="modal-minimiert-oeffnen">▲ Öffnen</span>
    </button>,
    document.body,
  ) : null;
  return { schliessen, minimiert, laeuftHier, chip, versteckt: minimiert ? { display: 'none' } : undefined };
}
