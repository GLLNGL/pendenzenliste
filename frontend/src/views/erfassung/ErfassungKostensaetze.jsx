import { useEffect, useState } from 'react';
import api from '../../api.js';
import FormularModal from '../../components/FormularModal.jsx';
import { formatiereDatum, heutigesDatumISO } from '../../format.js';
import { kostensatzZeile } from '../../lib/controlling.js';
import { chf, SqlHinweis } from './controllingTeile.jsx';

// Programm "Interne Kostensaetze" (Spez. 10): Pensum, Vollzeit-Wochenstunden, Vollkostensatz und
// Mindestverkaufsansatz pro Person, jeweils mit Gueltigkeit. Nur intern (Wirtschaftlichkeit).
export default function ErfassungKostensaetze() {
  const heute = heutigesDatumISO();
  const [saetze, setSaetze] = useState(null);
  const [personen, setPersonen] = useState([]);
  const [fehler, setFehler] = useState(null);
  const [sqlFehlt, setSqlFehlt] = useState(false);
  const [offen, setOffen] = useState(null);
  const [version, setVersion] = useState(0);

  useEffect(() => {
    Promise.all([api.kostensaetze.liste(), api.mitarbeitende.liste()]).then(([s, p]) => {
      setSaetze(s); setPersonen(p); setFehler(null);
    }).catch((e) => {
      if (/kostensaetze|schema cache/i.test(e.message)) { setSqlFehlt(true); setSaetze([]); } else setFehler(e.message);
      api.mitarbeitende.liste().then(setPersonen).catch(() => {});
    });
  }, [version]);

  const neuLaden = () => setVersion((v) => v + 1);
  const name = (id) => personen.find((p) => p.id === id)?.name ?? '–';

  return (
    <div className="erfassung-seite">
      <div className="cockpit-kopfzeile">
        <h1 className="seiten-titel">Interne Kostensätze</h1>
        <span className="cockpit-kopf-hinweis">Nur für die Wirtschaftlichkeit – erscheinen nie in Rapporten oder Offerten. Neuer Satz = neue Zeile mit «Gültig ab»; frühere Monate rechnen mit dem alten Satz.</span>
        <span className="kopfzeile-aktionen">
          <button type="button" className="btn btn-primary" disabled={sqlFehlt} onClick={() => setOffen({ s: null })}>+ Neuer Satz</button>
        </span>
      </div>
      {sqlFehlt && <SqlHinweis />}
      {fehler && <div className="hinweis-fehler">{fehler}</div>}

      {saetze && (
        <div className="karte">
          <h2 className="erfassung-unter-titel">Heute gültig</h2>
          <table className="tabelle">
            <thead><tr><th>Person</th><th className="zahl">Pensum</th><th className="zahl">Vollzeit h/Woche</th><th className="zahl">Soll h/Woche</th><th className="zahl">Kostensatz CHF/h</th><th className="zahl">Mindestansatz CHF/h</th></tr></thead>
            <tbody>
              {personen.filter((p) => p.aktiv).map((p) => {
                const k = kostensatzZeile(saetze, p.id, heute);
                return (
                  <tr key={p.id}>
                    <td>{p.name}</td>
                    {k ? (
                      <>
                        <td className="zahl">{Number(k.pensum)} %</td>
                        <td className="zahl">{Number(k.vollzeit_stunden_woche)}</td>
                        <td className="zahl">{(Number(k.vollzeit_stunden_woche) * Number(k.pensum) / 100).toLocaleString('de-CH', { maximumFractionDigits: 1 })}</td>
                        <td className="zahl"><strong>{chf(k.kostensatz)}</strong></td>
                        <td className="zahl">{chf(k.mindestansatz)}</td>
                      </>
                    ) : <td colSpan={5} className="text-gedaempft">kein gültiger Satz – Zeit dieser Person fehlt in den Personalkosten</td>}
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      {saetze && saetze.length > 0 && (
        <div className="karte">
          <h2 className="erfassung-unter-titel">Verlauf</h2>
          <table className="tabelle">
            <thead><tr><th>Person</th><th>Gültig ab</th><th>Gültig bis</th><th className="zahl">Pensum</th><th className="zahl">Vollzeit h/Woche</th><th className="zahl">Kostensatz</th><th className="zahl">Mindestansatz</th><th>Notiz</th></tr></thead>
            <tbody>
              {saetze.map((s) => (
                <tr key={s.id} className="klickbar" onClick={() => setOffen({ s })}>
                  <td>{name(s.mitarbeiter_id)}</td>
                  <td>{formatiereDatum(s.gueltig_ab)}</td>
                  <td>{s.gueltig_bis ? formatiereDatum(s.gueltig_bis) : 'unbefristet'}</td>
                  <td className="zahl">{Number(s.pensum)} %</td>
                  <td className="zahl">{Number(s.vollzeit_stunden_woche)}</td>
                  <td className="zahl">{chf(s.kostensatz)}</td>
                  <td className="zahl">{chf(s.mindestansatz)}</td>
                  <td className="text-gedaempft">{s.notiz ?? ''}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {offen && (
        <FormularModal
          titel={offen.s ? `Kostensatz ${name(offen.s.mitarbeiter_id)}` : 'Neuer Kostensatz'}
          startwerte={{
            mitarbeiterId: offen.s ? String(offen.s.mitarbeiter_id) : '', gueltigAb: offen.s?.gueltig_ab ?? heute, gueltigBis: offen.s?.gueltig_bis ?? '',
            pensum: offen.s?.pensum ?? 100, vollzeitStundenWoche: offen.s?.vollzeit_stunden_woche ?? 42,
            kostensatz: offen.s?.kostensatz ?? '', mindestansatz: offen.s?.mindestansatz ?? '', notiz: offen.s?.notiz ?? '',
          }}
          felder={[
            { name: 'mitarbeiterId', label: 'Person', typ: 'select', pflicht: true, optionen: personen.map((p) => ({ wert: String(p.id), label: p.name })) },
            { name: 'gueltigAb', label: 'Gültig ab', typ: 'datum', pflicht: true, halb: true },
            { name: 'gueltigBis', label: 'Gültig bis', typ: 'datum', halb: true, hinweis: 'Leer = unbefristet. Den bisherigen Satz beenden statt ändern.' },
            { name: 'pensum', label: 'Pensum %', typ: 'zahl', halb: true },
            { name: 'vollzeitStundenWoche', label: 'Vollzeit Std./Woche', typ: 'zahl', halb: true },
            { name: 'kostensatz', label: 'Interner Vollkostensatz CHF/h', typ: 'zahl', pflicht: true, halb: true, schritt: '0.01' },
            { name: 'mindestansatz', label: 'Mindestverkaufsansatz CHF/h', typ: 'zahl', halb: true, schritt: '0.01' },
            { name: 'notiz', label: 'Notiz', typ: 'text' },
          ]}
          onSpeichern={async (f) => { await api.kostensaetze.speichern(offen.s?.id ?? null, f); setOffen(null); neuLaden(); }}
          onLoeschen={offen.s ? async () => { await api.kostensaetze.loeschen(offen.s.id); setOffen(null); neuLaden(); } : undefined}
          loeschenText="Diesen Kostensatz löschen? Monate, in denen er galt, haben danach keine Personalkosten mehr – zum Ändern besser «Gültig bis» setzen und einen neuen Satz erfassen."
          onSchliessen={() => setOffen(null)}
        />
      )}
    </div>
  );
}
