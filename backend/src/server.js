import 'dotenv/config';
import { openDatabase, DEFAULT_DB_PATH } from './db.js';
import { erstelleApp } from './app.js';
import { generiereFaelligePendenzen } from './generate.js';
import { toISODate, heutigesDatumUTC } from './recurrence.js';
import { ladeEinstellungenInEnv } from './einstellungen.js';
import { join } from 'node:path';
import { ErfassungsSpeicher, DATEN_ORDNER } from './erfassung/speicher.js';
import { ladeOderErzeugeSchluessel } from './erfassung/krypto.js';
import { AgentProzess } from './erfassung/agent.js';
import { ErfassungsDienst } from './erfassung/dienst.js';

const PORT = process.env.PORT || 3001;

const db = openDatabase(DEFAULT_DB_PATH);
ladeEinstellungenInEnv(db); // in der DB gespeicherte SMTP-Zugangsdaten aktivieren

let letzterLaufISO = null;
function taeglicherLauf() {
  const heuteISO = toISODate(heutigesDatumUTC());
  if (heuteISO === letzterLaufISO) return;
  const erzeugt = generiereFaelligePendenzen(db);
  letzterLaufISO = heuteISO;
  console.log(`Wiederkehr-Regeln geprueft (${heuteISO}): ${erzeugt} neue Pendenz(en) erzeugt.`);
}

taeglicherLauf();
// Stuendliche Pruefung reicht aus, um einen Tageswechsel zuverlaessig zu erkennen,
// ohne eine zusaetzliche Cron-Abhaengigkeit einzufuehren.
setInterval(taeglicherLauf, 60 * 60 * 1000);

// Automatische Zeiterfassung: Rohaktivitaeten lokal unter %LOCALAPPDATA%\Auftragsmanagement,
// Agent (Taskleistensymbol, Fensterabfrage) nur unter Windows. ERFASSUNG_AUS=1 schaltet ab.
let erfassung = null;
if (process.env.ERFASSUNG_AUS !== '1') {
  try {
    const speicher = new ErfassungsSpeicher(join(DATEN_ORDNER, 'erfassung.sqlite'), ladeOderErzeugeSchluessel(join(DATEN_ORDNER, 'erfassung.key')));
    const agent = process.platform === 'win32' ? new AgentProzess({ onZeile: (z) => erfassung?.zeile(z) }) : null;
    erfassung = new ErfassungsDienst({ speicher, agent, sicherungsOrdner: join(DATEN_ORDNER, 'sicherungen') });
    const beenden = () => { try { erfassung.stoppen(); speicher.schliessen(); } catch { /* egal */ } process.exit(0); };
    process.on('SIGINT', beenden);
    process.on('SIGTERM', beenden);
  } catch (err) {
    console.error('Zeiterfassung konnte nicht starten:', err.message);
    erfassung = null;
  }
}

const app = erstelleApp(db, { erfassung });
app.listen(PORT, () => {
  // Erst nach erfolgreichem Start -- laeuft der Dienst schon (Port belegt), entsteht kein zweiter Agent.
  if (erfassung) {
    erfassung.starten();
    console.log(`Zeiterfassung aktiv (Daten: ${DATEN_ORDNER})`);
  }
  console.log(`Pendenzenliste-Backend laeuft auf http://localhost:${PORT}`);
  console.log('Adressen fuer den Handy-Zugriff stehen in der App unter "Einstellungen".');
});
