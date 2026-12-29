import { Fragment, useMemo, useState } from 'react';
import PauschalenModal from '../../components/PauschalenModal.jsx';
import { Kennzahl, Kennzahlen, MandantLink, SeitenKopf } from '../../components/Seite.jsx';
import { heutigesDatumISO } from '../../format.js';
import { letzteMonate, mandateAuswerten, totale } from '../../lib/controlling.js';
import {
  Beurteilung, BEURTEILUNG, chf, SqlHinweis, startWahl, stunden, useControllingDaten, zeitraumAus, ZeitraumWahl,
} from './controllingTeile.jsx';
import { KostenFenster, MargeDetail } from './MargeDetail.jsx';

const FILTER = [
  { wert: 'alle', label: 'Alle' },
  { wert: 'rot', label: 'Verlust', ampel: 'rot' },
  { wert: 'orange', label: 'Kaum Gewinn', ampel: 'orange' },
  { wert: 'gelb', label: 'Knapp', ampel: 'gelb' },
  { wert: 'gruen', label: 'Gut', ampel: 'gruen' },
  { wert: 'hinweise', label: 'Mit Hinweisen' },
];
const SORTIERUNG = [
  { wert: 'marge', label: 'Schlechteste Marge zuerst' },
  { wert: 'gewinn', label: 'Kleinster Gewinn zuerst' },
  { wert: 'honorar', label: 'Höchstes Honorar zuerst' },
  { wert: 'name', label: 'Name A–Z' },
];
const AMPEL_SYMBOL = { gruen: '●', gelb: '◐', orange: '◔', rot: '▲' };
const ERKLAERUNG_SCHLUESSEL = 'controlling-erklaerung-zu';

function passtFilter(z, wert) {
  if (wert === 'alle') return true;
  if (wert === 'hinweise') return z.hinweise.length > 0;
  return z.ampel === wert;
}

// "Mandate & Marge" (Spez. 14-16): Nachkalkulation pro Mandant mit Ampel und Hinweisen.
// Eine Zeile pro Mandant; Klick klappt die Rechnung auf, der Name fuehrt zur Mandantenakte.
export default function Mandatscontrolling() {
  const heute = heutigesDatumISO();
  const [wahl, setWahl] = useState(() => startWahl(heute));
  const [offenId, setOffenId] = useState(null);
  const [filter, setFilter] = useState('alle');
  const [sortierung, setSortierung] = useState('marge');
  const [erklaerungZu, setErklaerungZu] = useState(() => { try { return localStorage.getItem(ERKLAERUNG_SCHLUESSEL) === '1'; } catch { return false; } });
  function erklaerungUmschalten() {
    const neu = !erklaerungZu;
    setErklaerungZu(neu);
    try { localStorage.setItem(ERKLAERUNG_SCHLUESSEL, neu ? '1' : '0'); } catch { /* ohne Speicher weiter */ }
  }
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
  const vergleich = {
    marge: (x, y) => (x.dienstMarge ?? 1e9) - (y.dienstMarge ?? 1e9),
    gewinn: (x, y) => x.gewinn - y.gewinn,
    honorar: (x, y) => y.dienstUmsatz - x.dienstUmsatz,
    name: (x, y) => x.name.localeCompare(y.name, 'de-CH'),
  }[sortierung];
  const sichtbar = (zeilen ?? []).filter((z) => passtFilter(z, filter)).sort(vergleich);
  const anzahl = (wert) => (zeilen ?? []).filter((z) => passtFilter(z, wert)).length;

  return (
    <div className="erfassung-seite controlling-seite">
      <SeitenKopf
        titel="Mandate & Marge"
        untertitel={`${zr.titel} · Lohnt sich das Mandat? · nur intern`}
        aktionen={<ZeitraumWahl wahl={wahl} onWahl={setWahl} />}
      />

      <div className="controlling-erklaerung">
        <button type="button" className="controlling-erklaerung-kopf" onClick={erklaerungUmschalten} aria-expanded={!erklaerungZu}>
          <span aria-hidden="true">{erklaerungZu ? '▸' : '▾'}</span> Was zeigt diese Seite?
        </button>
        {!erklaerungZu && (
          <div className="controlling-erklaerung-text">
            <p>
              Pro Mandant sehen Sie, <strong>ob sich die Arbeit gelohnt hat</strong>: Was wir <strong>verrechnet</strong> haben (Honorar),
              was uns die Arbeit <strong>gekostet</strong> hat (gearbeitete Stunden × interner Kostensatz, plus Lizenz- und weitere Kosten)
              und was <strong>übrig bleibt</strong> (Gewinn).
            </p>
            <p>
              Die <strong>Marge</strong> ist der Gewinn in Prozent vom Honorar. Ziel: <strong>25 % oder mehr</strong>.
              Die Beurteilung zeigt es in Worten:
              {' '}{Object.entries(BEURTEILUNG).map(([a, b]) => <span key={a} className={`controlling-ampel controlling-ampel-${a} controlling-erklaerung-chip`}>{b.wort}: {b.text}</span>)}
            </p>
            <p>Ein Klick auf ein Mandat zeigt die Rechnung dahinter. Zahlen ohne Lizenzen, es zählt nur die Dienstleistung.</p>
          </div>
        )}
      </div>

      {daten?.sqlFehlt && <SqlHinweis />}
      {fehler && <div className="hinweis-fehler">{fehler}</div>}
      {!zeilen && !fehler && <p>Laden …</p>}

      {t && (
        <Kennzahlen>
          <Kennzahl titel="Gearbeitet" wert={stunden(t.minuten)} zusatz="Stunden im Zeitraum" />
          <Kennzahl titel="Verrechnet (Honorar)" wert={`CHF ${chf(t.dienstUmsatz, { ohneRappen: true })}`} zusatz={`plus Lizenzergebnis ${chf(t.lizenzErgebnis, { ohneRappen: true })}`} />
          <Kennzahl titel="Übrig geblieben (Gewinn)" wert={`CHF ${chf(t.gewinn, { ohneRappen: true })}`} ton={t.gewinn < 0 ? 'kritisch' : null} zusatz={`nach Kosten von CHF ${chf(t.kosten, { ohneRappen: true })}`} />
          <Kennzahl titel="Marge" wert={<Beurteilung ampel={t.ampel} marge={t.dienstMarge} />} zusatz="Ziel: 25 % oder mehr" />
          {t.zusatzOffen > 0 && <Kennzahl titel="Noch nicht verrechnet" wert={`CHF ${chf(t.zusatzOffen, { ohneRappen: true })}`} ton="warnung" zu="/zeit-verrechnung" zusatz="Zusatzleistungen → jetzt verrechnen" />}
        </Kennzahlen>
      )}

      {zeilen && (
        <div className="karte">
          <div className="controlling-filterzeile">
            <div className="status-chips" role="group" aria-label="Beurteilung">
              {FILTER.map((f) => (
                <button key={f.wert} type="button" className={`status-chip ${filter === f.wert ? 'aktiv' : ''}`} onClick={() => setFilter(f.wert)}>
                  {f.ampel && <span aria-hidden="true">{AMPEL_SYMBOL[f.ampel]} </span>}{f.label} <span>{anzahl(f.wert)}</span>
                </button>
              ))}
            </div>
            <label className="controlling-sortierung">Sortierung
              <select value={sortierung} onChange={(e) => setSortierung(e.target.value)}>
                {SORTIERUNG.map((o) => <option key={o.wert} value={o.wert}>{o.label}</option>)}
              </select>
            </label>
          </div>
          <table className="tabelle controlling-tabelle">
            <thead>
              <tr>
                <th>Mandant</th>
                <th>Beurteilung</th>
                <th className="zahl" title="Was wir im Zeitraum für Dienstleistungen verrechnet haben (ohne Lizenzen)">Honorar</th>
                <th className="zahl" title="Gearbeitete Stunden × interner Kostensatz, plus Lizenz- und weitere Kosten">Kosten</th>
                <th className="zahl" title="Honorar minus Kosten">Gewinn</th>
                <th className="zahl" title="Gearbeitet / vereinbart (Soll)">Stunden</th>
                <th>Was tun?</th>
              </tr>
            </thead>
            <tbody>
              {sichtbar.map((z) => (
                <Fragment key={z.mandantId}>
                  <tr className="klickbar" onClick={() => setOffenId(offenId === z.mandantId ? null : z.mandantId)}>
                    <td><span className="zv-pfeil">{offenId === z.mandantId ? '▾' : '▸'}</span> <MandantLink id={z.mandantId} name={z.name} reiter="marge" /></td>
                    <td><Beurteilung ampel={z.ampel} marge={z.dienstMarge} /></td>
                    <td className="zahl">{chf(z.dienstUmsatz, { ohneRappen: true })}</td>
                    <td className="zahl">{chf(z.kosten, { ohneRappen: true })}</td>
                    <td className={`zahl ${z.gewinn < 0 ? 'text-ueberfaellig' : ''}`}><strong>{chf(z.gewinn, { ohneRappen: true })}</strong></td>
                    <td className="zahl">{stunden(z.minuten)}{z.sollMinuten ? <span className="text-gedaempft"> von {stunden(z.sollMinuten)}</span> : ''}</td>
                    <td className="controlling-massnahme">
                      {z.honorarLuecke > 0 && (
                        <button type="button" className="btn-link" title="Pauschale öffnen und anpassen" onClick={(e) => { e.stopPropagation(); setPauschaleFuer(z.mandantId); }}>
                          Honorar auf CHF {chf(z.erforderlichePauschaleMonat, { ohneRappen: true })} pro Monat anheben
                        </button>
                      )}
                      {z.hinweise.length > 0 && (
                        <div className="controlling-massnahme-hinweis" title={z.hinweise.map((h) => h.text).join('\n')}>
                          {z.hinweise[0].text}{z.hinweise.length > 1 ? ` (+${z.hinweise.length - 1} weitere)` : ''}
                        </div>
                      )}
                      {!z.honorarLuecke && !z.hinweise.length && <span className="text-gedaempft">–</span>}
                    </td>
                  </tr>
                  {offenId === z.mandantId && (
                    <tr className="controlling-detail-zeile"><td colSpan={7}>
                      <MargeDetail
                        z={z}
                        onKosten={(k) => setKostenFenster({ ...k, mandantId: z.mandantId, name: z.name })}
                        onPauschale={() => setPauschaleFuer(z.mandantId)}
                      />
                    </td></tr>
                  )}
                </Fragment>
              ))}
              {sichtbar.length === 0 && <tr><td colSpan={7} className="leer-hinweis">Keine Mandate in dieser Auswahl.</td></tr>}
            </tbody>
          </table>
          <p className="text-gedaempft controlling-legende">
            Marge = Gewinn ÷ Honorar (nur Dienstleistung, ohne Lizenzen). Stunden: gearbeitet von vereinbart.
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
