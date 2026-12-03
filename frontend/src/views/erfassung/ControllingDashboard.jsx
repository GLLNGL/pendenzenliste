import { MandantLink } from '../../components/Seite.jsx';
import { useEffect, useMemo, useState } from 'react';
import api from '../../api.js';
import MandantSuche from '../../components/MandantSuche.jsx';
import { heutigesDatumISO } from '../../format.js';
import { mandateAuswerten, totale, zeitKennzahlen } from '../../lib/controlling.js';
import { zeitraum as journalZeitraum } from '../../lib/zeit.js';
import {
  AmpelMarke, Anteilsbalken, chf, prozent, SqlHinweis, startWahl, stunden, useControllingDaten, zeitraumAus, ZeitraumWahl,
} from './controllingTeile.jsx';

function Kachel({ titel, wert, zusatz, warnung = false }) {
  return (
    <div className={`kennzahl controlling-kachel ${warnung ? 'kennzahl-warnung' : ''}`}>
      <span className="kennzahl-titel">{titel}</span>
      <span className="kennzahl-wert">{wert}</span>
      {zusatz && <span className="kennzahl-einheit">{zusatz}</span>}
    </div>
  );
}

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

// Programm "Dashboard" (Spez. 13): Arbeitszeit, Auslastung, Verteilung und Wirtschaftlichkeit,
// filterbar nach Person, Mandant, Dienstleistung und Zeitraum.
export default function ControllingDashboard() {
  const heute = heutigesDatumISO();
  const [wahl, setWahl] = useState(() => startWahl(heute));
  const [personId, setPersonId] = useState('');
  const [mandantId, setMandantId] = useState('');
  const [leistungId, setLeistungId] = useState('');
  const [kurz, setKurz] = useState(null);
  const zr = zeitraumAus(wahl);
  const { daten, fehler } = useControllingDaten(zr.von, zr.bis);

  // Arbeitszeit heute / Woche / Monat (eigener Bereich, unabhaengig vom gewaehlten Zeitraum).
  useEffect(() => {
    const woche = journalZeitraum('woche', heute);
    const monat = journalZeitraum('monat', heute);
    const von = woche.von < monat.von ? woche.von : monat.von;
    api.zeit.liste({ von, bis: heute, mitarbeiterId: personId || undefined }).then((liste) => {
      const summe = (a, b) => liste.filter((e) => e.minuten != null && e.datum >= a && e.datum <= b).reduce((s, e) => s + Number(e.minuten), 0);
      setKurz({ heute: summe(heute, heute), woche: summe(woche.von, heute), monat: summe(monat.von, heute) });
    }).catch(() => setKurz(null));
  }, [heute, personId]);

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

  return (
    <div className="erfassung-seite controlling-seite">
      <div className="cockpit-kopfzeile">
        <h1 className="seiten-titel">Dashboard</h1>
        <span className="cockpit-kopf-hinweis">{zr.titel}</span>
      </div>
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

      {kurz && (
        <div className="cockpit-kennzahlen controlling-kennzahlen">
          <Kachel titel="Heute" wert={stunden(kurz.heute)} />
          <Kachel titel="Diese Woche" wert={stunden(kurz.woche)} />
          <Kachel titel="Dieser Monat" wert={stunden(kurz.monat)} />
        </div>
      )}

      {zeit && (
        <div className="cockpit-kennzahlen controlling-kennzahlen">
          <Kachel titel="Erfasst" wert={stunden(zeit.gesamt)} />
          <Kachel titel="Mandatsstunden" wert={stunden(zeit.mandat)} zusatz={zeit.anteilMandat != null ? `${prozent(zeit.anteilMandat)} der Zeit` : null} />
          <Kachel titel="Intern" wert={stunden(zeit.intern)} />
          <Kachel titel="Produktive Auslastung" wert={prozent(zeit.auslastung)} zusatz={zeit.sollMinuten ? `von ${stunden(zeit.sollMinuten)} Soll` : 'Soll fehlt (Kostensätze)'} />
          <Kachel titel="Zusatzleistungen" wert={chf(zeit.extraBetrag, { ohneRappen: true })} zusatz={stunden(zeit.extra)} />
          <Kachel titel="Kulanzwert" wert={chf(zeit.kulanzWert, { ohneRappen: true })} zusatz={stunden(zeit.kulanz)} />
          <Kachel titel="Nicht verrechenbar" wert={stunden(zeit.nichtVerrechenbar)} />
        </div>
      )}

      {wirtschaft && (
        <div className="cockpit-kennzahlen controlling-kennzahlen">
          <Kachel titel="Kalk. Umsatz" wert={chf(wirtschaft.t.leistungswert, { ohneRappen: true })} zusatz="Stunden × Ansatz" />
          <Kachel titel="Honorarumsatz" wert={chf(wirtschaft.t.umsatz, { ohneRappen: true })} zusatz={`davon Lizenzen ${chf(wirtschaft.t.lizenzUmsatz, { ohneRappen: true })}`} />
          <Kachel titel="Kalk. Vollkosten" wert={chf(wirtschaft.t.kosten, { ohneRappen: true })} />
          <Kachel titel="Kalk. Gewinn" wert={chf(wirtschaft.t.gewinn, { ohneRappen: true })} warnung={wirtschaft.t.gewinn < 0} />
          <Kachel titel="Gewinnmarge" wert={<AmpelMarke ampel={wirtschaft.t.ampel} marge={wirtschaft.t.dienstMarge} />} zusatz={`Dienstleistung · gesamt ${prozent(wirtschaft.t.marge)}`} />
        </div>
      )}
      {personId && <p className="text-gedaempft">Mit Personenfilter nur Zeitwerte – Honorare sind nicht personenbezogen.</p>}

      {zeit && (
        <div className="controlling-raster">
          <Verteilung titel="Zeit pro Mandant" zeilen={zeit.proMandant} gesamt={zeit.gesamt} verlinken />
          <Verteilung titel="Zeit pro Dienstleistung" zeilen={zeit.proTaetigkeit} gesamt={zeit.gesamt} />
          <Verteilung titel="Zeit pro Person" zeilen={zeit.proPerson} gesamt={zeit.gesamt} />
          {wirtschaft && (
            <div className="karte controlling-verteilung">
              <h2 className="erfassung-unter-titel">Mandate unter 10 % Marge</h2>
              {kritisch.length === 0 ? <p className="text-gedaempft">Keine.</p> : (
                <table className="tabelle">
                  <tbody>
                    {kritisch.slice(0, 12).map((z) => (
                      <tr key={z.mandantId}><td><MandantLink id={z.mandantId} name={z.name} reiter="marge" /></td><td><AmpelMarke ampel={z.ampel} marge={z.dienstMarge} /></td><td className="zahl">{chf(z.gewinn, { ohneRappen: true })}</td></tr>
                    ))}
                  </tbody>
                </table>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
