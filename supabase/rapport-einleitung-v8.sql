-- Einleitungstext des Detailrapports an die Extra-Arbeit anpassen (der Rapport zeigt nur noch
-- zusaetzliche Arbeiten). Ersetzt NUR den alten Standardtext; eigene Texte bleiben unberuehrt.
-- Mehrfach ausfuehrbar.
update public.buero_einstellungen
set wert = jsonb_set(wert, '{einleitung}', to_jsonb('Gerne stellen wir Ihnen die zusätzlichen Arbeiten ausserhalb der Pauschale im genannten Zeitraum zu.'::text))
where schluessel = 'rapport'
  and wert->>'einleitung' = 'Gerne stellen wir Ihnen die Übersicht über die ausgeführten Arbeiten im genannten Zeitraum zu.';
