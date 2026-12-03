import { Link } from 'react-router-dom';

// Gemeinsame Bausteine, damit jede Seite gleich aufgebaut ist:
// Kopf (Titel, Untertitel, Hauptaktion) -> Filterzeile -> Kennzahlen -> Aufmerksamkeit -> Details.

export function SeitenKopf({ titel, untertitel, aktionen, children }) {
  return (
    <div className="seiten-kopf">
      <div className="seiten-kopf-text">
        <h1 className="seiten-titel">{titel}</h1>
        {untertitel && <p className="seiten-kopf-untertitel">{untertitel}</p>}
      </div>
      {aktionen && <div className="seiten-kopf-aktionen">{aktionen}</div>}
      {children}
    </div>
  );
}

export function Kennzahlen({ children }) {
  return <div className="kennzahlen-reihe">{children}</div>;
}

// Eine Kennzahl; mit "zu" (Pfad) oder onClick wird sie zum Absprung in die Details.
export function Kennzahl({ titel, wert, zusatz, ton, zu, onClick }) {
  const inhalt = (
    <>
      <span className="kennzahl2-titel">{titel}</span>
      <span className={`kennzahl2-wert ${ton ? `ton-${ton}` : ''}`}>{wert}</span>
      {zusatz && <span className="kennzahl2-zusatz">{zusatz}</span>}
    </>
  );
  if (zu) return <Link to={zu} className="kennzahl2 kennzahl2-klick">{inhalt}</Link>;
  if (onClick) return <button type="button" className="kennzahl2 kennzahl2-klick" onClick={onClick}>{inhalt}</button>;
  return <div className="kennzahl2">{inhalt}</div>;
}

const SYMBOL = { kritisch: '▲', warnung: '◐', info: '●', ok: '✓' };
const SYMBOL_TEXT = { kritisch: 'Kritisch', warnung: 'Achtung', info: 'Hinweis', ok: 'In Ordnung' };

// "Braucht Aufmerksamkeit": eine kurze Liste, jede Zeile mit Direktaktion.
// punkte: [{ key, stufe: 'kritisch'|'warnung'|'info', text, detail?, aktion?: { text, zu?, onClick? } }]
export function Aufmerksamkeit({ titel = 'Braucht Aufmerksamkeit', punkte, leerText = 'Alles erledigt – nichts Dringendes.' }) {
  return (
    <section className="aufmerksamkeit">
      <h2 className="abschnitt-titel">{titel}</h2>
      {punkte.length === 0 ? <p className="aufmerksamkeit-leer"><span aria-hidden="true">✓</span> {leerText}</p> : (
        <ul className="aufmerksamkeit-liste">
          {punkte.map((p) => (
            <li key={p.key} className={`aufmerksamkeit-punkt stufe-${p.stufe}`}>
              <span className="aufmerksamkeit-symbol" title={SYMBOL_TEXT[p.stufe]} aria-label={SYMBOL_TEXT[p.stufe]}>{SYMBOL[p.stufe]}</span>
              <span className="aufmerksamkeit-text">
                {p.text}
                {p.detail && <span className="aufmerksamkeit-detail">{p.detail}</span>}
              </span>
              {p.aktion && (p.aktion.zu
                ? <Link to={p.aktion.zu} className="btn-klein">{p.aktion.text}</Link>
                : <button type="button" className="btn-klein" onClick={p.aktion.onClick}>{p.aktion.text}</button>)}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

/** Pfad zur Mandantenakte. */
export function mandantPfad(id, reiter = 'uebersicht') {
  return `/mandanten?mandant=${id}&reiter=${reiter}`;
}

// Mandantenname als Absprung zur Mandantenakte. Klick stoppt die Zeilen-Klicks darunter.
export function MandantLink({ id, name, reiter, className = '' }) {
  if (!id) return <span className={className}>{name ?? '–'}</span>;
  return (
    <Link to={mandantPfad(id, reiter)} className={`mandant-link ${className}`} onClick={(e) => e.stopPropagation()} title="Mandantenakte öffnen">
      {name ?? '–'}
    </Link>
  );
}

const ZEIT_REITER = [
  { pfad: '/erfassung/tag', label: 'Tagesübersicht', titel: 'Automatisch erfasste Zeit kontrollieren und bestätigen' },
  { pfad: '/zeit', label: 'Zeitjournal', titel: 'Alle Zeiteinträge' },
  { pfad: '/zeit-verrechnung', label: 'Verrechnen', titel: 'Pauschal gegen Planzeit, Extra-Zeit verrechnen' },
];

// Gemeinsame Reiter der drei Zeit-Seiten -- Wechsel ohne Umweg ueber die Navigation.
export function ZeitReiter({ aktiv }) {
  return (
    <div className="seiten-reiter zeit-reiter" role="tablist" aria-label="Zeit">
      {ZEIT_REITER.map((r) => (
        <Link key={r.pfad} to={r.pfad} role="tab" aria-selected={r.pfad === aktiv} title={r.titel}
          className={`seiten-reiter-knopf ${r.pfad === aktiv ? 'aktiv' : ''}`}>{r.label}</Link>
      ))}
    </div>
  );
}
