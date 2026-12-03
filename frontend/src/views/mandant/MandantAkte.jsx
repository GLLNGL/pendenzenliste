import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import api from '../../api.js';
import Badge from '../../components/Badge.jsx';
import PendenzModal from '../../components/PendenzModal.jsx';
import ZeitModal from '../../components/ZeitModal.jsx';
import { Aufmerksamkeit, Kennzahl, Kennzahlen } from '../../components/Seite.jsx';
import { OFFENE_STATUS } from '../../constants.js';
import { aufAenderungHoeren, aufZeitAenderungHoeren } from '../../events.js';
import { formatiereDatum, heutigesDatumISO } from '../../format.js';
import { useMandanten, useMitarbeitende } from '../../hooks.js';
import { letzteMonate, mandateAuswerten } from '../../lib/controlling.js';
import { aktenHinweise, aktenKennzahlen } from '../../lib/mandantAkte.js';
import { artLabel, formatiereDauer } from '../../lib/zeit.js';
import { AmpelMarke, chf, stunden } from '../erfassung/controllingTeile.jsx';
import { KostenFenster, MargeDetail } from '../erfassung/MargeDetail.jsx';

const ohneTabelle = (e) => /kostensaetze|mandant_kosten|einkauf_monat|schema cache|does not exist/i.test(e?.message ?? '');

/**
 * Alle Daten der Mandantenakte in einem Zug: offene Pendenzen, Zeit der letzten 12 Monate,
 * Extra-Zeit (fuer "nicht verrechnet") und die Nachkalkulation rollierend 12 Monate.
 */
export function useMandantAkte(mandant) {
  const [daten, setDaten] = useState(null);
  const [fehler, setFehler] = useState(null);
  const [version, setVersion] = useState(0);
  const heute = heutigesDatumISO();
  const id = mandant?.id ?? null;

  const neuLaden = useCallback(() => setVersion((v) => v + 1), []);
  useEffect(() => {
    const weg1 = aufAenderungHoeren(neuLaden);
    const weg2 = aufZeitAenderungHoeren(neuLaden);
    return () => { weg1(); weg2(); };
  }, [neuLaden]);

  useEffect(() => {
    if (!id) return undefined;
    let aktiv = true;
    const monat = heute.slice(0, 7);
    const von = `${letzteMonate(monat, 12)[0]}-01`;
    Promise.all([
      api.pendenzen.liste({ status: OFFENE_STATUS.join(','), mandantId: id }),
      api.zeit.liste({ mandantId: id, von }),
      api.zeit.liste({ mandantId: id, art: 'extra' }),
      api.pauschalen.liste(),
      api.preise.abacusModule.liste(),
      api.preise.leistungen.liste(),
      api.preise.ansaetze.liste(),
      api.mitarbeitende.liste(),
      api.kostensaetze.liste().catch((e) => { if (ohneTabelle(e)) return []; throw e; }),
      api.mandantKosten.liste().catch((e) => { if (ohneTabelle(e)) return []; throw e; }),
    ]).then(([pendenzen, eintraege, extra, pauschalen, module, leistungen, ansaetze, mitarbeitende, kostensaetze, kosten]) => {
      if (!aktiv) return;
      setDaten({
        mandantId: id,
        pendenzen: pendenzen.filter((p) => !p.uebergeordnete_pendenz_id),
        eintraege, extra, pauschalen, module, leistungen, ansaetze, mitarbeitende, kostensaetze,
        kosten: kosten.filter((k) => k.mandant_id === id),
      });
      setFehler(null);
    }).catch((e) => { if (aktiv) setFehler(e.message); });
    return () => { aktiv = false; };
  }, [id, version, heute]);

  const auswertung = useMemo(() => {
    if (!daten || daten.mandantId !== id || !mandant) return null;
    const zeitraum = { von: `${letzteMonate(heute.slice(0, 7), 12)[0]}-01`, bis: heute };
    const zeile = mandateAuswerten({
      mandanten: [mandant], eintraege: daten.eintraege, pauschalen: daten.pauschalen.filter((p) => p.mandant_id === id),
      module: daten.module, kosten: daten.kosten, kostensaetze: daten.kostensaetze, leistungen: daten.leistungen,
      ansaetze: daten.ansaetze, zeitraum, reiheBis: heute.slice(0, 7), heute,
    })[0] ?? null;
    return zeile ? { ...zeile, kostenListe: daten.kosten, sollQuelle: mandant.soll_stunden_monat != null ? 'am Mandanten' : 'aus Pauschalen' } : null;
  }, [daten, id, mandant, heute]);

  const aktuell = daten && daten.mandantId === id ? daten : null;
  const kennzahlen = useMemo(() => (aktuell ? aktenKennzahlen({ ...aktuell, heute }) : null), [aktuell, heute]);
  return { daten: aktuell, auswertung, kennzahlen, fehler, neuLaden, heute };
}

function rapportPfad(mandantId, zusatz) {
  return `/rapporte/neu?mandant=${mandantId}${zusatz?.von ? `&von=${zusatz.von}&bis=${zusatz.bis}` : ''}`;
}

/** Reiter "Uebersicht": Kennzahlen, Aufmerksamkeit, naechste Pendenzen. */
export function AkteUebersicht({ mandant, akte, onboardingOffen, hatOfferte, pauschaleMonat, onReiter, onPauschale, onNeuePendenz, onNeueZeit }) {
  const { kennzahlen, auswertung, daten, heute } = akte;
  if (!kennzahlen) return <p className="text-gedaempft">Laden …</p>;
  const punkte = aktenHinweise({ kennzahlen, auswertung, mandant: { ...mandant, hatOfferte }, onboardingOffen, heute }).map((p) => ({
    ...p,
    aktion: {
      pendenzen: { text: 'Pendenzen', onClick: () => onReiter('pendenzen') },
      rapport: { text: `Verrechnen (CHF ${chf(p.betrag, { ohneRappen: true })})`, zu: rapportPfad(mandant.id, kennzahlen.zusatz) },
      pauschale: { text: 'Pauschale anpassen', onClick: onPauschale },
      marge: { text: 'Marge ansehen', onClick: () => onReiter('marge') },
      onboarding: { text: 'Onboarding', onClick: () => onReiter('onboarding') },
      offerte: { text: 'Offerte erstellen', zu: `/offerten/neu?mandant=${mandant.id}&von=mandanten` },
    }[p.aktion],
  }));
  const naechste = [...daten.pendenzen].sort((a, b) => String(a.faelligkeit ?? '9999').localeCompare(String(b.faelligkeit ?? '9999'))).slice(0, 5);
  return (
    <div className="akte-uebersicht">
      <Kennzahlen>
        <Kennzahl titel="Offene Pendenzen" wert={kennzahlen.offen} ton={kennzahlen.ueberfaellig ? 'kritisch' : null}
          zusatz={kennzahlen.ueberfaellig ? `${kennzahlen.ueberfaellig} überfällig` : null} onClick={() => onReiter('pendenzen')} />
        <Kennzahl titel="Zeit dieser Monat" wert={stunden(kennzahlen.minutenMonat)} onClick={() => onReiter('zeit')} />
        <Kennzahl titel="Nicht verrechnet" wert={`CHF ${chf(kennzahlen.zusatz.betrag, { ohneRappen: true })}`} ton={kennzahlen.zusatz.anzahl ? 'warnung' : null}
          zusatz={kennzahlen.zusatz.anzahl ? stunden(kennzahlen.zusatz.minuten) : 'nichts offen'} onClick={() => onReiter('verrechnung')} />
        <Kennzahl titel="Marge 12 Monate" wert={auswertung ? <AmpelMarke ampel={auswertung.ampel} marge={auswertung.dienstMarge} /> : '–'}
          zusatz={pauschaleMonat > 0 ? `Pauschale CHF ${chf(pauschaleMonat, { ohneRappen: true })}/Mt.` : 'keine Pauschale'} onClick={() => onReiter('marge')} />
      </Kennzahlen>
      <Aufmerksamkeit punkte={punkte} />
      <section>
        <div className="akte-abschnitt-kopf">
          <h2 className="abschnitt-titel">Nächste Pendenzen</h2>
          <span className="akte-aktionen">
            <button type="button" className="btn-klein" onClick={onNeuePendenz}>+ Pendenz</button>
            <button type="button" className="btn-klein" onClick={onNeueZeit}>+ Zeit</button>
          </span>
        </div>
        <PendenzTabelle pendenzen={naechste} heute={heute} leer="Keine offenen Pendenzen." />
        {daten.pendenzen.length > naechste.length && <button type="button" className="btn-link" onClick={() => onReiter('pendenzen')}>Alle {daten.pendenzen.length} anzeigen</button>}
      </section>
    </div>
  );
}

function PendenzTabelle({ pendenzen, heute, leer, onOeffnen }) {
  if (!pendenzen.length) return <p className="text-gedaempft">{leer}</p>;
  return (
    <table className="tabelle">
      <thead><tr><th>Fällig</th><th>Pendenz</th><th>Status</th><th>Bearbeiter</th><th /></tr></thead>
      <tbody>
        {pendenzen.map((p) => (
          <tr key={p.id} className={onOeffnen ? 'klickbar' : ''} onClick={onOeffnen ? () => onOeffnen(p) : undefined}>
            <td className={p.faelligkeit && p.faelligkeit < heute ? 'text-ueberfaellig' : ''}>{p.faelligkeit ? formatiereDatum(p.faelligkeit) : '–'}</td>
            <td>{p.titel}{p.teilaufgaben_gesamt > 0 && <span className="text-gedaempft"> · {p.teilaufgaben_erledigt}/{p.teilaufgaben_gesamt}</span>}</td>
            <td>{p.status}</td>
            <td>{p.bearbeiter_name ?? '–'}</td>
            <td><Badge prioritaet={p.prioritaet} /></td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

/** Reiter "Pendenzen": offene Pendenzen, Klick oeffnet das Arbeitsfenster. */
export function AktePendenzen({ akte, onNeuePendenz, onOeffnen, erledigtAnzeigen }) {
  if (!akte.daten) return <p className="text-gedaempft">Laden …</p>;
  return (
    <div>
      <div className="akte-abschnitt-kopf">
        <span className="text-gedaempft">{akte.daten.pendenzen.length} offen</span>
        <span className="akte-aktionen">
          <button type="button" className="btn-klein" onClick={erledigtAnzeigen}>Erledigte Aufträge</button>
          <button type="button" className="btn btn-primary" onClick={onNeuePendenz}>+ Pendenz</button>
        </span>
      </div>
      <PendenzTabelle
        pendenzen={[...akte.daten.pendenzen].sort((a, b) => String(a.faelligkeit ?? '9999').localeCompare(String(b.faelligkeit ?? '9999')))}
        heute={akte.heute} leer="Keine offenen Pendenzen." onOeffnen={onOeffnen}
      />
    </div>
  );
}

/** Reiter "Zeit": Zeiteintraege der letzten 12 Monate. */
export function AkteZeit({ akte, onNeueZeit, onEintrag }) {
  if (!akte.daten) return <p className="text-gedaempft">Laden …</p>;
  const eintraege = akte.daten.eintraege.filter((e) => e.minuten != null);
  const summe = eintraege.reduce((s, e) => s + Number(e.minuten), 0);
  return (
    <div>
      <div className="akte-abschnitt-kopf">
        <span className="text-gedaempft">Letzte 12 Monate · {stunden(summe)} in {eintraege.length} Einträgen</span>
        <span className="akte-aktionen"><button type="button" className="btn btn-primary" onClick={onNeueZeit}>+ Zeit</button></span>
      </div>
      {eintraege.length === 0 ? <p className="text-gedaempft">Keine Zeit erfasst.</p> : (
        <table className="tabelle">
          <thead><tr><th>Datum</th><th>Person</th><th>Leistung / Tätigkeit</th><th>Beschreibung</th><th>Art</th><th className="zahl">Dauer</th></tr></thead>
          <tbody>
            {eintraege.slice(0, 200).map((e) => (
              <tr key={e.id} className="klickbar" onClick={() => onEintrag(e)}>
                <td>{formatiereDatum(e.datum)}</td>
                <td>{e.mitarbeitende?.name ?? '–'}</td>
                <td>{e.leistungen?.name ?? e.taetigkeiten?.name ?? '–'}</td>
                <td className="text-gedaempft">{e.beschreibung ?? e.pendenzen?.titel ?? ''}</td>
                <td>{artLabel(e.art)}{e.art === 'extra' && !e.rapport_id ? <span className="text-ueberfaellig"> · offen</span> : ''}</td>
                <td className="zahl">{formatiereDauer(e.minuten)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      {eintraege.length > 200 && <p className="text-gedaempft">Die ältesten {eintraege.length - 200} Einträge sind im Zeitjournal.</p>}
    </div>
  );
}

/** Reiter "Verrechnung": offene Zusatzleistungen, Pauschalen, Rapport erstellen. */
export function AkteVerrechnung({ mandant, akte, pauschaleMonat, onPauschale, onEintrag }) {
  if (!akte.daten) return <p className="text-gedaempft">Laden …</p>;
  const z = akte.kennzahlen.zusatz;
  const offen = akte.daten.extra.filter((e) => e.minuten != null && !e.rapport_id).sort((a, b) => (a.datum < b.datum ? -1 : 1));
  return (
    <div>
      <Kennzahlen>
        <Kennzahl titel="Pauschale pro Monat" wert={pauschaleMonat > 0 ? `CHF ${chf(pauschaleMonat)}` : '–'} onClick={onPauschale} zusatz="Preise & Pauschalen bearbeiten" />
        <Kennzahl titel="Zusatzleistungen offen" wert={`CHF ${chf(z.betrag)}`} ton={z.anzahl ? 'warnung' : null} zusatz={z.anzahl ? `${stunden(z.minuten)} · ${formatiereDatum(z.von)} – ${formatiereDatum(z.bis)}` : 'nichts offen'} />
      </Kennzahlen>
      <div className="akte-abschnitt-kopf">
        <h2 className="abschnitt-titel">Noch nicht verrechnet</h2>
        <span className="akte-aktionen">
          <Link to={rapportPfad(mandant.id, z)} className={`btn ${z.anzahl ? 'btn-primary' : ''}`}>Rapport erstellen</Link>
        </span>
      </div>
      {offen.length === 0 ? <p className="text-gedaempft">Alle Zusatzleistungen sind verrechnet.</p> : (
        <table className="tabelle">
          <thead><tr><th>Datum</th><th>Person</th><th>Leistung</th><th>Beschreibung</th><th className="zahl">Dauer</th><th className="zahl">CHF</th></tr></thead>
          <tbody>
            {offen.map((e) => (
              <tr key={e.id} className="klickbar" onClick={() => onEintrag(e)}>
                <td>{formatiereDatum(e.datum)}</td>
                <td>{e.mitarbeitende?.name ?? '–'}</td>
                <td>{e.leistungen?.name ?? '–'}</td>
                <td className="text-gedaempft">{e.beschreibung ?? e.pendenzen?.titel ?? ''}</td>
                <td className="zahl">{formatiereDauer(e.minuten)}</td>
                <td className="zahl">{e.stundenansatz_chf != null ? chf((e.minuten / 60) * Number(e.stundenansatz_chf)) : '–'}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      <p className="text-gedaempft"><Link to="/rapporte">Alle Rapporte & Rechnungen</Link> · <Link to="/zeit-verrechnung">Verrechnen (alle Mandanten)</Link></p>
    </div>
  );
}

/** Reiter "Marge": Nachkalkulation rollierend 12 Monate. */
export function AkteMarge({ mandant, akte, onPauschale }) {
  const [kosten, setKosten] = useState(null);
  if (!akte.daten) return <p className="text-gedaempft">Laden …</p>;
  if (!akte.auswertung) return <p className="text-gedaempft">Keine Zeit und keine Pauschalen in den letzten 12 Monaten.</p>;
  return (
    <div>
      <p className="text-gedaempft">Rollierend 12 Monate bis heute · nur intern. Andere Zeiträume und alle Mandate: <Link to="/erfassung/controlling">Mandate & Marge</Link>.</p>
      <MargeDetail z={akte.auswertung} onKosten={(k) => setKosten({ ...k, mandantId: mandant.id, name: mandant.name })} onPauschale={onPauschale} />
      {kosten && <KostenFenster ziel={kosten} onSchliessen={() => setKosten(null)} onGespeichert={() => { setKosten(null); akte.neuLaden(); }} />}
    </div>
  );
}

/** Dialoge der Akte: neue/offene Pendenz, neue/offene Zeit -- Mandant jeweils vorbelegt. */
export function AkteDialoge({ mandant, dialog, onSchliessen }) {
  const mandanten = useMandanten();
  const mitarbeitende = useMitarbeitende();
  if (!dialog) return null;
  if (dialog.art === 'pendenz') {
    return (
      <PendenzModal
        key={dialog.pendenz?.id ?? 'neu'}
        pendenz={dialog.pendenz ?? null}
        vorgabe={dialog.pendenz ? undefined : { mandantId: String(mandant.id) }}
        mandanten={mandanten}
        mitarbeitende={mitarbeitende}
        onSchliessen={onSchliessen}
        onGespeichert={onSchliessen}
        onGeloescht={onSchliessen}
      />
    );
  }
  if (dialog.art === 'zeit') {
    return (
      <ZeitModal
        eintrag={dialog.eintrag ?? null}
        pendenz={dialog.eintrag ? null : { mandant_id: mandant.id, titel: '' }}
        onSchliessen={onSchliessen}
        onGespeichert={onSchliessen}
      />
    );
  }
  return null;
}
