import { useEffect, useState } from 'react';
import api from '../../api.js';
import { AMPEL, letzteMonate, monatGrenzen } from '../../lib/controlling.js';
import { formatiereStundenSumme } from '../../lib/zeit.js';

// Gemeinsame Bausteine fuer Mandatscontrolling und Dashboard (Zeiterfassung Phase 2).

export const chf = (x, { ohneRappen = false } = {}) => (x == null ? '–'
  : Number(x).toLocaleString('de-CH', { minimumFractionDigits: ohneRappen ? 0 : 2, maximumFractionDigits: ohneRappen ? 0 : 2 }));
export const prozent = (x) => (x == null ? '–' : `${Number(x).toLocaleString('de-CH', { maximumFractionDigits: 1 })} %`);
export const stunden = (minuten) => (minuten == null ? '–' : formatiereStundenSumme(Math.round(minuten)));
const pad = (n) => String(n).padStart(2, '0');

export function aktuellerMonat(heuteIso) {
  return heuteIso.slice(0, 7);
}

const MONATSNAMEN = ['Jan.', 'Feb.', 'März', 'Apr.', 'Mai', 'Juni', 'Juli', 'Aug.', 'Sept.', 'Okt.', 'Nov.', 'Dez.'];
export function monatLabel(monat) {
  const [j, m] = monat.split('-').map(Number);
  return `${MONATSNAMEN[m - 1]} ${String(j).slice(2)}`;
}

/** Zeitraum aus der Auswahl: { art, monat, jahr, quartal, von, bis } -> { von, bis, reiheBis, titel }. */
export function zeitraumAus(wahl) {
  if (wahl.art === 'monat') return { ...monatGrenzen(wahl.monat), reiheBis: wahl.monat, titel: monatLabel(wahl.monat) };
  if (wahl.art === 'quartal') {
    const m1 = (wahl.quartal - 1) * 3 + 1;
    const ende = `${wahl.jahr}-${pad(m1 + 2)}`;
    return { von: `${wahl.jahr}-${pad(m1)}-01`, bis: monatGrenzen(ende).bis, reiheBis: ende, titel: `Q${wahl.quartal} ${wahl.jahr}` };
  }
  if (wahl.art === 'jahr') return { von: `${wahl.jahr}-01-01`, bis: `${wahl.jahr}-12-31`, reiheBis: `${wahl.jahr}-12`, titel: String(wahl.jahr) };
  if (wahl.art.startsWith('roll')) {
    const n = Number(wahl.art.slice(4));
    const monate = letzteMonate(wahl.monat, n);
    return { von: `${monate[0]}-01`, bis: monatGrenzen(wahl.monat).bis, reiheBis: wahl.monat, titel: `${n} Monate bis ${monatLabel(wahl.monat)}` };
  }
  return { von: wahl.von, bis: wahl.bis, reiheBis: wahl.bis.slice(0, 7), titel: `${wahl.von} – ${wahl.bis}` };
}

export function startWahl(heuteIso) {
  const [j, m] = heuteIso.split('-').map(Number);
  return { art: 'monat', monat: aktuellerMonat(heuteIso), jahr: j, quartal: Math.ceil(m / 3), von: `${j}-01-01`, bis: heuteIso };
}

export function ZeitraumWahl({ wahl, onWahl }) {
  const setze = (patch) => onWahl({ ...wahl, ...patch });
  return (
    <span className="controlling-zeitraum">
      <select value={wahl.art} onChange={(e) => setze({ art: e.target.value })} aria-label="Zeitraum">
        <option value="monat">Monat</option>
        <option value="quartal">Quartal</option>
        <option value="jahr">Jahr</option>
        <option value="roll3">Rollierend 3 Monate</option>
        <option value="roll6">Rollierend 6 Monate</option>
        <option value="roll12">Rollierend 12 Monate</option>
        <option value="frei">Von – bis</option>
      </select>
      {(wahl.art === 'monat' || wahl.art.startsWith('roll')) && (
        <input type="month" value={wahl.monat} onChange={(e) => e.target.value && setze({ monat: e.target.value })} aria-label="Monat" />
      )}
      {wahl.art === 'quartal' && (
        <select value={wahl.quartal} onChange={(e) => setze({ quartal: Number(e.target.value) })} aria-label="Quartal">
          {[1, 2, 3, 4].map((q) => <option key={q} value={q}>Q{q}</option>)}
        </select>
      )}
      {(wahl.art === 'quartal' || wahl.art === 'jahr') && (
        <input type="number" className="controlling-jahr" value={wahl.jahr} onChange={(e) => setze({ jahr: Number(e.target.value) || wahl.jahr })} aria-label="Jahr" />
      )}
      {wahl.art === 'frei' && (
        <>
          <input type="date" value={wahl.von} onChange={(e) => e.target.value && setze({ von: e.target.value })} aria-label="von" />
          <input type="date" value={wahl.bis} onChange={(e) => e.target.value && setze({ bis: e.target.value })} aria-label="bis" />
        </>
      )}
    </span>
  );
}

/** Ampel mit Symbol und Text -- nie nur Farbe. */
export function AmpelMarke({ ampel, marge }) {
  if (!ampel) return <span className="text-gedaempft">–</span>;
  const a = AMPEL[ampel];
  return (
    <span className={`controlling-ampel controlling-ampel-${ampel}`} title={`${a.label}: ${a.text}`}>
      <span aria-hidden="true">{a.symbol}</span> {marge != null ? prozent(marge) : a.label}
    </span>
  );
}

/** Beurteilung in Worten (Symbol + Wort + Marge) -- verstaendlicher als nur Farbe/Prozent. */
export const BEURTEILUNG = {
  gruen: { wort: 'Gut', text: 'Gewinn von 25 % oder mehr' },
  gelb: { wort: 'Knapp', text: 'Gewinn zwischen 10 und 25 %' },
  orange: { wort: 'Kaum Gewinn', text: 'Gewinn unter 10 %' },
  rot: { wort: 'Verlust', text: 'Das Mandat kostet mehr, als es einbringt' },
};
export function Beurteilung({ ampel, marge }) {
  if (!ampel) return <span className="text-gedaempft" title="Noch keine Zahlen im gewählten Zeitraum">keine Daten</span>;
  const b = BEURTEILUNG[ampel];
  return (
    <span className={`controlling-ampel controlling-ampel-${ampel}`} title={`${b.wort}: ${b.text}`}>
      <span aria-hidden="true">{AMPEL[ampel].symbol}</span> <strong>{b.wort}</strong>
      {marge != null && <span className="controlling-marge-prozent"> {prozent(marge)}</span>}
    </span>
  );
}

/** Einfarbiger Balken (Anteil am Maximum) mit Tooltip. */
export function Anteilsbalken({ wert, max, titel }) {
  const anteil = max > 0 ? Math.max(0, Math.min(1, wert / max)) : 0;
  return (
    <span className="controlling-balken" title={titel}>
      <span className="controlling-balken-fuell" style={{ width: `${anteil * 100}%` }} />
    </span>
  );
}

const ohneTabelle = (e) => /kostensaetze|mandant_kosten|einkauf_monat|schema cache|does not exist/i.test(e?.message ?? '');

/**
 * Laedt alles fuer die Auswertungen. von/bis: Zeitraum der Zeiteintraege (inkl. Vormonate fuer
 * die 12-Monatsreihe). Fehlt das SQL der Phase 2, wird das als eigener Hinweis gemeldet.
 */
export function useControllingDaten(von, bis) {
  const [daten, setDaten] = useState(null);
  const [fehler, setFehler] = useState(null);
  const [version, setVersion] = useState(0);
  useEffect(() => {
    let aktiv = true;
    setDaten(null);
    Promise.all([
      api.mandanten.liste(),
      api.zeit.liste({ von, bis }),
      api.pauschalen.liste(),
      api.preise.abacusModule.liste(),
      api.preise.leistungen.liste(),
      api.preise.ansaetze.liste(),
      api.mitarbeitende.liste(),
      api.kostensaetze.liste().catch((e) => { if (ohneTabelle(e)) return null; throw e; }),
      api.mandantKosten.liste().catch((e) => { if (ohneTabelle(e)) return null; throw e; }),
    ]).then(([mandanten, eintraege, pauschalen, module, leistungen, ansaetze, mitarbeitende, kostensaetze, kosten]) => {
      if (!aktiv) return;
      setDaten({
        mandanten, eintraege, pauschalen, module, leistungen, ansaetze, mitarbeitende,
        kostensaetze: kostensaetze ?? [], kosten: kosten ?? [], sqlFehlt: kostensaetze == null || kosten == null,
      });
      setFehler(null);
    }).catch((e) => { if (aktiv) setFehler(e.message); });
    return () => { aktiv = false; };
  }, [von, bis, version]);
  return { daten, fehler, neuLaden: () => setVersion((v) => v + 1) };
}

export function SqlHinweis() {
  return (
    <div className="hinweis-fehler">
      Für Kostensätze und weitere Mandatskosten bitte zuerst <code>supabase/mandatscontrolling-v8.sql</code> im Supabase SQL Editor ausführen.
      Bis dahin fehlen die Personalkosten in der Rechnung.
    </div>
  );
}
