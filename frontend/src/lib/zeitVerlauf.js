// Verlauf einer Pendenz: erfasste Zeit (von-bis) zusammen mit den Fortschritts-Notizen, damit
// man sieht, was wann gemacht wurde und wie der Stand ist. Reine Funktionen (Tests: tests/zeitVerlauf.test.js).

const MIN = 60000;
const NACHLAUF_MIN = 5; // Notiz kurz nach dem Stopp gehoert noch zu diesem Zeiteintrag

const lokalerTag = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

// Zeitfenster eines Eintrags: aus Beginn + Dauer; ohne Beginn (von Hand erfasst) rueckwaerts ab Erfassung.
function fenster(e) {
  if (e.minuten == null) return null;
  const beginn = e.timer_start ?? e.start_zeit ?? null;
  if (beginn) {
    const von = new Date(beginn);
    return { von, bis: new Date(von.getTime() + e.minuten * MIN), echt: true };
  }
  const bis = new Date(e.erstellt_am ?? `${e.datum}T12:00:00`);
  return { von: new Date(bis.getTime() - e.minuten * MIN), bis, echt: false };
}

/**
 * Fuehrt Zeiteintraege und Notizen zu einer chronologischen Liste zusammen (aelteste zuerst, der
 * aktuelle Stand steht unten). Jede Notiz wird dem Zeiteintrag zugeordnet, in dessen Fenster sie
 * entstand (bzw. kurz danach); sonst dem letzten Eintrag davor am selben Tag, sonst dem naechsten
 * am selben Tag. Ohne Zuordnung steht sie als eigene Zeile.
 * Zeile: { art: 'zeit' | 'notiz', zeit: Date, eintrag?, von?, bis?, echt?, texte: string[] }
 */
function verlaufZeilen(eintraege, notizen) {
  const zeilen = eintraege
    .map((e) => ({ e, f: fenster(e) }))
    .filter((x) => x.f)
    .map(({ e, f }) => ({ art: 'zeit', zeit: f.von, eintrag: e, von: f.von, bis: f.bis, echt: f.echt, texte: [] }))
    .sort((a, b) => a.von - b.von);
  const lose = [];
  const aeltesteZuerst = [...notizen].sort((a, b) => new Date(a.erstellt_am) - new Date(b.erstellt_am));
  for (const n of aeltesteZuerst) {
    const t = new Date(n.erstellt_am);
    const text = (n.text ?? '').trim();
    if (!text) continue;
    const tag = lokalerTag(t);
    const innen = zeilen.filter((z) => z.von <= t && t <= new Date(z.bis.getTime() + NACHLAUF_MIN * MIN));
    const davor = zeilen.filter((z) => z.bis < t && lokalerTag(z.bis) === tag);
    const danach = zeilen.filter((z) => z.von > t && lokalerTag(z.von) === tag);
    const ziel = innen.at(-1) ?? davor.at(-1) ?? danach[0] ?? null;
    if (ziel) ziel.texte.push(text); else lose.push({ art: 'notiz', zeit: t, texte: [text], notiz: n });
  }
  return [...zeilen, ...lose].sort((a, b) => a.zeit - b.zeit);
}

export { verlaufZeilen, fenster };
