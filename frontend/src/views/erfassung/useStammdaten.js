import { useCallback, useEffect, useMemo, useState } from 'react';
import api from '../../api.js';
import { aktivePauschalen } from '../../lib/preise.js';
import { zuordnen } from '../../lib/zuordnung.js';
import { heutigesDatumISO } from '../../format.js';

// Stammdaten der Zeiterfassung (Supabase): Mandanten, Taetigkeiten, Regeln, Pauschalen,
// Leistungen, Ansaetze -- plus eine fertige Zuordnungsfunktion fuer Aktivitaeten.
export default function useStammdaten(stichtag = heutigesDatumISO(), aktiv = true) {
  const [daten, setDaten] = useState(null);
  const [fehler, setFehler] = useState(null);

  const laden = useCallback(() => {
    Promise.all([
      api.mandanten.liste(),
      api.taetigkeiten.liste().catch(() => []),
      api.zuordnungsregeln.liste().catch(() => []),
      api.pauschalen.liste().catch(() => []),
      api.preise.leistungen.liste().catch(() => []),
      api.preise.ansaetze.liste().catch(() => []),
      api.mitarbeitende.liste().catch(() => []),
    ]).then(([mandanten, taetigkeiten, regeln, pauschalen, leistungen, ansaetze, mitarbeitende]) => {
      setDaten({ mandanten, taetigkeiten, regeln, pauschalen, leistungen, ansaetze, mitarbeitende });
      setFehler(null);
    }).catch((e) => setFehler(e.message));
  }, []);

  useEffect(() => { if (aktiv) laden(); }, [laden, aktiv]);

  const ctx = useMemo(() => {
    if (!daten) return null;
    const pauschalenFuer = (mandantId) => aktivePauschalen(daten.pauschalen.filter((p) => p.mandant_id === mandantId), stichtag);
    return {
      ...daten,
      pauschalenFuer,
      zuordnen: (a) => zuordnen(a, { regeln: daten.regeln, mandanten: daten.mandanten, taetigkeiten: daten.taetigkeiten, pauschalenFuer }),
      taetigkeitFuerCode: (code) => daten.taetigkeiten.find((t) => t.code === code) ?? null,
      mandantName: (id) => daten.mandanten.find((m) => m.id === id)?.name ?? null,
      taetigkeit: (id) => daten.taetigkeiten.find((t) => t.id === id) ?? null,
    };
  }, [daten, stichtag]);

  return { ctx, fehler, neuLaden: laden };
}

// Hinweis, wenn der lokale Dienst nicht laeuft.
export function dienstFehlerText(meldung) {
  if (meldung === 'DIENST_AUS') {
    const online = !['localhost', '127.0.0.1'].includes(window.location.hostname);
    return online
      ? 'Der Zeiterfassungs-Dienst auf diesem PC ist nicht erreichbar. Läuft er (Symbol in der Taskleiste)? Falls ja: Der Browser blockiert den Zugriff – im Schloss-Symbol links der Adresse «Lokales Netzwerk» bzw. «Geräte im lokalen Netzwerk» erlauben, oder die App lokal über «Pendenzenliste-starten» öffnen.'
      : 'Der Zeiterfassungs-Dienst auf diesem PC läuft nicht. Bitte «Pendenzenliste-starten» bzw. den Autostart ausführen.';
  }
  return meldung;
}
