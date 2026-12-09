import { forwardRef } from 'react';
import { formatiereDatum } from '../format.js';
import { chf } from '../lib/offerte.js';
import { stundenText, extraGruppen } from '../lib/rapport.js';
import { Fragment } from 'react';

const LOGO = `${import.meta.env.BASE_URL}logo-est-controlling.png`;

// Detailrapport als A4-Seite(n), im gleichen Erscheinungsbild wie die Offerte. Vorschau, Druck
// und PDF verwenden dieses Dokument.
const RapportDokument = forwardRef(function RapportDokument({ kopf, daten, mandant, bearbeiter, firma, texte, pendenzen = [] }, ref) {
  const absender = [firma.firma, firma.strasse, firma.plzOrt].filter(Boolean).join('  •  ');
  const plzOrt = [mandant?.plz, mandant?.ort].filter(Boolean).join(' ');
  // Nur die zusaetzlichen Arbeiten (Extra) gehen an den Kunden. Pauschal-Zeit dient intern der
  // Plausibilisierung und steht im Editor, nicht im Dokument.
  const { extra, summen } = daten;
  // Eine Position pro Projekt/Pendenz, darunter die einzelnen Schritte (auch ueber mehrere Tage).
  const gruppen = extraGruppen(extra, pendenzen);

  return (
    <div className="offerte-dokument rapport-dokument" ref={ref}>
      <div className="od-kopf">
        <div className="od-absender">{absender}</div>
        <img className="od-logo" src={LOGO} alt={firma.firma || 'Logo'} />
      </div>

      <div className="od-adressblock">
        <div className="od-empfaenger">
          <div className="od-empfaenger-firma">{mandant?.name}</div>
          {mandant?.ansprechperson && <div>{mandant.ansprechperson}</div>}
          {mandant?.strasse && <div>{mandant.strasse}</div>}
          {plzOrt && <div>{plzOrt}</div>}
        </div>
        <table className="od-info">
          <tbody>
            <tr><td>Rapport-Nr.</td><td>{kopf.nummer}</td></tr>
            <tr><td>Datum</td><td>{formatiereDatum(kopf.datum)}</td></tr>
            <tr><td>Zeitraum</td><td>{formatiereDatum(kopf.von)} – {formatiereDatum(kopf.bis)}</td></tr>
            {mandant?.kunden_nr && <tr><td>Kunden-Nr.</td><td>{mandant.kunden_nr}</td></tr>}
            {kopf.rechnung_nr && <tr><td>Rechnung</td><td>{kopf.rechnung_nr}</td></tr>}
            {bearbeiter && <tr><td>Bearbeiter</td><td>{bearbeiter}</td></tr>}
          </tbody>
        </table>
      </div>

      <div className="od-titel">Detailrapport</div>
      {firma.untertitel && <div className="od-untertitel">{firma.untertitel}</div>}
      {texte.einleitung && <p className="rd-text">{texte.einleitung}</p>}

      <div className="od-zwischentitel rd-abschnitt">Zusätzliche Arbeiten</div>
      {extra.length === 0 && <p className="rd-text">Keine zusätzlichen Arbeiten in diesem Zeitraum.</p>}
      {extra.length > 0 && (
        <>
          {texte.hinweisExtra && <p className="rd-hinweis">{texte.hinweisExtra}</p>}
          <table className="od-positionen rd-tabelle">
            <thead><tr><th className="rd-datum">Datum</th><th>Tätigkeit</th><th className="od-zahl rd-zeit">Zeit</th><th className="od-zahl rd-ansatz">Ansatz CHF</th><th className="od-zahl rd-betrag">Betrag CHF</th></tr></thead>
            <tbody>
              {gruppen.map((g) => {
                const betragZelle = (x) => chf(x).replace('CHF ', '');
                // Eintraege ohne Projekt/Pendenz und ohne Wiederholung: einzelne Zeile. Sonst immer:
                // Projekt als Ueberschrift, die Taetigkeiten darunter als Zeilen.
                if (!g.projekt && g.zeilen.length === 1) {
                  const z = g.zeilen[0];
                  return (
                    <tr key={g.schluessel}>
                      <td>{formatiereDatum(z.datum)}</td><td>{z.text || g.titel}</td><td className="od-zahl">{stundenText(z.minuten)}</td>
                      <td className="od-zahl">{betragZelle(z.ansatz)}</td><td className="od-zahl">{betragZelle(z.betrag)}</td>
                    </tr>
                  );
                }
                return (
                  <Fragment key={g.schluessel}>
                    <tr className="rd-gruppe">
                      <td></td><td>{g.titel}</td><td className="od-zahl">{stundenText(g.minuten)}</td>
                      <td className="od-zahl">{g.ansatz != null ? betragZelle(g.ansatz) : ''}</td><td className="od-zahl">{betragZelle(g.betrag)}</td>
                    </tr>
                    {g.zeilen.map((z) => (
                      <tr key={z.id} className="rd-sub">
                        <td>{formatiereDatum(z.datum)}</td><td>{z.text}</td><td className="od-zahl">{stundenText(z.minuten)}</td>
                        <td className="od-zahl">{g.ansatz == null ? betragZelle(z.ansatz) : ''}</td><td className="od-zahl">{g.ansatz == null ? betragZelle(z.betrag) : ''}</td>
                      </tr>
                    ))}
                  </Fragment>
                );
              })}
            </tbody>
          </table>
          <table className="od-totale rd-summe">
            <tbody>
              <tr className="od-fett od-linie-dick"><td>Total zusätzliche Arbeiten (exkl. MWST)</td><td className="od-zahl">{stundenText(summen.minutenExtra)}</td><td className="od-zahl rd-betrag">{chf(summen.betragExtra)}</td></tr>
              <tr>
                <td>{kopf.mwst_pflichtig ? `zzgl. MWST (${Number(kopf.mwst_satz).toLocaleString('de-CH')}%)` : 'MWST nicht anwendbar'}</td>
                <td></td><td className="od-zahl">{chf(summen.mwst)}</td>
              </tr>
              <tr className="od-fett od-linie od-total"><td>Total zusätzliche Arbeiten inkl. MWST</td><td></td><td className="od-zahl">{chf(summen.total)}</td></tr>
            </tbody>
          </table>
        </>
      )}

      {kopf.bemerkung && <p className="rd-text rd-bemerkung">{kopf.bemerkung}</p>}
      {texte.schlusssatz && <p className="od-schluss">{texte.schlusssatz}</p>}
      <div className="od-fuss">{[firma.firma, firma.slogan].filter(Boolean).join('  |  ')}</div>
    </div>
  );
});

export default RapportDokument;
