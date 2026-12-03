import { Fragment, useMemo, useState } from 'react';
import api from '../../api.js';
import FormularModal from '../../components/FormularModal.jsx';
import { formatiereDatum, heutigesDatumISO } from '../../format.js';
import { letzteMonate, mandateAuswerten, totale } from '../../lib/controlling.js';
import {
  AmpelMarke, Anteilsbalken, chf, monatLabel, prozent, SqlHinweis, startWahl, stunden, useControllingDaten, zeitraumAus, ZeitraumWahl,
} from './controllingTeile.jsx';

const STUFE_SYMBOL = { kritisch: '▲', warnung: '!', info: 'i' };

function Hinweisliste({ hinweise }) {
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

function Rechnung({ z }) {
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
        {zeile(`Erforderliches Honorar für ${z.zielmarge} %`, z.erforderlichesHonorar, { hinweis: z.honorarLuecke > 0 ? `fehlen ${chf(z.honorarLuecke)}` : 'erreicht' })}
        {zeile('Erforderliche Pauschale pro Monat', z.erforderlichePauschaleMonat, { hinweis: `heute ${chf(z.pauschaleMonat)}` })}
        {z.kulanzWert > 0 && zeile('Kalkulatorischer Wert Kulanzleistungen', z.kulanzWert, { hinweis: 'nicht verrechnet' })}
      </tbody>
    </table>
  );
}

function Detail({ z, onKosten }) {
  const maxStd = Math.max(...z.verlauf.map((v) => v.minuten), 1);
  return (
    <div className="controlling-detail">
      <div className="controlling-detail-spalte">
        <h3 className="erfassung-unter-titel">Nachkalkulation</h3>
        {z.ohneKostensatzMinuten > 0 && <div className="hinweis-fehler">{stunden(z.ohneKostensatzMinuten)} ohne gültigen Kostensatz – Personalkosten zu tief.</div>}
        <Rechnung z={z} />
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

// Programm "Mandatscontrolling" (Spez. 14-16): Nachkalkulation pro Mandant mit Ampel,
// Hinweisen, rollierender Sicht und Soll-Ist pro Leistung.
export default function Mandatscontrolling() {
  const heute = heutigesDatumISO();
  const [wahl, setWahl] = useState(() => startWahl(heute));
  const [offenId, setOffenId] = useState(null);
  const [nurHinweise, setNurHinweise] = useState(false);
  const [kostenFenster, setKostenFenster] = useState(null);
  const zr = zeitraumAus(wahl);
  const ladenAb = useMemo(() => {
    const erster = `${letzteMonate(zr.reiheBis, 12)[0]}-01`;
    return erster < zr.von ? erster : zr.von;
  }, [zr.reiheBis, zr.von]);
  const { daten, fehler, neuLaden } = useControllingDaten(ladenAb, zr.bis);

  const zeilen = useMemo(() => {
    if (!daten) return null;
    return mandateAuswerten({
      ...daten, zeitraum: { von: zr.von, bis: zr.bis }, reiheBis: zr.reiheBis, heute,
    }).map((z) => {
      const m = daten.mandanten.find((x) => x.id === z.mandantId);
      return { ...z, kostenListe: daten.kosten.filter((k) => k.mandant_id === z.mandantId), sollQuelle: m?.soll_stunden_monat != null ? 'am Mandanten' : 'aus Pauschalen' };
    });
  }, [daten, zr.von, zr.bis, zr.reiheBis, heute]);
  const t = zeilen ? totale(zeilen) : null;
  const sichtbar = (zeilen ?? []).filter((z) => !nurHinweise || z.hinweise.length);

  return (
    <div className="erfassung-seite controlling-seite">
      <div className="cockpit-kopfzeile">
        <h1 className="seiten-titel">Mandatscontrolling</h1>
        <ZeitraumWahl wahl={wahl} onWahl={setWahl} />
        <span className="cockpit-kopf-hinweis">{zr.titel} · Ampel auf der Dienstleistungsmarge (ohne Lizenzen)</span>
        <label className="controlling-schalter"><input type="checkbox" checked={nurHinweise} onChange={(e) => setNurHinweise(e.target.checked)} /> nur mit Hinweisen</label>
      </div>
      {daten?.sqlFehlt && <SqlHinweis />}
      {fehler && <div className="hinweis-fehler">{fehler}</div>}
      {!zeilen && !fehler && <p>Laden …</p>}

      {t && (
        <div className="cockpit-kennzahlen controlling-kennzahlen">
          <div className="kennzahl"><span className="kennzahl-titel">Mandatsstunden</span><span className="kennzahl-wert">{stunden(t.minuten)}</span></div>
          <div className="kennzahl"><span className="kennzahl-titel">Honorar DL</span><span className="kennzahl-wert">{chf(t.dienstUmsatz, { ohneRappen: true })}</span></div>
          <div className="kennzahl"><span className="kennzahl-titel">Lizenzergebnis</span><span className="kennzahl-wert">{chf(t.lizenzErgebnis, { ohneRappen: true })}</span></div>
          <div className="kennzahl"><span className="kennzahl-titel">Kosten</span><span className="kennzahl-wert">{chf(t.kosten, { ohneRappen: true })}</span></div>
          <div className="kennzahl"><span className="kennzahl-titel">Gewinn</span><span className="kennzahl-wert">{chf(t.gewinn, { ohneRappen: true })}</span></div>
          <div className="kennzahl"><span className="kennzahl-titel">Marge DL</span><span className="kennzahl-wert"><AmpelMarke ampel={t.ampel} marge={t.dienstMarge} /></span></div>
          <div className="kennzahl"><span className="kennzahl-titel">Gesamtmarge</span><span className="kennzahl-wert">{prozent(t.marge)}</span></div>
          {t.kulanzWert > 0 && <div className="kennzahl"><span className="kennzahl-titel">Kulanzwert</span><span className="kennzahl-wert">{chf(t.kulanzWert, { ohneRappen: true })}</span></div>}
          {t.zusatzOffen > 0 && <div className="kennzahl kennzahl-warnung"><span className="kennzahl-titel">Zusatz offen</span><span className="kennzahl-wert">{chf(t.zusatzOffen, { ohneRappen: true })}</span></div>}
        </div>
      )}

      {zeilen && (
        <div className="karte">
          <table className="tabelle controlling-tabelle">
            <thead>
              <tr>
                <th>Mandant</th><th className="zahl">Ist</th><th className="zahl">Soll</th><th className="zahl">Honorar DL</th><th className="zahl">Lizenzen ±</th>
                <th className="zahl">Kosten</th><th className="zahl">Gewinn</th><th>Marge DL</th><th className="zahl">Gesamt</th><th className="zahl">CHF/h real.</th>
                <th className="zahl">Pauschale nötig/Mt.</th><th>Hinweise</th>
              </tr>
            </thead>
            <tbody>
              {sichtbar.map((z) => (
                <Fragment key={z.mandantId}>
                  <tr className="klickbar" onClick={() => setOffenId(offenId === z.mandantId ? null : z.mandantId)}>
                    <td><span className="zv-pfeil">{offenId === z.mandantId ? '▾' : '▸'}</span> {z.name}</td>
                    <td className="zahl">{stunden(z.minuten)}</td>
                    <td className="zahl">{z.sollMinuten ? stunden(z.sollMinuten) : '–'}</td>
                    <td className="zahl">{chf(z.dienstUmsatz, { ohneRappen: true })}</td>
                    <td className="zahl">{z.lizenzUmsatz || z.lizenzKosten ? chf(z.lizenzErgebnis, { ohneRappen: true }) : '–'}</td>
                    <td className="zahl">{chf(z.kosten, { ohneRappen: true })}</td>
                    <td className="zahl">{chf(z.gewinn, { ohneRappen: true })}</td>
                    <td><AmpelMarke ampel={z.ampel} marge={z.dienstMarge} /></td>
                    <td className="zahl">{prozent(z.marge)}</td>
                    <td className="zahl">{chf(z.realisierterSatz, { ohneRappen: true })}</td>
                    <td className="zahl">{z.honorarLuecke > 0 ? chf(z.erforderlichePauschaleMonat, { ohneRappen: true }) : '–'}</td>
                    <td>{z.hinweise.length ? <span className="controlling-hinweis-zahl" title={z.hinweise.map((h) => h.text).join('\n')}>{z.hinweise.length}</span> : ''}</td>
                  </tr>
                  {offenId === z.mandantId && (
                    <tr className="controlling-detail-zeile"><td colSpan={12}><Detail z={z} onKosten={(k) => setKostenFenster({ ...k, mandantId: z.mandantId, name: z.name })} /></td></tr>
                  )}
                </Fragment>
              ))}
              {sichtbar.length === 0 && <tr><td colSpan={12} className="leer-hinweis">Keine Mandate mit Zeit oder Pauschalen in diesem Zeitraum.</td></tr>}
            </tbody>
          </table>
          <p className="text-gedaempft controlling-legende">
            DL = Dienstleistung (ohne Lizenzen). Ampel: ● ≥ 25 % · ◐ 10–25 % · ◔ 0–10 % · ▲ negativ. Interne Kostensätze und Margen nur intern verwenden.
          </p>
        </div>
      )}

      {kostenFenster && (
        <FormularModal
          titel={`${kostenFenster.k ? 'Kosten bearbeiten' : 'Weitere Kosten'} · ${kostenFenster.name}`}
          startwerte={{
            bezeichnung: kostenFenster.k?.bezeichnung ?? '', betrag: kostenFenster.k?.betrag ?? '', turnus: kostenFenster.k?.turnus ?? 'einmalig',
            gueltigAb: kostenFenster.k?.gueltig_ab ?? heute, gueltigBis: kostenFenster.k?.gueltig_bis ?? '', notiz: kostenFenster.k?.notiz ?? '',
          }}
          felder={[
            { name: 'bezeichnung', label: 'Bezeichnung', pflicht: true },
            { name: 'betrag', label: 'Betrag CHF', typ: 'zahl', pflicht: true, halb: true, schritt: '0.05' },
            { name: 'turnus', label: 'Turnus', typ: 'select', leer: false, halb: true, optionen: [{ wert: 'einmalig', label: 'einmalig' }, { wert: 'monatlich', label: 'monatlich' }] },
            { name: 'gueltigAb', label: (f) => (f.turnus === 'monatlich' ? 'Ab' : 'Datum'), typ: 'datum', pflicht: true, halb: true },
            { name: 'gueltigBis', label: 'Bis', typ: 'datum', halb: true, sichtbar: (f) => f.turnus === 'monatlich' },
            { name: 'notiz', label: 'Notiz', typ: 'text' },
          ]}
          onSpeichern={async (f) => { await api.mandantKosten.speichern(kostenFenster.k?.id ?? null, { ...f, mandantId: kostenFenster.mandantId }); setKostenFenster(null); neuLaden(); }}
          onLoeschen={kostenFenster.k ? async () => { await api.mandantKosten.loeschen(kostenFenster.k.id); setKostenFenster(null); neuLaden(); } : undefined}
          loeschenText="Diese Kostenposition löschen?"
          onSchliessen={() => setKostenFenster(null)}
        />
      )}
    </div>
  );
}
