import { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import api from '../api.js';
import { SEITEN } from '../lib/module.js';
import { suchen } from '../lib/suche.js';
import { zuletztLesen, zuletztMerken } from '../lib/zuletzt.js';

const ART_TEXT = { seite: 'Seite', mandant: 'Mandant', pendenz: 'Pendenz', offerte: 'Offerte', rapport: 'Rapport' };

// Globale Suche (Strg+K): ein Feld fuer alles -- Seite, Mandant, Pendenz, Offerte.
// Pendenzen und Offerten werden beim ersten Oeffnen geladen.
export default function Suche({ mandanten, onSchliessen, onPendenz }) {
  const navigate = useNavigate();
  const [text, setText] = useState('');
  const [markiert, setMarkiert] = useState(0);
  const [weitere, setWeitere] = useState({ pendenzen: [], offerten: [], rapporte: [] });
  const eingabe = useRef(null);
  const liste = useRef(null);

  useEffect(() => {
    eingabe.current?.focus();
    let aktiv = true;
    Promise.all([
      api.pendenzen.offene().catch(() => []),
      api.offerten.liste().catch(() => []),
      api.rapporte.liste().catch(() => []),
    ]).then(([pendenzen, offerten, rapporte]) => {
      if (!aktiv) return;
      setWeitere({
        pendenzen,
        offerten: offerten.map((o) => ({ ...o, mandant_name: o.mandanten?.name ?? null })),
        rapporte: rapporte.map((r) => ({ ...r, mandant_name: r.mandanten?.name ?? null })),
      });
    });
    return () => { aktiv = false; };
  }, []);

  const zuletzt = useMemo(() => zuletztLesen(), []);
  const treffer = useMemo(() => suchen(text, { seiten: SEITEN, mandanten, zuletzt, ...weitere }), [text, mandanten, zuletzt, weitere]);

  useEffect(() => {
    liste.current?.querySelector('.suche-treffer.markiert')?.scrollIntoView({ block: 'nearest' });
  }, [markiert]);

  function oeffnen(t) {
    if (!t) return;
    onSchliessen();
    if (t.art !== 'seite') zuletztMerken({ art: t.art, key: t.key.replace(/^z/, ''), titel: t.titel, zusatz: t.zusatz, pfad: t.pfad });
    if (t.art === 'pendenz') {
      const p = weitere.pendenzen.find((x) => `p${x.id}` === t.key.replace(/^z/, ''));
      if (p && onPendenz) { onPendenz(p); return; }
    }
    navigate(t.pfad);
  }

  function taste(e) {
    if (e.key === 'ArrowDown') { e.preventDefault(); setMarkiert((i) => Math.min(i + 1, treffer.length - 1)); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); setMarkiert((i) => Math.max(i - 1, 0)); }
    else if (e.key === 'Enter') { e.preventDefault(); oeffnen(treffer[markiert]); }
    else if (e.key === 'Escape') { e.preventDefault(); onSchliessen(); }
  }

  return (
    <div className="modal-hintergrund suche-hintergrund" onMouseDown={(e) => { if (e.target === e.currentTarget) onSchliessen(); }}>
      <div className="suche-box" role="dialog" aria-label="Suchen">
        <input
          ref={eingabe}
          className="suche-eingabe"
          value={text}
          placeholder="Seite, Mandant, Pendenz oder Offerte suchen"
          onChange={(e) => { setText(e.target.value); setMarkiert(0); }}
          onKeyDown={taste}
          aria-label="Suchbegriff"
        />
        <div className="suche-liste" ref={liste} role="listbox">
          {treffer.map((t, i) => (
            <button
              type="button"
              key={t.key}
              role="option"
              aria-selected={i === markiert}
              className={`suche-treffer ${i === markiert ? 'markiert' : ''}`}
              onMouseEnter={() => setMarkiert(i)}
              onClick={() => oeffnen(t)}
            >
              {t.zuletzt && <span className="suche-zuletzt" title="Zuletzt geöffnet">↺</span>}
              <span className={`suche-art suche-art-${t.art}`}>{ART_TEXT[t.art]}</span>
              <span className="suche-titel">{t.titel}</span>
              {t.zusatz && <span className="suche-zusatz">{t.zusatz}</span>}
            </button>
          ))}
          {treffer.length === 0 && <div className="suche-leer">Nichts gefunden.</div>}
        </div>
        <div className="suche-fuss">↑↓ wählen · Enter öffnen · Esc schliessen</div>
      </div>
    </div>
  );
}
