import { useCallback, useState } from 'react';

// Verschiebbare Trennlinie wie in Abacus: Ziehen mit der Maus aendert die Breite eines
// Bereichs, Doppelklick stellt die Standardbreite wieder her. Die Breite wird pro Schluessel
// im Browser gemerkt.
function useBreite(schluessel, standard, min, max) {
  const [breite, setBreite] = useState(() => {
    try {
      const v = Number(localStorage.getItem(`breite:${schluessel}`));
      if (v >= min && v <= max) return v;
    } catch { /* ohne Speicher: Standardbreite */ }
    return standard;
  });
  const setzen = useCallback((v) => {
    const w = Math.max(min, Math.min(max, Math.round(v)));
    setBreite(w);
    try { localStorage.setItem(`breite:${schluessel}`, String(w)); } catch { /* egal */ }
  }, [schluessel, min, max]);
  return [breite, setzen, () => setzen(standard)];
}

/**
 * @param breite     aktuelle Breite in px
 * @param setzen     setzt die Breite (begrenzt)
 * @param zuruecksetzen  Doppelklick
 * @param vorzeichen 1: Ziehen nach rechts macht den Bereich breiter, -1: schmaler;
 *                   2/-2 fuer mittig zentrierte Fenster (beide Raender wandern)
 */
function Teiler({ breite, setzen, zuruecksetzen, vorzeichen = 1, className = '', titel = 'Ziehen: Breite ändern · Doppelklick: Standard' }) {
  const [zieht, setZieht] = useState(false);
  function start(e) {
    e.preventDefault();
    const x0 = e.clientX;
    const b0 = breite;
    const zoom = parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--app-zoom')) || 1;
    setZieht(true);
    const bewegen = (ev) => setzen(b0 + ((ev.clientX - x0) / zoom) * vorzeichen);
    const ende = () => {
      setZieht(false);
      window.removeEventListener('pointermove', bewegen);
      window.removeEventListener('pointerup', ende);
    };
    window.addEventListener('pointermove', bewegen);
    window.addEventListener('pointerup', ende);
  }
  return (
    <div className={`teiler ${zieht ? 'aktiv' : ''} ${className}`} onPointerDown={start} onDoubleClick={zuruecksetzen}
      role="separator" aria-orientation="vertical" title={titel} />
  );
}

export { Teiler, useBreite };
