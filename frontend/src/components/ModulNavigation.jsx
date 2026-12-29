import { useEffect, useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { BEREICHE, bereichFuerPfad, bereichZiel, eintragFuerPfad, passt } from '../lib/module.js';

const LETZTE_SCHLUESSEL = 'navigation-letzter-reiter-v2';
const OFFEN_SCHLUESSEL = 'navigation-offene-module-v1';

function offeneLesen() {
  try { return JSON.parse(localStorage.getItem(OFFEN_SCHLUESSEL) || '[]'); } catch { return []; }
}

function letzteLesen() {
  try { return JSON.parse(localStorage.getItem(LETZTE_SCHLUESSEL) || '{}'); } catch { return {}; }
}

// Merkt pro Bereich den zuletzt besuchten Reiter (nur Hauptseiten, keine Detailseiten).
function useLetzteReiter(pathname) {
  const [letzte, setLetzte] = useState(letzteLesen);
  useEffect(() => {
    const b = bereichFuerPfad(pathname);
    const e = eintragFuerPfad(pathname);
    if (!b || !e || b.eintraege.length < 2) return;
    setLetzte((alt) => {
      if (alt[b.id] === e.pfad) return alt;
      const neu = { ...alt, [b.id]: e.pfad };
      try { localStorage.setItem(LETZTE_SCHLUESSEL, JSON.stringify(neu)); } catch { /* ohne Speicher weiter */ }
      return neu;
    });
  }, [pathname]);
  return letzte;
}

// Feste Seitenleiste: ein Eintrag pro Bereich, ohne Gruppen. Die Seiten eines Bereichs
// sind als Reiter oben auf der Seite erreichbar (BereichReiter).
export default function ModulNavigation({ zaehler = {}, onSuche }) {
  const { pathname } = useLocation();
  const letzte = useLetzteReiter(pathname);
  const aktuell = bereichFuerPfad(pathname);
  // Aufgeklappte Module: nur was man selbst oeffnet; das Modul der aktuellen Seite klappt automatisch auf.
  const [offen, setOffen] = useState(() => {
    const alt = offeneLesen();
    const m = bereichFuerPfad(pathname)?.modul;
    return m && !alt.includes(m) ? [...alt, m] : alt;
  });
  const aktuellesModul = aktuell?.modul;
  useEffect(() => {
    if (!aktuellesModul) return;
    setOffen((alt) => {
      if (alt.includes(aktuellesModul)) return alt;
      const neu = [...alt, aktuellesModul];
      try { localStorage.setItem(OFFEN_SCHLUESSEL, JSON.stringify(neu)); } catch { /* ohne Speicher weiter */ }
      return neu;
    });
  }, [aktuellesModul]);
  function umschalten(name) {
    setOffen((alt) => {
      const neu = alt.includes(name) ? alt.filter((x) => x !== name) : [...alt, name];
      try { localStorage.setItem(OFFEN_SCHLUESSEL, JSON.stringify(neu)); } catch { /* ohne Speicher weiter */ }
      return neu;
    });
  }

  // Bereiche unter ihren Modul-Ueberschriften (Reihenfolge wie in BEREICHE); `unten` = unterer Block.
  const gruppieren = (liste) => {
    const gruppen = [];
    for (const b of liste) {
      let m = gruppen.find((x) => x.name === b.modul);
      if (!m) { m = { name: b.modul, bereiche: [] }; gruppen.push(m); }
      m.bereiche.push(b);
    }
    return gruppen;
  };
  const module = gruppieren(BEREICHE.filter((x) => !x.unten));
  const moduleUnten = gruppieren(BEREICHE.filter((x) => x.unten));

  function eintrag(b) {
    const aktiv = aktuell?.id === b.id;
    const anzahl = b.eintraege.reduce((s, e) => s + (zaehler[e.pfad] ?? 0), 0);
    return (
      <Link key={b.id} to={bereichZiel(b, letzte)} className={`nav-eintrag nav-eintrag-oben ${aktiv ? 'aktiv' : ''}`} aria-current={aktiv ? 'page' : undefined}>
        <span className="nav-symbol" aria-hidden="true">{b.symbol}</span>
        <span className="nav-text">{b.name}</span>
        {anzahl > 0 && <span className="zaehler-pille nav-eingang-pille">{anzahl}</span>}
      </Link>
    );
  }

  const modulBlock = (m) => {
    const aufgeklappt = offen.includes(m.name);
    const hier = aktuell?.modul === m.name;
    const anzahl = m.bereiche.reduce((sum, b) => sum + b.eintraege.reduce((t, e) => t + (zaehler[e.pfad] ?? 0), 0), 0);
    return (
      <div className={`nav-haupt nav-modul ${aufgeklappt ? 'offen' : 'zu'} ${hier ? 'hier' : ''}`} key={m.name} role="group" aria-label={m.name}>
        <button type="button" className="nav-modul-titel" aria-expanded={aufgeklappt} onClick={() => umschalten(m.name)}>
          <span className="nav-modul-pfeil" aria-hidden="true">{aufgeklappt ? '▾' : '▸'}</span>
          <span className="nav-modul-name">{m.name}</span>
          {!aufgeklappt && anzahl > 0 && <span className="zaehler-pille">{anzahl}</span>}
        </button>
        <div className="nav-modul-inhalt">{m.bereiche.map(eintrag)}</div>
      </div>
    );
  };

  return (
    <div className="modul-navigation">
      <Link to="/" className="app-name">Auftragsmanagement</Link>
      <button type="button" className="nav-suche" onClick={onSuche}>
        <span aria-hidden="true">⌕</span>
        <span className="nav-suche-text">Suchen …</span>
        <span className="nav-suche-taste">Strg K</span>
      </button>
      <nav className="nav-liste" aria-label="Hauptnavigation">
        {module.map(modulBlock)}
        <div className="nav-haupt-unten">{moduleUnten.map(modulBlock)}</div>
      </nav>
    </div>
  );
}

// Reiter des aktuellen Bereichs oben auf der Seite (nur wenn der Bereich mehrere Seiten hat).
// Haben die Eintraege eine `gruppe`, erscheinen Hauptreiter (je Gruppe) und darunter die
// Unterreiter der aktiven Gruppe -- so bleibt die Leiste auch bei vielen Seiten uebersichtlich.
export function BereichReiter() {
  const { pathname } = useLocation();
  const b = bereichFuerPfad(pathname);
  if (!b || b.eintraege.length < 2) return null;
  const knopf = (e, klasse = '') => {
    const aktiv = passt(pathname, e.pfad);
    return (
      <Link key={e.pfad} to={e.ziel ?? e.pfad} role="tab" aria-selected={aktiv}
        className={`seiten-reiter-knopf ${klasse} ${aktiv ? 'aktiv' : ''}`}>{e.reiter ?? e.label}</Link>
    );
  };
  if (!b.eintraege.some((e) => e.gruppe)) {
    return <div className="seiten-reiter bereich-reiter" role="tablist" aria-label={b.name}>{b.eintraege.map((e) => knopf(e))}</div>;
  }
  const gruppen = [];
  for (const e of b.eintraege) {
    const name = e.gruppe ?? e.reiter ?? e.label;
    let g = gruppen.find((x) => x.name === name);
    if (!g) { g = { name, eintraege: [] }; gruppen.push(g); }
    g.eintraege.push(e);
  }
  const aktive = gruppen.find((g) => g.eintraege.some((e) => passt(pathname, e.pfad)));
  return (
    <div className="bereich-reiter-gruppiert">
      <div className="seiten-reiter bereich-reiter bereich-hauptreiter" role="tablist" aria-label={b.name}>
        {gruppen.map((g) => (
          <Link key={g.name} to={g.eintraege[0].ziel ?? g.eintraege[0].pfad} role="tab" aria-selected={g === aktive}
            className={`seiten-reiter-knopf ${g === aktive ? 'aktiv' : ''}`}>{g.name}</Link>
        ))}
      </div>
      {aktive && aktive.eintraege.length > 1 && (
        <div className="bereich-unterreiter" role="tablist" aria-label={aktive.name}>
          {aktive.eintraege.map((e) => knopf(e, 'unter'))}
        </div>
      )}
    </div>
  );
}
