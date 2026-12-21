import { useState } from 'react';
import { useBreite } from './Teiler.jsx';

// Griff am rechten Rand eines zentrierten Dialogs: Ziehen macht ihn breiter/schmaler (der
// Dialog bleibt mittig, darum wandert der Rand doppelt so schnell wie die Maus).
function useModalBreite(schluessel, standard) {
  const [breite, setzen, zuruecksetzen] = useBreite(schluessel, standard, 480, 1600);
  const [zieht, setZieht] = useState(false);
  function start(e) {
    e.preventDefault();
    const x0 = e.clientX;
    const b0 = breite;
    const zoom = parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--app-zoom')) || 1;
    setZieht(true);
    const bewegen = (ev) => setzen(Math.min(b0 + 2 * ((ev.clientX - x0) / zoom), (window.innerWidth / zoom) - 32));
    const ende = () => { setZieht(false); window.removeEventListener('pointermove', bewegen); window.removeEventListener('pointerup', ende); };
    window.addEventListener('pointermove', bewegen);
    window.addEventListener('pointerup', ende);
  }
  const griff = <div className={`modal-rand ${zieht ? 'aktiv' : ''}`} onPointerDown={start} onDoubleClick={zuruecksetzen}
    role="separator" aria-orientation="vertical" title="Ziehen: Fensterbreite ändern · Doppelklick: Standard" />;
  return { style: { width: `${breite}px`, maxWidth: '96vw' }, griff };
}

export { useModalBreite };
