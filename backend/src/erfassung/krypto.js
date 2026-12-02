// Verschluesselung der Rohaktivitaeten (Fenstertitel, Dateinamen, Pfade, Mail-Betreffe).
// AES-256-GCM pro Feld; der Schluessel liegt in einer Datei, die unter Windows mit DPAPI
// (nur fuer den angemeldeten Windows-Benutzer lesbar) geschuetzt ist.

import { randomBytes, createCipheriv, createDecipheriv } from 'node:crypto';
import { existsSync, readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { execFileSync } from 'node:child_process';

const PRAEFIX = 'v1:';

function verschluessele(schluessel, text) {
  if (text == null || text === '') return text ?? null;
  const iv = randomBytes(12);
  const c = createCipheriv('aes-256-gcm', schluessel, iv);
  const daten = Buffer.concat([c.update(String(text), 'utf8'), c.final()]);
  return PRAEFIX + Buffer.concat([iv, c.getAuthTag(), daten]).toString('base64');
}

function entschluessele(schluessel, wert) {
  if (wert == null || wert === '') return wert ?? null;
  if (!String(wert).startsWith(PRAEFIX)) return wert; // unverschluesselt gespeichert
  try {
    const roh = Buffer.from(String(wert).slice(PRAEFIX.length), 'base64');
    const d = createDecipheriv('aes-256-gcm', schluessel, roh.subarray(0, 12));
    d.setAuthTag(roh.subarray(12, 28));
    return Buffer.concat([d.update(roh.subarray(28)), d.final()]).toString('utf8');
  } catch {
    return null; // falscher Schluessel / beschaedigt
  }
}

function powershell(skript, eingabe) {
  const kodiert = Buffer.from(skript, 'utf16le').toString('base64');
  return execFileSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-EncodedCommand', kodiert],
    { input: eingabe, windowsHide: true, timeout: 20000 }).toString().trim();
}

// DPAPI (CurrentUser) ueber PowerShell -- Ein-/Ausgabe base64.
const DPAPI = {
  schuetzen(bytes) {
    return powershell(`Add-Type -AssemblyName System.Security; $b=[Convert]::FromBase64String([Console]::In.ReadToEnd().Trim());
[Convert]::ToBase64String([Security.Cryptography.ProtectedData]::Protect($b,$null,'CurrentUser'))`, bytes.toString('base64'));
  },
  entschuetzen(text) {
    return Buffer.from(powershell(`Add-Type -AssemblyName System.Security; $b=[Convert]::FromBase64String([Console]::In.ReadToEnd().Trim());
[Convert]::ToBase64String([Security.Cryptography.ProtectedData]::Unprotect($b,$null,'CurrentUser'))`, text), 'base64');
  },
};

/**
 * Schluessel laden oder beim ersten Start erzeugen.
 * Dateiformat: "dpapi:<base64>" (Windows) oder "klar:<base64>" (andere Systeme/Tests).
 */
function ladeOderErzeugeSchluessel(pfad, { dpapi = process.platform === 'win32' ? DPAPI : null } = {}) {
  if (existsSync(pfad)) {
    const inhalt = readFileSync(pfad, 'utf8').trim();
    if (inhalt.startsWith('dpapi:')) {
      if (!dpapi) throw new Error('Schluessel ist mit DPAPI geschuetzt -- nur unter Windows lesbar');
      return dpapi.entschuetzen(inhalt.slice(6));
    }
    if (inhalt.startsWith('klar:')) return Buffer.from(inhalt.slice(5), 'base64');
    throw new Error('Schluesseldatei unbekanntes Format');
  }
  const schluessel = randomBytes(32);
  mkdirSync(dirname(pfad), { recursive: true });
  const inhalt = dpapi ? `dpapi:${dpapi.schuetzen(schluessel)}` : `klar:${schluessel.toString('base64')}`;
  writeFileSync(pfad, inhalt, { encoding: 'utf8', mode: 0o600 });
  return schluessel;
}

export { verschluessele, entschluessele, ladeOderErzeugeSchluessel, DPAPI };
