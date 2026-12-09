-- Kunden-Nr. nachtragen: alle Mandanten OHNE Kunden-Nr. bekommen fortlaufend M-NNN, nach Name
-- alphabetisch (Gross-/Kleinschreibung egal). Die Zaehlung beginnt nach der hoechsten
-- vorhandenen M-NNN (bestehende Nummern bleiben unberuehrt). Potenzielle Mandanten
-- (Interessenten) werden uebersprungen -- sie bekommen die Nummer bei der Mandatseroeffnung.
-- Mehrfach ausfuehrbar: wer schon eine Nummer hat, wird nicht angefasst.
--
-- Vorgehen: zuerst nur den ersten Block (Vorschau) ausfuehren und kontrollieren, dann den zweiten.

-- 1) Vorschau (aendert nichts)
with start as (
  select coalesce(max((regexp_match(kunden_nr, '^M-(\d+)$'))[1]::int), 0) as hoechste
  from public.mandanten
), neu as (
  select m.id, m.name,
         'M-' || lpad((s.hoechste + row_number() over (order by lower(m.name), m.id))::text, 3, '0') as nr
  from public.mandanten m cross join start s
  where m.kunden_nr is null and not coalesce(m.potenziell, false)
)
select id, name, nr as neue_kunden_nr from neu order by nr;

-- 2) Ausfuehren
with start as (
  select coalesce(max((regexp_match(kunden_nr, '^M-(\d+)$'))[1]::int), 0) as hoechste
  from public.mandanten
), neu as (
  select m.id,
         'M-' || lpad((s.hoechste + row_number() over (order by lower(m.name), m.id))::text, 3, '0') as nr
  from public.mandanten m cross join start s
  where m.kunden_nr is null and not coalesce(m.potenziell, false)
)
update public.mandanten m set kunden_nr = neu.nr from neu where m.id = neu.id;
