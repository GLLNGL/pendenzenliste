// "Zuletzt geoeffnet": die letzten Offerten, Rapporte, Mandanten und Pendenzen, damit man sie in
// der Suche (Strg+K) ohne Tippen wiederfindet. Gemerkt pro Geraet im Browser.
const SCHLUESSEL = 'zuletzt-geoeffnet-v1';
const MAX = 8;

function zuletztLesen() {
  try {
    const liste = JSON.parse(localStorage.getItem(SCHLUESSEL) || '[]');
    return Array.isArray(liste) ? liste : [];
  } catch { return []; }
}

// eintrag: { art, key, titel, zusatz, pfad } -- derselbe Schluessel ersetzt den alten Eintrag.
function zuletztMerken(eintrag) {
  if (!eintrag?.key || !eintrag.titel) return;
  const neu = [{ art: eintrag.art, key: eintrag.key, titel: eintrag.titel, zusatz: eintrag.zusatz ?? '', pfad: eintrag.pfad },
    ...zuletztLesen().filter((e) => e.key !== eintrag.key)].slice(0, MAX);
  try { localStorage.setItem(SCHLUESSEL, JSON.stringify(neu)); } catch { /* ohne Speicher weiter */ }
}

export { zuletztLesen, zuletztMerken };
