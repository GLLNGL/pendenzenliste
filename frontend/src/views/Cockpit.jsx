import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import api from '../api.js';
import PendenzArbeitsliste from '../components/PendenzArbeitsliste.jsx';
import PendenzModal from '../components/PendenzModal.jsx';
import Faelligkeitskalender from '../components/Faelligkeitskalender.jsx';
import NachfassMails from '../components/NachfassMails.jsx';
import { useMandanten, useMitarbeitende } from '../hooks.js';
import { aufAenderungHoeren, meldeAenderung } from '../events.js';
import { useAuth } from '../AuthContext.jsx';
import { BLOECKE } from '../constants.js';
import { heutigesDatumISO } from '../format.js';
import { berechneCockpit } from '../lib/cockpit.js';
import { WIP_LIMIT } from '../lib/wip.js';
import { Aufmerksamkeit, Kennzahl, Kennzahlen, SeitenKopf } from '../components/Seite.jsx';

const REIHENFOLGE = ['faellig', 'inArbeit', 'nachfassen', 'wochenziele', 'heuteBearbeiten', 'unveraendert'];

// Regler zwischen Uebersicht und Kalender: er stellt die Groesse des Kalenders ein (als Faktor
// seiner Originalgroesse), die Uebersicht fuellt per Flexbox immer den Rest. Kleiner gezogen wird
// der Kalender als Ganzes verkleinert (CSS-Zoom, "Zoom-out") statt abgeschnitten.
const KALENDER_ZOOM_SCHLUESSEL = 'cockpit-kalender-zoom';
const BLOCK_SPEICHER_SCHLUESSEL = 'cockpit-block-filter';
const KALENDER_ZOOM_MIN = 0.6; // kleinste Kalendergroesse (60 % der Originalgroesse)

function gespeichertenZoomLesen() {
  try {
    const wert = Number(localStorage.getItem(KALENDER_ZOOM_SCHLUESSEL));
    return Number.isFinite(wert) && wert >= KALENDER_ZOOM_MIN && wert <= 1 ? wert : 1;
  } catch {
    return 1;
  }
}

function begrenzt(wert, min, max) {
  return Math.min(max, Math.max(min, wert));
}

// Originalgroessen in CSS-Pixeln: Kartenkopf und Monatsraster. offsetHeight liefert ungezoomte
// Werte -- unabhaengig vom App-Zoom (AuthGate.jsx) und vom Zoom-out des Rasters selbst.
function kalenderMasse(wrapper) {
  const kopf = wrapper?.querySelector('.kalender-kopf');
  const monat = wrapper?.querySelector('.kalender');
  return kopf && monat ? { kopf: kopf.offsetHeight, monat: monat.offsetHeight, monatElement: monat } : null;
}

// Nur das Monatsraster wird verkleinert ("Zoom-out"); Kopf, Tagesliste und Detailansicht behalten
// ihre normale Groesse. Die Hoehe des Kalender-Bereichs folgt dem verkleinerten Raster.
function kalenderAnwenden(wrapper, masse, zoom) {
  masse.monatElement.style.zoom = String(zoom);
  wrapper.style.height = `${masse.kopf + masse.monat * zoom + 2}px`; // + Kartenrahmen
}

function gespeichertenBlockLesen() {
  try {
    const wert = localStorage.getItem(BLOCK_SPEICHER_SCHLUESSEL) || '';
    return BLOECKE.includes(wert) ? wert : '';
  } catch {
    return '';
  }
}

function stunden(minuten) {
  return (minuten / 60).toLocaleString('de-CH', { maximumFractionDigits: 1 });
}

// Block-Filter fuer das Abarbeiten am Stueck (z.B. alle Zahlungslaeufe).
function BlockFilter({ block, onBlockWaehlen }) {
  return (
    <div className="filter-leiste pendenzen-block" title="Block wählen, um z.B. alle Zahlungsläufe am Stück abzuarbeiten">
      <span className="text-gedaempft">Block</span>
      <div className="block-filter">
        <button type="button" className={`block-chip ${block === '' ? 'aktiv' : ''}`} onClick={() => onBlockWaehlen('')}>Alle</button>
        {BLOECKE.map((b) => (
          <button type="button" key={b} className={`block-chip ${block === b ? 'aktiv' : ''}`} onClick={() => onBlockWaehlen(b)}>{b}</button>
        ))}
      </div>
    </div>
  );
}

// Oben die Bereiche als Reiter, darunter die Liste des gewaehlten Bereichs in voller Breite
// (Tabellen-Layout mit allen Spalten), rechts die Detailansicht.
function FaelligkeitsUebersicht({ bloecke, aktiveKategorie, onKategorieWaehlen, onOeffnen, onStatusAendern }) {
  const aktuelle = bloecke.find((b) => b.key === aktiveKategorie) || bloecke[0];

  const bereiche = (
    <div className="uebersicht-reiter" role="tablist">
      {bloecke.map((b) => (
        <button
          type="button"
          key={b.key}
          role="tab"
          aria-selected={b.key === aktuelle.key}
          className={`uebersicht-kategorie uebersicht-reiter-knopf ${b.klasse || ''} ${b.key === aktuelle.key ? 'aktiv' : ''}`}
          onClick={() => onKategorieWaehlen(b.key)}
        >
          <span>{b.titel}</span>
          <span className="zaehler-pille">{b.items.length}</span>
        </button>
      ))}
    </div>
  );

  const oben = (
    <>
      {aktuelle.hinweis && aktuelle.items.length > 0 && <div className="uebersicht-hinweis">{aktuelle.hinweis}</div>}
      {aktuelle.aktion && aktuelle.items.length > 0 && (
        <div className="uebersicht-aktion">
          <button type="button" className="btn btn-primary" onClick={aktuelle.aktion.onClick}>{aktuelle.aktion.label}</button>
        </div>
      )}
    </>
  );

  return (
    <PendenzArbeitsliste
      titel={<>Übersicht <span className="uebersicht-kopf-bereich">· {aktuelle.titel}</span></>}
      pendenzen={aktuelle.items}
      leerText={aktuelle.leer}
      speicherSchluessel="cockpit-uebersicht-eingeklappt"
      onOeffnen={onOeffnen}
      onStatusAendern={onStatusAendern}
      reiter={bereiche}
      oben={oben}
    />
  );
}

export default function Cockpit() {
  const { benutzer } = useAuth();
  const [offene, setOffene] = useState(null);
  const [fehler, setFehler] = useState(null);
  const [aktivePendenz, setAktivePendenz] = useState(null);
  const [aktiveKategorie, setAktiveKategorie] = useState(null);
  const [block, setBlock] = useState(gespeichertenBlockLesen);
  const [kalenderZoom, setKalenderZoom] = useState(gespeichertenZoomLesen);
  const [ziehtGerade, setZiehtGerade] = useState(false);
  const [nachfassOffen, setNachfassOffen] = useState(false);
  const kalenderRef = useRef(null);
  // Aktueller Kalender-Zoom auch waehrend des Ziehens (dort ohne React-Rerender angewendet).
  const zoomRef = useRef(kalenderZoom);
  const mandanten = useMandanten();
  const mitarbeitende = useMitarbeitende();

  // Kalendergroesse anwenden -- nach dem Laden, bei jeder Zoom-Aenderung und wenn sich das
  // Monatsraster selbst aendert (Monate mit 5 oder 6 Wochen).
  useLayoutEffect(() => {
    const wrapper = kalenderRef.current;
    const masse = kalenderMasse(wrapper);
    if (!masse) return undefined;
    zoomRef.current = kalenderZoom;
    kalenderAnwenden(wrapper, masse, kalenderZoom);
    const beobachter = new ResizeObserver(() => {
      const neu = kalenderMasse(wrapper);
      if (neu) kalenderAnwenden(wrapper, neu, zoomRef.current);
    });
    beobachter.observe(masse.monatElement);
    return () => beobachter.disconnect();
  }, [kalenderZoom, offene]);

  // Regler zwischen Uebersicht und Kalender. Nach unten ziehen = Kalender kleiner (bis 60 % seiner
  // Originalgroesse), nach oben = groesser (hoechstens Originalgroesse); die Uebersicht fuellt per
  // Flexbox immer den Rest. Fluessig, weil waehrend des Ziehens nichts gemessen und kein
  // React-Rerender ausgeloest wird: der neue Zoom wird direkt aus dem Mausweg berechnet und
  // hoechstens einmal pro Bildschirm-Frame angewendet. Pointer-Capture haelt den Griff fest, auch
  // wenn die Maus beim schnellen Ziehen kurz neben ihm liegt.
  const ziehenStarten = useCallback((e) => {
    const wrapper = kalenderRef.current;
    const masse = kalenderMasse(wrapper);
    if (!masse) return;
    e.preventDefault();
    const griff = e.currentTarget;
    try { griff.setPointerCapture(e.pointerId); } catch { /* ohne Capture funktioniert das Ziehen trotzdem */ }
    // Mausweg kommt in Bildschirmpixeln, die Hoehen sind CSS-Pixel unter dem App-Zoom.
    const appZoom = parseFloat(document.documentElement.style.zoom) || 1;
    const startY = e.clientY;
    const startZoom = zoomRef.current;
    let zielZoom = startZoom;
    let rahmen = 0;
    setZiehtGerade(true);
    document.body.style.cursor = 'row-resize';
    document.body.style.userSelect = 'none';

    function bewegen(ev) {
      const wegCss = (ev.clientY - startY) / appZoom;
      // Der Griff folgt der Maus 1:1 -- jeder Pixel nach unten verkleinert das Raster um 1 Pixel.
      zielZoom = begrenzt(startZoom - wegCss / masse.monat, KALENDER_ZOOM_MIN, 1);
      if (!rahmen) {
        rahmen = requestAnimationFrame(() => {
          rahmen = 0;
          zoomRef.current = zielZoom;
          kalenderAnwenden(wrapper, masse, zielZoom);
        });
      }
    }
    function loslassen() {
      griff.removeEventListener('pointermove', bewegen);
      griff.removeEventListener('pointerup', loslassen);
      griff.removeEventListener('pointercancel', loslassen);
      if (rahmen) cancelAnimationFrame(rahmen);
      zoomRef.current = zielZoom;
      kalenderAnwenden(wrapper, masse, zielZoom);
      document.body.style.cursor = '';
      document.body.style.userSelect = '';
      setZiehtGerade(false);
      setKalenderZoom(zielZoom);
      try { localStorage.setItem(KALENDER_ZOOM_SCHLUESSEL, String(zielZoom)); } catch { /* ohne Speicher weiter nutzbar */ }
    }
    griff.addEventListener('pointermove', bewegen);
    griff.addEventListener('pointerup', loslassen);
    griff.addEventListener('pointercancel', loslassen);
  }, []);

  // Doppelklick auf den Griff: Kalender wieder in Originalgroesse.
  function kalenderZuruecksetzen() {
    setKalenderZoom(1);
    try { localStorage.removeItem(KALENDER_ZOOM_SCHLUESSEL); } catch { /* ohne Speicher weiter nutzbar */ }
  }

  const laden = useCallback(() => {
    api.pendenzen.offene().then(setOffene).catch((e) => setFehler(e.message));
  }, []);

  useEffect(() => {
    laden();
    return aufAenderungHoeren(laden);
  }, [laden]);

  function blockWaehlen(neu) {
    setBlock(neu);
    try { localStorage.setItem(BLOCK_SPEICHER_SCHLUESSEL, neu); } catch { /* ohne Speicher weiter nutzbar */ }
  }

  async function statusAendern(pendenz, neuerStatus) {
    try {
      await api.pendenzen.statusAendern(pendenz.id, neuerStatus);
      meldeAenderung();
      laden();
    } catch (err) {
      window.alert(err.message);
    }
  }

  if (fehler) return <div className="fehleranzeige">Fehler beim Laden: {fehler}</div>;
  if (!offene) return <div className="ladeindikator">Lade Pendenzen…</div>;

  const ich = mitarbeitende.find((m) => m.id === benutzer?.id);
  const daten = berechneCockpit(offene, {
    heute: heutigesDatumISO(),
    jetzt: new Date(),
    ichId: benutzer?.id ?? null,
    fokusstunden: ich?.fokusstunden_woche ?? 15,
    block,
  });

  const bloecke = [
    { key: 'faellig', titel: 'Fällig ≤ 5 Arbeitstage', klasse: 'ueberfaellig', items: daten.faellig, leer: 'In den nächsten 5 Arbeitstagen ist nichts fällig.' },
    { key: 'inArbeit', titel: 'In Arbeit', klasse: daten.inArbeitAnzahl > WIP_LIMIT ? 'ueberfaellig' : 'bearbeiten', items: daten.inArbeit, leer: 'Nichts in Arbeit – Tagesstart: Top 3 der fälligen Pendenzen auf «In Arbeit» setzen.' },
    {
      key: 'nachfassen', titel: 'Nachfassen', klasse: 'nachfassen', items: daten.nachfassen, leer: 'Nichts zum Nachfassen.',
      aktion: { label: `✉ Erinnerungs-Mails vorbereiten (${daten.nachfassen.length})`, onClick: () => setNachfassOffen(true) },
    },
    { key: 'wochenziele', titel: 'Wochenziele', klasse: 'bearbeiten', items: daten.wochenziele, leer: 'Keine Wochenziele markiert – im Wochenrückblick die 3–5 wichtigsten Ergebnisse festlegen.' },
    { key: 'heuteBearbeiten', titel: 'Heute bearbeiten', klasse: 'bearbeiten', items: daten.heuteBearbeiten, leer: 'Nichts zum Bearbeiten geplant.' },
    {
      key: 'unveraendert', titel: 'Unverändert > 14 Tage', items: daten.unveraendert, leer: 'Keine liegengebliebenen Pendenzen.',
      hinweis: 'Seit über 14 Tagen nicht angefasst – aufteilen, umformulieren (konkreter nächster Schritt) oder streichen.',
    },
  ];

  const heute = heutigesDatumISO();
  const ueberfaellig = daten.faellig.filter((p) => p.faelligkeit && p.faelligkeit < heute);
  const wipWarnung = daten.inArbeitAnzahl > WIP_LIMIT;
  const auslastungProzent = Math.round(daten.auslastung.anteil * 100);
  const punkte = [];
  if (ueberfaellig.length) {
    punkte.push({ key: 'ueberfaellig', stufe: 'kritisch', text: `${ueberfaellig.length} Pendenz${ueberfaellig.length === 1 ? '' : 'en'} überfällig`,
      detail: ueberfaellig.slice(0, 3).map((p) => p.titel).join(' · '), aktion: { text: 'Ansehen', onClick: () => setAktiveKategorie('faellig') } });
  }
  if (wipWarnung) {
    punkte.push({ key: 'wip', stufe: 'warnung', text: `${daten.inArbeitAnzahl} Pendenzen gleichzeitig in Arbeit`, detail: 'zuerst abschliessen oder zurückstellen',
      aktion: { text: 'Ansehen', onClick: () => setAktiveKategorie('inArbeit') } });
  }
  if (daten.nachfassen.length) {
    punkte.push({ key: 'nachfassen', stufe: 'warnung', text: `${daten.nachfassen.length} × nachfassen`, detail: 'Erinnerungs-Mails vorbereiten',
      aktion: { text: 'Mails vorbereiten', onClick: () => setNachfassOffen(true) } });
  }
  if (daten.auslastung.warnung) {
    punkte.push({ key: 'auslastung', stufe: 'warnung', text: `Nächste Woche zu ${auslastungProzent} % verplant`, detail: 'Pendenzen verschieben, delegieren oder bündeln' });
  }
  if (daten.unveraendert.length) {
    punkte.push({ key: 'unveraendert', stufe: 'info', text: `${daten.unveraendert.length} Pendenz${daten.unveraendert.length === 1 ? '' : 'en'} seit über 14 Tagen unverändert`,
      detail: 'aufteilen, konkreter formulieren oder streichen', aktion: { text: 'Ansehen', onClick: () => setAktiveKategorie('unveraendert') } });
  }

  // Beim ersten Laden automatisch den ersten nicht-leeren Bereich zeigen (typischerweise
  // "Fällig"); eine bereits getroffene Auswahl bleibt bei jedem Datenrefresh unangetastet.
  const gewaehlteKategorie = aktiveKategorie
    ?? REIHENFOLGE.find((k) => bloecke.find((b) => b.key === k).items.length > 0)
    ?? 'faellig';

  return (
    <div className="cockpit-seite">
      <SeitenKopf titel="Pendenzen" untertitel="Tagesstart: Fällige ansehen, Top 3 auf «In Arbeit» · Tagesabschluss: Status nachführen, nachfassen" />

      <Kennzahlen>
        <Kennzahl titel="Fällig ≤ 5 Arbeitstage" wert={daten.faellig.length} ton={ueberfaellig.length ? 'kritisch' : null}
          zusatz={ueberfaellig.length ? `davon ${ueberfaellig.length} überfällig` : 'nichts überfällig'} onClick={() => setAktiveKategorie('faellig')} />
        <Kennzahl titel="In Arbeit" wert={`${daten.inArbeitAnzahl} / ${WIP_LIMIT}`} ton={wipWarnung ? 'warnung' : null}
          zusatz={wipWarnung ? 'zu viel gleichzeitig' : 'Top 3 am Tagesstart'} onClick={() => setAktiveKategorie('inArbeit')} />
        <Kennzahl titel="Nachfassen" wert={daten.nachfassen.length} ton={daten.nachfassen.length ? 'warnung' : null}
          zusatz={daten.nachfassen.length ? 'Erinnerungen fällig' : 'nichts offen'} onClick={() => setAktiveKategorie('nachfassen')} />
        <Kennzahl titel="Nächste Woche verplant" wert={`${auslastungProzent} %`} ton={daten.auslastung.warnung ? 'warnung' : null}
          zusatz={`${stunden(daten.auslastung.minuten)} h von ${stunden(daten.auslastung.fokusMinuten)} h Fokuszeit`} />
      </Kennzahlen>
      <Aufmerksamkeit punkte={punkte} leerText="Alles im Griff – nichts überfällig, nichts liegengeblieben." />

      <BlockFilter block={block} onBlockWaehlen={blockWaehlen} />

      <div className="cockpit-resizable">
        <FaelligkeitsUebersicht
          bloecke={bloecke}
          aktiveKategorie={gewaehlteKategorie}
          onKategorieWaehlen={setAktiveKategorie}
          onOeffnen={setAktivePendenz}
          onStatusAendern={statusAendern}
        />

        <div
          className={`cockpit-resize-griff ${ziehtGerade ? 'aktiv' : ''}`}
          onPointerDown={ziehenStarten}
          onDoubleClick={kalenderZuruecksetzen}
          title="Ziehen: Kalender verkleinern/vergrössern · Doppelklick: Originalgrösse"
        />

        <div ref={kalenderRef} className="cockpit-kalender-wrapper">
          <Faelligkeitskalender onOeffnen={setAktivePendenz} onStatusAendern={statusAendern} />
        </div>
      </div>

      {aktivePendenz && (
        <PendenzModal
          key={aktivePendenz.id}
          pendenz={aktivePendenz}
          mandanten={mandanten}
          mitarbeitende={mitarbeitende}
          onSchliessen={() => setAktivePendenz(null)}
          onGespeichert={() => { setAktivePendenz(null); laden(); }}
          onGeloescht={() => { setAktivePendenz(null); laden(); }}
        />
      )}

      {nachfassOffen && <NachfassMails pendenzen={daten.nachfassen} onSchliessen={() => setNachfassOffen(false)} />}
    </div>
  );
}
