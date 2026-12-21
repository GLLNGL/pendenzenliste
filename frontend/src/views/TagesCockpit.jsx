import { Aufmerksamkeit, Kennzahl, Kennzahlen, MandantLink } from '../components/Seite.jsx';
import { heuteAufmerksamkeit } from '../lib/heute.js';
import { formatiereStundenSumme } from '../lib/zeit.js';
import { useCallback, useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import api from '../api.js';
import PendenzModal from '../components/PendenzModal.jsx';
import CockpitKalender from '../components/CockpitKalender.jsx';
import { Teiler, useBreite } from '../components/Teiler.jsx';
import { useMandanten, useMitarbeitende } from '../hooks.js';
import { useAuth } from '../AuthContext.jsx';
import { aufAenderungHoeren, meldeAenderung } from '../events.js';
import { heutigesDatumISO, formatiereDatum } from '../format.js';
import { formatiereAufwand, formatiereStunden } from '../constants.js';
import { tagesplan, zuPlanen, morgenTitel, abgelaufene, tageZwischen } from '../lib/tagesplan.js';
import { montagDerWoche } from '../lib/wochenrueckblick.js';
import { hintergrundSchliessen } from '../lib/modal.js';

const WOCHENTAG_KURZ = ['So', 'Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa'];
function tagText(iso) {
  const [j, m, t] = iso.split('-').map(Number);
  return `${WOCHENTAG_KURZ[new Date(Date.UTC(j, m - 1, t)).getUTCDay()]} ${formatiereDatum(iso).slice(0, 6)}`;
}

function minutenSumme(liste) {
  return liste.reduce((s, p) => s + (p.aufwand_minuten || 0), 0);
}

// Pendenzen pro Mandant (alphabetisch, "Intern" zuletzt) -- offene vor erledigten.
function nachMandant(offen, erledigt) {
  const gruppen = new Map();
  for (const [p, istErledigt] of [...offen.map((x) => [x, false]), ...erledigt.map((x) => [x, true])]) {
    const schluessel = p.mandant_id ?? 'intern';
    if (!gruppen.has(schluessel)) gruppen.set(schluessel, { schluessel, name: p.mandant_name || 'Intern (eigenes Büro)', zeilen: [] });
    gruppen.get(schluessel).zeilen.push({ p, erledigt: istErledigt });
  }
  return [...gruppen.values()].sort((a, b) => (a.schluessel === 'intern') - (b.schluessel === 'intern') || a.name.localeCompare(b.name, 'de-CH'));
}

// Grund und Dauer bei abgelaufenen Aufgaben, z.B. "Frist 02.11. · seit 7 Tagen".
function abgelaufenText(p, heute) {
  const { art, datum } = p.abgelaufen;
  const tage = tageZwischen(datum, heute);
  const seit = tage === 1 ? 'seit gestern' : `seit ${tage} Tagen`;
  const wann = formatiereDatum(datum).slice(0, 6);
  if (art === 'nachfassen') return `nachfassen bei ${p.warten_auf_person || '–'} am ${wann} · ${seit}`;
  if (art === 'geplant') return `geplant für ${wann}, nicht erledigt · ${seit}`;
  return `${p.harte_frist ? 'harte ' : ''}Frist ${wann} · ${seit} abgelaufen`;
}

// Eine Zeile: abhaken, Titel (Projekt darueber), Hinweise, Aufwand; rechts kurze Planen-Knoepfe.
// Datum direkt waehlen (Fenster "Abgelaufen"/"Zu planen"). Gespeichert wird erst ein
// vollstaendiges, plausibles Datum -- halb getippte Jahre wie «0002» nie.
function NeuesDatum({ p, heute, onDatum }) {
  const [wert, setWert] = useState('');
  function uebernehmen(neu) {
    if (!/^20\d{2}-\d{2}-\d{2}$/.test(neu ?? '') || neu < heute) return;
    setWert('');
    onDatum(p, neu);
  }
  const gueltig = /^20\d{2}-\d{2}-\d{2}$/.test(wert) && wert >= heute;
  return (
    <span className="tp-datum-wahl">
      <input type="date" value={wert} min={heute} aria-label={`Neues Datum für ${p.titel}`} title="Neues Datum wählen"
        onChange={(e) => setWert(e.target.value)}
        onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); uebernehmen(wert); } }} />
      {gueltig && <button type="button" className="tp-aktion tp-aktion-ok" onClick={() => uebernehmen(wert)}>Terminieren</button>}
    </span>
  );
}

function Zeile({ p, heute, erledigt, aktionen, onOeffnen, onAbhaken, onDatum, inProjekt = false }) {
  const ab = !erledigt ? p.abgelaufen : null;
  const ueberfaellig = !ab && !erledigt && p.faelligkeit && p.faelligkeit < heute;
  const nachfassen = !ab && !erledigt && p.status === 'Warten auf';
  return (
    <li className={`tp-zeile ${erledigt ? 'erledigt' : ''} ${inProjekt ? 'tp-teilaufgabe' : ''}`}>
      <button
        type="button"
        className={`tp-haken ${erledigt ? 'aktiv' : ''}`}
        onClick={() => onAbhaken(p, !erledigt)}
        aria-label={erledigt ? 'Wieder öffnen' : 'Erledigt'}
        title={erledigt ? 'Wieder öffnen' : 'Erledigt'}
      >
        {erledigt ? '✓' : ''}
      </button>
      <button type="button" className="tp-text" onClick={() => onOeffnen(p)}>
        {p.eltern_titel && !inProjekt && <span className="tp-projekt">{p.eltern_titel}</span>}
        <span className="tp-titel">{inProjekt && <span className="tp-teil-marke" aria-label="Teilaufgabe">↳ </span>}{p.titel}</span>
        {ab && <span className="tp-info"><span className="tp-ueberfaellig">{abgelaufenText(p, heute)}</span></span>}
        {!ab && (nachfassen || ueberfaellig || (p.faelligkeit && p.harte_frist)) && (
          <span className="tp-info">
            {nachfassen && `nachfassen bei ${p.warten_auf_person}`}
            {ueberfaellig && <span className="tp-ueberfaellig">{nachfassen ? ' · ' : ''}Frist {formatiereDatum(p.faelligkeit)}</span>}
            {!ueberfaellig && p.faelligkeit && p.harte_frist && `${nachfassen ? ' · ' : ''}harte Frist ${formatiereDatum(p.faelligkeit)}`}
          </span>
        )}
      </button>
      <span className="tp-aufwand">{p.aufwand_minuten ? formatiereAufwand(p.aufwand_minuten) : ''}</span>
      {!erledigt && aktionen?.length > 0 && (
        <span className="tp-aktionen">
          {aktionen.filter((a) => !a.sichtbar || a.sichtbar(p)).map((a) => (
            <button key={a.label} type="button" className="tp-aktion" onClick={() => a.ausfuehren(p)} title={a.titel}>{a.label}</button>
          ))}
          {onDatum && <NeuesDatum p={p} heute={heute} onDatum={onDatum} />}
        </span>
      )}
    </li>
  );
}

// Zeilen eines Mandanten: einzelne Pendenzen und Projekte (mit ihren Teilaufgaben) in der
// Reihenfolge ihres ersten Auftretens.
function nachProjekt(zeilen) {
  const bloecke = [];
  const projekte = new Map();
  for (const z of zeilen) {
    const id = z.p.uebergeordnete_pendenz_id;
    if (!id) { bloecke.push({ art: 'einzeln', z }); continue; }
    if (!projekte.has(id)) {
      const block = { art: 'projekt', id, titel: z.p.eltern_titel || 'Projekt', zeilen: [] };
      projekte.set(id, block);
      bloecke.push(block);
    }
    projekte.get(id).zeilen.push(z);
  }
  return bloecke;
}

function Karte({ klasse = '', titel, untertitel, offen, erledigt = [], erledigtAnzahl = null, leerText, heute, aktionen, onOeffnen, onAbhaken, onDatum, alleAuf = false }) {
  // Projekte sind im Cockpit eingeklappt; der Pfeil klappt die Teilaufgaben auf. Im Fenster
  // "Abgelaufen"/"Zu planen" (alleAuf) sind sie offen, damit jede Aufgabe terminiert werden kann.
  const [auf, setAuf] = useState(() => new Set(alleAuf ? offen.map((p) => p.uebergeordnete_pendenz_id).filter(Boolean) : []));
  const umschalten = (id) => setAuf((alt) => { const n = new Set(alt); if (n.has(id)) n.delete(id); else n.add(id); return n; });
  const total = offen.length + erledigt.length;
  const fertig = erledigtAnzahl ?? erledigt.length;
  const gesamt = offen.length + fertig;
  const anteil = gesamt ? fertig / gesamt : 0;
  return (
    <section className={`tp-karte ${klasse}`}>
      <header className="tp-karte-kopf">
        <div>
          {titel && <h2 className="tp-karte-titel">{titel}</h2>}
          <div className="tp-karte-untertitel">{untertitel}</div>
        </div>
        <div className="tp-karte-stand">
          {total > 0 && erledigtAnzahl == null && <span>{erledigt.length} von {total} erledigt</span>}
          {erledigtAnzahl > 0 && <span>{erledigtAnzahl} heute erledigt</span>}
          {minutenSumme(offen) > 0 && <span className="tp-karte-zeit">noch {formatiereStunden(minutenSumme(offen))}</span>}
        </div>
      </header>
      {gesamt > 0 && <div className="tp-fortschritt"><div style={{ width: `${Math.round(anteil * 100)}%` }} /></div>}
      {total > 0 && (
      <div className="tp-kacheln">
      {nachMandant(offen, erledigt).map((g) => {
        const gOffen = g.zeilen.filter((z) => !z.erledigt).length;
        return (
          <div key={g.schluessel} className="tp-mandant tp-kachel">
            <div className="tp-mandant-kopf">
              <span className="tp-mandant-name">{g.schluessel !== 'intern' ? <MandantLink id={g.schluessel} name={g.name} /> : g.name}</span>
              <span className="tp-mandant-stand">{gOffen === 0 ? 'erledigt' : `${gOffen} offen`}</span>
            </div>
            <ul className="tp-liste">
              {nachProjekt(g.zeilen).map((b) => {
                if (b.art === 'einzeln') {
                  const { p, erledigt: e } = b.z;
                  return <Zeile key={p.id} p={p} heute={heute} erledigt={e} aktionen={e ? undefined : aktionen} onOeffnen={onOeffnen} onAbhaken={onAbhaken} onDatum={onDatum} />;
                }
                const offenImProjekt = b.zeilen.filter((z) => !z.erledigt).length;
                const geschlossen = !auf.has(b.id);
                return [
                  <li key={`projekt-${b.id}`} className="tp-projektzeile">
                    <button type="button" className="tp-projekt-klapp" onClick={() => umschalten(b.id)} aria-expanded={!geschlossen} aria-label={geschlossen ? 'Teilaufgaben anzeigen' : 'Teilaufgaben einklappen'} title={geschlossen ? 'Teilaufgaben anzeigen' : 'Teilaufgaben einklappen'}>
                      <span className="tp-projekt-pfeil" aria-hidden="true">{geschlossen ? '▸' : '▾'}</span>
                    </button>
                    <button type="button" className="tp-projekt-oeffnen" onClick={() => onOeffnen({ id: b.id, titel: b.titel, uebergeordnete_pendenz_id: null })} title="Projektübersicht öffnen">
                      <span className="tp-projekt-titel">{b.titel}</span>
                      <span className="tp-projekt-anzahl">{b.zeilen.length} {b.zeilen.length === 1 ? 'Teilaufgabe' : 'Teilaufgaben'}{offenImProjekt < b.zeilen.length ? ` · ${b.zeilen.length - offenImProjekt} erledigt` : ''}</span>
                    </button>
                  </li>,
                  ...(geschlossen ? [] : b.zeilen.map(({ p, erledigt: e }) => (
                    <Zeile key={p.id} p={p} heute={heute} erledigt={e} inProjekt aktionen={e ? undefined : aktionen} onOeffnen={onOeffnen} onAbhaken={onAbhaken} onDatum={onDatum} />
                  ))),
                ];
              })}
            </ul>
          </div>
        );
      })}
      </div>
      )}
      {total === 0 && !(erledigtAnzahl > 0) && <div className="tp-leer">{leerText}</div>}
      {total === 0 && erledigtAnzahl > 0 && <div className="tp-alles">Alles erledigt.</div>}
      {total > 0 && offen.length === 0 && <div className="tp-alles">Alles erledigt.</div>}
    </section>
  );
}

// Cockpit (v7): nur Heute, Morgen und Wochenziele -- klar getrennt, mit Abhaken. "Abgelaufen"
// (rot) und "Zu planen" (gelb) sind Knoepfe oben, die ein Fenster zum Terminieren oeffnen.
export default function TagesCockpit() {
  const { benutzer } = useAuth();
  const [daten, setDaten] = useState(null);
  const [fehler, setFehler] = useState(null);
  const [aktivePendenz, setAktivePendenz] = useState(null);
  // Fenster "Abgelaufen" oder "Zu planen" (Knoepfe oben) -- nicht mehr als Spalten im Cockpit.
  const [ordner, setOrdner] = useState(null);
  const [kalBreite, setKalBreite, kalStandard] = useBreite('heute-kalender', 300, 240, 700);
  // Standard: eigene und noch nicht zugeteilte Pendenzen; der Schalter zeigt wirklich alle.
  const [alleZeigen, setAlleZeigen] = useState(() => { try { return localStorage.getItem('heuteAlle') === '1'; } catch { return false; } });
  const alleUmschalten = (v) => { setAlleZeigen(v); try { localStorage.setItem('heuteAlle', v ? '1' : '0'); } catch { /* egal */ } };
  const mandanten = useMandanten();
  const mitarbeitende = useMitarbeitende();
  const navigate = useNavigate();
  const heute = heutigesDatumISO();

  const laden = useCallback(() => {
    Promise.all([
      api.pendenzen.offene(),
      api.pendenzen.liste({ status: 'Erledigt', erledigtVon: montagDerWoche(heutigesDatumISO()) }),
      api.pendenzen.eingangAnzahl(),
      // Fuer "Braucht Aufmerksamkeit" -- Fehler hier sollen das Cockpit nie blockieren.
      api.offerten.liste().catch(() => []),
      api.zeit.liste({ art: 'extra' }).catch(() => []),
      benutzer?.id ? api.zeit.liste({ von: heutigesDatumISO(), bis: heutigesDatumISO(), mitarbeiterId: benutzer.id }).catch(() => []) : Promise.resolve([]),
    ]).then(([offene, erledigte, eingang, offerten, extra, zeitHeute]) => { setDaten({ offene, erledigte, eingang, offerten, extra, zeitHeute }); setFehler(null); })
      .catch((e) => setFehler(e.message));
  }, [benutzer?.id]);

  useEffect(() => {
    laden();
    return aufAenderungHoeren(laden);
  }, [laden]);

  if (fehler) return <div className="fehleranzeige">Fehler beim Laden: {fehler}</div>;
  if (!daten) return <div className="ladeindikator">Lade Cockpit…</div>;

  // Klick auf einen Projekttitel liefert nur die ID -- die volle Pendenz nachschlagen.
  const oeffnen = (p) => setAktivePendenz(p.status ? p : daten.offene.find((x) => x.id === p.id) ?? p);
  const ichId = alleZeigen ? null : (benutzer?.id ?? null);
  const plan = tagesplan(daten.offene, daten.erledigte, { heute, ichId });
  const listeZuPlanen = zuPlanen(daten.offene);
  const anzahlZuPlanen = listeZuPlanen.length;
  const morgenName = morgenTitel(heute, plan.morgen.tag);
  const abgelaufen = abgelaufene(daten.offene, { heute, ichId });
  const erfasstHeute = (daten.zeitHeute ?? []).filter((e) => e.minuten != null).reduce((s, e) => s + Number(e.minuten), 0);
  const AKTION = {
    abgelaufen: { text: 'Terminieren', onClick: () => setOrdner('abgelaufen') },
    zuplanen: { text: 'Einplanen', onClick: () => setOrdner('zuplanen') },
    eingang: { text: 'Eingang öffnen', zu: '/eingang' },
    verrechnen: { text: 'Verrechnen', zu: '/zeit-verrechnung' },
    offerten: { text: 'Offerten', onClick: () => navigate('/offerten') },
  };
  const punkte = heuteAufmerksamkeit({ abgelaufen, zuPlanen: listeZuPlanen, eingang: daten.eingang, offerten: daten.offerten, extra: daten.extra, heute })
    .map((p) => ({ ...p, aktion: AKTION[p.aktion] }));

  async function abhaken(p, erledigt) {
    try {
      await api.pendenzen.statusAendern(p.id, erledigt ? 'Erledigt' : 'Offen');
      meldeAenderung();
    } catch (err) {
      window.alert(err.message);
    }
  }
  async function planen(p, tag) {
    try {
      // "Zu planen" heisst: jetzt nicht -- eine Pendenz in Arbeit geht dabei zurueck auf Offen.
      // "Warten auf" erscheint am Nachfassdatum -- dieses verschieben.
      if (p.status === 'Warten auf' && tag) {
        await api.pendenzen.nachfassenAm(p.id, tag);
        meldeAenderung();
        return;
      }
      // "Zu planen" merkt sich das Datum (verlaesst damit "Abgelaufen"); ein Tag hebt es auf.
      const patch = { bearbeitungstag: tag, zuPlanenSeit: tag ? null : heute };
      if (!tag && p.status === 'In Arbeit') patch.status = 'Offen';
      await api.pendenzen.aktualisieren(p.id, patch);
      meldeAenderung();
    } catch (err) {
      window.alert(err.message);
    }
  }

  // Verschieben in jeder Spalte: Heute, naechster Arbeitstag, Ordner "Zu planen" (ohne
  // Bearbeitungstag). Der Knopf der eigenen Spalte entfaellt.
  const tagVon = (p) => (p.status === 'Warten auf' ? p.wiedervorlage : p.bearbeitungstag);
  const aktionen = (spalte) => [
    { label: '→ Heute', titel: 'Heute bearbeiten', ausfuehren: (p) => planen(p, heute),
      sichtbar: (p) => spalte !== 'heute' && tagVon(p) !== heute },
    { label: `→ ${morgenName}`, titel: `Auf ${morgenName} verschieben`, ausfuehren: (p) => planen(p, plan.morgen.tag),
      sichtbar: (p) => spalte !== 'morgen' && tagVon(p) !== plan.morgen.tag },
    // "Warten auf" braucht ein Nachfassdatum -- dort kein "Zu planen".
    { label: 'Zu planen', titel: 'Bearbeitungstag entfernen – in den Ordner «Zu planen»', ausfuehren: (p) => planen(p, null),
      sichtbar: (p) => p.status !== 'Warten auf' && (!!p.bearbeitungstag || p.status === 'In Arbeit') },
  ];

  return (
    <div className="tp-seite">
      <div className="tp-kopf">
        <h1 className="seiten-titel">Heute</h1>
        <span className="tp-kopf-datum">{tagText(heute)}{heute.slice(0, 4)}</span>
        <label className="tp-alle" title="Auch Pendenzen anzeigen, die anderen Personen zugeteilt sind">
          <input type="checkbox" checked={alleZeigen} onChange={(e) => alleUmschalten(e.target.checked)} /> Alle Pendenzen (auch von anderen)
        </label>
      </div>

      <Kennzahlen>
        <Kennzahl titel="Heute geplant" wert={plan.heute.offen.length} zusatz={plan.heute.erledigt.length ? `${plan.heute.erledigt.length} erledigt` : 'noch nichts erledigt'} />
        <Kennzahl titel="Abgelaufen" wert={abgelaufen.length} ton={abgelaufen.length ? 'kritisch' : 'ok'} zusatz={abgelaufen.length ? 'neu terminieren' : 'alles im Plan'} onClick={() => setOrdner('abgelaufen')} />
        <Kennzahl titel="Erfasst heute" wert={formatiereStundenSumme(erfasstHeute)} zusatz="Zeit bestätigen →" zu="/erfassung/tag" />
        <Kennzahl titel="Eingang" wert={daten.eingang} ton={daten.eingang ? 'warnung' : null} zusatz={daten.eingang ? 'einplanen' : 'leer'} zu="/eingang" />
      </Kennzahlen>
      <Aufmerksamkeit punkte={punkte} />

      <div className="tp-mit-kalender mit-teiler" style={{ '--kal-breite': `${kalBreite}px` }}>
      <div className="tp-karten">
        <Karte
          titel="Heute"
          untertitel={`${tagText(heute)} · geplant, heute fällig, in Arbeit`}
          offen={plan.heute.offen}
          erledigtAnzahl={plan.heute.erledigt.length}
          leerText="Für heute ist nichts geplant."
          heute={heute}
          aktionen={aktionen('heute')}
          onOeffnen={oeffnen}
          onAbhaken={abhaken}
        />
        <Karte
          titel={morgenName}
          untertitel={tagText(plan.morgen.tag)}
          offen={plan.morgen.offen}
          leerText={`Für ${morgenName === 'Morgen' ? 'morgen' : morgenName} ist noch nichts geplant.`}
          heute={heute}
          aktionen={aktionen('morgen')}
          onOeffnen={oeffnen}
          onAbhaken={abhaken}
        />
        <Karte
          titel="Wochenziele"
          untertitel={`Woche ab ${formatiereDatum(plan.wochenziele.woche)}`}
          offen={plan.wochenziele.offen}
          erledigt={plan.wochenziele.erledigt}
          leerText="Keine Wochenziele – im Wochenrückblick die 3–5 wichtigsten Ergebnisse festlegen."
          heute={heute}
          aktionen={aktionen('wochenziele')}
          onOeffnen={oeffnen}
          onAbhaken={abhaken}
        />
      </div>
      <Teiler breite={kalBreite} setzen={setKalBreite} zuruecksetzen={kalStandard} vorzeichen={-1} />
      <CockpitKalender offene={daten.offene} heute={heute} onOeffnen={oeffnen} />
      </div>

      {ordner && (
        <div className="modal-hintergrund" {...hintergrundSchliessen(() => setOrdner(null))}>
          <div className={`modal tp-ordner-fenster ${ordner === 'abgelaufen' ? 'rot' : 'gelb'}`} role="dialog" aria-modal="true"
            aria-label={ordner === 'abgelaufen' ? 'Abgelaufen' : 'Zu planen'} onClick={(e) => e.stopPropagation()}
            onKeyDown={(e) => { if (e.key === 'Escape' && !aktivePendenz) setOrdner(null); }}>
            <div className="modal-kopf">
              <h2>{ordner === 'abgelaufen' ? `Abgelaufen (${abgelaufen.length})` : `Zu planen (${anzahlZuPlanen})`}</h2>
              <button type="button" className="modal-schliessen" onClick={() => setOrdner(null)} aria-label="Schliessen" autoFocus>✕</button>
            </div>
            <div className="modal-koerper">
              {ordner === 'abgelaufen' ? (
                <Karte
                  untertitel="Frist, Bearbeitungstag oder Nachfassdatum vorbei – auf Heute, den nächsten Arbeitstag oder ein Datum legen"
                  offen={abgelaufen}
                  leerText="Nichts abgelaufen."
                  heute={heute}
                  aktionen={aktionen('abgelaufen')}
                  onOeffnen={oeffnen}
                  onAbhaken={abhaken}
                  onDatum={planen}
                  alleAuf
                  klasse="tp-karte-abgelaufen tp-karte-im-fenster"
                />
              ) : (
                <Karte
                  untertitel="Noch ohne Bearbeitungstag – auf Heute, den nächsten Arbeitstag oder ein Datum legen"
                  offen={listeZuPlanen}
                  leerText="Alles ist eingeplant."
                  heute={heute}
                  aktionen={aktionen('zuplanen')}
                  onOeffnen={oeffnen}
                  onAbhaken={abhaken}
                  onDatum={planen}
                  alleAuf
                  klasse="tp-karte-zuplanen tp-karte-im-fenster"
                />
              )}
            </div>
          </div>
        </div>
      )}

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
    </div>
  );
}
