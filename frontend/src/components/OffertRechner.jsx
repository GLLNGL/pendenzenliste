import { useMemo, useState } from 'react';
import api from '../api.js';
import { preisProEinheit } from '../lib/preise.js';
import { chf } from '../lib/offerte.js';
import {
  BRANCHEN, RECHTSFORMEN, MWST_PFLICHT_AB, SALDO_BIS, NP_GRUND, NP_ZUSCHLAEGE, NP_PREISLISTE,
  umsatzSchaetzen, umsatzVorschlag, npVorschlag, npPreislisteAbgleich,
} from '../lib/offertRechner.js';

const tausender = (z) => Math.round(Number(z) || 0).toLocaleString('de-CH');
const MWST_TEXT = { keine: 'keine (unter CHF 100\'000)', saldo: 'Saldosteuersatz (2× pro Jahr)', effektiv: 'effektiv (4× pro Jahr)' };

// Jahresbetrag einer Vorschlagszeile (fuer die Vorschau im Rechner).
function jahresbetrag(z, ansaetze) {
  const preis = preisProEinheit(z.leistung, ansaetze) ?? 0;
  return z.menge * preis * (z.leistung.turnus === 'jaehrlich' ? 1 : 12);
}

function Vorschau({ vorschlag, ansaetze, umsatz }) {
  const total = vorschlag.zeilen.reduce((s, z) => s + jahresbetrag(z, ansaetze), 0);
  return (
    <>
      <table className="tabelle offert-rechner-tabelle">
        <thead><tr><th>Position</th><th className="zahl">Menge</th><th className="zahl">CHF/Jahr</th></tr></thead>
        <tbody>
          {vorschlag.zeilen.map((z) => (
            <tr key={z.leistung.id}>
              <td>{z.leistung.name}{z.grund && <div className="offert-pos-zusatz">{z.grund}</div>}</td>
              <td className="zahl">{z.menge.toLocaleString('de-CH')} {z.leistung.einheit}{z.leistung.turnus === 'monatlich' ? '/Mt.' : ''}</td>
              <td className="zahl">{chf(jahresbetrag(z, ansaetze)).replace('CHF ', '')}</td>
            </tr>
          ))}
          {vorschlag.zeilen.length === 0 && <tr><td colSpan={3} className="leer-hinweis">Noch keine Angaben.</td></tr>}
        </tbody>
        {vorschlag.zeilen.length > 0 && (
          <tfoot>
            <tr><td><strong>Honorar pro Jahr (exkl. MWST)</strong></td><td></td><td className="zahl"><strong>{chf(total)}</strong></td></tr>
            {umsatz > 0 && <tr><td>pro Monat</td><td></td><td className="zahl">{chf(total / 12)}</td></tr>}
            {umsatz > 0 && <tr><td>in % vom Umsatz</td><td></td><td className="zahl">{((total / umsatz) * 100).toLocaleString('de-CH', { maximumFractionDigits: 2 })} %</td></tr>}
          </tfoot>
        )}
      </table>
      {vorschlag.fehlt.length > 0 && (
        <p className="feld-hinweis offert-rechner-fehlt">
          Nicht im Leistungskatalog (bitte SQL ausführen oder Leistung anlegen): {vorschlag.fehlt.join(', ')}
        </p>
      )}
    </>
  );
}

// Preiskalkulation: Positionen aus dem Jahresumsatz schaetzen oder eine Steuererklaerung fuer
// Privatpersonen nach Preisliste zusammenstellen. "Übernehmen" setzt die Positionen in die Offerte.
export default function OffertRechner({ leistungen, ansaetze, onUebernehmen, onKatalog }) {
  const [offen, setOffen] = useState(null); // null | 'umsatz' | 'np'
  const [u, setU] = useState({ umsatz: '', branche: 'beratung', rechtsform: 'gmbh', mitarbeitende: '0', mwst: 'auto', steuererklaerung: true, oeRechnung: '', krediProDebi: '', bankAnteil: '', komplex: null });
  const [np, setNp] = useState({ grund: 'einzel' });

  const schaetzung = useMemo(() => umsatzSchaetzen(u), [u]);
  const vorschlagU = useMemo(() => umsatzVorschlag(schaetzung, leistungen), [schaetzung, leistungen]);
  // Steuererklaerung Privatperson: Preise aus der im Programm hinterlegten Preisliste. Fehlt eine
  // Leistung noch im Katalog, rechnet die Vorschau mit dem Listenpreis; beim Uebernehmen wird sie angelegt.
  const npKatalog = useMemo(() => [
    ...leistungen,
    ...NP_PREISLISTE.filter((p) => !leistungen.some((l) => l.name === p.name)).map((p) => ({
      id: `np:${p.name}`, name: p.name, einheit: p.einheit, turnus: 'jaehrlich', preis_art: 'fix', festpreis_pro_einheit: p.preis, aktiv: true,
    })),
  ], [leistungen]);
  const vorschlagNp = useMemo(() => npVorschlag(np, npKatalog), [np, npKatalog]);
  const [npLaeuft, setNpLaeuft] = useState(false);
  const [npFehler, setNpFehler] = useState(null);

  const setze = (feld, wert) => setU((alt) => ({ ...alt, [feld]: wert }));
  // Branchenwechsel: Annahmen wieder auf die Branchenwerte setzen.
  const brancheWaehlen = (id) => setU((alt) => ({ ...alt, branche: id, oeRechnung: '', krediProDebi: '', bankAnteil: '', komplex: null }));

  function umsatzUebernehmen() {
    const s = schaetzung;
    const notiz = `Schätzung aus Umsatz: CHF ${tausender(s.umsatz)}, ${s.branche.name}, ${RECHTSFORMEN.find((r) => r.id === s.rechtsform)?.name}, `
      + `${s.mitarbeitende} MA; Ø Rechnung CHF ${tausender(s.oeRechnung)}, ${s.krediProDebi} Eingangsbelege je Rechnung, `
      + `+${Math.round(s.bankAnteil * 100)} % Bank → ${s.belegeMonat} Belege/Mt.; JAS ${s.jasStunden} Std.; MWST ${s.mwst}.`;
    onUebernehmen(vorschlagU.zeilen, { periode: 'monat', notiz });
    setOffen(null);
  }
  async function npUebernehmen() {
    setNpLaeuft(true);
    setNpFehler(null);
    try {
      let liste = leistungen;
      const fehlende = npPreislisteAbgleich(leistungen, ansaetze).filter((a) => !a.id);
      if (fehlende.length) {
        for (const a of fehlende) await api.preise.leistungen.speichern(null, a.daten);
        liste = await api.preise.leistungen.liste();
        onKatalog?.(liste);
      }
      onUebernehmen(npVorschlag(np, liste).zeilen, { periode: 'jahr', notiz: null });
      setOffen(null);
    } catch (e) {
      setNpFehler(`Leistungen konnten nicht in den Katalog übernommen werden: ${e.message}`);
    } finally {
      setNpLaeuft(false);
    }
  }

  return (
    <div className="offert-rechner">
      <div className="offert-rechner-knoepfe">
        <button type="button" className={`btn-klein${offen === 'umsatz' ? ' btn-klein-primaer' : ''}`} onClick={() => setOffen(offen === 'umsatz' ? null : 'umsatz')}>📈 Aus Jahresumsatz berechnen</button>
        <button type="button" className={`btn-klein${offen === 'np' ? ' btn-klein-primaer' : ''}`} onClick={() => setOffen(offen === 'np' ? null : 'np')}>🧾 Steuererklärung Privatperson</button>
      </div>

      {offen === 'umsatz' && (
        <div className="offert-rechner-panel">
          <p className="feld-hinweis">
            Der Umsatz wird über die Branche in eine Belegmenge umgerechnet (Aufwandtreiber der Buchhaltung),
            der Jahresabschluss nach Umsatzklasse geschätzt, MWST nach den gesetzlichen Grenzen. Annahmen sind änderbar.
          </p>
          <div className="feld-reihe">
            <div className="feld">
              <label htmlFor="or-umsatz">Jahresumsatz CHF</label>
              <input id="or-umsatz" inputMode="numeric" placeholder="z.B. 850'000" value={u.umsatz} onChange={(e) => setze('umsatz', e.target.value)} autoFocus />
            </div>
            <div className="feld">
              <label htmlFor="or-branche">Branche</label>
              <select id="or-branche" value={u.branche} onChange={(e) => brancheWaehlen(e.target.value)}>
                {BRANCHEN.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
              </select>
            </div>
          </div>
          <div className="feld-reihe">
            <div className="feld">
              <label htmlFor="or-rechtsform">Rechtsform</label>
              <select id="or-rechtsform" value={u.rechtsform} onChange={(e) => setze('rechtsform', e.target.value)}>
                {RECHTSFORMEN.map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}
              </select>
            </div>
            <div className="feld">
              <label htmlFor="or-ma">Mitarbeitende (Lohn)</label>
              <input id="or-ma" type="number" min="0" value={u.mitarbeitende} onChange={(e) => setze('mitarbeitende', e.target.value)} />
            </div>
          </div>
          <div className="feld-reihe">
            <div className="feld">
              <label htmlFor="or-mwst">MWST</label>
              <select id="or-mwst" value={u.mwst} onChange={(e) => setze('mwst', e.target.value)}>
                <option value="auto">automatisch → {MWST_TEXT[schaetzung.mwst]}</option>
                <option value="saldo" disabled={schaetzung.umsatz > SALDO_BIS}>Saldosteuersatz</option>
                <option value="effektiv">effektiv</option>
                <option value="keine">keine</option>
              </select>
            </div>
            <div className="feld feld-checkbox-unten">
              <label><input type="checkbox" checked={u.steuererklaerung} onChange={(e) => setze('steuererklaerung', e.target.checked)} /> Steuererklärung offerieren</label>
            </div>
          </div>
          <details className="offert-rechner-annahmen">
            <summary>Annahmen ({schaetzung.branche.name}): Ø Rechnung CHF {tausender(schaetzung.oeRechnung)} · {schaetzung.krediProDebi} Eingangsbelege je Rechnung · +{Math.round(schaetzung.bankAnteil * 100)} % Bank · {schaetzung.komplex ? 'komplex' : 'Standard'}</summary>
            <div className="feld-reihe offert-reihe-4">
              <div className="feld"><label htmlFor="or-oe">Ø Rechnung CHF</label><input id="or-oe" inputMode="numeric" placeholder={String(schaetzung.branche.oeRechnung)} value={u.oeRechnung} onChange={(e) => setze('oeRechnung', e.target.value)} /></div>
              <div className="feld"><label htmlFor="or-kredi">Eingangsbelege je Rechnung</label><input id="or-kredi" type="number" min="0" step="0.1" placeholder={String(schaetzung.branche.krediProDebi)} value={u.krediProDebi} onChange={(e) => setze('krediProDebi', e.target.value)} /></div>
              <div className="feld"><label htmlFor="or-bank">Bank-Zuschlag (0.25 = 25 %)</label><input id="or-bank" type="number" min="0" step="0.05" placeholder={String(schaetzung.branche.bankAnteil)} value={u.bankAnteil} onChange={(e) => setze('bankAnteil', e.target.value)} /></div>
              <div className="feld feld-checkbox-unten"><label><input type="checkbox" checked={schaetzung.komplex} onChange={(e) => setze('komplex', e.target.checked)} /> komplex</label></div>
            </div>
            <p className="feld-hinweis">
              MWST-Pflicht ab CHF {tausender(MWST_PFLICHT_AB)} Umsatz; Saldosteuersatz bis CHF {tausender(SALDO_BIS)}.
              Jahresabschluss: bis 250k 8 Std., bis 500k 12, bis 1 Mio. 16, bis 2 Mio. 24, bis 5 Mio. 32, darüber 40 (Einzelfirma 75 %).
            </p>
          </details>
          {schaetzung.umsatz > 0 && (
            <p className="offert-rechner-kennzahl">
              ≈ <strong>{schaetzung.belegeMonat} Belege pro Monat</strong> · Jahresabschluss <strong>{schaetzung.jasStunden} Std.</strong> · MWST {MWST_TEXT[schaetzung.mwst]}
            </p>
          )}
          <Vorschau vorschlag={vorschlagU} ansaetze={ansaetze} umsatz={schaetzung.umsatz} />
          <div className="offert-karte-fuss">
            <button type="button" className="btn btn-primary" disabled={!vorschlagU.zeilen.length} onClick={umsatzUebernehmen}>In Offerte übernehmen</button>
            <span className="feld-hinweis">Bestehende Positionen derselben Leistung erhalten die neue Menge.</span>
          </div>
        </div>
      )}

      {offen === 'np' && (
        <div className="offert-rechner-panel">
          <p className="feld-hinweis">Preisliste Steuern (Stand März 2026, exkl. MWST). Die Offerte wird auf «pro Jahr» umgestellt.</p>
          <div className="offert-rechner-grund">
            {NP_GRUND.map((g) => (
              <label key={g.id} className="offert-rechner-wahl">
                <input type="radio" name="np-grund" checked={np.grund === g.id} onChange={() => setNp((a) => ({ ...a, grund: g.id }))} /> {g.name}
              </label>
            ))}
          </div>
          <div className="offert-rechner-zuschlaege">
            {NP_ZUSCHLAEGE.map((z) => {
              const l = npKatalog.find((x) => x.name === z.name);
              const preis = l ? preisProEinheit(l, ansaetze) : null;
              return (
                <div key={z.id} className="offert-rechner-zuschlag">
                  {z.anzahl ? (
                    <input type="number" min="0" step={z.einheitText ? '0.5' : '1'} className="offert-zahl-eingabe" value={np[z.id] ?? ''} placeholder="0"
                      onChange={(e) => setNp((a) => ({ ...a, [z.id]: e.target.value }))} aria-label={`${z.name} Anzahl`} />
                  ) : (
                    <input type="checkbox" checked={!!np[z.id]} onChange={(e) => setNp((a) => ({ ...a, [z.id]: e.target.checked ? 1 : 0 }))} aria-label={z.name} />
                  )}
                  <span>{z.name}{z.einheitText ? ` (${z.einheitText})` : ''}</span>
                  <span className="zahl">{preis == null ? '–' : `+ ${chf(preis).replace('CHF ', '')}${z.einheitText ? ' /h' : ''}`}</span>
                </div>
              );
            })}
          </div>
          <Vorschau vorschlag={vorschlagNp} ansaetze={ansaetze} umsatz={0} />
          {npFehler && <div className="hinweis-fehler">{npFehler}</div>}
          <div className="offert-karte-fuss">
            <button type="button" className="btn btn-primary" disabled={!vorschlagNp.zeilen.length || npLaeuft} onClick={npUebernehmen}>{npLaeuft ? 'Übernimmt…' : 'In Offerte übernehmen'}</button>
            {npKatalog.length > leistungen.length && <span className="feld-hinweis">Fehlende Preise der Preisliste werden dabei in den Leistungskatalog aufgenommen.</span>}
          </div>
        </div>
      )}
    </div>
  );
}
