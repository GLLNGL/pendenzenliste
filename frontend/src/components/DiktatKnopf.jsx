import { useEffect, useRef, useState } from 'react';
import { diktatKorrigieren } from '../lib/diktat.js';

const Erkennung = typeof window !== 'undefined' ? (window.SpeechRecognition || window.webkitSpeechRecognition) : null;

const SPRACHEN = { 'de-DE': 'DE', 'de-CH': 'CH' };
function sprache() {
  try { const w = localStorage.getItem('diktatSprache'); return SPRACHEN[w] ? w : 'de-DE'; } catch { return 'de-DE'; }
}

// Mikrofon-Knopf: diktierter Text wird an das Feld angehaengt (Spracherkennung des Browsers,
// Deutsch/Schweiz). Laeuft in Edge und Chrome (auch auf dem Handy); die Sprache wird dafuer
// vom Browser an den Erkennungsdienst von Microsoft bzw. Google geschickt.
export default function DiktatKnopf({ onText, titel = 'Diktieren' }) {
  const [laeuft, setLaeuft] = useState(false);
  const [fehler, setFehler] = useState(null);
  const [lang, setLang] = useState(sprache);
  const erkennungRef = useRef(null);
  const onTextRef = useRef(onText);

  useEffect(() => { onTextRef.current = onText; }, [onText]);
  useEffect(() => () => erkennungRef.current?.abort(), []);

  if (!Erkennung) return null;

  function starten() {
    setFehler(null);
    const e = new Erkennung();
    e.lang = lang;
    e.continuous = true;
    e.interimResults = false;
    e.onresult = (ereignis) => {
      for (let i = ereignis.resultIndex; i < ereignis.results.length; i += 1) {
        if (ereignis.results[i].isFinal) {
          const text = diktatKorrigieren(ereignis.results[i][0].transcript);
          if (text) onTextRef.current(text);
        }
      }
    };
    e.onerror = (ereignis) => {
      setFehler(ereignis.error === 'not-allowed' ? 'Mikrofon nicht freigegeben – im Browser erlauben.' : 'Diktat unterbrochen.');
      setLaeuft(false);
    };
    e.onend = () => setLaeuft(false);
    erkennungRef.current = e;
    e.start();
    setLaeuft(true);
  }

  function spracheWechseln() {
    const neu = lang === 'de-DE' ? 'de-CH' : 'de-DE';
    try { localStorage.setItem('diktatSprache', neu); } catch { /* ohne Speicher gilt die Wahl nur hier */ }
    setLang(neu);
  }

  function stoppen() {
    erkennungRef.current?.stop();
    setLaeuft(false);
  }

  return (
    <span className="diktat">
      <button
        type="button"
        className={`diktat-knopf ${laeuft ? 'aktiv' : ''}`}
        onClick={laeuft ? stoppen : starten}
        title={laeuft ? 'Diktat beenden' : titel}
        aria-label={laeuft ? 'Diktat beenden' : titel}
      >
        {laeuft ? '■' : '🎤'}
      </button>
      {!laeuft && (
        <button type="button" className="diktat-sprache" onClick={spracheWechseln} title={`Erkennungssprache: ${lang === 'de-DE' ? 'Deutsch (Deutschland)' : 'Deutsch (Schweiz)'} – Klick wechselt. Bei Hochdeutsch erkennt «DE» meist besser.`}>{SPRACHEN[lang]}</button>
      )}
      {laeuft && <span className="diktat-hinweis">Sprechen … (Klick beendet)</span>}
      {fehler && <span className="diktat-fehler">{fehler}</span>}
    </span>
  );
}
