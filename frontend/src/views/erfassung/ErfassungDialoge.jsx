import { useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import api from '../../api.js';
import MandantSuche from '../../components/MandantSuche.jsx';
import { INAKTIV_ENTSCHEIDE, uhrzeit } from '../../lib/tagesuebersicht.js';
import useStammdaten, { dienstFehlerText } from './useStammdaten.js';

function fensterSchliessen() {
  // Fenster, die der Dienst geoeffnet hat, haben nur einen Verlaufseintrag -- dann darf die
  // Seite sich selbst schliessen. Sonst bleibt die Bestaetigung stehen.
  setTimeout(() => window.close(), 900);
}

// Rueckkehr nach Inaktivitaet (Spez. 6): Was war in dieser Zeit? Nie automatisch Mandatszeit --
// ein Entscheid erscheint als Vorschlag in der Tagesuebersicht und wird dort bestaetigt.
export function RueckkehrDialog() {
  const [suche] = useSearchParams();
  const { ctx } = useStammdaten();
  const [inaktiv, setInaktiv] = useState(undefined);
  const [entscheid, setEntscheid] = useState(null);
  const [mandantId, setMandantId] = useState('');
  const [notiz, setNotiz] = useState('');
  const [fehler, setFehler] = useState(null);
  const [fertig, setFertig] = useState(null);

  useEffect(() => {
    const id = suche.get('id');
    api.erfassung.inaktivitaet(id).then(setInaktiv).catch((e) => { setInaktiv(null); setFehler(dienstFehlerText(e.message)); });
  }, [suche]);

  async function speichern(wert, mandant = mandantId) {
    const info = INAKTIV_ENTSCHEIDE.find((e) => e.wert === wert);
    setEntscheid(wert);
    if (info?.mitMandant && !mandant) { setFehler('Bitte noch den Mandanten wählen und dann «Speichern» klicken.'); return; }
    setFehler(null);
    try {
      const t = info?.code && ctx ? ctx.taetigkeitFuerCode(info.code) : null;
      await api.erfassung.inaktivitaetEntscheiden(inaktiv.id, {
        entscheid: wert, mandantId: mandant ? Number(mandant) : null, taetigkeitId: t?.id ?? null, notiz: notiz.trim() || null,
      });
      setFertig(info?.arbeit ? `${info.label} – erscheint zur Bestätigung in der Tagesübersicht.` : `${info?.label ?? 'Gespeichert'} – nicht als Arbeitszeit gezählt.`);
      fensterSchliessen();
    } catch (e) {
      setFehler(e.message);
    }
  }

  if (fertig) return <div className="erfassung-dialog"><div className="erfassung-fertig">✓ {fertig}</div></div>;
  if (inaktiv === undefined) return <div className="erfassung-dialog">Laden …</div>;
  if (!inaktiv) {
    return (
      <div className="erfassung-dialog">
        <h1 className="seiten-titel">Willkommen zurück</h1>
        {fehler ? <div className="hinweis-fehler">{fehler}</div> : <p>Keine offene Inaktivität – alles erledigt.</p>}
      </div>
    );
  }
  const minuten = Math.round((inaktiv.ende - inaktiv.start) / 60000);
  const brauchtMandant = INAKTIV_ENTSCHEIDE.find((e) => e.wert === entscheid)?.mitMandant;

  return (
    <div className="erfassung-dialog">
      <h1 className="seiten-titel">Willkommen zurück</h1>
      <p className="erfassung-dialog-frage">
        Von <strong>{uhrzeit(inaktiv.start)}</strong> bis <strong>{uhrzeit(inaktiv.ende)}</strong> ({minuten} Min.) gab es keine Eingabe.
        Was war in dieser Zeit?
      </p>
      <div className="erfassung-entscheide">
        {INAKTIV_ENTSCHEIDE.map((e) => (
          <button key={e.wert} type="button" className={`btn ${e.arbeit ? '' : 'btn-sekundaer'} ${entscheid === e.wert ? 'btn-primary' : ''}`} onClick={() => speichern(e.wert)}>
            {e.label}
          </button>
        ))}
      </div>
      <label className="feld">Mandant {brauchtMandant ? '(erforderlich)' : '(optional)'}
        <MandantSuche
          mandanten={ctx?.mandanten ?? []}
          wert={mandantId}
          onWahl={(w) => {
            const id = w ? String(w) : '';
            setMandantId(id);
            if (id) setFehler(null);
          }}
        />
      </label>
      <label className="feld">Notiz (optional)
        <input type="text" value={notiz} onChange={(e) => setNotiz(e.target.value)} />
      </label>
      {fehler && <div className="hinweis-fehler">{fehler}</div>}
      {entscheid && (
        <div className="modal-fuss">
          <div />
          <button type="button" className="btn btn-primary" onClick={() => speichern(entscheid)}>Speichern</button>
        </div>
      )}
      <p className="text-gedaempft">Inaktive Zeit wird nie automatisch als Mandatszeit gezählt.</p>
    </div>
  );
}

// Kontext-Mandant setzen (Tastenkuerzel / Taskleiste): alle folgenden Aktivitaeten gehoeren zu
// diesem Mandanten, bis er aufgehoben wird -- z.B. waehrend einer Remote-Desktop-Sitzung.
export function MandantDialog() {
  const { ctx } = useStammdaten();
  const [status, setStatus] = useState(null);
  const [mandantId, setMandantId] = useState('');
  const [taetigkeitId, setTaetigkeitId] = useState('');
  const [fehler, setFehler] = useState(null);
  const [fertig, setFertig] = useState(null);

  useEffect(() => {
    api.erfassung.status().then((s) => {
      setStatus(s);
      if (s.kontext?.mandantId) setMandantId(String(s.kontext.mandantId));
      if (s.kontext?.taetigkeitId) setTaetigkeitId(String(s.kontext.taetigkeitId));
    }).catch((e) => setFehler(dienstFehlerText(e.message)));
  }, []);

  async function setzen() {
    if (!mandantId && !taetigkeitId) { setFehler('Mandant oder Tätigkeit wählen.'); return; }
    try {
      const name = ctx?.mandantName(Number(mandantId)) ?? ctx?.taetigkeit(Number(taetigkeitId))?.name ?? '';
      await api.erfassung.kontextSetzen({ mandantId: mandantId ? Number(mandantId) : null, taetigkeitId: taetigkeitId ? Number(taetigkeitId) : null, name });
      setFertig(`Ab jetzt: ${name}`);
      fensterSchliessen();
    } catch (e) {
      setFehler(e.message);
    }
  }

  async function aufheben() {
    try {
      await api.erfassung.kontextAufheben();
      setFertig('Kontext aufgehoben – Zuordnung wieder automatisch.');
      fensterSchliessen();
    } catch (e) {
      setFehler(e.message);
    }
  }

  if (fertig) return <div className="erfassung-dialog"><div className="erfassung-fertig">✓ {fertig}</div></div>;

  return (
    <div className="erfassung-dialog">
      <h1 className="seiten-titel">Mandant setzen</h1>
      <p className="text-gedaempft">Gilt für alle folgenden Aktivitäten, bis du ihn aufhebst – praktisch für Remote Desktop oder Abacus ohne erkennbaren Titel.</p>
      {status?.kontext && <p>Aktuell: <strong>{status.kontext.name || 'gesetzt'}</strong></p>}
      <label className="feld">Mandant
        <MandantSuche mandanten={ctx?.mandanten ?? []} wert={mandantId} onWahl={(w) => setMandantId(w ? String(w) : '')} />
      </label>
      <label className="feld">Tätigkeit (optional)
        <select value={taetigkeitId} onChange={(e) => setTaetigkeitId(e.target.value)}>
          <option value="">– automatisch erkennen –</option>
          {(ctx?.taetigkeiten ?? []).filter((t) => t.aktiv !== false).map((t) => <option key={t.id} value={t.id}>{t.code} {t.name}</option>)}
        </select>
      </label>
      {fehler && <div className="hinweis-fehler">{fehler}</div>}
      <div className="modal-fuss">
        {status?.kontext && <button type="button" className="btn" onClick={aufheben}>Aufheben</button>}
        <button type="button" className="btn btn-primary" onClick={setzen}>Setzen</button>
      </div>
    </div>
  );
}
