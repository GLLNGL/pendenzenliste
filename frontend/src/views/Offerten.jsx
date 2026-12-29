import { MandantLink } from '../components/Seite.jsx';
import { Fragment, useCallback, useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import api from '../api.js';
import { OFFERT_STATUS, betragMonat, chf } from '../lib/offerte.js';
import { formatiereDatum, heutigesDatumISO } from '../format.js';

const FILTER_SCHLUESSEL = 'offerten-status';

function statusLesen() {
  try { return localStorage.getItem(FILTER_SCHLUESSEL) || ''; } catch { return ''; }
}

// Programm "Offerten" im Modul Preiskalkulation: Liste aller Offerten, Klick oeffnet den Editor.
export default function Offerten() {
  const [offerten, setOfferten] = useState([]);
  const [fehler, setFehler] = useState(null);
  const [status, setStatus] = useState(statusLesen);
  const [suche, setSuche] = useState('');
  const navigate = useNavigate();

  const laden = useCallback(() => {
    api.offerten.liste().then((o) => { setOfferten(o); setFehler(null); }).catch((e) => setFehler(e.message));
  }, []);
  useEffect(() => { laden(); }, [laden]);

  function statusWaehlen(wert) {
    setStatus(wert);
    try { localStorage.setItem(FILTER_SCHLUESSEL, wert); } catch { /* ohne Speicher weiter */ }
  }

  const heute = heutigesDatumISO();
  const [sortierung, setSortierung] = useState({ feld: 'datum', richtung: -1 });

  // Betrag und Ablauf einmal pro Offerte berechnen.
  const zeilen = useMemo(() => offerten.map((o) => {
    const netto = (o.offert_positionen || []).reduce((sum, p) => sum + betragMonat(p), 0);
    const nachRabatt = netto * (1 - Number(o.rabatt_prozent || 0) / 100);
    const offen = ['Entwurf', 'Versendet'].includes(o.status);
    return { o, netto, nachRabatt, offen, abgelaufen: offen && o.gueltig_bis < heute };
  }), [offerten, heute]);

  const anzahl = (st) => zeilen.filter((z) => z.o.status === st).length;

  const begriff = suche.trim().toLowerCase();
  const gefiltert = zeilen.filter((z) => (!status || z.o.status === status)
    && (!begriff || `${z.o.nummer} ${z.o.mandanten?.name ?? ''}`.toLowerCase().includes(begriff)));
  const sichtbar = [...gefiltert].sort((a, b) => {
    const wert = (z) => ({
      datum: z.o.datum ?? '', mandant: (z.o.mandanten?.name ?? '').toLowerCase(), betrag: z.nachRabatt, gueltig: z.o.gueltig_bis ?? '', status: z.o.status,
    })[sortierung.feld];
    const x = wert(a); const y = wert(b);
    return (x < y ? -1 : x > y ? 1 : 0) * sortierung.richtung || b.o.id - a.o.id;
  });

  // Standardansicht (Filter "Alle", Sortierung nach Datum): Abschnitte nach Handlungsbedarf.
  const gruppiert = !status && sortierung.feld === 'datum' && sortierung.richtung === -1;
  const ABSCHNITTE = [
    { id: 'abgelaufen', titel: 'Abgelaufen – nachfassen oder schliessen', ton: 'kritisch', passt: (z) => z.abgelaufen },
    { id: 'versendet', titel: 'Warten auf Antwort', passt: (z) => z.o.status === 'Versendet' && !z.abgelaufen },
    { id: 'entwurf', titel: 'Entwürfe', passt: (z) => z.o.status === 'Entwurf' && !z.abgelaufen },
    { id: 'angenommen', titel: 'Angenommen', passt: (z) => z.o.status === 'Angenommen' },
    { id: 'abgelehnt', titel: 'Abgelehnt', passt: (z) => z.o.status === 'Abgelehnt' },
  ];
  const abschnitte = gruppiert
    ? ABSCHNITTE.map((a) => ({ ...a, zeilen: sichtbar.filter(a.passt) })).filter((a) => a.zeilen.length)
    : [{ id: 'alle', titel: null, zeilen: sichtbar }];
  const summeVon = (liste) => liste.reduce((sum, z) => sum + z.nachRabatt, 0);

  function sortieren(feld) {
    setSortierung((alt) => (alt.feld === feld ? { feld, richtung: -alt.richtung } : { feld, richtung: feld === 'mandant' ? 1 : -1 }));
  }
  const kopf = (feld, text, klasse = '') => (
    <th className={`${klasse} sortierbar`} onClick={() => sortieren(feld)} aria-sort={sortierung.feld === feld ? (sortierung.richtung > 0 ? 'ascending' : 'descending') : 'none'}>
      {text}{sortierung.feld === feld ? (sortierung.richtung > 0 ? ' ▲' : ' ▼') : ''}
    </th>
  );

  return (
    <div className="offerten-seite">
      <div className="cockpit-kopfzeile">
        <h1 className="seiten-titel">Offerten</h1>
        <span className="kopfzeile-aktionen">
          <button type="button" className="btn btn-primary" onClick={() => navigate('/offerten/neu')}>+ Neue Offerte</button>
        </span>
      </div>

      <div className="filter-leiste offerten-filter">
        <input type="search" placeholder="Suche Nr. oder Mandant" value={suche} onChange={(e) => setSuche(e.target.value)} />
        <div className="status-chips" role="group" aria-label="Status">
          <button type="button" className={`status-chip ${status === '' ? 'aktiv' : ''}`} onClick={() => statusWaehlen('')}>Alle <span>{zeilen.length}</span></button>
          {OFFERT_STATUS.map((st) => (
            <button type="button" key={st} className={`status-chip ${status === st ? 'aktiv' : ''}`} onClick={() => statusWaehlen(st)}>{st} <span>{anzahl(st)}</span></button>
          ))}
        </div>
      </div>

      {fehler && (
        <div className="hinweis-fehler">
          Fehler beim Laden: {fehler}
          {/relation|does not exist|schema cache/i.test(fehler) && ' – ist die Schema-Erweiterung (supabase/schema.sql) schon ausgeführt?'}
        </div>
      )}

      <div className="karte">
        <table className="tabelle offerten-tabelle">
          <thead>
            <tr>
              {kopf('mandant', 'Mandant / Offerte')}{kopf('status', 'Status')}{kopf('betrag', 'CHF pro Monat', 'zahl')}{kopf('datum', 'Datum')}{kopf('gueltig', 'Gültig bis')}
            </tr>
          </thead>
          <tbody>
            {abschnitte.map((ab) => (
              <Fragment key={ab.id}>
                {ab.titel && (
                  <tr className={`offerten-abschnitt ${ab.ton ?? ''}`}>
                    <td colSpan={5}>{ab.titel} <span>{ab.zeilen.length}</span>{ab.id !== 'abgelehnt' && <span className="offerten-abschnitt-summe">{chf(summeVon(ab.zeilen))} pro Monat</span>}</td>
                  </tr>
                )}
                {ab.zeilen.map(({ o, nachRabatt, netto, abgelaufen }) => (
                  <tr key={o.id} className="klickbar" onClick={() => navigate(`/offerten/${o.id}`)}>
                    <td>
                      <div className="offerte-mandant">
                        <MandantLink id={o.mandant_id} name={o.mandanten?.name} reiter="offerten" />
                        {o.mandanten?.potenziell && <> <span className="tag-potenziell">pot.</span></>}
                      </div>
                      <div className="offerte-unter">{o.nummer}{o.mitarbeitende?.name ? ` · ${o.mitarbeitende.name}` : ''}</div>
                    </td>
                    <td><span className={`offert-status offert-status-${o.status.toLowerCase()}`}>{o.status}</span></td>
                    <td className="zahl">
                      <strong>{chf(nachRabatt).replace('CHF ', '')}</strong>
                      {Number(o.rabatt_prozent) > 0 && <div className="offerte-unter" title={`Netto ${chf(netto)}`}>–{Number(o.rabatt_prozent)} % Rabatt</div>}
                    </td>
                    <td>{formatiereDatum(o.datum)}</td>
                    <td className={abgelaufen ? 'text-ueberfaellig' : ''}>{formatiereDatum(o.gueltig_bis)}{abgelaufen ? <div className="offerte-unter">abgelaufen</div> : null}</td>
                  </tr>
                ))}
              </Fragment>
            ))}
            {sichtbar.length === 0 && !fehler && (
              <tr><td colSpan={5} className="leer-hinweis">{offerten.length ? 'Keine Offerten für diesen Filter.' : 'Noch keine Offerten – «+ Neue Offerte» oben rechts.'}</td></tr>
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}
