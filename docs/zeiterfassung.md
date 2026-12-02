# Automatische Zeiterfassung (Modul 50) – Phase 1

Erweiterung der App «Auftragsmanagement». Die Arbeitszeit wird im Hintergrund erfasst, per Regeln
Mandant und Tätigkeit zugeordnet, täglich in der **Tagesübersicht** bestätigt und als normale
Zeiteinträge (`zeiteintraege`) gespeichert. Zeitjournal, Detailrapporte und Rentabilität arbeiten
unverändert mit diesen Einträgen weiter.

## 1. Architektur

```
Windows-Agent (PowerShell, unsichtbar)        backend/agent/erfassung-agent.ps1
  - Vordergrundfenster + Leerlaufzeit alle 2 s (user32: GetForegroundWindow, GetLastInputInfo)
  - Taskleistensymbol (Menü), Tastenkürzel (RegisterHotKey), Hinweis-Ballone
        │ JSON-Zeilen stdout  ▲ Befehle stdin
        ▼                     │
Lokaler Node-Dienst localhost:3001            backend/src/erfassung/*
  - Segmentierer: Abfragen → Aktivitätsabschnitte, Inaktivitäten     segmente.js
  - Merkmale aus Fenstertiteln (Datei, Betreff, Abacus-Nr./Modul)    merkmale.js
  - Speicher: SQLite, Textfelder AES-256-GCM verschlüsselt          speicher.js, krypto.js
  - API /api/erfassung/* (nur vom eigenen PC)                         routen.js
  - Rückkehr-Dialog, Schnellerfassung, Mandant setzen → kleines Edge-Fenster
        │
Frontend (React; lokal oder installierte PWA)                         frontend/src/views/erfassung/*
  - Regeln anwenden (lib/zuordnung.js), Blöcke bilden (lib/tagesuebersicht.js)
  - Bestätigen → Supabase zeiteintraege (für alle PCs/Personen sichtbar)
  - Export Excel/CSV (lib/zeitexport.js)
```

**Was wo liegt**

| Daten | Ort | Synchronisiert |
|---|---|---|
| Rohaktivitäten (Fenstertitel, Dateinamen, Betreffe), Inaktivitäten | `%LOCALAPPDATA%\Auftragsmanagement\erfassung.sqlite` (verschlüsselt) | nein, bleibt auf dem PC |
| Schlüssel der Verschlüsselung | `%LOCALAPPDATA%\Auftragsmanagement\erfassung.key` (Windows-DPAPI, nur für deinen Windows-Benutzer lesbar) | nein |
| Tägliche Sicherung der Rohdaten (7 Tage) | `%LOCALAPPDATA%\Auftragsmanagement\sicherungen\` | nein |
| Einstellungen der Erfassung (Grenze, Ausschlüsse, Tastenkürzel) | lokale SQLite | nein (pro PC) |
| Tätigkeitscodes, Zuordnungsregeln, Erkennungsmerkmale der Mandanten | Supabase | ja |
| Bestätigte Zeiteinträge, Änderungsprotokoll | Supabase | ja |

Der Rohdatenordner liegt bewusst **nicht** im OneDrive-Projektordner.

## 2. Machbarkeit (geprüft am 02.12.2026 auf dem Büro-PC)

| Thema | Ergebnis |
|---|---|
| Aktives Fenster, Programm, Titel | funktioniert, Abfrage < 1 ms |
| Inaktivität | `GetLastInputInfo` funktioniert; Sperrbildschirm (LockApp) gilt sofort als inaktiv |
| Mehrere Bildschirme | es gibt nur ein Vordergrundfenster → keine Doppelerfassung |
| Abacus | AbaClient ist installiert. Erkennung über Programmname und Fenstertitel (Mandantennummer, Modul). Das genaue Titelformat bitte einmal in **Einstellungen & Diagnose** kontrollieren, während Abacus offen ist; passt die Erkennung der Nummer nicht, eine Regel «Fenstertitel enthält …» anlegen oder per **Strg+Alt+M** den Mandanten setzen. Keine Abacus-Schnittstelle vorausgesetzt. |
| Remote Desktop | RemoteApp-Fenster (msrdc) zeigen den Titel des entfernten Programms → Regeln greifen. Vollbild-Remotedesktop zeigt nur «Remotedesktopverbindung» → Mandant per Strg+Alt+M setzen (gilt bis zum Aufheben). |
| Outlook | Betreff aus dem Titel geöffneter Mails. Absender-Domain erst Phase 3 (das neue Outlook hat kein COM). |
| Browser | Seitentitel ja, Domain/URL erst Phase 3 (UI Automation). |
| Excel/Word | Dateiname aus dem Titel; vollständiger Pfad erst Phase 3 (COM). Explorer: Ordnerpfad. |

Es werden **keine** Bildschirminhalte, Tastatureingaben, Dokument- oder Mailinhalte gelesen.

## 3. Installation

1. **Supabase**: `supabase/zeiterfassung-auto-v7.sql` im Supabase SQL Editor ausführen (ist auch am
   Ende von `supabase/schema.sql` enthalten, mehrfach ausführbar). Legt Tätigkeitscodes 100–920 und
   I10–I90 an, Tabelle `zuordnungsregeln`, Erkennungsfelder bei `mandanten`, neue Spalten bei
   `zeiteintraege` und das Änderungsprotokoll.
2. **Frontend bauen**: `cd frontend` → `npm run build` (der lokale Dienst liefert `frontend/dist` aus).
3. **Autostart einrichten** (einmal, ohne Adminrechte):
   ```powershell
   powershell -ExecutionPolicy Bypass -File .\Zeiterfassung-Autostart-einrichten.ps1
   ```
   Legt im Autostart-Ordner eine Verknüpfung auf `Pendenzenliste-Hintergrund.vbs` an. Dieses Skript
   startet den Dienst unsichtbar und startet ihn nach einem Absturz neu. Entfernen mit `-Entfernen`.
4. Sofort starten: Doppelklick auf `Pendenzenliste-Hintergrund.vbs` (oder wie bisher
   `Pendenzenliste-starten` – das erkennt einen laufenden Dienst und öffnet nur das Fenster).
5. In der App unter **50 Zeiterfassung → Einstellungen & Diagnose** prüfen: Status «läuft», die
   zuletzt erkannten Fenster erscheinen.

Die Dialoge (Rückkehr, Schnellerfassung, Mandant setzen) öffnen sich als kleines Edge-Fenster auf
`localhost:3001`. Dort muss man einmal angemeldet sein (gleiche Anmeldung wie `Pendenzenliste-starten`).

Abschalten der Erfassung ohne Deinstallation: Umgebungsvariable `ERFASSUNG_AUS=1`, oder im
Taskleistenmenü «Erfassung beenden» (bis zum nächsten Start) bzw. «pausieren».

## 4. Bedienung

| Was | Wie |
|---|---|
| Schnellerfassung (Telefonat, Besprechung, Arbeit ausserhalb des PCs) | **Strg+Alt+Z** oder Taskleistensymbol → Schnellerfassung. «Ab jetzt laufen lassen» oder «Nachtragen» (von–bis). Läuft als Timer; die automatische Erfassung zieht diese Zeit ab. |
| Mandant für die nächste Zeit festlegen (Remote Desktop, Abacus ohne Titel) | **Strg+Alt+M** oder Taskleiste → Mandant setzen. Gilt bis «aufheben». |
| Pause | Taskleiste → Erfassung pausieren (oder in der Tagesübersicht). |
| Rückkehr nach Inaktivität | Dialog fragt: Pause, Telefonat mit Mandant, Kundenbesprechung, interne Besprechung, administrative Tätigkeit, sonstige Arbeitszeit, Zeit nicht berücksichtigen. Arbeit erscheint als Vorschlag in der Tagesübersicht; Pause/ignorieren nie. |
| Tageskontrolle | **Tagesübersicht**: Vorschläge prüfen, Mandant/Tätigkeit/Verrechnung korrigieren, ✂ teilen, ⤓ mit nächstem zusammenführen, ✕ verwerfen, ✓ bestätigen oder «Alle zugeordneten bestätigen». «Regel merken» legt aus einer Korrektur eine Regel an. Tab «Nicht zugeordnet» zeigt nur, was noch fehlt. |
| Erinnerung | Hinweis am Tagesende (Standard 17:30), wenn noch ≥ 5 Min. unbestätigt sind. |

## 5. Konfiguration (Einstellungen & Diagnose, pro PC)

| Einstellung | Standard | Bereich |
|---|---|---|
| Inaktivität ab | 5 Min. | 1–120 |
| Abfrage alle | 2 s | 1–30 |
| Tastenkürzel | Ctrl+Alt+Z / Ctrl+Alt+M | Ctrl, Alt, Shift, Win + Taste |
| Erinnerung Tagesende | 17:30 | leer = aus |
| Aufbewahrung Rohdaten | 90 Tage | 7–3650 |
| Ausgeschlossene Programme/Fenster | – | Text oder /Regex/; werden ohne Titel als «Ausgeschlossen» erfasst |

## 6. Datenbankstruktur

### Supabase (neu/erweitert)

- `taetigkeiten`: `code` (100–920, I10–I90), `name`, `gruppe`, `intern`, `standard_art`, `leistung_id` (→ Preiskatalog `leistungen`), `stichworte`, `reihenfolge`, `aktiv`.
- `zuordnungsregeln`: `prioritaet`, `feld` (programm, titel, datei, pfad, mail_betreff, seite, abacus_nr, stichwort), `muster`, `mandant_id`, `taetigkeit_id`, `art`, `ignorieren`, `aktiv`, `gelernt`, `notiz`.
- `mandanten` + `abacus_nr`, `rechtsform`, `branche`, `mandatsbeginn`, `verantwortlich_id`, `erkennung_stichworte`, `email_domains`, `komplexitaet`, `belege_vereinbart`, `ma_vereinbart`, `zielmarge` (25), `soll_stunden_monat`, `leistungsumfang`.
- `zeiteintraege` + `start_zeit`, `ende_zeit`, `taetigkeit_id`, `quelle` (manuell, timer, auto, schnell, inaktiv), `geraet`; `art` neu auch `kulanz` und `nicht_verrechenbar`.
- `zeiteintraege_protokoll`: jede nachträgliche Änderung/Löschung eines abgeschlossenen Eintrags (vorher/nachher als JSON, wer, wann) – per Trigger, nur lesbar.

### Lokal (`erfassung.sqlite`)

- `aktivitaeten`: `start`, `ende` (ms), `programm`, `titel`*, `pfad`*, `datei`*, `mail_betreff`*, `seite`*, `abacus_nr`, `abacus_modul`, `remote`, `ausgeschlossen`, `kontext_mandant_id`, `kontext_taetigkeit_id`, `offen`, `status` (offen, uebernommen, verworfen), `zeiteintrag_id`. (* verschlüsselt)
- `inaktivitaeten`: `start`, `ende`, `grund` (leerlauf, gesperrt, luecke, neustart), `entscheid`, `mandant_id`, `taetigkeit_id`, `notiz`, `status`, `zeiteintrag_id`.
- `werte`: Einstellungen, Pause, Kontext-Mandant, letztes Lebenszeichen.

## 7. Berechnungen und Regeln

**Abschnitte und Inaktivität** (`segmente.js`)
- Neuer Abschnitt bei jedem Wechsel von Programm oder Fenstertitel; sonst wird das Ende fortgeschrieben.
- Leerlauf ≥ Grenze: der Abschnitt endet bei der **letzten Eingabe** (Abfragezeit − Leerlauf), nicht bei Erreichen der Grenze. Die Inaktivität beginnt dort und endet mit der ersten neuen Eingabe.
- Lücke zwischen zwei Abfragen > max(60 s, 15 × Abfrageintervall) (Ruhezustand, Absturz): bis zur letzten Abfrage war Arbeit, danach Inaktivität.
- Nach Neustart/Absturz: offene Abschnitte enden am letzten Lebenszeichen (alle 30 s gespeichert); die Zeit bis zum Neustart wird Inaktivität «neustart» – nie Arbeitszeit.

**Zuordnung** (`lib/zuordnung.js`), erste Quelle, die passt:
1. Regeln nach Priorität (kleinste zuerst). Muster: Text = «enthält», Gross-/Kleinschreibung und ä/ae egal; `/…/` = regulärer Ausdruck.
2. Kontext-Mandant (Strg+Alt+M).
3. Abacus-Mandantennummer = `mandanten.abacus_nr` (führende Nullen egal).
4. Mandantenname (mit und ohne Rechtsform), Kunden-Nr., Erkennungs-Stichworte, E-Mail-Domain im Titel/Dateinamen/Betreff/Pfad – längster Treffer gewinnt.
- Tätigkeit: Regel → Kontext → Abacus-Modul (FIBU→200, Debitoren→240, Kreditoren→220, Lohn→300, E-Banking→230, MWST→400, Abschluss→500, Reporting→700) → Stichworte der Tätigkeit (längstes Stichwort; der erkannte Mandantenname wird vorher aus dem Text entfernt).
- Verrechnung: Regel → interne Tätigkeit = intern → `standard_art` der Tätigkeit (z.B. 910 extra, 920 Kulanz) → Leistung der Tätigkeit in einer gültigen Pauschale des Mandanten = Pauschale, sonst Extra → ohne Leistung: Pauschale, wenn der Mandant Pauschalen hat, sonst Extra.
- Lernen: «Regel merken» erzeugt eine Regel (Priorität 50) aus dem aussagekräftigsten Merkmal der längsten Aktivität: Abacus-Nr. → Dateiname ohne Endung → Mail-Betreff → Ordnerpfad → Seitentitel → Fenstertitel.

**Tagesübersicht** (`lib/tagesuebersicht.js`)
- Aktivitäten < 60 s, die direkt anschliessen, werden dem vorherigen Block zugeschlagen (Wechsel-Rauschen).
- Aufeinanderfolgende Blöcke mit gleicher Zuordnung und Lücke ≤ 3 Min. werden zusammengefasst.
- Dauer eines Blocks = Summe seiner Zeitintervalle, auf ganze Minuten gerundet.
- **Keine Doppelerfassung**: bereits gespeicherte Einträge derselben Person (Timer, Schnellerfassung, anderer PC) belegen das Intervall [Beginn, Ende] (ohne Ende: Beginn + Minuten; laufend: bis jetzt). Diese Zeit wird von den Vorschlägen abgezogen; vollständig belegte Blöcke verschwinden.
- Bestätigen speichert Beginn, Ende, Minuten, Tätigkeit, Verrechnung, Herkunft und Gerät. Als Beschreibung wird nur die Tätigkeit übernommen – **nie der Fenstertitel** (die Beschreibung kann im Detailrapport beim Kunden erscheinen).

**Kulanz und nicht verrechenbarer Aufwand**
- Kalkulatorischer Wert Kulanz = Minuten ÷ 60 × festgehaltener Ansatz (Ansatz der Leistung bzw. Standardansatz beim Erfassen).
- In der Rentabilität zählen beide wie Pauschal-Arbeit zu den Ist-Stunden des Mandats (sie belasten die Pauschale); im Detailrapport erscheinen sie nicht.

**Export** (`lib/zeitexport.js`) – feste Spalten in dieser Reihenfolge:
Datum, Benutzer, Mandantennummer, Mandant, Leistungscode, Dienstleistung, Startzeit, Endzeit,
Dauer in Minuten, Dauer in Dezimalstunden (= Minuten ÷ 60, 2 Stellen), Verrechnungskategorie,
Interner Kostensatz, Kalkulatorische Kosten (= Stunden × Kostensatz), Verrechnungsansatz
(festgehaltener Ansatz, sonst Zielansatz der Leistung bzw. Standardansatz; intern leer),
Kalkulatorischer Leistungswert (= Stunden × Verrechnungsansatz), Bemerkungen, Status
(bestätigt/verrechnet), Zeiteintrags-ID.
CSV: UTF-8 mit BOM, Semikolon, Datum TT.MM.JJJJ, Dezimalpunkt. Excel: echtes Datum, Kopfzeile
fixiert, Autofilter. Interne Kostensätze kommen mit Phase 2 (bis dahin leer).

## 8. Datenschutz (DSG)

- Rohdaten nur lokal, verschlüsselt (AES-256-GCM, Schlüssel per DPAPI), Aufbewahrung einstellbar (Standard 90 Tage), Löschen pro Tag in den Einstellungen.
- Keine Screenshots, kein Keylogging, keine Inhalte; ausgeschlossene Programme ohne Titel.
- Keine Übermittlung an externe Dienste oder KI. Die lokale API antwortet nur Anfragen vom eigenen PC (Loopback + Host-Prüfung); Browser dürfen nur von `localhost` und der eigenen App (gllngl.github.io) zugreifen.
- Synchronisiert werden nur bestätigte Zeiteinträge und Stammdaten. Änderungen und Löschungen bestätigter Einträge werden protokolliert.

## 9. Tests

```powershell
cd backend; npm test     # Segmentierung, Inaktivität, Lücken, Sperre, Merkmale/Abacus, Verschlüsselung,
                         # Speichern + Wiederherstellen nach Absturz, Aufbewahrung, Sicherung, Dienst, API
cd frontend; npm test    # Zuordnung (Beispiele Nordwind / Beispiel Personal), Prioritäten, Lernen,
                         # Tagesübersicht, Überschneidungen, Teilen/Zusammenführen, Export CSV/XLSX
```

## 10. Nächste Phasen

- **Phase 2**: interne Kostensätze und Pensen mit Gültigkeit (Angelo 98.09 / 130.79, Irina 72.55 / 96.73), Honorare und Lizenzkosten mit Gültigkeit, Nachkalkulation pro Mandant (Formeln Spez. 14), Ampel und Hinweise (Spez. 15), rollierend 3/6/12 Monate, Soll-Ist, Dashboard; Kostensätze im Export.
- **Phase 3**: Synchronisationsdetails mehrerer Arbeitsplätze, SharePoint-/OneDrive-Exportordner, Office-Vollpfad und Browser-Domain, lernende Zuordnung über Häufigkeiten, Standardzeitwerte aus Erfahrungswerten, Offertunterstützung, Dunkelmodus.
