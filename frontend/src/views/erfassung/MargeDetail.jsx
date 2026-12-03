import api from '../../api.js';
import FormularModal from '../../components/FormularModal.jsx';
import { formatiereDatum, heutigesDatumISO } from '../../format.js';
import { AmpelMarke, Anteilsbalken, chf, monatLabel, prozent, stunden } from './controllingTeile.jsx';

// Nachkalkulation eines Mandats -- gemeinsam fuer Mandate & Marge und die Mandantenakte.

const STUFE_SYMBOL = { kritisch: '▲', warnung: '!', info: 'i' };

export function Hinweisliste({ hinweise }) {
  if (!hinweise.length) return <p className="text-gedaempft">Keine Auffälligkeiten.</p>;
  return (
    <ul className="controlling-hinweise">
      {hinweise.map((h) => (
        <li key={h.typ} className={`controlling-hinweis-${h.stufe}`}>
          <span className="controlling-hinweis-symbol" aria-hidden="true">{STUFE_SYMBOL[h.stufe]}</span>
          {h.text} <span className="controlling-hinweis-art">{h.art}</span>
        </li>
      ))}
    </ul>
  );
}

export function Rechnung({ z }) {
  const zeile = (label, wert, { fett = false, minus = false, hinweis } = {}) => (
    <tr className={fett ? 'controlling-summe' : ''}>
      <td>{label}{hinweis && <span className="text-gedaempft"> · {hinweis}</span>}</td>
      <td className="zahl">{minus && wert ? '− ' : ''}{chf(wert)}</td>
    </tr>
  );
  return (
    <table className="tabelle controlling-rechnung">
      <tbody>
        {zeile('Pauschalhonorar', z.honorarPauschal)}
        {zeile('Separat verrechenbare Zusatzleistungen', z.zusatz, { hinweis: z.zusatzOffen ? `davon offen ${chf(z.zusatzOffen)}` : null })}
        {zeile('Verrechnete Lizenzen', z.lizenzUmsatz)}
        {zeile('Mandatsumsatz', z.umsatz, { fett: true })}
        {zeile('Personalkosten', z.personalkosten, { minus: true, hinweis: `${stunden(z.minuten)} × interner Kostensatz` })}
        {zeile('Effektive Lizenzkosten', z.lizenzKosten, { minus: true })}
        {zeile('Weitere direkte Kosten', z.weitereKosten, { minus: true })}
        {zeile('Mandatskosten', z.kosten, { fett: true })}
        {zeile('Kalkulatorischer Mandatsgewinn', z.gewinn, { fett: true, hinweis: `Gesamtmarge ${prozent(z.marge)}` })}
        <tr><td colSpan={2} className="controlling-trenner" /></tr>
        {zeile('Dienstleistungshonorar (ohne Lizenzen)', z.dienstUmsatz)}
        {zeile('Dienstleistungsgewinn', z.dienstGewinn, { hinweis: `Marge ${prozent(z.dienstMarge)} · Ziel ${z.zielmarge} %` })}
        {zeile('Lizenzergebnis', z.lizenzErgebnis)}
        {zeile('Realisierter Stundenansatz', z.realisierterSatz, { hinweis: 'Dienstleistungshonorar ÷ Stunden' })}
        {zeile(`Erforderliches Honorar für ${z.zielmarge} %`, z.erforderlichesHonorar, { hinweis: z.honorarLuecke > 0 ? `fehlen ${chf(z.honorarLuecke)}` : (z.ohneKostensatzMinuten > 0 ? 'unvollständig – Kostensatz fehlt' : 'erreicht') })}
        {zeile('Erforderliche Pauschale pro Monat', z.erforderlichePauschaleMonat, { hinweis: `heute ${chf(z.pauschaleMonat)}` })}
        {z.kulanzWert > 0 && zeile('Kalkulatorischer Wert Kulanzleistungen', z.kulanzWert, { hinweis: 'nicht verrechnet' })}
      </tbody>
    </table>
  );
}

export function MargeDetail({ z, onKosten, onPauschale }) {
  const maxStd = Math.max(...z.verlauf.map((v) => v.minuten), 1);
  return (
    <div className="controlling-detail">
      <div className="controlling-detail-spalte">
        <h3 className="erfassung-unter-titel">Nachkalkulation</h3>
        {z.ohneKostensatzMinuten > 0 && <div className="hinweis-fehler">{stunden(z.ohneKostensatzMinuten)} ohne gültigen Kostensatz – Personalkosten zu tief.</div>}
        <Rechnung z={z} />
        {onPauschale && (
          <div className="marge-aktionen">
            <button type="button" className={`btn-klein ${z.honorarLuecke > 0 ? 'btn-klein-primaer' : ''}`} onClick={onPauschale}>Pauschale anpassen</button>
            {z.honorarLuecke > 0 && <span className="text-gedaempft">Für {z.zielmarge} % nötig: CHF {chf(z.erforderlichePauschaleMonat)}/Mt.</span>}
          </div>
        )}
        <h3 className="erfassung-unter-titel">Hinweise</h3>
        <Hinweisliste hinweise={z.hinweise} />
      </div>
      <div className="controlling-detail-spalte">
        <h3 className="erfassung-unter-titel">Rollierend</h3>
        <table className="tabelle">
          <thead><tr><th>Zeitraum</th><th className="zahl">Stunden</th><th className="zahl">Umsatz DL</th><th className="zahl">Kosten</th><th>Marge DL</th></tr></thead>
          <tbody>
            {[3, 6, 12].map((n) => {
              const r = z.rollierend[n];
              return (
                <tr key={n}><td>{n} Monate</td><td className="zahl">{stunden(r.minuten)}</td><td className="zahl">{chf(r.dienstUmsatz, { ohneRappen: true })}</td>
                  <td className="zahl">{chf(r.kosten, { ohneRappen: true })}</td><td><AmpelMarke ampel={r.ampel} marge={r.dienstMarge} /></td></tr>
              );
            })}
          </tbody>
        </table>
        <h3 className="erfassung-unter-titel">Verlauf 12 Monate</h3>
        <table className="tabelle controlling-verlauf">
          <thead><tr><th>Monat</th><th>Stunden</th><th className="zahl">Umsatz DL</th><th className="zahl">Kosten</th><th>Marge DL</th></tr></thead>
          <tbody>
            {z.verlauf.map((v) => (
              <tr key={v.monat}>
                <td>{monatLabel(v.monat)}</td>
                <td><Anteilsbalken wert={v.minuten} max={maxStd} titel={`${monatLabel(v.monat)}: ${stunden(v.minuten)}`} /> {stunden(v.minuten)}</td>
                <td className="zahl">{chf(v.dienstUmsatz, { ohneRappen: true })}</td>
                <td className="zahl">{chf(v.kosten, { ohneRappen: true })}</td>
                <td><AmpelMarke ampel={v.ampel} marge={v.dienstMarge} /></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="controlling-detail-breit">
        <h3 className="erfassung-unter-titel">Soll-Ist pro Leistung</h3>
        <table className="tabelle">
          <thead><tr><th>Leistung</th><th className="zahl">Soll</th><th className="zahl">Ist</th><th className="zahl">Abweichung</th><th className="zahl">%</th><th className="zahl">Personalkosten</th><th className="zahl">Honorar</th><th className="zahl">Realisiert CHF/h</th></tr></thead>
          <tbody>
            {z.leistungen.map((l) => (
              <tr key={l.leistungId ?? 0}>
                <td>{l.name}</td>
                <td className="zahl">{stunden(l.sollMinuten)}</td>
                <td className="zahl">{stunden(l.istMinuten)}</td>
                <td className={`zahl ${l.abweichungMinuten > 0 ? 'zv-tief' : ''}`}>{l.abweichungMinuten > 0 ? '+' : l.abweichungMinuten < 0 ? '−' : ''}{stunden(Math.abs(l.abweichungMinuten))}</td>
                <td className="zahl">{l.abweichungProzent == null ? '–' : prozent(l.abweichungProzent)}</td>
                <td className="zahl">{chf(l.personalkosten)}</td>
                <td className="zahl">{chf(l.honorar)}</td>
                <td className="zahl">{chf(l.satz)}</td>
              </tr>
            ))}
            <tr className="controlling-summe">
              <td>Total{z.sollQuelle ? ` (Soll ${z.sollQuelle})` : ''}</td>
              <td className="zahl">{stunden(z.sollMinuten)}</td>
              <td className="zahl">{stunden(z.minuten)}</td>
              <td className="zahl">{z.abweichungMinuten > 0 ? '+' : z.abweichungMinuten < 0 ? '−' : ''}{stunden(Math.abs(z.abweichungMinuten))}</td>
              <td className="zahl">{prozent(z.abweichungProzent)}</td>
              <td className="zahl">{chf(z.personalkosten)}</td>
              <td className="zahl">{chf(z.honorarPauschal)}</td>
              <td className="zahl">{chf(z.realisierterSatz)}</td>
            </tr>
          </tbody>
        </table>
        <h3 className="erfassung-unter-titel">Weitere direkte Kosten <button type="button" className="btn-klein" onClick={() => onKosten({ k: null })}>+ Kosten</button></h3>
        {z.kostenListe.length === 0 ? <p className="text-gedaempft">Keine (z.B. Fremdleistungen, Spesen, mandatsbezogene Software).</p> : (
          <table className="tabelle">
            <thead><tr><th>Bezeichnung</th><th>Turnus</th><th>Ab</th><th>Bis</th><th className="zahl">Betrag</th></tr></thead>
            <tbody>
              {z.kostenListe.map((k) => (
                <tr key={k.id} className="klickbar" onClick={() => onKosten({ k })}>
                  <td>{k.bezeichnung}</td><td>{k.turnus === 'monatlich' ? 'monatlich' : 'einmalig'}</td>
                  <td>{formatiereDatum(k.gueltig_ab)}</td><td>{k.gueltig_bis ? formatiereDatum(k.gueltig_bis) : ''}</td><td className="zahl">{chf(k.betrag)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
    </div>
  );
}

/** Dialog fuer weitere direkte Kosten eines Mandats. ziel: { k, mandantId, name } */
export function KostenFenster({ ziel, onSchliessen, onGespeichert }) {
  const heute = heutigesDatumISO();
  return (
    <FormularModal
      titel={`${ziel.k ? 'Kosten bearbeiten' : 'Weitere Kosten'} · ${ziel.name}`}
      startwerte={{
        bezeichnung: ziel.k?.bezeichnung ?? '', betrag: ziel.k?.betrag ?? '', turnus: ziel.k?.turnus ?? 'einmalig',
        gueltigAb: ziel.k?.gueltig_ab ?? heute, gueltigBis: ziel.k?.gueltig_bis ?? '', notiz: ziel.k?.notiz ?? '',
      }}
      felder={[
        { name: 'bezeichnung', label: 'Bezeichnung', pflicht: true },
        { name: 'betrag', label: 'Betrag CHF', typ: 'zahl', pflicht: true, halb: true, schritt: '0.05' },
        { name: 'turnus', label: 'Turnus', typ: 'select', leer: false, halb: true, optionen: [{ wert: 'einmalig', label: 'einmalig' }, { wert: 'monatlich', label: 'monatlich' }] },
        { name: 'gueltigAb', label: (f) => (f.turnus === 'monatlich' ? 'Ab' : 'Datum'), typ: 'datum', pflicht: true, halb: true },
        { name: 'gueltigBis', label: 'Bis', typ: 'datum', halb: true, sichtbar: (f) => f.turnus === 'monatlich' },
        { name: 'notiz', label: 'Notiz', typ: 'text' },
      ]}
      onSpeichern={async (f) => { await api.mandantKosten.speichern(ziel.k?.id ?? null, { ...f, mandantId: ziel.mandantId }); onGespeichert(); }}
      onLoeschen={ziel.k ? async () => { await api.mandantKosten.loeschen(ziel.k.id); onGespeichert(); } : undefined}
      loeschenText="Diese Kostenposition löschen?"
      onSchliessen={onSchliessen}
    />
  );
}
