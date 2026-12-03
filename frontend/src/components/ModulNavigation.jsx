import { useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { BEREICHE, OBEN, bereichFuerPfad, passt } from '../lib/module.js';

const ZU_SCHLUESSEL = 'navigation-bereiche-zu';

function zuLesen() {
  // Standard: Einstellungen zugeklappt, alles andere offen.
  try {
    const wert = localStorage.getItem(ZU_SCHLUESSEL);
    return new Set(wert ? JSON.parse(wert) : ['einstellungen']);
  } catch { return new Set(['einstellungen']); }
}

function Eintrag({ e, aktiv, zaehler, oben = false }) {
  return (
    <Link to={e.ziel ?? e.pfad} className={`nav-eintrag ${oben ? 'nav-eintrag-oben' : ''} ${aktiv ? 'aktiv' : ''}`} aria-current={aktiv ? 'page' : undefined}>
      {oben && <span className="nav-symbol" aria-hidden="true">{e.symbol}</span>}
      <span className="nav-text">{e.label}</span>
      {zaehler > 0 && <span className="zaehler-pille nav-eingang-pille">{zaehler}</span>}
    </Link>
  );
}

// Feste Seitenleiste: oben die taeglichen Einstiege, darunter alle Bereiche (einklappbar,
// gemerkt pro Geraet). Der Bereich der aktuellen Seite ist immer offen.
export default function ModulNavigation({ zaehler = {}, onSuche }) {
  const { pathname } = useLocation();
  const [zu, setZu] = useState(zuLesen);
  const aktuell = bereichFuerPfad(pathname);

  function umschalten(id) {
    setZu((alt) => {
      const neu = new Set(alt);
      if (neu.has(id)) neu.delete(id); else neu.add(id);
      try { localStorage.setItem(ZU_SCHLUESSEL, JSON.stringify([...neu])); } catch { /* ohne Speicher weiter */ }
      return neu;
    });
  }

  function bereich(b) {
    const offen = !zu.has(b.id) || aktuell?.id === b.id;
    return (
      <div key={b.id} className={`nav-bereich ${b.unten ? 'nav-bereich-unten' : ''}`}>
        <button type="button" className="nav-bereich-kopf" onClick={() => umschalten(b.id)} aria-expanded={offen}>
          <span>{b.name}</span>
          <span className={`modul-chevron ${offen ? 'offen' : ''}`} aria-hidden="true">›</span>
        </button>
        {offen && b.eintraege.map((e) => <Eintrag key={e.pfad} e={e} aktiv={passt(pathname, e.pfad)} zaehler={zaehler[e.pfad]} />)}
      </div>
    );
  }

  return (
    <div className="modul-navigation">
      <Link to="/" className="app-name">Auftragsmanagement</Link>
      <button type="button" className="nav-suche" onClick={onSuche}>
        <span aria-hidden="true">⌕</span>
        <span className="nav-suche-text">Suchen …</span>
        <span className="nav-suche-taste">Strg K</span>
      </button>
      <nav className="nav-liste" aria-label="Hauptnavigation">
        <div className="nav-oben">
          {OBEN.map((e) => <Eintrag key={e.pfad} e={e} oben aktiv={passt(pathname, e.pfad)} zaehler={zaehler[e.pfad]} />)}
        </div>
        {BEREICHE.filter((b) => !b.unten).map(bereich)}
        {BEREICHE.filter((b) => b.unten).map(bereich)}
      </nav>
    </div>
  );
}
