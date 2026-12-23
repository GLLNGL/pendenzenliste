-- ==========================================================================
-- Leistungskatalog: Bereich "Persönliche Begleitung" (v8). Mehrfach ausfuehrbar.
-- Laufende Betreuung: 1 Std. pro Monat zum Standardansatz; Quartalsgespraech: 8 Std. pro
-- Jahr zum Ansatz "Beratung/Begleitung" (CHF 220/Std., wird angelegt, falls es fehlt).
-- ==========================================================================
alter table public.leistungen add column if not exists standard_menge numeric(10,2) check (standard_menge is null or standard_menge >= 0);

insert into public.stundenansaetze (name, chf_pro_stunde, ist_standard)
select 'Beratung/Begleitung', 220, false
where not exists (select 1 from public.stundenansaetze where name = 'Beratung/Begleitung');

do $$
declare
  standard_id bigint := (select id from public.stundenansaetze where ist_standard limit 1);
  beratung_id bigint := (select id from public.stundenansaetze where name = 'Beratung/Begleitung' limit 1);
begin
  insert into public.leistungen (reihenfolge, name, einheit, turnus, preis_art, minuten_pro_einheit, stundenansatz_id, angebot_gruppe, standard_menge, hinweis)
  select v.reihenfolge, v.name, 'Std.', v.turnus, 'zeit', 60, v.ansatz, 'Persönliche Begleitung', v.menge, v.hinweis
  from (values
    (30, 'Laufende Betreuung und Rückfragen', 'monatlich', standard_id, 1::numeric, 'Menge = Stunden pro Monat.'),
    (31, 'Quartalsgespräch: Zahlen, Liquidität, Ausblick', 'jaehrlich', beratung_id, 8::numeric, 'Menge = Stunden pro Jahr (z.B. 4 Gespräche à 2 Std.).')
  ) as v(reihenfolge, name, turnus, ansatz, menge, hinweis)
  where not exists (select 1 from public.leistungen l where l.name = v.name);
end $$;
