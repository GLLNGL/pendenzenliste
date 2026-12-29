import { useEffect, useState, useCallback } from 'react';
import { Outlet } from 'react-router-dom';
import ModulNavigation, { BereichReiter } from './ModulNavigation.jsx';
import api from '../api.js';
import KurzKontaktModal from './KurzKontaktModal.jsx';
import PendenzModal from './PendenzModal.jsx';
import TimerLeiste from './TimerLeiste.jsx';
import Suche from './Suche.jsx';
import { aufMandantenAenderungHoeren, aufMitarbeitendeAenderungHoeren, aufAenderungHoeren, meldeAenderung } from '../events.js';
import { useAuth } from '../AuthContext.jsx';
import { heutigesDatumISO } from '../format.js';

const WIEDERKEHR_SCHLUESSEL = 'wiederkehr-zuletzt-erzeugt';
const NAV_SCHLUESSEL = 'seitenleiste-breite';
const NAV_STANDARD = 208;
const NAV_MIN = 180;
const NAV_MAX = 520;


function editierbaresElementFokussiert() {
  const el = document.activeElement;
  if (!el) return false;
  const tag = el.tagName;
  return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || el.isContentEditable;
}

export default function Layout() {
  const { benutzer, abmelden } = useAuth();
  const [mandanten, setMandanten] = useState([]);
  const [mitarbeitende, setMitarbeitende] = useState([]);
  const [schnellErfassungOffen, setSchnellErfassungOffen] = useState(false);
  const [kontaktOffen, setKontaktOffen] = useState(false);
  const [eingangAnzahl, setEingangAnzahl] = useState(0);
  const [sucheOffen, setSucheOffen] = useState(false);
  const [suchPendenz, setSuchPendenz] = useState(null);
  // Fehler der automatischen Erzeugung wiederkehrender Arbeiten (sichtbar statt still).
  const [wiederkehrFehler, setWiederkehrFehler] = useState(null);
  const [navBreite, setNavBreite] = useState(() => {
    try { return Number(localStorage.getItem(NAV_SCHLUESSEL)) || NAV_STANDARD; } catch { return NAV_STANDARD; }
  });

  const ladeMandanten = useCallback(() => {
    api.mandanten.liste().then(setMandanten).catch(() => {});
  }, []);

  const ladeMitarbeitende = useCallback(() => {
    api.mitarbeitende.liste().then(setMitarbeitende).catch(() => {});
  }, []);

  useEffect(() => {
    ladeMandanten();
    return aufMandantenAenderungHoeren(ladeMandanten);
  }, [ladeMandanten]);

  useEffect(() => {
    ladeMitarbeitende();
    return aufMitarbeitendeAenderungHoeren(ladeMitarbeitende);
  }, [ladeMitarbeitende]);

  const ladeEingangAnzahl = useCallback(() => {
    api.pendenzen.eingangAnzahl().then(setEingangAnzahl).catch(() => {});
  }, []);

  useEffect(() => {
    ladeEingangAnzahl();
    return aufAenderungHoeren(ladeEingangAnzahl);
  }, [ladeEingangAnzahl]);

  // Wiederkehrende Mandatsarbeiten entstehen automatisch mit Vorlauf: einmal pro Tag (beim
  // ersten Oeffnen der App) alles erzeugen, was bis heute erscheint. Doppelt kann nichts
  // entstehen -- die Datenbank laesst bereits vorhandene Regel/Periode-Kombinationen aus, auch
  // wenn beide Personen die App gleichzeitig oeffnen.
  useEffect(() => {
    const heute = heutigesDatumISO();
    let zuletzt = null;
    try { zuletzt = localStorage.getItem(WIEDERKEHR_SCHLUESSEL); } catch { /* ohne Speicher: jedes Mal */ }
    if (zuletzt === heute) return;
    api.regeln.erzeugen(heute).then((neu) => {
      if (neu.length) meldeAenderung();
      // Nur als erledigt merken, wenn alle Regeln geklappt haben -- sonst beim naechsten Oeffnen
      // nochmals versuchen und den Grund anzeigen.
      if (neu.fehler?.length) { setWiederkehrFehler(neu.fehler.join(' · ')); return; }
      try { localStorage.setItem(WIEDERKEHR_SCHLUESSEL, heute); } catch { /* ohne Speicher weiter nutzbar */ }
    }).catch((err) => setWiederkehrFehler(err.message));
  }, []);

  // Auftraege per E-Mail beim Oeffnen der App abholen (hoechstens alle 15 Minuten, still --
  // Fehler zeigt der Eingang selbst an).
  useEffect(() => {
    const SCHLUESSEL = 'mail-eingang-zuletzt';
    let zuletzt = 0;
    try { zuletzt = Number(localStorage.getItem(SCHLUESSEL)) || 0; } catch { /* ohne Speicher: jedes Mal */ }
    if (Date.now() - zuletzt < 15 * 60 * 1000) return;
    try { localStorage.setItem(SCHLUESSEL, String(Date.now())); } catch { /* ohne Speicher weiter */ }
    api.mail.eingangAbholen().then((r) => { if (r?.neu) meldeAenderung(); }).catch(() => {});
  }, []);

  useEffect(() => {
    function onKeyDown(e) {
      if ((e.ctrlKey || e.metaKey) && (e.key === 'k' || e.key === 'K')) {
        e.preventDefault();
        setSucheOffen(true);
        return;
      }
      if (e.key === 'k' && !e.ctrlKey && !e.metaKey && !editierbaresElementFokussiert() && !schnellErfassungOffen && !kontaktOffen) {
        e.preventDefault();
        setKontaktOffen(true);
        return;
      }
      if (e.key === 'n' && !editierbaresElementFokussiert() && !schnellErfassungOffen) {
        e.preventDefault();
        setSchnellErfassungOffen(true);
      }
    }
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [schnellErfassungOffen, kontaktOffen]);

  // Ziehgriff am rechten Rand der Seitenleiste: Breite per Maus aendern (gemerkt pro Geraet),
  // Doppelklick stellt die Standardbreite wieder her.
  function breiteZiehen(e) {
    e.preventDefault();
    const leiste = e.currentTarget.parentElement;
    const rechteck = leiste.getBoundingClientRect();
    // Verhaeltnis Bildschirm- zu CSS-Pixeln (die App ist per CSS-Zoom skaliert).
    const faktor = rechteck.width / leiste.offsetWidth || 1;
    let letzte = navBreite;
    function bewegen(ev) {
      letzte = Math.round(Math.min(NAV_MAX, Math.max(NAV_MIN, (ev.clientX - rechteck.left) / faktor)));
      setNavBreite(letzte);
    }
    function loslassen() {
      window.removeEventListener('pointermove', bewegen);
      window.removeEventListener('pointerup', loslassen);
      document.body.classList.remove('nav-zieht');
      try { localStorage.setItem(NAV_SCHLUESSEL, String(letzte)); } catch { /* ohne Speicher weiter */ }
    }
    document.body.classList.add('nav-zieht');
    window.addEventListener('pointermove', bewegen);
    window.addEventListener('pointerup', loslassen);
  }
  function breiteZuruecksetzen() {
    setNavBreite(NAV_STANDARD);
    try { localStorage.removeItem(NAV_SCHLUESSEL); } catch { /* ohne Speicher weiter */ }
  }

  return (
    <div className="app-layout" style={{ '--nav-breite': `${navBreite}px` }}>
      <aside className="sidebar">
        <div
          className="sidebar-griff"
          role="separator"
          aria-orientation="vertical"
          aria-label="Breite der Seitenleiste ändern"
          title="Ziehen: Breite ändern · Doppelklick: Standardbreite"
          onPointerDown={breiteZiehen}
          onDoubleClick={breiteZuruecksetzen}
        />
        <ModulNavigation zaehler={{ '/eingang': eingangAnzahl }} onSuche={() => setSucheOffen(true)} />
        <div className="sidebar-fuss">
          <TimerLeiste />
          <button type="button" className="btn-neu" onClick={() => setSchnellErfassungOffen(true)}>
            <span>+ Neue Pendenz</span>
            <span className="taste">n</span>
          </button>
          <button type="button" className="btn-neu btn-kontakt" onClick={() => setKontaktOffen(true)} title="Anruf, WhatsApp oder kurze Mail schnell als Zeit erfassen">
            <span>☎ Kurzer Kontakt</span>
            <span className="taste">k</span>
          </button>
          {benutzer && (
            <div className="sidebar-benutzer">
              <span className="sidebar-benutzer-name">{benutzer.name}</span>
              <button type="button" className="sidebar-abmelden" onClick={abmelden}>Abmelden</button>
            </div>
          )}
        </div>
      </aside>

      <main className="hauptbereich">
        {wiederkehrFehler && (
          <div className="hinweis-fehler wiederkehr-fehler">
            Wiederkehrende Arbeiten konnten nicht erzeugt werden: {wiederkehrFehler}
            <button type="button" className="btn-klein" onClick={() => setWiederkehrFehler(null)}>Ausblenden</button>
          </div>
        )}
        <BereichReiter />
        <Outlet />
      </main>

      {sucheOffen && <Suche mandanten={mandanten} onSchliessen={() => setSucheOffen(false)} onPendenz={setSuchPendenz} />}
      {suchPendenz && (
        <PendenzModal
          key={suchPendenz.id}
          pendenz={suchPendenz}
          mandanten={mandanten}
          mitarbeitende={mitarbeitende}
          onSchliessen={() => setSuchPendenz(null)}
          onGespeichert={() => setSuchPendenz(null)}
          onGeloescht={() => setSuchPendenz(null)}
        />
      )}
      {kontaktOffen && (
        <KurzKontaktModal mandanten={mandanten} onSchliessen={() => setKontaktOffen(false)} onGespeichert={() => setKontaktOffen(false)} />
      )}
      {schnellErfassungOffen && (
        <PendenzModal
          pendenz={null}
          mandanten={mandanten}
          mitarbeitende={mitarbeitende}
          onSchliessen={() => setSchnellErfassungOffen(false)}
          onGespeichert={() => setSchnellErfassungOffen(false)}
          onGeloescht={() => setSchnellErfassungOffen(false)}
        />
      )}
    </div>
  );
}
