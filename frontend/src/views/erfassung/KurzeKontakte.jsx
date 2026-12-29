import { Fragment, useEffect, useMemo, useState } from 'react';
import api from '../../api.js';
import { MandantLink, SeitenKopf } from '../../components/Seite.jsx';
import { aufZeitAenderungHoeren } from '../../events.js';
import { heutigesDatumISO } from '../../format.js';
import { KANAELE, kontakteAuswerten } from '../../lib/kontakt.js';
import { formatiereStundenSumme } from '../../lib/zeit.js';

const h = (min) => (min ? formatiereStundenSumme(min) : '–');

// Auswertung "Kurze Kontakte": wie viel Zeit (und wie viele Anrufe/Nachrichten) pro Mandant und Kanal im Jahr.
export default function KurzeKontakte() {
  const heute = heutigesDatumISO();
  const jahrHeute = Number(heute.slice(0, 4));
  const [jahr, setJahr] = useState(jahrHeute);
  const [eintraege, setEintraege] = useState(null);
  const [fehler, setFehler] = useState(null);
  const [offen, setOffen] = useState(null);

  useEffect(() => {
    let aktiv = true;
    const laden = () => api.zeit.liste({ von: `${jahr}-01-01`, bis: `${jahr}-12-31` })
      .then((l) => { if (aktiv) { setEintraege(l); setFehler(null); } })
      .catch((e) => { if (aktiv) setFehler(e.message); });
    laden();
    const ab = aufZeitAenderungHoeren(laden);
    return () => { aktiv = false; ab(); };
  }, [jahr]);

  const { zeilen, summe } = useMemo(() => kontakteAuswerten(eintraege ?? []), [eintraege]);
  const kontakte = (mandantId) => (eintraege ?? [])
    .filter((e) => (e.mandant_id ?? 'intern') === mandantId && KANAELE.some((k) => k.code === e.taetigkeiten?.code))
    .sort((a, b) => (a.datum < b.datum ? 1 : -1));
  const jahre = [jahrHeute, jahrHeute - 1, jahrHeute - 2, jahrHeute - 3];

  return (
    <div className="erfassung-seite">
      <SeitenKopf
        titel="Kurze Kontakte"
        untertitel="Wie viel Zeit gehen für Telefonate, WhatsApp/SMS und kurze Mails pro Mandant drauf?"
        aktionen={<select value={jahr} onChange={(e) => setJahr(Number(e.target.value))} aria-label="Jahr">{jahre.map((j) => <option key={j} value={j}>{j}</option>)}</select>}
      />
      {fehler && <div className="hinweis-fehler">{fehler}</div>}
      {!eintraege && !fehler && <p>Laden …</p>}
      {eintraege && (
        <div className="karte">
          <table className="tabelle kontakte-tabelle">
            <thead>
              <tr>
                <th>Mandant</th>
                {KANAELE.map((k) => <th key={k.code} className="zahl"><span aria-hidden="true">{k.symbol}</span> {k.kurz}</th>)}
                <th className="zahl">Total</th>
              </tr>
            </thead>
            <tbody>
              {zeilen.map((z) => (
                <Fragment key={z.mandantId}>
                  <tr className="klickbar" onClick={() => setOffen(offen === z.mandantId ? null : z.mandantId)}>
                    <td><span className="zv-pfeil">{offen === z.mandantId ? '▾' : '▸'}</span> {z.mandantId === 'intern' ? z.name : <MandantLink id={z.mandantId} name={z.name} />}</td>
                    {KANAELE.map((k) => (
                      <td key={k.code} className="zahl">
                        {z.kanaele[k.code].n ? <>{h(z.kanaele[k.code].minuten)} <span className="text-gedaempft">· {z.kanaele[k.code].n}×</span></> : <span className="text-gedaempft">–</span>}
                      </td>
                    ))}
                    <td className="zahl"><strong>{h(z.total.minuten)}</strong> <span className="text-gedaempft">· {z.total.n}×</span></td>
                  </tr>
                  {offen === z.mandantId && (
                    <tr className="controlling-detail-zeile"><td colSpan={KANAELE.length + 2}>
                      <table className="tabelle zv-eintraege">
                        <thead><tr><th>Datum</th><th>Wie</th><th>Notiz</th><th className="zahl">Dauer</th></tr></thead>
                        <tbody>
                          {kontakte(z.mandantId).map((e) => (
                            <tr key={e.id}>
                              <td>{e.datum.split('-').reverse().join('.')}</td>
                              <td>{e.taetigkeiten?.name}</td>
                              <td>{(e.beschreibung ?? '').replace(/^[^:]+:\s*/, '')}</td>
                              <td className="zahl">{h(e.minuten)}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </td></tr>
                  )}
                </Fragment>
              ))}
              {zeilen.length === 0 && (
                <tr><td colSpan={KANAELE.length + 2} className="leer-hinweis">
                  Für {jahr} sind noch keine kurzen Kontakte erfasst. Mit dem Knopf «☎ Kurzer Kontakt» links unten (Taste K) erfasst du einen Anruf oder eine Nachricht in wenigen Sekunden.
                </td></tr>
              )}
            </tbody>
            {zeilen.length > 0 && (
              <tfoot>
                <tr>
                  <td><strong>Alle Mandanten</strong></td>
                  {KANAELE.map((k) => <td key={k.code} className="zahl"><strong>{h(summe.kanaele[k.code].minuten)}</strong> <span className="text-gedaempft">· {summe.kanaele[k.code].n}×</span></td>)}
                  <td className="zahl"><strong>{h(summe.total.minuten)}</strong> <span className="text-gedaempft">· {summe.total.n}×</span></td>
                </tr>
              </tfoot>
            )}
          </table>
        </div>
      )}
    </div>
  );
}
