import { useMemo, useState } from 'react';
import MandantSuche from '../../components/MandantSuche.jsx';
import { Aufmerksamkeit, Kennzahl, Kennzahlen, MandantLink, SeitenKopf } from '../../components/Seite.jsx';
import { heutigesDatumISO } from '../../format.js';
import { mandateAuswerten, totale, zeitKennzahlen } from '../../lib/controlling.js';
import {
  AmpelMarke, Anteilsbalken, chf, prozent, SqlHinweis, startWahl, stunden, useControllingDaten, zeitraumAus, ZeitraumWahl,
} from './controllingTeile.jsx';

function Verteilung({ titel, zeilen, gesamt, verlinken = false }) {
  const max = Math.max(...zeilen.map((z) => z.minuten), 1);
  return (
    <div className="karte controlling-verteilung">
      <h2 className="erfassung-unter-titel">{titel}</h2>
      {zeilen.length === 0 ? <p className="text-gedaempft">Keine Zeit im Zeitraum.</p> : (
        <table className="tabelle">
          <tbody>
            {zeilen.slice(0, 12).map((z) => (
              <tr key={z.key}>
                <td className="controlling-verteilung-name">{verlinken && typeof z.key === 'number' ? <MandantLink id={z.key} name={z.name} /> : z.name}</td>
                <td className="controlling-verteilung-balken"><Anteilsbalken wert={z.minuten} max={max} titel={`${z.name}: ${stunden(z.minuten)}`} /></td>
                <td className="zahl">{stunden(z.minuten)}</td>
                <td className="zahl text-gedaempft">{gesamt ? prozent((z.minuten / gesamt) * 100) : ''}</td>
              </tr>
            ))}
            {zeilen.length > 12 && (
              <tr><td className="text-gedaempft">{zeilen.length - 12} weitere</td><td /><td className="zahl">{stunden(zeilen.slice(12).reduce((s, z) => s + z.minuten, 0))}</td><td /></tr>
            )}
          </tbody>
        </table>
      )}
    </div>
  );
}

// "Auswertungen > Uebersicht" (Spez. 13): oben vier Kennzahlen und was Aufmerksamkeit braucht,
// darunter einklappbar alle Detailwerte und Verteilungen. Filter in einer Zeile.
export default function ControllingDashboard() {
  const heute = heutigesDatumISO();
  const [wahl, setWahl] = useState(() => startWahl(heute));
  const [personId, setPersonId] = useState('');
  const [mandantId, setMandantId] = useState('');
  const [leistungId, setLeistungId] = useState('');
  const zr = zeitraumAus(wahl);
  const { daten, fehler } = useControllingDaten(zr.von, zr.bis);

  const gefiltert = useMemo(() => {
    if (!daten) return null;
    const passt = (e) => (!personId || String(e.mitarbeiter_id) === personId)
      && (!mandantId || String(e.mandant_id) === mandantId)
      && (!leistungId || String(e.leistung_id) === leistungId);
    return daten.eintraege.filter(passt);
  }, [daten, personId, mandantId, leistungId]);

  const zeit = useMemo(() => (gefiltert ? zeitKennzahlen({
    eintraege: gefiltert, kostensaetze: daten.kostensaetze, mitarbeitende: daten.mitarbeitende.filter((m) => m.aktiv && (!personId || String(m.id) === personId)),
    von: zr.von, bis: zr.bis > heute ? heute : zr.bis,
  }) : null), [gefiltert, daten, personId, zr.von, zr.bis, heute]);

  // Wirtschaftlichkeit: Honorare sind nicht personenbezogen -- mit Personenfilter nur die Zeitwerte.
  const wirtschaft = useMemo(() => {
    if (!daten || personId) return null;
    const pauschalen = daten.pauschalen.filter((p) => (!mandantId || String(p.mandant_id) === mandantId) && (!leistungId || String(p.leistung_id) === leistungId));
    const zeilen = mandateAuswerten({
      ...daten, eintraege: gefiltert, pauschalen, kosten: leistungId ? [] : daten.kosten.filter((k) => !mandantId || String(k.mandant_id) === mandantId),
      zeitraum: { von: zr.von, bis: zr.bis }, reiheBis: zr.reiheBis, heute,
    });
    return { t: totale(zeilen), zeilen };
  }, [daten, gefiltert, personId, mandantId, leistungId, zr.von, zr.bis, zr.reiheBis, heute]);

  const kritisch = wirtschaft ? wirtschaft.zeilen.filter((z) => z.ampel === 'rot' || z.ampel === 'orange').sort((a, b) => (a.dienstMarge ?? 0) - (b.dienstMarge ?? 0)) : [];

  const punkte = [];
  if (kritisch.length) {
    punkte.push({
      key: 'kritisch', stufe: kritisch.some((z) => z.ampel === 'rot') ? 'kritisch' : 'warnung',
      text: `${kritisch.length} Mandat${kritisch.length === 1 ? '' : 'e'} unter 10 % Marge`,
      detail: kritisch.slice(0, 4).map((z) => `${z.name} ${prozent(z.dienstMarge)}`).join(' · '),
      aktion: { text: 'Mandate & Marge', zu: '/erfassung/controlling' },
    });
  }
  if (wirtschaft?.t.zusatzOffen > 0) {
    punkte.push({ key: 'zusatz', stufe: 'warnung', text: `Zusatzleistungen CHF ${chf(wirtschaft.t.zusatzOffen, { ohneRappen: true })} noch nicht verrechnet`, aktion: { text: 'Verrechnen', zu: '/zeit-verrechnung' } });
  }
  if (zeit?.kulanzWert > 0) {
    punkte.push({ key: 'kulanz', stufe: 'info', text: `Kulanz im Wert von CHF ${chf(zeit.kulanzWert, { ohneRappen: true })} (${stunden(zeit.kulanz)})`, detail: 'Leistungsumfang oder Verrechnung prüfen' });
  }
  if (wirtschaft?.t.ohneKostensatzMinuten > 0) {
    punkte.push({ key: 'kostensatz', stufe: 'info', text: `${stunden(wirtschaft.t.ohneKostensatzMinuten)} ohne gültigen Kostensatz – Kosten zu tief`, aktion: { text: 'Kostensätze', zu: '/erfassung/kostensaetze' } });
  }

  return (
    <div className="erfassung-seite controlling-seite">
      <SeitenKopf titel="Übersicht" untertitel={`${zr.titel} · Arbeitszeit, Auslastung und Wirtschaftlichkeit`} />
      <div className="filter-leiste">
        <ZeitraumWahl wahl={wahl} onWahl={setWahl} />
        <select value={personId} onChange={(e) => setPersonId(e.target.value)} aria-label="Person">
          <option value="">Alle Personen</option>
          {(daten?.mitarbeitende ?? []).map((m) => <option key={m.id} value={String(m.id)}>{m.name}</option>)}
        </select>
        <div className="zeitjournal-mandant">
          <MandantSuche mandanten={daten?.mandanten ?? []} wert={mandantId} onWahl={(w) => setMandantId(w ? String(w) : '')} leerText="Alle Mandanten" />
          {mandantId && <button type="button" className="btn-klein" onClick={() => setMandantId('')}>× alle</button>}
        </div>
        <select value={leistungId} onChange={(e) => setLeistungId(e.target.value)} aria-label="Dienstleistung">
          <option value="">Alle Dienstleistungen</option>
          {(daten?.leistungen ?? []).map((l) => <option key={l.id} value={String(l.id)}>{l.name}</option>)}
        </select>
      </div>
      {daten?.sqlFehlt && <SqlHinweis />}
      {fehler && <div className="hinweis-fehler">{fehler}</div>}
      {!daten && !fehler && <p>Laden …</p>}

      {zeit && (
        <Kennzahlen>
          <Kennzahl titel="Erfasste Stunden" wert={stunden(zeit.gesamt)} zusatz={zeit.anteilMandat != null ? `${prozent(zeit.anteilMandat)} für Mandate` : null} zu="/zeit" />
          <Kennzahl titel="Produktive Auslastung" wert={prozent(zeit.auslastung)} zusatz={zeit.sollMinuten ? `von ${stunden(zeit.sollMinuten)} Soll` : 'Soll fehlt (Kostensätze)'} />
          {wirtschaft && <Kennzahl titel="Honorarumsatz" wert={`CHF ${chf(wirtschaft.t.umsatz, { ohneRappen: true })}`} zusatz={`Gewinn ${chf(wirtschaft.t.gewinn, { ohneRappen: true })}`} />}
          {wirtschaft && <Kennzahl titel="Marge Dienstleistung" wert={<AmpelMarke ampel={wirtschaft.t.ampel} marge={wirtschaft.t.dienstMarge} />} zusatz="Mandate & Marge →" zu="/erfassung/controlling" />}
        </Kennzahlen>
      )}
      {personId && <p className="text-gedaempft">Mit Personenfilter nur Zeitwerte – Honorare sind nicht personenbezogen.</p>}

      {daten && <Aufmerksamkeit punkte={punkte} leerText="Keine Auffälligkeiten im Zeitraum." />}

      {zeit && (
        <details className="controlling-details">
          <summary>Alle Kennzahlen</summary>
          <Kennzahlen>
            <Kennzahl titel="Mandatsstunden" wert={stunden(zeit.mandat)} />
            <Kennzahl titel="Intern" wert={stunden(zeit.intern)} />
            <Kennzahl titel="Zusatzleistungen" wert={`CHF ${chf(zeit.extraBetrag, { ohneRappen: true })}`} zusatz={stunden(zeit.extra)} />
            <Kennzahl titel="Kulanzwert" wert={`CHF ${chf(zeit.kulanzWert, { ohneRappen: true })}`} zusatz={stunden(zeit.kulanz)} />
            <Kennzahl titel="Nicht verrechenbar" wert={stunden(zeit.nichtVerrechenbar)} />
            {wirtschaft && <Kennzahl titel="Kalk. Leistungswert" wert={`CHF ${chf(wirtschaft.t.leistungswert, { ohneRappen: true })}`} zusatz="Stunden × Ansatz" />}
            {wirtschaft && <Kennzahl titel="Kalk. Vollkosten" wert={`CHF ${chf(wirtschaft.t.kosten, { ohneRappen: true })}`} />}
            {wirtschaft && <Kennzahl titel="Lizenzumsatz" wert={`CHF ${chf(wirtschaft.t.lizenzUmsatz, { ohneRappen: true })}`} />}
            {wirtschaft && <Kennzahl titel="Gesamtmarge" wert={prozent(wirtschaft.t.marge)} zusatz="inkl. Lizenzen" />}
          </Kennzahlen>
        </details>
      )}

      {zeit && (
        <details className="controlling-details" open>
          <summary>Verteilung der Zeit</summary>
          <div className="controlling-raster">
            <Verteilung titel="Pro Mandant" zeilen={zeit.proMandant} gesamt={zeit.gesamt} verlinken />
            <Verteilung titel="Pro Dienstleistung" zeilen={zeit.proTaetigkeit} gesamt={zeit.gesamt} />
            <Verteilung titel="Pro Person" zeilen={zeit.proPerson} gesamt={zeit.gesamt} />
          </div>
        </details>
      )}
    </div>
  );
}
