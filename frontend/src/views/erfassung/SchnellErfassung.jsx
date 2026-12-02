import { useEffect, useState } from 'react';
import api from '../../api.js';
import MandantSuche from '../../components/MandantSuche.jsx';
import { ZEIT_ARTEN, laufendeMinuten, formatiereDauer, minutenZwischen } from '../../lib/zeit.js';
import { artVorschlagFuer } from '../../lib/zuordnung.js';
import { belegteIntervalle, schnitt } from '../../lib/tagesuebersicht.js';
import { heutigesDatumISO } from '../../format.js';
import { meldeZeitAenderung } from '../../events.js';
import { hintergrundSchliessen } from '../../lib/modal.js';
import useStammdaten from './useStammdaten.js';

// Art der Schnellerfassung (Spez. 7) mit vorgeschlagenem Taetigkeitscode.
const ARTEN = [
  { wert: 'telefonat', label: 'Telefonat', code: '100' },
  { wert: 'kundenbesprechung', label: 'Kundenbesprechung', code: '820' },
  { wert: 'interne_besprechung', label: 'Interne Besprechung', code: 'I30' },
  { wert: 'ausserhalb', label: 'Arbeit ausserhalb des Computers', code: null },
  { wert: 'sonstige', label: 'Sonstige Tätigkeit', code: null },
];

function jetztUhrzeit() {
  const d = new Date();
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
}

// Schnellerfassung: laufende Erfassung starten/stoppen oder nachtragen (von–bis). Als eigenes
// kleines Fenster (Tastenkuerzel / Taskleiste) oder eingebettet in der Tagesuebersicht.
export default function SchnellErfassung({ eingebettet = false, onFertig = () => {} }) {
  const { ctx } = useStammdaten();
  const [laufend, setLaufend] = useState(undefined);
  const [art, setArt] = useState('telefonat');
  const [mandantId, setMandantId] = useState('');
  const [taetigkeitId, setTaetigkeitId] = useState('');
  const [verrechnung, setVerrechnung] = useState('');
  const [notiz, setNotiz] = useState('');
  const [modus, setModus] = useState('jetzt');
  const [von, setVon] = useState(jetztUhrzeit());
  const [bis, setBis] = useState('');
  const [fehler, setFehler] = useState(null);
  const [fertig, setFertig] = useState(null);
  const [, setTakt] = useState(0);

  useEffect(() => {
    api.zeit.laufender().then(setLaufend).catch(() => setLaufend(null));
    const id = setInterval(() => setTakt((t) => t + 1), 30000);
    return () => clearInterval(id);
  }, []);

  // Taetigkeit aus der Art vorschlagen.
  useEffect(() => {
    const code = ARTEN.find((a) => a.wert === art)?.code;
    const t = code && ctx ? ctx.taetigkeitFuerCode(code) : null;
    if (t) setTaetigkeitId(String(t.id));
  }, [art, ctx]);

  // Verrechnung vorschlagen.
  useEffect(() => {
    if (!ctx) return;
    const t = ctx.taetigkeit(Number(taetigkeitId)) ?? null;
    const m = mandantId ? Number(mandantId) : null;
    setVerrechnung(artVorschlagFuer({ mandantId: m, taetigkeit: t, pauschalenDesMandanten: m ? ctx.pauschalenFuer(m) : [] }) ?? (m ? 'pauschal' : 'intern'));
  }, [mandantId, taetigkeitId, ctx]);

  function schliessen(text) {
    setFertig(text);
    meldeZeitAenderung();
    if (eingebettet) { onFertig(); return; }
    setTimeout(() => window.close(), 900);
  }

  const artText = ARTEN.find((a) => a.wert === art)?.label ?? '';
  const beschreibung = [artText, notiz.trim()].filter(Boolean).join(': ');

  async function starten() {
    setFehler(null);
    try {
      const intern = verrechnung === 'intern' || !mandantId;
      await api.zeit.starten({
        mandantId: intern ? null : Number(mandantId), taetigkeitId: taetigkeitId ? Number(taetigkeitId) : null,
        leistungId: ctx?.taetigkeit(Number(taetigkeitId))?.leistung_id ?? null,
        art: intern ? 'intern' : verrechnung, beschreibung, quelle: 'schnell',
      });
      schliessen(`${artText} läuft – die automatische Erfassung zieht diese Zeit später ab.`);
    } catch (e) {
      setFehler(e.message);
    }
  }

  async function stoppen() {
    setFehler(null);
    try {
      const minuten = laufendeMinuten(laufend.timer_start);
      await api.zeit.speichern(laufend.id, {
        mandantId: laufend.mandant_id, pendenzId: laufend.pendenz_id, leistungId: laufend.leistung_id, art: laufend.art,
        datum: laufend.datum, minuten, beschreibung: laufend.beschreibung, stundenansatzChf: laufend.stundenansatz_chf,
        startZeit: laufend.timer_start, endeZeit: new Date().toISOString(),
      });
      schliessen(`Gestoppt: ${formatiereDauer(minuten)} erfasst.`);
    } catch (e) {
      setFehler(e.message);
    }
  }

  async function nachtragen() {
    setFehler(null);
    const minuten = minutenZwischen(von, bis);
    if (!minuten) { setFehler('Bitte gültige Zeiten von – bis angeben.'); return; }
    const datum = heutigesDatumISO();
    const start = new Date(`${datum}T${von}`);
    const ende = new Date(`${datum}T${bis}`);
    try {
      // Doppelerfassung verhindern: Ueberschneidung mit bereits bestaetigten Zeiten pruefen.
      const belegt = belegteIntervalle(await api.zeitTag(datum));
      const doppelt = Math.round(schnitt([[start.getTime(), ende.getTime()]], belegt) / 60000);
      if (doppelt > 0 && !window.confirm(`${doppelt} Min. dieses Zeitraums sind bereits erfasst. Trotzdem speichern?`)) return;
      const intern = verrechnung === 'intern' || !mandantId;
      await api.zeit.speichern(null, {
        mandantId: intern ? null : Number(mandantId), taetigkeitId: taetigkeitId ? Number(taetigkeitId) : null,
        leistungId: ctx?.taetigkeit(Number(taetigkeitId))?.leistung_id ?? null, art: intern ? 'intern' : verrechnung,
        datum, minuten, beschreibung, beginn: start.toISOString(), startZeit: start.toISOString(), endeZeit: ende.toISOString(), quelle: 'schnell',
      });
      schliessen(`${formatiereDauer(minuten)} nachgetragen.`);
    } catch (e) {
      setFehler(e.message);
    }
  }

  const mandanten = ctx?.mandanten ?? [];
  const taetigkeiten = (ctx?.taetigkeiten ?? []).filter((t) => t.aktiv !== false);

  const inhalt = fertig ? <div className="erfassung-fertig">✓ {fertig}</div> : (
    <>
      {laufend && (
        <div className="erfassung-laufend">
          <div><strong>Läuft seit {new Date(laufend.timer_start).toLocaleTimeString('de-CH', { hour: '2-digit', minute: '2-digit' })}</strong> · {formatiereDauer(laufendeMinuten(laufend.timer_start))}</div>
          <div>{laufend.mandanten?.name ?? 'Intern'} – {laufend.beschreibung ?? laufend.leistungen?.name ?? ''}</div>
          <button type="button" className="btn btn-primary" onClick={stoppen}>■ Stoppen</button>
          <div className="text-gedaempft">Eine neue Erfassung stoppt die laufende automatisch.</div>
        </div>
      )}
      <div className="erfassung-arten">
        {ARTEN.map((a) => (
          <button key={a.wert} type="button" className={`btn-klein ${art === a.wert ? 'btn-klein-primaer' : ''}`} onClick={() => setArt(a.wert)}>{a.label}</button>
        ))}
      </div>
      <label className="feld">Mandant
        <MandantSuche mandanten={mandanten} wert={mandantId} onWahl={(w) => setMandantId(w ? String(w) : '')} leerText="– ohne Mandant (intern) –" />
      </label>
      <label className="feld">Tätigkeit
        <select value={taetigkeitId} onChange={(e) => setTaetigkeitId(e.target.value)}>
          <option value="">– Tätigkeit –</option>
          {taetigkeiten.map((t) => <option key={t.id} value={t.id}>{t.code} {t.name}</option>)}
        </select>
      </label>
      <label className="feld">Verrechnung
        <select value={verrechnung} onChange={(e) => setVerrechnung(e.target.value)}>
          {ZEIT_ARTEN.filter((a) => (mandantId ? a.wert !== 'intern' : a.wert === 'intern')).map((a) => <option key={a.wert} value={a.wert}>{a.lang}</option>)}
        </select>
      </label>
      <label className="feld">Bemerkung (erscheint im Rapport)
        <input type="text" value={notiz} onChange={(e) => setNotiz(e.target.value)} placeholder="z.B. Rückfrage Lohnlauf" />
      </label>
      <div className="erfassung-arten">
        <label><input type="radio" checked={modus === 'jetzt'} onChange={() => setModus('jetzt')} /> Ab jetzt laufen lassen</label>
        <label><input type="radio" checked={modus === 'nachtragen'} onChange={() => setModus('nachtragen')} /> Nachtragen</label>
      </div>
      {modus === 'nachtragen' && (
        <div className="erfassung-arten">
          <label>von <input type="time" value={von} onChange={(e) => setVon(e.target.value)} /></label>
          <label>bis <input type="time" value={bis} onChange={(e) => setBis(e.target.value)} /></label>
        </div>
      )}
      {fehler && <div className="hinweis-fehler">{fehler}</div>}
      <div className="modal-fuss">
        {eingebettet && <button type="button" className="btn" onClick={onFertig}>Abbrechen</button>}
        <button type="button" className="btn btn-primary" disabled={!ctx} onClick={modus === 'jetzt' ? starten : nachtragen}>
          {modus === 'jetzt' ? '▶ Starten' : 'Speichern'}
        </button>
      </div>
    </>
  );

  if (!eingebettet) {
    return (
      <div className="erfassung-dialog">
        <h1 className="seiten-titel">Schnellerfassung</h1>
        {inhalt}
      </div>
    );
  }
  return (
    <div className="modal-hintergrund" {...hintergrundSchliessen(onFertig)}>
      <div className="modal" role="dialog" aria-modal="true">
        <div className="modal-kopf"><h2>Schnellerfassung</h2><button type="button" className="modal-schliessen" onClick={onFertig} aria-label="Schliessen">×</button></div>
        <div className="modal-koerper erfassung-dialog-koerper">{inhalt}</div>
      </div>
    </div>
  );
}
