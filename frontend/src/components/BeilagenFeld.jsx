import { useRef, useState } from 'react';

const groesse = (b) => (b >= 1024 * 1024 ? `${(b / 1024 / 1024).toLocaleString('de-CH', { maximumFractionDigits: 1 })} MB` : `${Math.max(1, Math.round(b / 1024))} KB`);

// Weitere Beilagen fuer eine E-Mail: Dateien vom PC waehlen oder hineinziehen. wert = [File].
export default function BeilagenFeld({ id, wert, setzen }) {
  const dateien = wert ?? [];
  const eingabeRef = useRef(null);
  const [ziehen, setZiehen] = useState(false);
  const hinzufuegen = (liste) => setzen([...dateien, ...[...liste].filter((f) => f.size > 0)]);

  return (
    <div
      id={id}
      className={`beilagen-feld${ziehen ? ' beilagen-feld-ziehen' : ''}`}
      onDragOver={(e) => { e.preventDefault(); setZiehen(true); }}
      onDragLeave={() => setZiehen(false)}
      onDrop={(e) => { e.preventDefault(); setZiehen(false); hinzufuegen(e.dataTransfer.files); }}
    >
      {dateien.map((f, i) => (
        <span key={`${f.name}-${i}`} className="beilagen-datei">
          📎 {f.name} <span className="beilagen-groesse">{groesse(f.size)}</span>
          <button type="button" className="btn-symbol" title="entfernen" onClick={() => setzen(dateien.filter((_, j) => j !== i))}>×</button>
        </span>
      ))}
      <button type="button" className="btn-klein" onClick={() => eingabeRef.current?.click()}>+ Beilage hinzufügen</button>
      <span className="feld-hinweis">oder Dateien hierher ziehen</span>
      <input ref={eingabeRef} type="file" multiple hidden onChange={(e) => { hinzufuegen(e.target.files); e.target.value = ''; }} />
    </div>
  );
}
