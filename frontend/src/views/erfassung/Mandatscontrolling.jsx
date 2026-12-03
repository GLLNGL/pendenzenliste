import { Fragment, useMemo, useState } from 'react';
import PauschalenModal from '../../components/PauschalenModal.jsx';
import { Kennzahl, Kennzahlen, MandantLink, SeitenKopf } from '../../components/Seite.jsx';
import { heutigesDatumISO } from '../../format.js';
import { letzteMonate, mandateAuswerten, totale } from '../../lib/controlling.js';
import {
  AmpelMarke, chf, prozent, SqlHinweis, startWahl, stunden, useControllingDaten, zeitraumAus, ZeitraumWahl,
} from './controllingTeile.jsx';
import { KostenFenster, MargeDetail } from './MargeDetail.jsx';

const FILTER = [
  { wert: 'alle', label: 'Alle' },
  { wert: 'hinweise', label: 'Mit Hinweisen' },
  { wert: 'kritisch', label: 'Unter 10 %' },
];

// "Mandate & Marge" (Spez. 14-16): Nachkalkulation pro Mandant mit Ampel und Hinweisen.
// Eine Zeile pro Mandant; Klick klappt die Rechnung auf, der Name fuehrt zur Mandantenakte.
export default function Mandatscontrolling() {
  const heute = heutigesDatumISO();
  const [wahl, setWahl] = useState(() => startWahl(heute));
  const [offenId, setOffenId] = useState(null);
  const [filter, setFilter] = useState('alle');
  const [kostenFenster, setKostenFenster] = useState(null);
  const [pauschaleFuer, setPauschaleFuer] = useState(null);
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
  const sichtbar = (zeilen ?? []).filter((z) => (filter === 'hinweise' ? z.hinweise.length > 0
    : filter === 'kritisch' ? z.ampel === 'rot' || z.ampel === 'orange' : true));
  const anzahl = (wert) => (zeilen ?? []).filter((z) => (wert === 'hinweise' ? z.hinweise.length > 0
    : wert === 'kritisch' ? z.ampel === 'rot' || z.ampel === 'orange' : true)).length;

  return (
    <div className="erfassung-seite controlling-seite">
      <SeitenKopf
        titel="Mandate & Marge"
        untertitel={`${zr.titel} · Ampel auf der Dienstleistungsmarge (ohne Lizenzen) · nur intern`}
        aktionen={<ZeitraumWahl wahl={wahl} onWahl={setWahl} />}
      />
      {daten?.sqlFehlt && <SqlHinweis />}
      {fehler && <div className="hinweis-fehler">{fehler}</div>}
      {!zeilen && !fehler && <p>Laden …</p>}

      {t && (
        <Kennzahlen>
          <Kennzahl titel="Mandatsstunden" wert={stunden(t.minuten)} />
          <Kennzahl titel="Honorar Dienstleistung" wert={`CHF ${chf(t.dienstUmsatz, { ohneRappen: true })}`} zusatz={`Lizenzergebnis ${chf(t.lizenzErgebnis, { ohneRappen: true })}`} />
          <Kennzahl titel="Gewinn" wert={`CHF ${chf(t.gewinn, { ohneRappen: true })}`} ton={t.gewinn < 0 ? 'kritisch' : null} zusatz={`Kosten ${chf(t.kosten, { ohneRappen: true })}`} />
          <Kennzahl titel="Marge Dienstleistung" wert={<AmpelMarke ampel={t.ampel} marge={t.dienstMarge} />} zusatz={`gesamt ${prozent(t.marge)}`} />
          {t.zusatzOffen > 0 && <Kennzahl titel="Zusatz nicht verrechnet" wert={`CHF ${chf(t.zusatzOffen, { ohneRappen: true })}`} ton="warnung" zu="/zeit-verrechnung" zusatz="→ Verrechnen" />}
        </Kennzahlen>
      )}

      {zeilen && (
        <div className="karte">
          <div className="seiten-reiter">
            {FILTER.map((f) => (
              <button key={f.wert} type="button" className={`seiten-reiter-knopf ${filter === f.wert ? 'aktiv' : ''}`} onClick={() => setFilter(f.wert)}>
                {f.label} <span className="zaehler-pille">{anzahl(f.wert)}</span>
              </button>
            ))}
          </div>
          <table className="tabelle controlling-tabelle">
            <thead>
              <tr>
                <th>Mandant</th><th className="zahl">Stunden</th><th className="zahl">Honorar DL</th><th className="zahl">Kosten</th>
                <th className="zahl">Gewinn</th><th>Marge DL</th><th className="zahl">Pauschale nötig/Mt.</th><th>Hinweise</th>
              </tr>
            </thead>
            <tbody>
              {sichtbar.map((z) => (
                <Fragment key={z.mandantId}>
                  <tr className="klickbar" onClick={() => setOffenId(offenId === z.mandantId ? null : z.mandantId)}>
                    <td><span className="zv-pfeil">{offenId === z.mandantId ? '▾' : '▸'}</span> <MandantLink id={z.mandantId} name={z.name} reiter="marge" /></td>
                    <td className="zahl">{stunden(z.minuten)}{z.sollMinuten ? <span className="text-gedaempft"> / {stunden(z.sollMinuten)}</span> : ''}</td>
                    <td className="zahl">{chf(z.dienstUmsatz, { ohneRappen: true })}</td>
                    <td className="zahl">{chf(z.kosten, { ohneRappen: true })}</td>
                    <td className="zahl">{chf(z.gewinn, { ohneRappen: true })}</td>
                    <td><AmpelMarke ampel={z.ampel} marge={z.dienstMarge} /></td>
                    <td className="zahl">
                      {z.honorarLuecke > 0 ? (
                        <button type="button" className="btn-link" title="Pauschale anpassen" onClick={(e) => { e.stopPropagation(); setPauschaleFuer(z.mandantId); }}>
                          {chf(z.erforderlichePauschaleMonat, { ohneRappen: true })}
                        </button>
                      ) : '–'}
                    </td>
                    <td>{z.hinweise.length ? <span className="controlling-hinweis-zahl" title={z.hinweise.map((h) => h.text).join('\n')}>{z.hinweise.length}</span> : ''}</td>
                  </tr>
                  {offenId === z.mandantId && (
                    <tr className="controlling-detail-zeile"><td colSpan={8}>
                      <MargeDetail
                        z={z}
                        onKosten={(k) => setKostenFenster({ ...k, mandantId: z.mandantId, name: z.name })}
                        onPauschale={() => setPauschaleFuer(z.mandantId)}
                      />
                    </td></tr>
                  )}
                </Fragment>
              ))}
              {sichtbar.length === 0 && <tr><td colSpan={8} className="leer-hinweis">Keine Mandate in dieser Auswahl.</td></tr>}
            </tbody>
          </table>
          <p className="text-gedaempft controlling-legende">
            Stunden: Ist / Soll. DL = Dienstleistung (ohne Lizenzen). Ampel: ● ≥ 25 % · ◐ 10–25 % · ◔ 0–10 % · ▲ negativ.
          </p>
        </div>
      )}

      {kostenFenster && (
        <KostenFenster ziel={kostenFenster} onSchliessen={() => setKostenFenster(null)} onGespeichert={() => { setKostenFenster(null); neuLaden(); }} />
      )}
      {pauschaleFuer && daten && (
        <PauschalenModal
          mandant={daten.mandanten.find((m) => m.id === pauschaleFuer)}
          onSchliessen={() => setPauschaleFuer(null)}
          onGeaendert={neuLaden}
        />
      )}
    </div>
  );
}
