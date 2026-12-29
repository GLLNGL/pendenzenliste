import { MandantLink } from '../components/Seite.jsx';
import { Fragment, useCallback, useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import ZeitModal from '../components/ZeitModal.jsx';
import { useNavigate } from 'react-router-dom';
import api from '../api.js';
import { useMandanten } from '../hooks.js';
import { aufZeitAenderungHoeren } from '../events.js';
import { formatiereDatum, heutigesDatumISO } from '../format.js';
import { chf } from '../lib/offerte.js';
import { formatiereStundenSumme, formatiereDauer, artLabel, betragExtra } from '../lib/zeit.js';
import { zeitraumVon, auswerten, totale } from '../lib/rentabilitaet.js';

const MONATE = ['Januar', 'Februar', 'März', 'April', 'Mai', 'Juni', 'Juli', 'August', 'September', 'Oktober', 'November', 'Dezember'];
const h = (min) => formatiereStundenSumme(Math.round(min || 0));
const fr = (x) => (x == null ? '–' : chf(x).replace('CHF ', ''));
const prozent = (x) => (x == null ? '–' : `${Math.round(x * 100)} %`);

function Balken({ anteil, ampel }) {
  if (anteil == null) return <span className="text-gedaempft">keine Planzeit</span>;
  return (
    <span className="zv-balken" title={prozent(anteil)}>
      <span className={`zv-balken-fuell zv-${ampel}`} style={{ width: `${Math.min(anteil, 1.5) / 1.5 * 100}%` }} />
      <span className="zv-balken-100" />
      <span className="zv-balken-text">{prozent(anteil)}</span>
    </span>
  );
}

// Zeit & Verrechnung: Pauschal-Zeit gegen offerierte Planzeit (Ampel, effektiver Satz) und die
// noch nicht verrechnete Extra-Zeit pro Mandant -- mit Sprung zum Detailrapport/Rechnung.
export default function ZeitVerrechnung() {
  const heute = heutigesDatumISO();
  const [jahrHeute, monatHeute] = heute.split('-').map(Number);
  const [art, setArt] = useState('jahr');
  const [jahr, setJahr] = useState(jahrHeute);
  const [nr, setNr] = useState(monatHeute);
  const [daten, setDaten] = useState(null);
  const [offen, setOffen] = useState(new Set());
  const [fehler, setFehler] = useState(null);
  const [zeitOffen, setZeitOffen] = useState(null);
  const [filter, setFilter] = useState('alle');
  const [ansicht, setAnsicht] = useState(() => { try { return localStorage.getItem('verrechnen-ansicht') || 'karten'; } catch { return 'karten'; } });
  function ansichtWaehlen(w) {
    setAnsicht(w);
    try { localStorage.setItem('verrechnen-ansicht', w); } catch { /* ohne Speicher weiter */ }
  }
  const monate = ansicht === 'monate';
  const mandanten = useMandanten();
  const navigate = useNavigate();

  const zeitraum = useMemo(() => zeitraumVon({ art: monate ? 'jahr' : art, jahr, nr: art === 'quartal' ? Math.min(nr, 4) : nr }, heute), [art, jahr, nr, heute, monate]);

  const laden = useCallback(() => {
    Promise.all([
      api.zeit.liste({ von: zeitraum.von, bis: zeitraum.bis }),
      api.pauschalen.liste(),
      api.preise.leistungen.liste(),
      api.preise.ansaetze.liste(),
      api.zeit.liste({ art: 'extra' }),
      api.rapporte.offen(),
    ]).then(([eintraege, pauschalen, leistungen, ansaetze, extra, offenAlle]) => {
      setDaten({ eintraege, pauschalen, leistungen, ansaetze, offeneExtra: extra.filter((e) => !e.rapport_id), offenAlle });
      setFehler(null);
    }).catch((e) => setFehler(e.message));
  }, [zeitraum.von, zeitraum.bis]);
  useEffect(() => {
    laden();
    return aufZeitAenderungHoeren(laden);
  }, [laden]);

  const zeilen = useMemo(() => (daten ? auswerten({ ...daten, zeitraum, mandanten }) : []), [daten, zeitraum, mandanten]);
  const eintraegeVon = (mandantId) => {
    if (!daten) return [];
    const imZeitraum = daten.eintraege.filter((e) => e.mandant_id === mandantId && e.minuten != null);
    const ids = new Set(imZeitraum.map((e) => e.id));
    const offenAusserhalb = daten.offeneExtra.filter((e) => e.mandant_id === mandantId && e.minuten != null && !ids.has(e.id));
    return [...imZeitraum, ...offenAusserhalb].sort((a, b) => (a.datum < b.datum ? 1 : a.datum > b.datum ? -1 : b.id - a.id));
  };
  const t = totale(zeilen);
  const offenProMandant = new Map();
  for (const e of daten?.offenAlle ?? []) {
    const o = offenProMandant.get(e.mandant_id) ?? { von: e.datum, bis: e.datum, minuten: 0 };
    if (e.datum < o.von) o.von = e.datum;
    if (e.datum > o.bis) o.bis = e.datum;
    o.minuten += e.minuten;
    offenProMandant.set(e.mandant_id, o);
  }
  const intern = (daten?.eintraege ?? []).filter((e) => e.art === 'intern' && e.minuten != null).reduce((s, e) => s + e.minuten, 0);
  const umschalten = (id) => setOffen((alt) => { const n = new Set(alt); if (n.has(id)) n.delete(id); else n.add(id); return n; });
  const jahre = [jahrHeute + 1, jahrHeute, jahrHeute - 1, jahrHeute - 2];

  return (
    <div className="offerten-seite zv-seite">
      <div className="cockpit-kopfzeile">
        <h1 className="seiten-titel">Verrechnen</h1>
        <span className="cockpit-kopf-hinweis">Pauschal-Zeit gegen offerierte Planzeit · Extra-Zeit verrechnen</span>
        <span className="kopfzeile-aktionen zv-zeitraum">
          <span className="zv-ansicht" role="group" aria-label="Ansicht">
            {[['karten', 'Pro Mandant'], ['monate', 'Monatsansicht']].map(([w, l]) => (
              <button key={w} type="button" className={`btn-klein ${ansicht === w ? 'gewaehlt' : ''}`} onClick={() => ansichtWaehlen(w)}>{l}</button>
            ))}
          </span>
          {!monate && [['monat', 'Monat'], ['quartal', 'Quartal'], ['jahr', 'Jahr']].map(([w, l]) => (
            <button key={w} type="button" className={`btn-klein ${art === w ? 'gewaehlt' : ''}`} onClick={() => { setArt(w); setNr(w === 'quartal' ? Math.ceil(monatHeute / 3) : monatHeute); }}>{l}</button>
          ))}
          {!monate && art === 'monat' && <select value={nr} onChange={(e) => setNr(Number(e.target.value))}>{MONATE.map((m, i) => <option key={m} value={i + 1}>{m}</option>)}</select>}
          {!monate && art === 'quartal' && <select value={nr} onChange={(e) => setNr(Number(e.target.value))}>{[1, 2, 3, 4].map((q) => <option key={q} value={q}>{q}. Quartal</option>)}</select>}
          <select value={jahr} onChange={(e) => setJahr(Number(e.target.value))}>{jahre.map((j) => <option key={j} value={j}>{j}</option>)}</select>
        </span>
      </div>
      {fehler && <div className="hinweis-fehler">{fehler}</div>}

      <div className="zv-leiste">
        <span><strong>Pauschal-Zeit</strong> {h(t.istMinuten)} von {h(t.planMinuten)} {t.anteil != null && <Balken anteil={t.anteil} ampel={t.anteil <= 0.9 ? 'gruen' : t.anteil <= 1.1 ? 'gelb' : 'rot'} />}</span>
        <span><strong>Eff. Satz</strong> {t.satz == null ? '–' : `CHF ${fr(t.satz)}`}</span>
        <span className={t.offenBetrag > 0 ? 'zv-leiste-offen' : ''}><strong>Extras offen</strong> CHF {fr(t.offenBetrag)} <span className="text-gedaempft">({h(t.offenMinuten)})</span></span>
        <span><strong>Intern</strong> {h(intern)}</span>
      </div>

      {monate ? (
        <Monatsansicht daten={daten} mandanten={mandanten} jahr={jahr} heute={heute} />
      ) : (
        <>
      <p className="zv-erklaerung">
        Pro Mandant getrennt: <strong>Pauschale</strong> (im Preis inbegriffen, Zeit gegen die offerierte Planzeit) und
        {' '}<strong>Extras</strong> (nach Aufwand, werden zusätzlich verrechnet).
      </p>
      <div className="status-chips zv-filter" role="group" aria-label="Filter">
        {[['alle', 'Alle Mandanten', zeilen.length], ['extra', 'Extras offen', zeilen.filter((m) => m.offenMinuten > 0).length], ['ueber', 'Pauschale über Plan', zeilen.filter((m) => m.anteil != null && m.anteil > 1.1).length]].map(([w, l, n]) => (
          <button key={w} type="button" className={`status-chip ${filter === w ? 'aktiv' : ''}`} onClick={() => setFilter(w)}>{l} <span>{n}</span></button>
        ))}
      </div>

      <div className="zv-karten">
        {[...zeilen].sort((x, y) => (y.offenBetrag > 0) - (x.offenBetrag > 0) || (y.offenBetrag ?? 0) - (x.offenBetrag ?? 0)).filter((m) => (filter === 'extra' ? m.offenMinuten > 0 : filter === 'ueber' ? (m.anteil != null && m.anteil > 1.1) : true)).map((m) => (
          <MandantKarte key={m.mandantId} m={m} offen={offen.has(m.mandantId)} onUmschalten={() => umschalten(m.mandantId)}
            eintraege={offen.has(m.mandantId) ? eintraegeVon(m.mandantId) : []} zeitraum={zeitraum} onEintrag={(e) => setZeitOffen(e)}
            offen2={offenProMandant.get(m.mandantId)}
            onVerrechnen={() => { const o = offenProMandant.get(m.mandantId); navigate(`/rapporte/neu?mandant=${m.mandantId}&von=${o.von}&bis=${o.bis}`); }} />
        ))}
        {daten && zeilen.length === 0 && <div className="leer-hinweis">Keine Pauschalen und keine Zeit im Zeitraum.</div>}
        {!daten && !fehler && <div className="leer-hinweis">Lädt…</div>}
      </div>
        </>
      )}
      {zeitOffen && createPortal(
        <ZeitModal eintrag={zeitOffen} onSchliessen={() => setZeitOffen(null)} onGespeichert={() => { setZeitOffen(null); laden(); }} />,
        document.body,
      )}
      <p className="feld-hinweis zv-legende">Ampel der Pauschale: grün bis 90 % der Planzeit, gelb bis 110 %, rot darüber. Planzeit = Menge × Zeit pro Einheit (Preise &amp; Katalog), anteilig für den Zeitraum. Zeit ohne Leistung zählt beim Mandanten, nicht bei einer Leistung.</p>
    </div>
  );
}

function EintragsTabelle({ eintraege, zeitraum, onEintrag, mitStatus }) {
  if (!eintraege.length) return <div className="leer-hinweis">Keine Einträge im Zeitraum.</div>;
  return (
    <table className="tabelle zv-eintraege">
      <thead><tr><th>Datum</th><th>Arbeit</th><th>Leistung</th><th>Person</th>{mitStatus && <th>Art</th>}<th className="zahl">Dauer</th>{mitStatus && <th className="zahl">CHF</th>}{mitStatus && <th>Status</th>}</tr></thead>
      <tbody>
        {eintraege.map((e) => {
          const ausserhalb = e.datum < zeitraum.von || e.datum > zeitraum.bis;
          return (
            <tr key={e.id} className={`klickbar ${e.rapport_id ? 'zv-verrechnet' : ''}`} onClick={() => onEintrag(e)}>
              <td>{formatiereDatum(e.datum)}{ausserhalb && <span className="text-gedaempft" title="ausserhalb des Zeitraums, aber noch offen"> *</span>}</td>
              <td>{e.beschreibung || e.pendenzen?.titel || '–'}</td>
              <td>{e.leistungen?.name ?? '–'}</td>
              <td>{e.mitarbeitende?.name ?? ''}</td>
              {mitStatus && <td><span className={`zeit-art zeit-art-${e.art}`}>{artLabel(e.art)}</span></td>}
              <td className="zahl">{formatiereDauer(e.minuten)}</td>
              {mitStatus && <td className="zahl">{e.art === 'extra' ? fr(betragExtra(e)) : ''}</td>}
              {mitStatus && <td>{e.rapport_id ? <span className="text-gedaempft">verrechnet</span> : e.art === 'extra' ? <strong className="liq-plus">offen</strong> : ''}</td>}
            </tr>
          );
        })}
      </tbody>
    </table>
  );
}

// Eine Karte pro Mandant mit zwei klar getrennten Bloecken: Pauschale (im Preis inbegriffen)
// und Extras (nach Aufwand, zusaetzlich zu verrechnen).
function MandantKarte({ m, offen, onUmschalten, onVerrechnen, eintraege, zeitraum, onEintrag, offen2 }) {
  const satzKlasse = (satz, ziel) => (satz == null || ziel == null ? '' : satz >= ziel ? 'zv-gut' : satz >= ziel * 0.8 ? 'zv-knapp' : 'zv-tief');
  const extras = eintraege.filter((e) => e.art === 'extra');
  const pauschalEintraege = eintraege.filter((e) => e.art !== 'extra');
  const hatExtras = m.extraMinuten > 0 || m.offenMinuten > 0;
  return (
    <section className={`karte zv-karte ${m.offenMinuten > 0 ? 'mit-offen' : ''}`}>
      <div className="zv-karte-kopf">
        <button type="button" className="zv-karte-name" onClick={onUmschalten} aria-expanded={offen}>
          <span className="zv-pfeil">{offen ? '▾' : '▸'}</span> {m.name}
        </button>
        <MandantLink id={m.mandantId} name="Akte →" reiter="verrechnung" />
        <span className="zv-karte-aktion">
          {offen2?.minuten > 0 && <button type="button" className="btn-klein btn-klein-primaer" onClick={onVerrechnen} title={`${h(offen2.minuten)} noch nicht rapportiert`}>Rapportieren</button>}
        </span>
      </div>

      <div className="zv-bloecke">
        <div className="zv-block zv-block-pauschal">
          <div className="zv-block-titel">Pauschale <span>im Preis inbegriffen</span></div>
          {m.planMinuten > 0 || m.istMinuten > 0 ? (
            <>
              <div className="zv-block-zahl">{h(m.istMinuten)} <span className="zv-von">von {h(m.planMinuten)} geplant</span></div>
              <Balken anteil={m.anteil} ampel={m.ampel} />
              <div className="zv-block-text">Ertrag CHF {fr(m.ertrag)}{m.satz != null && <> · effektiv CHF {fr(m.satz)}/h</>}</div>
            </>
          ) : <div className="text-gedaempft">Keine Pauschale im Zeitraum.</div>}
        </div>
        <div className="zv-block zv-block-extra">
          <div className="zv-block-titel">Extras <span>nach Aufwand, zusätzlich zu verrechnen</span></div>
          {hatExtras ? (
            <>
              <div className="zv-block-zahl">{h(m.extraMinuten)} <span className="zv-von">· CHF {fr(m.extraBetrag)} im Zeitraum</span></div>
              <div className="zv-block-text">
                {m.offenMinuten > 0
                  ? <strong className="liq-plus">Noch nicht verrechnet: CHF {fr(m.offenBetrag)} ({h(m.offenMinuten)})</strong>
                  : <span className="text-gedaempft">Alles verrechnet.</span>}
              </div>
            </>
          ) : <div className="text-gedaempft">Keine Extras.</div>}
        </div>
      </div>

      {offen && (
        <div className="zv-details">
          <div className="zv-detail-block">
            <div className="zv-detail-titel">Pauschale: Leistungen</div>
            {m.leistungen.length ? (
              <table className="tabelle zv-eintraege">
                <thead><tr><th>Leistung</th><th className="zahl">Plan</th><th className="zahl">Ist</th><th>Auslastung</th><th className="zahl">Ertrag</th><th className="zahl">Eff. Satz</th></tr></thead>
                <tbody>
                  {m.leistungen.map((l) => (
                    <tr key={l.leistungId ?? 0}>
                      <td>{l.name}</td>
                      <td className="zahl">{h(l.planMinuten)}</td>
                      <td className="zahl">{h(l.istMinuten)}</td>
                      <td><Balken anteil={l.anteil} ampel={l.ampel} /></td>
                      <td className="zahl">{fr(l.ertrag)}</td>
                      <td className={`zahl ${satzKlasse(l.satz, l.zielsatz)}`} title={l.zielsatz ? `Zielsatz CHF ${fr(l.zielsatz)}` : undefined}>{l.satz == null ? '–' : fr(l.satz)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            ) : <div className="text-gedaempft">Keine Pauschal-Leistungen.</div>}
            <div className="zv-detail-titel">Pauschale: erfasste Zeit ({pauschalEintraege.length}) · Klick zum Korrigieren</div>
            <EintragsTabelle eintraege={pauschalEintraege} zeitraum={zeitraum} onEintrag={onEintrag} mitStatus={false} />
          </div>
          <div className="zv-detail-block">
            <div className="zv-detail-titel">Extras: erfasste Zeit ({extras.length}) · Klick zum Korrigieren</div>
            <EintragsTabelle eintraege={extras} zeitraum={zeitraum} onEintrag={onEintrag} mitStatus />
            {extras.some((e) => e.datum < zeitraum.von || e.datum > zeitraum.bis) && <div className="feld-hinweis">* noch nicht verrechnete Extra-Zeit ausserhalb des gewählten Zeitraums</div>}
          </div>
        </div>
      )}
    </section>
  );
}

// Monatsansicht: ein Raster Mandant x Monat fuer das gewaehlte Jahr. Pro Mandant zwei Zeilen,
// getrennt: Pauschale (Auslastung gegen Planzeit) und Extras (Betrag, offen = noch nicht verrechnet).
function Monatsansicht({ daten, mandanten, jahr, heute }) {
  const monatsDaten = useMemo(() => {
    if (!daten) return null;
    const proMandant = new Map();
    for (let mo = 1; mo <= 12; mo += 1) {
      const zr = zeitraumVon({ art: 'monat', jahr, nr: mo }, heute);
      const imMonat = daten.eintraege.filter((e) => e.datum >= zr.von && e.datum <= zr.bis);
      const ergebnis = auswerten({ ...daten, eintraege: imMonat, offeneExtra: [], zeitraum: zr, mandanten });
      for (const m of ergebnis) {
        const offenBetrag = imMonat.filter((e) => e.mandant_id === m.mandantId && e.art === 'extra' && !e.rapport_id && e.minuten != null)
          .reduce((sum, e) => sum + betragExtra(e), 0);
        if (!proMandant.has(m.mandantId)) proMandant.set(m.mandantId, { name: m.name, monate: Array(12).fill(null) });
        proMandant.get(m.mandantId).monate[mo - 1] = { ist: m.istMinuten, plan: m.planMinuten, anteil: m.anteil, ampel: m.ampel, extraMin: m.extraMinuten, extraBetrag: m.extraBetrag, offenBetrag };
      }
    }
    return [...proMandant.entries()].map(([id, v]) => ({ id, ...v })).sort((a, b) => a.name.localeCompare(b.name, 'de-CH'));
  }, [daten, mandanten, jahr, heute]);

  if (!monatsDaten) return <div className="leer-hinweis">Lädt…</div>;
  if (!monatsDaten.length) return <div className="leer-hinweis">Keine Pauschalen und keine Zeit im Jahr {jahr}.</div>;
  const kurz = ['Jan', 'Feb', 'Mär', 'Apr', 'Mai', 'Jun', 'Jul', 'Aug', 'Sep', 'Okt', 'Nov', 'Dez'];
  const summe = (liste, f) => liste.reduce((sum, z) => sum + (z ? f(z) : 0), 0);
  return (
    <div className="karte zv-monate-karte">
      <p className="zv-erklaerung">
        Jahr {jahr}, pro Mandant zwei Zeilen: <strong>Pauschale</strong> (Zeit gegen Planzeit, Farbe = Auslastung) und <strong>Extras</strong> (CHF nach Aufwand, <span className="liq-plus">gelb</span> = noch nicht verrechnet).
      </p>
      <div className="zv-monate-scroll">
        <table className="tabelle zv-monate">
          <thead>
            <tr><th>Mandant</th><th /> {kurz.map((k, i) => <th key={k} className={`zahl ${monatHeuteMarke(jahr, i + 1, heute) ? 'zv-heute' : ''}`}>{k}</th>)}<th className="zahl">Total</th></tr>
          </thead>
          <tbody>
            {monatsDaten.map((m) => (
              <Fragment key={m.id}>
                <tr className="zv-monate-pauschal">
                  <td rowSpan={2} className="zv-monate-name"><strong>{m.name}</strong></td>
                  <td className="zv-monate-art">Pauschale</td>
                  {m.monate.map((z, i) => (
                    <td key={i} className="zahl">
                      {z && (z.plan > 0 || z.ist > 0) ? (
                        <span className={`zv-zelle zv-${z.ampel ?? 'keine'}`} title={`${h(z.ist)} von ${h(z.plan)} geplant${z.anteil != null ? ` (${prozent(z.anteil)})` : ''}`}>{z.anteil != null ? prozent(z.anteil) : h(z.ist)}</span>
                      ) : <span className="text-gedaempft">–</span>}
                    </td>
                  ))}
                  <td className="zahl">{h(summe(m.monate, (z) => z.ist))} <span className="text-gedaempft">/ {h(summe(m.monate, (z) => z.plan))}</span></td>
                </tr>
                <tr className="zv-monate-extra">
                  <td className="zv-monate-art">Extras</td>
                  {m.monate.map((z, i) => (
                    <td key={i} className="zahl">
                      {z && z.extraMin > 0 ? (
                        <span className={`zv-zelle ${z.offenBetrag > 0 ? 'zv-offen' : 'zv-ok'}`} title={`${h(z.extraMin)}${z.offenBetrag > 0 ? ` · davon offen CHF ${fr(z.offenBetrag)}` : ' · verrechnet'}`}>{fr(z.extraBetrag)}</span>
                      ) : <span className="text-gedaempft">–</span>}
                    </td>
                  ))}
                  <td className="zahl"><strong>{fr(summe(m.monate, (z) => z.extraBetrag))}</strong>{summe(m.monate, (z) => z.offenBetrag) > 0 && <div className="liq-plus">offen {fr(summe(m.monate, (z) => z.offenBetrag))}</div>}</td>
                </tr>
              </Fragment>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

function monatHeuteMarke(jahr, monat, heute) {
  return heute.startsWith(`${jahr}-${String(monat).padStart(2, '0')}`);
}
