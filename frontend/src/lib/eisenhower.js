// Eisenhower-Matrix fuer Pendenzen (reine Funktionen, ohne React/Datenbank):
//   dringend = Frist ueberfaellig oder in den naechsten 5 Arbeitstagen (oder harte Frist heute/ueberfaellig)
//   wichtig  = Prioritaet A oder B  (C = "dringend, wenig Wert" bzw. unwichtig)
// 1 Sofort erledigen  = dringend + wichtig
// 2 Einplanen         = wichtig, nicht dringend
// 3 Buendeln/delegieren = dringend, nicht wichtig
// 4 Spaeter/pruefen   = weder noch
import { plusArbeitstage } from './vorschlaege.js';

const DRINGEND_ARBEITSTAGE = 5;

const QUADRANTEN = [
  { nr: 1, kurz: 'Sofort', titel: 'Sofort erledigen', hinweis: 'wichtig und dringend' },
  { nr: 2, kurz: 'Einplanen', titel: 'Einplanen', hinweis: 'wichtig, noch nicht dringend' },
  { nr: 3, kurz: 'Bündeln', titel: 'Bündeln / delegieren', hinweis: 'dringend, aber wenig Wert' },
  { nr: 4, kurz: 'Später', titel: 'Später / prüfen', hinweis: 'weder wichtig noch dringend' },
];

function istDringend(p, heute) {
  return p.faelligkeit <= plusArbeitstage(heute, DRINGEND_ARBEITSTAGE);
}

function istWichtig(p) {
  return p.prioritaet === 'A' || p.prioritaet === 'B';
}

/** Quadrant 1-4 einer Pendenz. */
function quadrant(p, heute) {
  const d = istDringend(p, heute);
  const w = istWichtig(p);
  if (d && w) return 1;
  if (w) return 2;
  if (d) return 3;
  return 4;
}

const PRIO_RANG = { A: 0, B: 1, C: 2 };
const PASSIV = new Set(['Warten auf', 'Später']);

// Sortierschluessel: Quadrant, dann aktive vor wartenden/zurueckgestellten, dann Frist, dann Prioritaet.
function schluessel(p, heute) {
  return [quadrant(p, heute), PASSIV.has(p.status) ? 1 : 0, p.faelligkeit ?? '9999-12-31', PRIO_RANG[p.prioritaet] ?? 9];
}

function vergleicheSchluessel(a, b) {
  for (let i = 0; i < a.length; i += 1) {
    if (a[i] < b[i]) return -1;
    if (a[i] > b[i]) return 1;
  }
  return 0;
}

/** Vergleich zweier Pendenzen nach Wichtigkeit (wichtigste zuerst). */
function nachWichtigkeit(heute) {
  return (a, b) => vergleicheSchluessel(schluessel(a, heute), schluessel(b, heute));
}

/**
 * Pendenzen eines Mandanten in Eisenhower-Reihenfolge. Projekte bleiben als Block zusammen
 * (Kopf vor den Schritten, Schritte in ihrer Reihenfolge); der Block steht dort, wo sein
 * wichtigster Schritt steht.
 */
function ordneNachWichtigkeit(items, heute) {
  const bloecke = new Map();
  for (const p of items) {
    const id = p.uebergeordnete_pendenz_id ?? p.id;
    if (!bloecke.has(id)) bloecke.set(id, []);
    bloecke.get(id).push(p);
  }
  const vergleich = nachWichtigkeit(heute);
  const liste = [...bloecke.values()].map((mitglieder) => {
    const arbeit = mitglieder.filter((p) => !(p.teilaufgaben_gesamt > 0));
    const beste = [...(arbeit.length ? arbeit : mitglieder)].sort(vergleich)[0];
    const innen = [...mitglieder].sort((a, b) => (a.uebergeordnete_pendenz_id != null) - (b.uebergeordnete_pendenz_id != null)
      || (a.uebergeordnete_pendenz_id == null ? 0 : (a.reihenfolge ?? 0) - (b.reihenfolge ?? 0) || vergleich(a, b)));
    return { beste, innen };
  });
  liste.sort((a, b) => vergleich(a.beste, b.beste) || (a.beste.eltern_titel || a.beste.titel).localeCompare(b.beste.eltern_titel || b.beste.titel, 'de-CH'));
  return liste.flatMap((b) => b.innen);
}

export { QUADRANTEN, quadrant, nachWichtigkeit, ordneNachWichtigkeit, istDringend, istWichtig };
