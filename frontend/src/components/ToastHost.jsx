import { useEffect, useState } from 'react';
import { aufToastHoeren } from '../lib/toast.js';

const DAUER_MS = 2800;

// Zeigt die kurzen Bestaetigungen ("Gespeichert") unten in der Mitte, ueber allen Fenstern.
export default function ToastHost() {
  const [liste, setListe] = useState([]);
  useEffect(() => aufToastHoeren(({ text, art }) => {
    const id = `${Date.now()}-${Math.random()}`;
    setListe((alt) => [...alt.slice(-2), { id, text, art }]);
    setTimeout(() => setListe((alt) => alt.filter((t) => t.id !== id)), art === 'fehler' ? 6000 : DAUER_MS);
  }), []);
  if (!liste.length) return null;
  return (
    <div className="toast-host" role="status" aria-live="polite">
      {liste.map((t) => (
        <div key={t.id} className={`toast toast-${t.art}`}>
          <span className="toast-icon" aria-hidden="true">{t.art === 'fehler' ? '!' : '✓'}</span>
          {t.text}
        </div>
      ))}
    </div>
  );
}
