import { useEffect, useRef, useState } from 'react';
import api from '../api.js';
import MandantSuche from './MandantSuche.jsx';
import { meldeZeitAenderung } from '../events.js';
import { heutigesDatumISO } from '../format.js';
import { hintergrundSchliessen } from '../lib/modal.js';
import { DAUER_WAHL, KANAELE, KANAL_GRUPPE } from '../lib/kontakt.js';
import { ZEIT_ARTEN } from '../lib/zeit.js';

const KANAL_SCHLUESSEL = 'kurzkontakt-kanal';

function kanalLesen() {
  try { const c = localStorage.getItem(KANAL_SCHLUESSEL); if (KANAELE.some((k) => k.code === c)) return c; } catch { /* Standard */ }
  return 'K-TEL';
}

// Taetigkeitscode des Kanals holen; fehlt er noch, wird er einmalig angelegt (kein SQL noetig).
async function taetigkeitIdFuer(kanal) {
  const liste = await api.taetigkeiten.liste();
  const vorhanden = liste.find((t) => t.code === kanal.code);
  if (vorhanden) return vorhanden.id;
  const neu = await api.taetigkeiten.speichern(null, {
    code: kanal.code, name: kanal.name, gruppe: KANAL_GRUPPE, intern: false,
    reihenfolge: 900 + KANAELE.indexOf(kanal), stichworte: 'Kontakt, kurz',
  });
  return neu.id;
}

// "Kurzer Kontakt": Anruf, WhatsApp/SMS, kurze Mail -- in wenigen Klicks als Zeit beim Mandanten
// erfassen (Kanal, Dauer, optional Notiz). Auswertung: Auswertung > Kurze Kontakte.
export default function KurzKontaktModal({ mandanten, onSchliessen, onGespeichert }) {
  const [kanal, setKanal] = useState(kanalLesen);
  const [mandantId, setMandantId] = useState('');
  const [minuten, setMinuten] = useState(10);
  const [eigene, setEigene] = useState('');
  const [notiz, setNotiz] = useState('');
  const [datum, setDatum] = useState(heutigesDatumISO());
  const [art, setArt] = useState('pauschal');
  const [fehler, setFehler] = useState(null);
  const [beschaeftigt, setBeschaeftigt] = useState(false);
  const [gespeichert, setGespeichert] = useState(0);
  const notizRef = useRef(null);

  useEffect(() => {
    function taste(e) { if (e.key === 'Escape') onSchliessen(); }
    window.addEventListener('keydown', taste);
    return () => window.removeEventListener('keydown', taste);
  }, [onSchliessen]);

  const dauer = eigene !== '' ? Number(eigene) : minuten;
  const k = KANAELE.find((x) => x.code === kanal);

  function kanalWaehlen(code) {
    setKanal(code);
    try { localStorage.setItem(KANAL_SCHLUESSEL, code); } catch { /* ohne Speicher weiter */ }
  }

  async function speichern(weiter) {
    setFehler(null);
    if (!mandantId) { setFehler('Bitte einen Mandanten wählen.'); return; }
    if (!(dauer > 0 && dauer <= 1440)) { setFehler('Bitte eine Dauer in Minuten angeben.'); return; }
    setBeschaeftigt(true);
    try {
      const taetigkeitId = await taetigkeitIdFuer(k);
      await api.zeit.speichern(null, {
        mandantId, art, datum, minuten: dauer, taetigkeitId,
        beschreibung: notiz.trim() ? `${k.kurz}: ${notiz.trim()}` : k.kurz,
      });
      meldeZeitAenderung();
      if (weiter) {
        setMandantId(''); setNotiz(''); setEigene(''); setMinuten(10); setGespeichert((n) => n + 1);
      } else {
        onGespeichert?.();
      }
    } catch (e) {
      setFehler(e.message);
    } finally {
      setBeschaeftigt(false);
    }
  }

  return (
    <div className="modal-hintergrund" {...hintergrundSchliessen(onSchliessen)}>
      <div className="modal modal-klein kurzkontakt" onClick={(e) => e.stopPropagation()} role="dialog" aria-label="Kurzer Kontakt">
        <div className="modal-kopf">
          <span>Kurzer Kontakt erfassen</span>
          <button type="button" className="modal-schliessen" onClick={onSchliessen} aria-label="Schliessen">×</button>
        </div>
        <form onSubmit={(e) => { e.preventDefault(); speichern(false); }}>
          <div className="modal-koerper">
            {gespeichert > 0 && <div className="kurzkontakt-ok">✓ Gespeichert ({gespeichert}) – nächster Kontakt:</div>}
            <div className="feld">
              <label>Wie?</label>
              <div className="kurzkontakt-chips" role="group" aria-label="Kanal">
                {KANAELE.map((x) => (
                  <button key={x.code} type="button" className={`kurzkontakt-chip ${kanal === x.code ? 'aktiv' : ''}`} onClick={() => kanalWaehlen(x.code)}>
                    <span aria-hidden="true">{x.symbol}</span> {x.kurz}
                  </button>
                ))}
              </div>
            </div>
            <div className="feld">
              <label htmlFor="kk-mandant">Mandant</label>
              <MandantSuche id="kk-mandant" mandanten={mandanten} wert={mandantId} onWahl={(id) => { setMandantId(id); setTimeout(() => notizRef.current?.focus(), 0); }} />
            </div>
            <div className="feld">
              <label>Wie lange?</label>
              <div className="kurzkontakt-chips" role="group" aria-label="Dauer">
                {DAUER_WAHL.map((m) => (
                  <button key={m} type="button" className={`kurzkontakt-chip ${eigene === '' && minuten === m ? 'aktiv' : ''}`} onClick={() => { setMinuten(m); setEigene(''); }}>{m} Min.</button>
                ))}
                <input type="number" min="1" max="1440" className="kurzkontakt-eigene" placeholder="andere" value={eigene} onChange={(e) => setEigene(e.target.value)} aria-label="Andere Dauer in Minuten" />
              </div>
            </div>
            <div className="feld">
              <label htmlFor="kk-notiz">Worum ging es? <span className="text-gedaempft">(optional)</span></label>
              <input id="kk-notiz" ref={notizRef} type="text" value={notiz} onChange={(e) => setNotiz(e.target.value)} placeholder="z.B. Frage zur MWST-Abrechnung" />
            </div>
            <div className="feld-reihe">
              <div className="feld">
                <label htmlFor="kk-datum">Datum</label>
                <input id="kk-datum" type="date" value={datum} onChange={(e) => e.target.value && setDatum(e.target.value)} />
              </div>
              <div className="feld">
                <label htmlFor="kk-art">Verrechnung</label>
                <select id="kk-art" value={art} onChange={(e) => setArt(e.target.value)}>
                  {ZEIT_ARTEN.filter((a) => a.wert !== 'intern').map((a) => <option key={a.wert} value={a.wert} title={a.lang}>{a.label}</option>)}
                </select>
              </div>
            </div>
            {fehler && <div className="hinweis-fehler">{fehler}</div>}
          </div>
          <div className="modal-fuss">
            <button type="button" className="btn" onClick={onSchliessen}>Abbrechen</button>
            <div style={{ display: 'flex', gap: 8 }}>
              <button type="button" className="btn" disabled={beschaeftigt} onClick={() => speichern(true)}>Speichern &amp; nächster</button>
              <button type="submit" className="btn btn-primary" disabled={beschaeftigt}>{beschaeftigt ? 'Bitte warten…' : 'Speichern'}</button>
            </div>
          </div>
        </form>
      </div>
    </div>
  );
}
