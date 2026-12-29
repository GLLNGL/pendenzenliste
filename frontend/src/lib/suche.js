// Globale Suche (Strg+K): Seiten, Mandanten, offene Pendenzen und Offerten in einer Liste.
// Reine Logik -- die Daten liefert die Oberflaeche.

function normal(text) {
  return String(text ?? '')
    .toLowerCase()
    .normalize('NFD').replace(/[̀-ͯ]/g, '')
    .replace(/ß/g, 'ss');
}

// Punkte: Anfang des Namens > Wortanfang > irgendwo. Alle Suchwoerter muessen vorkommen.
function bewerten(name, zusatz, woerter) {
  const n = normal(name);
  const alles = `${n} ${normal(zusatz)}`;
  let punkte = 0;
  for (const w of woerter) {
    if (!alles.includes(w)) return 0;
    if (n.startsWith(w)) punkte += 30;
    else if (new RegExp(`(^|[\\s\\-/&(.])${w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}`).test(n)) punkte += 20;
    else if (n.includes(w)) punkte += 10;
    else punkte += 4;
  }
  return punkte;
}

const GEWICHT = { seite: 6, mandant: 5, pendenz: 2, offerte: 1, rapport: 1 };
const PRO_ART = { seite: 6, mandant: 8, pendenz: 8, offerte: 5, rapport: 5 };

/**
 * Treffer fuer den Suchtext. Ohne Text: die Seiten (als Schnellzugriff).
 * Jeder Treffer: { art, key, titel, zusatz, pfad }.
 */
function suchen(text, { seiten = [], mandanten = [], pendenzen = [], offerten = [], rapporte = [], zuletzt = [] } = {}) {
  const woerter = normal(text).split(/\s+/).filter(Boolean);
  if (!woerter.length) {
    const zuletztTreffer = zuletzt.map((z) => ({ ...z, key: `z${z.key}`, zuletzt: true }));
    return [...zuletztTreffer, ...seiten.slice(0, 12 - Math.min(zuletztTreffer.length, 6)).map((s) => ({ art: 'seite', key: `s${s.pfad}`, titel: s.label, zusatz: s.bereich ?? '', pfad: s.ziel ?? s.pfad }))];
  }
  const kandidaten = [
    ...seiten.map((s) => ({
      art: 'seite', key: `s${s.pfad}`, titel: s.label, zusatz: s.bereich ?? '', pfad: s.ziel ?? s.pfad,
      such: `${s.bereich ?? ''} ${s.nr ?? ''} ${s.stichworte ?? ''}`,
    })),
    ...mandanten.filter((m) => m.aktiv !== false || m.potenziell).map((m) => ({
      art: 'mandant', key: `m${m.id}`, titel: m.name, zusatz: [m.potenziell ? 'potenziell' : null, m.kuerzel].filter(Boolean).join(' · '),
      pfad: `/mandanten?mandant=${m.id}&reiter=uebersicht`, such: `${m.kuerzel ?? ''} ${m.abacus_nr ?? ''}`,
    })),
    ...pendenzen.map((p) => ({
      art: 'pendenz', key: `p${p.id}`, titel: p.titel, zusatz: p.mandant_name ?? '',
      pfad: `/pendenzen?pendenz=${p.id}`, such: p.mandant_name ?? '',
    })),
    ...offerten.map((o) => ({
      art: 'offerte', key: `o${o.id}`, titel: `Offerte ${o.nummer ?? ''}`.trim(), zusatz: [o.mandant_name, o.status].filter(Boolean).join(' · '),
      pfad: `/offerten/${o.id}`, such: `${o.mandant_name ?? ''} ${o.titel ?? ''}`,
    })),
    ...rapporte.map((r) => ({
      art: 'rapport', key: `r${r.id}`, titel: `Rapport ${r.nummer ?? ''}`.trim(),
      zusatz: [r.mandant_name, r.rechnung_nr ? `Rechnung ${r.rechnung_nr}` : null].filter(Boolean).join(' · '),
      pfad: `/rapporte/${r.id}`, such: `${r.mandant_name ?? ''} ${r.rechnung_nr ?? ''} rechnung`,
    })),
  ];
  const zaehler = {};
  return kandidaten
    .map((k) => ({ ...k, punkte: bewerten(k.titel, k.such, woerter) }))
    .filter((k) => k.punkte > 0)
    .sort((a, b) => (b.punkte * 10 + GEWICHT[b.art]) - (a.punkte * 10 + GEWICHT[a.art]) || a.titel.localeCompare(b.titel, 'de'))
    .filter((k) => { zaehler[k.art] = (zaehler[k.art] ?? 0) + 1; return zaehler[k.art] <= PRO_ART[k.art]; })
    .map(({ such, punkte, ...rest }) => rest);
}

export { suchen, normal };
