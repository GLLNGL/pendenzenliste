import { useEffect, useState } from 'react';
import api from '../../api.js';
import { useMandanten, useMitarbeitende } from '../../hooks.js';
import MandantSuche from '../../components/MandantSuche.jsx';
import { heutigesDatumISO, formatiereDatum } from '../../format.js';
import { zeitraum, formatiereStundenSumme } from '../../lib/zeit.js';
import { xlsxBlob } from '../../lib/xlsx.js';
import { exportZeilen, alsCsv, alsXlsxBlatt, exportDateiname } from '../../lib/zeitexport.js';
import { kostensatzFuer } from '../../lib/controlling.js';

function herunterladen(blob, name) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}

// Programm "Export": bestaetigte Zeiteintraege als Excel oder CSV (Power-Query-tauglich).
export default function ErfassungExport() {
  const heute = heutigesDatumISO();
  const [bereich, setBereich] = useState(zeitraum('vormonat', heute));
  const [mandantId, setMandantId] = useState('');
  const [mitarbeiterId, setMitarbeiterId] = useState('');
  const [zeilen, setZeilen] = useState(null);
  const [fehler, setFehler] = useState(null);
  const mandanten = useMandanten();
  const mitarbeitende = useMitarbeitende();

  useEffect(() => {
    if (!bereich.von || !bereich.bis) return;
    setZeilen(null);
    Promise.all([
      api.zeit.liste({ von: bereich.von, bis: bereich.bis, mandantId, mitarbeiterId }),
      api.preise.leistungen.liste().catch(() => []),
      api.preise.ansaetze.liste().catch(() => []),
      api.kostensaetze.liste().catch(() => []),
    ]).then(([eintraege, leistungen, ansaetze, kostensaetze]) => {
      setZeilen(exportZeilen(eintraege, { leistungen, ansaetze, kostensatzFuer: kostensatzFuer(kostensaetze) }));
      setFehler(null);
    }).catch((e) => setFehler(e.message));
  }, [bereich, mandantId, mitarbeiterId]);

  const summe = (zeilen ?? []).reduce((s, z) => s + z.minuten, 0);

  return (
    <div className="erfassung-seite">
      <div className="cockpit-kopfzeile">
        <h1 className="seiten-titel">Export Zeiteinträge</h1>
        <span className="cockpit-kopf-hinweis">Feste Spalten für Power Query (Mandatskalkulation). Enthält interne Kostensätze – nur intern verwenden.</span>
      </div>
      <div className="filter-leiste">
        {['monat', 'vormonat', 'jahr'].map((z) => (
          <button key={z} type="button" className="btn-klein" onClick={() => setBereich(zeitraum(z, heute))}>{{ monat: 'Dieser Monat', vormonat: 'Letzter Monat', jahr: 'Dieses Jahr' }[z]}</button>
        ))}
        <input type="date" value={bereich.von} onChange={(e) => setBereich({ ...bereich, von: e.target.value })} aria-label="von" />
        <input type="date" value={bereich.bis} onChange={(e) => setBereich({ ...bereich, bis: e.target.value })} aria-label="bis" />
        <div className="zeitjournal-mandant">
          <MandantSuche mandanten={mandanten} wert={mandantId} onWahl={(w) => setMandantId(w ? String(w) : '')} leerText="Alle Mandanten" />
          {mandantId && <button type="button" className="btn-klein" onClick={() => setMandantId('')}>× alle</button>}
        </div>
        <select value={mitarbeiterId} onChange={(e) => setMitarbeiterId(e.target.value)} aria-label="Person">
          <option value="">Alle Personen</option>
          {mitarbeitende.map((m) => <option key={m.id} value={String(m.id)}>{m.name}</option>)}
        </select>
      </div>
      {fehler && <div className="hinweis-fehler">{fehler}</div>}
      <div className="karte erfassung-export">
        {zeilen == null ? 'Laden …' : (
          <>
            <p><strong>{zeilen.length}</strong> Einträge · {formatiereStundenSumme(summe)} · {formatiereDatum(bereich.von)} – {formatiereDatum(bereich.bis)}</p>
            <button type="button" className="btn btn-primary" disabled={!zeilen.length} onClick={() => herunterladen(xlsxBlob([alsXlsxBlatt(zeilen)]), exportDateiname(bereich.von, bereich.bis, 'xlsx'))}>Excel herunterladen</button>
            {' '}
            <button type="button" className="btn" disabled={!zeilen.length} onClick={() => herunterladen(new Blob([alsCsv(zeilen)], { type: 'text/csv;charset=utf-8' }), exportDateiname(bereich.von, bereich.bis, 'csv'))}>CSV herunterladen</button>
          </>
        )}
      </div>
    </div>
  );
}
