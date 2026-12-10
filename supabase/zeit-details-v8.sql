-- Zeiteintraege: interne Details (nur fuer das Team) neben dem kurzen Text im Detailrapport.
-- «beschreibung» = Text im Rapport an den Kunden (kurz), «details» = ausfuehrliche interne Notiz
-- zur selben Arbeit. Faellt eine Rueckfrage vom Kunden an, findet man ueber den Rapporttext die Details.
alter table public.zeiteintraege add column if not exists details text;
