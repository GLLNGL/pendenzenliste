import { useState } from 'react';
import api from '../../api.js';
import FormularModal from '../../components/FormularModal.jsx';
import { ZEIT_ARTEN, artLabel } from '../../lib/zeit.js';
import useStammdaten from './useStammdaten.js';

// Programm "Tätigkeitscodes": Leistungskatalog der Zeiterfassung (100-920, interne Kategorien).
// Jeder Code kann auf eine Leistung des Preiskatalogs verweisen (Pauschale/Extra, Rentabilitaet).
export default function ErfassungTaetigkeiten() {
  const { ctx, fehler, neuLaden } = useStammdaten();
  const [offen, setOffen] = useState(null);

  if (!ctx) return <div className="erfassung-seite">{fehler ? <div className="hinweis-fehler">{fehler}</div> : 'Laden …'}</div>;
  const { taetigkeiten, leistungen } = ctx;
  const gruppen = [...new Set(taetigkeiten.map((t) => t.gruppe ?? 'Weitere'))];
  const leistungName = (id) => leistungen.find((l) => l.id === id)?.name ?? '';

  return (
    <div className="erfassung-seite">
      <div className="cockpit-kopfzeile">
        <h1 className="seiten-titel">Tätigkeitscodes</h1>
        <span className="cockpit-kopf-hinweis">Stichworte dienen der automatischen Erkennung (kommagetrennt).</span>
        <span className="kopfzeile-aktionen">
          <button type="button" className="btn btn-primary" onClick={() => setOffen({ t: null })}>+ Neuer Code</button>
        </span>
      </div>
      {taetigkeiten.length === 0 && (
        <div className="hinweis-fehler">Noch keine Tätigkeitscodes – bitte zuerst <code>supabase/zeiterfassung-auto-v7.sql</code> im Supabase SQL Editor ausführen.</div>
      )}
      {gruppen.map((g) => (
        <div className="karte" key={g}>
          <h2 className="erfassung-unter-titel">{g}</h2>
          <table className="tabelle">
            <thead><tr><th>Code</th><th>Bezeichnung</th><th>Verrechnung</th><th>Preis-Leistung</th><th>Stichworte</th><th>Status</th></tr></thead>
            <tbody>
              {taetigkeiten.filter((t) => (t.gruppe ?? 'Weitere') === g).map((t) => (
                <tr key={t.id} className={`klickbar ${t.aktiv === false ? 'erfassung-ignoriert' : ''}`} onClick={() => setOffen({ t })}>
                  <td><strong>{t.code}</strong></td>
                  <td>{t.name}</td>
                  <td>{t.intern ? 'Intern' : t.standard_art ? artLabel(t.standard_art) : 'aus Pauschalen'}</td>
                  <td>{leistungName(t.leistung_id)}</td>
                  <td className="text-gedaempft">{t.stichworte ?? ''}</td>
                  <td>{t.aktiv === false ? 'inaktiv' : 'aktiv'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ))}

      {offen && (
        <FormularModal
          titel={offen.t ? `${offen.t.code} ${offen.t.name}` : 'Neuer Tätigkeitscode'}
          startwerte={{
            code: offen.t?.code ?? '', name: offen.t?.name ?? '', gruppe: offen.t?.gruppe ?? '', intern: !!offen.t?.intern,
            standardArt: offen.t?.standard_art ?? '', leistungId: offen.t?.leistung_id ? String(offen.t.leistung_id) : '',
            stichworte: offen.t?.stichworte ?? '', reihenfolge: offen.t?.reihenfolge ?? '', aktiv: offen.t ? offen.t.aktiv !== false : true,
          }}
          felder={[
            { name: 'code', label: 'Code', pflicht: true, halb: true },
            { name: 'gruppe', label: 'Gruppe', halb: true, vorschlaege: gruppen },
            { name: 'name', label: 'Bezeichnung', pflicht: true },
            { name: 'intern', label: 'Interne Tätigkeit (ohne Mandant)', typ: 'checkbox' },
            { name: 'standardArt', label: 'Verrechnung', typ: 'select', leer: false, optionen: [{ wert: '', label: 'aus Pauschalen ableiten' }, ...ZEIT_ARTEN.map((a) => ({ wert: a.wert, label: a.lang }))] },
            { name: 'leistungId', label: 'Leistung im Preiskatalog', typ: 'select', optionen: leistungen.map((l) => ({ wert: String(l.id), label: l.name })) },
            { name: 'stichworte', label: 'Stichworte', typ: 'textarea' },
            { name: 'reihenfolge', label: 'Reihenfolge', typ: 'zahl', halb: true },
            { name: 'aktiv', label: 'Aktiv', typ: 'checkbox', halb: true },
          ]}
          onSpeichern={async (f) => { await api.taetigkeiten.speichern(offen.t?.id ?? null, f); setOffen(null); neuLaden(); }}
          onSchliessen={() => setOffen(null)}
        />
      )}
    </div>
  );
}
