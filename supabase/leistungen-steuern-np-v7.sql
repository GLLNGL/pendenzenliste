-- ==========================================================================
-- Steuererklaerungen natuerliche Personen (v7) und Offerten pro Jahr. Mehrfach ausfuehrbar.
-- Quelle: EST_Preisliste_Steuererklaerung_NP.pdf (Stand Maerz 2026, Preise exkl. MWST).
-- Festpreise pro Jahr; "nach Aufwand" = CHF 180 pro Stunde. Zielansatz Buchhaltung (nur fuer
-- die Kalkulation der maximalen Stunden).
-- offerten.periode: 'jahr' zeigt Positionen und Totale pro Jahr statt pro Monat (z.B. fuer
-- Privatpersonen); Pauschalen bei Annahme bleiben Monatsbetraege.
-- ==========================================================================
alter table public.offerten add column if not exists periode text not null default 'monat';
alter table public.offerten drop constraint if exists offerten_periode_check;
alter table public.offerten add constraint offerten_periode_check check (periode in ('monat', 'jahr'));

do $$
declare
  ansatz_id bigint := coalesce(
    (select id from public.stundenansaetze where name ilike 'Buchhaltung%' order by id limit 1),
    (select id from public.stundenansaetze where ist_standard limit 1));
begin
  insert into public.leistungen (reihenfolge, name, einheit, turnus, preis_art, festpreis_pro_einheit, stundenansatz_id, angebot_gruppe, standard_menge, hinweis)
  select v.reihenfolge, v.name, v.einheit, 'jaehrlich', 'fix', v.preis, ansatz_id, null, v.menge, v.hinweis
  from (values
    (30, 'Steuererklärung Einzelperson', 'Pauschale', 250, 1::numeric,
      'Grundpreis für einfache Steuerverhältnisse mit üblichen Abzügen. Bearbeitungszeit standardmässig 6 Wochen.'),
    (31, 'Steuererklärung Ehepaar / Partnerschaft', 'Pauschale', 350, 1::numeric,
      'Grundpreis für einfache Steuerverhältnisse mit üblichen Abzügen. Bearbeitungszeit standardmässig 6 Wochen.'),
    (32, 'Liegenschaft mit Pauschalabzug', 'Zuschlag', 80, 1::numeric, 'Nutzung Eigenmietwert.'),
    (33, 'Liegenschaft mit effektiven Unterhaltskosten', 'Zuschlag', 150, 1::numeric, 'Abrechnung nach effektiven Kosten.'),
    (34, 'Weitere Liegenschaft', 'Liegenschaft', 80, 1::numeric, 'Pro zusätzliche Liegenschaft.'),
    (35, 'Wertschriften / Depot mit Steuerverzeichnis', 'Zuschlag', 50, 1::numeric, 'Standarddepots, CH-Banken.'),
    (36, 'Umfangreiche Wertschriften / mehrere Depots', 'Std.', 180, null,
      'Nach Aufwand: ausländische Depots, Kryptowährungen, komplexe Sachverhalte.'),
    (37, 'Selbständige Erwerbstätigkeit / Hilfsblatt A', 'Zuschlag', 150, 1::numeric, 'Inkl. Buchhaltungsauszug.'),
    (38, 'Interkantonale Steuerausscheidung', 'Zuschlag', 180, 1::numeric, 'Wohnsitz und/oder Arbeit in mehreren Kantonen.'),
    (39, 'Expressbearbeitung', 'Zuschlag', 200, 1::numeric, 'Fertigstellung innert 10 Tagen nach Eingang kompletter Unterlagen.'),
    (40, 'Besonderer Zusatzaufwand', 'Std.', 180, null, 'Nicht vorhersehbare, zeitintensive Abklärungen.')
  ) as v(reihenfolge, name, einheit, preis, menge, hinweis)
  where not exists (select 1 from public.leistungen l where l.name = v.name);
end $$;
