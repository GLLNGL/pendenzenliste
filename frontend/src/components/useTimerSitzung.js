import { useEffect, useMemo, useState } from 'react';
import api from '../api.js';
import useStammdaten from '../views/erfassung/useStammdaten.js';
import { sitzungAuswerten, STANDARD_TELEFON_MUSTER } from '../lib/timerSitzung.js';

const MAX_WARTEN_MS = 6000;

// Beim Stoppen eines Timers: was hat der lokale Erfassungsdienst waehrenddessen gesehen?
// Liefert { bereit, sitzung } -- sitzung = null, wenn der Dienst nicht erreichbar ist (dann
// verhaelt sich das Stoppen wie bisher). `bereit` ist false, solange noch geladen wird.
export default function useTimerSitzung(timer) {
  const aktiv = !!timer && timer.minuten == null && !!timer.timer_start && !timer.rapport_id;
  const datum = timer?.datum;
  const { ctx, fehler } = useStammdaten(datum, aktiv);
  const [roh, setRoh] = useState(undefined); // undefined = laedt, null = nicht verfuegbar
  const [aufgegeben, setAufgegeben] = useState(false);
  const [jetzt] = useState(() => Date.now());

  useEffect(() => {
    if (!aktiv) return undefined;
    let aktuell = true;
    api.erfassung.tag(datum)
      .then(async (tag) => {
        const einstellungen = await api.erfassung.einstellungen().catch(() => ({}));
        if (aktuell) setRoh({ aktivitaeten: tag.aktivitaeten ?? [], telefonMuster: einstellungen.telefonMuster ?? STANDARD_TELEFON_MUSTER });
      })
      .catch(() => { if (aktuell) setRoh(null); });
    const id = setTimeout(() => { if (aktuell) setAufgegeben(true); }, MAX_WARTEN_MS);
    return () => { aktuell = false; clearTimeout(id); };
  }, [aktiv, datum]);

  const sitzung = useMemo(() => {
    if (!aktiv || !ctx || !roh) return null;
    const start = new Date(timer.timer_start).getTime();
    const r = sitzungAuswerten({
      start, ende: jetzt, mandantId: timer.mandant_id ?? null, aktivitaeten: roh.aktivitaeten,
      zuordnen: ctx.zuordnen, telefonMuster: roh.telefonMuster,
    });
    return {
      ...r,
      start,
      ende: jetzt,
      teile: r.teile.map((t) => ({ ...t, mandantName: ctx.mandantName(t.mandantId) ?? `Mandant ${t.mandantId}`, taetigkeitName: ctx.taetigkeit(t.taetigkeitId)?.name ?? null })),
    };
  }, [aktiv, ctx, roh, timer, jetzt]);

  if (!aktiv) return { bereit: true, sitzung: null };
  if (aufgegeben || fehler || roh === null) return { bereit: true, sitzung: null };
  if (!ctx || roh === undefined) return { bereit: false, sitzung: null };
  return { bereit: true, sitzung };
}
