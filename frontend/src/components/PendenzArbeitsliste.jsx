import { useState } from 'react';
import PendenzGruppenListe from './PendenzGruppenListe.jsx';
import PendenzVorschau from './PendenzVorschau.jsx';
import { aufwandSumme, formatiereStunden } from '../constants.js';
import { heutigesDatumISO } from '../format.js';
import { QUADRANTEN, quadrant } from '../lib/eisenhower.js';

// Einheitliche Arbeitskarte fuer alle Pendenzen-Ansichten (Cockpit-Uebersicht, Alle Pendenzen,
// Mandanten, Archiv): Kopf mit Titel, Anzahl und geschaetzter Gesamtzeit; darunter optional eine
// linke Spalte (z.B. Bereiche im Cockpit, Mandanten), in der Mitte die nach Mandant gruppierte
// Liste (einklappbar) und rechts die Detailansicht der angeklickten Pendenz -- ein Klick darin
// oeffnet das Bearbeiten-Fenster.
export default function PendenzArbeitsliste({
  titel, pendenzen, datum = 'faelligkeit', leerText, speicherSchluessel,
  onOeffnen, onStatusAendern, links, oben, reiter, className = '', eisenhower = true,
}) {
  const [vorschauPendenz, setVorschauPendenz] = useState(null);
  // Frischen Datensatz nachschlagen statt das alte vorschauPendenz-Objekt weiterzuverwenden --
  // sonst zeigt die Vorschau nach einer Aenderung weiter den veralteten Stand. Ist die Pendenz
  // nicht mehr in der Liste (Filter- oder Bereichswechsel, erledigt), blendet sie sich aus.
  const angezeigtePendenz = vorschauPendenz
    ? pendenzen.find((p) => p.id === vorschauPendenz.id) ?? null
    : null;
  const summe = aufwandSumme(pendenzen);
  const heute = heutigesDatumISO();
  const nachQuadrant = QUADRANTEN.map((q) => {
    const liste = pendenzen.filter((p) => !(p.teilaufgaben_gesamt > 0) && quadrant(p, heute) === q.nr);
    return { ...q, anzahl: liste.length, summe: aufwandSumme(liste) };
  });
  const anzahl = pendenzen.filter((p) => !(p.teilaufgaben_gesamt > 0)).length;

  return (
    <div className={`karte karte-kalender uebersicht-karte ${className}`}>
      <div className="karte-kopf uebersicht-kopf">
        <span>{titel}</span>
        <span className="uebersicht-kopf-summe">
          {anzahl} Pendenz{anzahl === 1 ? '' : 'en'}
          {' · '}
          <strong>{formatiereStunden(summe.minuten)}</strong> geschätzt
          {summe.ohne > 0 && <span className="uebersicht-kopf-ohne"> ({summe.ohne} ohne Schätzung)</span>}
        </span>
      </div>

      {eisenhower && pendenzen.length > 0 && (
        <div className="eis-leiste" aria-label="Eisenhower-Übersicht">
          {nachQuadrant.map((q) => (
            <div key={q.nr} className={`eis-feld eis-${q.nr} ${q.anzahl ? '' : 'leer'}`} title={`${q.titel}: ${q.hinweis}`}>
              <span className="eis-feld-titel"><span className={`eis-chip eis-${q.nr}`}>{q.nr}</span> {q.titel}</span>
              <span className="eis-feld-zahl">{q.anzahl} · <strong>{q.anzahl ? formatiereStunden(q.summe.minuten) : '–'}</strong>{q.summe.ohne > 0 && <span className="uebersicht-kopf-ohne"> (+{q.summe.ohne} ohne Schätzung)</span>}</span>
            </div>
          ))}
        </div>
      )}

      {reiter}

      <div className="uebersicht-layout">
        {links}

        <div className={`uebersicht-liste ${links ? '' : 'ohne-links'}`}>
          {oben}
          <PendenzGruppenListe
            pendenzen={pendenzen}
            aktiveId={angezeigtePendenz?.id}
            // Teilaufgaben direkt zum Bearbeiten oeffnen; Hauptaufgaben zeigen zuerst die Vorschau
            // (mit ihren Teilaufgaben).
            onWaehlen={(p) => (p.uebergeordnete_pendenz_id ? onOeffnen(p) : setVorschauPendenz(p))}
            datum={datum}
            speicherSchluessel={speicherSchluessel}
            leerText={leerText}
            eisenhower={eisenhower}
          />
        </div>

        <PendenzVorschau pendenz={angezeigtePendenz} onOeffnen={onOeffnen} onStatusAendern={onStatusAendern} />
      </div>
    </div>
  );
}
