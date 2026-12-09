-- Detailrapport: Zeiteintraege von Hand unter einem Titel zusammenfassen (Position im Rapport).
-- Mehrfach ausfuehrbar.
alter table public.zeiteintraege add column if not exists rapport_gruppe text;
