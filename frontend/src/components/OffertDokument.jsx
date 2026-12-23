import { forwardRef } from 'react';
import { dokumentZeilen, totale, textErsetzen, chf, aufgabenteilungZeilen } from '../lib/offerte.js';
import { formatiereDatum } from '../format.js';

const LOGO = `${import.meta.env.BASE_URL}logo-est-controlling.png`;

function menge(z) {
  if (z === '' || z == null) return '';
  return Number(z).toLocaleString('de-CH', { maximumFractionDigits: 2 });
}

// Die Offerte als A4-Seite im Layout des bisherigen Excel-Blatts "Angebot". Wird in der
// Vorschau, beim Drucken und fuer das PDF (E-Mail-Anhang) identisch verwendet.
const OffertDokument = forwardRef(function OffertDokument({ offerte, positionen, mandant, bearbeiter, firma, texte, zusatzSatz }, ref) {
  // Offerte pro Jahr (z.B. Steuererklaerung Privatperson): Betraege x 12, ohne Monatspauschale-Texte.
  const proJahr = offerte.periode === 'jahr';
  const f = proJahr ? 12 : 1;
  const { leistungen, lizenzen } = dokumentZeilen(positionen);
  for (const z of [...leistungen, ...lizenzen]) z.gPreis *= f;
  const t0 = totale(positionen, offerte);
  const t = { netto: t0.netto * f, rabatt: t0.rabatt * f, nettoNachRabatt: t0.nettoNachRabatt * f, mwst: t0.mwst * f, total: t0.total * f };
  const aufgabe = aufgabenteilungZeilen(texte.aufgabenteilung);
  const gueltigBis = formatiereDatum(offerte.gueltig_bis);
  const konditionen = (texte.konditionen || []).filter((k) => !proJahr || !/monat/i.test(k));
  if (proJahr) konditionen.unshift('Die Preise verstehen sich pro Jahr bzw. pro Steuerperiode.');
  if (positionen.some((p) => /^Steuererklärung (Einzelperson|Ehepaar)/.test(p.bezeichnung || ''))) {
    konditionen.push('Der Grundpreis gilt für einfache Steuerverhältnisse mit üblichen Abzügen; der definitive Preis richtet sich nach dem Umfang der Steuererklärung.');
    konditionen.push(`Bearbeitungszeit standardmässig 6 Wochen nach Eingang der vollständigen Unterlagen. Nicht vorhersehbarer Zusatzaufwand wird mit CHF ${Math.round(Number(zusatzSatz) || 180)}.– pro Stunde verrechnet.`);
  }
  if (Number(offerte.skonto_prozent) > 0) {
    konditionen.push(`Bei Zahlung innert ${offerte.skonto_tage || 10} Tagen gewähren wir ${menge(offerte.skonto_prozent)} % Skonto.`);
  }
  konditionen.push(`Dieses Angebot ist gültig bis ${gueltigBis}.`);
  const absender = [firma.firma, firma.strasse, firma.plzOrt].filter(Boolean).join('  •  ');
  const plzOrt = [mandant?.plz, mandant?.ort].filter(Boolean).join(' ');

  const zeile = (z) => (
    <tr key={z.pos} className={z.art === 'gruppe' ? 'od-thema' : z.art === 'unter' ? 'od-unter' : undefined}>
      <td className="od-pos">{z.pos}</td>
      <td>{z.bezeichnung}</td>
      <td className="od-zahl">{menge(z.menge)}</td>
      <td>{z.einheit}</td>
      <td className="od-zahl">{z.ePreis == null ? '' : chf(z.ePreis)}</td>
      <td className="od-zahl">{chf(z.gPreis)}</td>
    </tr>
  );

  return (
    <div className="offerte-dokument" ref={ref}>
      <div className="od-seite1">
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
            <tr><td>Angebot-Nr.</td><td>{offerte.nummer}</td></tr>
            <tr><td>Datum</td><td>{formatiereDatum(offerte.datum)}</td></tr>
            <tr><td>Gültig bis</td><td>{gueltigBis}</td></tr>
            {mandant?.kunden_nr && <tr><td>Kunden-Nr.</td><td>{mandant.kunden_nr}</td></tr>}
            {bearbeiter && <tr><td>Bearbeiter</td><td>{bearbeiter}</td></tr>}
          </tbody>
        </table>
      </div>

      <div className="od-titel">Angebot{offerte.nummer ? ` Nr. ${offerte.nummer}` : ''}</div>

      <div className="od-abschnitt">Übersicht</div>
      <table className="od-uebersicht">
        <thead><tr><th>Leistungsbereich</th><th className="od-zahl">{proJahr ? 'CHF pro Jahr' : 'CHF pro Monat'}</th></tr></thead>
        <tbody>
          {[...leistungen, ...lizenzen].filter((z) => z.art === 'gruppe').map((z) => (
            <tr key={z.pos}><td>{z.pos} {z.bezeichnung}</td><td className="od-zahl">{chf(z.gPreis).replace('CHF ', '')}</td></tr>
          ))}
        </tbody>
      </table>
      <table className="od-totale">
        <tbody>
          <tr className="od-fett od-linie-dick"><td>Netto {proJahr ? 'pro Jahr' : 'pro Monat'} (exkl. MWST)</td><td className="od-zahl">{chf(t.netto)}</td></tr>
          {t.rabatt > 0 && <tr><td>Rabatt ({menge(offerte.rabatt_prozent)}%)</td><td className="od-zahl">{chf(-t.rabatt)}</td></tr>}
          {t.rabatt > 0 && <tr className="od-fett od-linie"><td>Netto nach Rabatt (exkl. MWST)</td><td className="od-zahl">{chf(t.nettoNachRabatt)}</td></tr>}
          <tr>
            <td>{offerte.mwst_pflichtig ? `zzgl. MWST (${menge(offerte.mwst_satz)}%)` : 'MWST nicht anwendbar (nicht MWST-pflichtig)'}</td>
            <td className="od-zahl">{chf(t.mwst)}</td>
          </tr>
          <tr className="od-fett od-linie od-total"><td>Total inkl. MWST</td><td className="od-zahl">{chf(t.total)}</td></tr>
        </tbody>
      </table>

      <div className="od-konditionen-titel">Konditionen</div>
      <ul className="od-konditionen">
        {konditionen.map((k) => <li key={k}>{textErsetzen(k, { gueltigBis })}</li>)}
      </ul>

      {texte.schlusssatz && <p className="od-schluss">{texte.schlusssatz}</p>}
      </div>

      <div className="od-seite2">
      <div className="od-kopf">
        <div className="od-absender">{absender}<br /><strong>Angebot{offerte.nummer ? ` Nr. ${offerte.nummer}` : ''}</strong>{mandant?.name ? ` · ${mandant.name}` : ''}</div>
        <img className="od-logo" src={LOGO} alt={firma.firma || 'Logo'} />
      </div>
      <div className="od-abschnitt">Leistungen im Detail</div>
      <table className="od-positionen">
        <thead>
          <tr><th className="od-pos">Pos.</th><th>Bezeichnung</th><th className="od-zahl">Menge</th><th>Einh.</th><th className="od-zahl">E-Preis CHF</th><th className="od-zahl">{proJahr ? 'CHF/Jahr' : 'CHF/Mt.'}</th></tr>
        </thead>
        <tbody>
          {leistungen.map(zeile)}
          {leistungen.length === 0 && <tr><td colSpan={6} className="od-leer">Noch keine Dienstleistungen.</td></tr>}
        </tbody>
      </table>

      {lizenzen.length > 0 && (
        <>
          <table className="od-positionen od-ohne-kopf">
            <tbody>{lizenzen.map(zeile)}</tbody>
          </table>
        </>
      )}


      {!proJahr && positionen.some((p) => p.turnus === 'jaehrlich') && (
        <p className="od-hinweis">Jährliche Leistungen sind auf zwölf Monate verteilt. Rundungsdifferenzen sind möglich.</p>
      )}

      {aufgabe.length > 0 && (
        <>
          <div className="od-abschnitt">Aufgabenteilung</div>
          <table className="od-uebersicht od-aufgaben">
            <thead><tr><th>{mandant?.name}</th><th>{firma.firma}</th></tr></thead>
            <tbody>{aufgabe.map((z, i) => <tr key={i}><td>{z[0]}</td><td>{z[1]}</td></tr>)}</tbody>
          </table>
        </>
      )}

      <div className="od-abschnitt">Auftragsbestätigung</div>
      <p>{mandant?.name ? `Die ${mandant.name}` : 'Der Auftraggeber'} nimmt das Angebot{offerte.nummer ? ` Nr. ${offerte.nummer}` : ''} an.</p>
      <div className="od-unterschriften">
        <div>Ort, Datum</div>
        <div>Unterschrift</div>
      </div>

      </div>

      <div className="od-fuss">{[firma.firma, firma.slogan].filter(Boolean).join('  |  ')}</div>
    </div>
  );
});

export default OffertDokument;
