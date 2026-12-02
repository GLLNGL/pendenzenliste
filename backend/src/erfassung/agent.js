// Startet und ueberwacht den PowerShell-Agent (backend/agent/erfassung-agent.ps1). Stuerzt er ab,
// wird er nach kurzer Wartezeit neu gestartet (mit wachsender Pause, max. 1 Minute).

import { spawn } from 'node:child_process';
import { createInterface } from 'node:readline';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { existsSync } from 'node:fs';

const __dirname = dirname(fileURLToPath(import.meta.url));
const SKRIPT = join(__dirname, '..', '..', 'agent', 'erfassung-agent.ps1');
const ICON = join(__dirname, '..', '..', '..', 'Pendenzenliste.ico');

class AgentProzess {
  constructor({ onZeile, onStatus = () => {}, protokoll = console }) {
    this.onZeile = onZeile;
    this.onStatus = onStatus;
    this.protokoll = protokoll;
    this.kind = null;
    this.gestoppt = true;
    this.fehlversuche = 0;
    this.optionen = {};
    this.neustartTimer = null;
  }

  starten(optionen = {}) {
    this.optionen = optionen;
    this.gestoppt = false;
    if (this.kind) return;
    const args = ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-WindowStyle', 'Hidden', '-File', SKRIPT,
      '-Intervall', String(optionen.intervall ?? 2),
      '-TastenSchnell', String(optionen.tastenSchnell ?? 'Ctrl+Alt+Z'),
      '-TastenMandant', String(optionen.tastenMandant ?? 'Ctrl+Alt+M')];
    if (existsSync(ICON)) args.push('-Icon', ICON);
    const kind = spawn('powershell.exe', args, { windowsHide: true, stdio: ['pipe', 'pipe', 'pipe'] });
    this.kind = kind;
    const gestartet = Date.now();
    createInterface({ input: kind.stdout }).on('line', (zeile) => {
      if (!zeile.trim().startsWith('{')) return;
      try {
        this.onZeile(JSON.parse(zeile));
      } catch (err) {
        this.protokoll.error('Zeiterfassung: Agent-Zeile nicht verarbeitet:', err.message);
      }
    });
    createInterface({ input: kind.stderr }).on('line', (zeile) => {
      if (zeile.trim()) this.protokoll.error('Zeiterfassung-Agent:', zeile.trim());
    });
    kind.stdin.on('error', () => {});
    kind.on('error', (err) => this.protokoll.error('Zeiterfassung: Agent nicht startbar:', err.message));
    kind.on('exit', (code) => {
      this.kind = null;
      this.onStatus({ laeuft: false, code });
      if (this.gestoppt) return;
      // Lief er laenger als 2 Minuten, gilt er als stabil -> Zaehler zuruecksetzen.
      this.fehlversuche = Date.now() - gestartet > 120000 ? 1 : this.fehlversuche + 1;
      const warten = Math.min(60000, 2000 * 2 ** Math.min(5, this.fehlversuche - 1));
      this.protokoll.error(`Zeiterfassung: Agent beendet (Code ${code}), Neustart in ${Math.round(warten / 1000)} s`);
      this.neustartTimer = setTimeout(() => { this.neustartTimer = null; if (!this.gestoppt) this.starten(this.optionen); }, warten);
    });
    this.onStatus({ laeuft: true });
  }

  senden(befehl) {
    if (!this.kind?.stdin?.writable) return false;
    this.kind.stdin.write(`${JSON.stringify(befehl)}\n`);
    return true;
  }

  stoppen() {
    this.gestoppt = true;
    if (this.neustartTimer) clearTimeout(this.neustartTimer);
    if (!this.kind) return;
    this.senden({ befehl: 'beenden' });
    const kind = this.kind;
    setTimeout(() => { try { kind.kill(); } catch { /* schon beendet */ } }, 3000).unref();
  }

  neuStarten(optionen) {
    const k = this.kind;
    this.stoppen();
    const los = () => this.starten(optionen);
    if (k) k.once('exit', () => setTimeout(los, 300)); else los();
  }

  get laeuft() {
    return !!this.kind;
  }
}

export { AgentProzess, SKRIPT };
