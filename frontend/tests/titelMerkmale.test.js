import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { merkmaleAusTitel } from '../src/lib/titelMerkmale.js';

// Die Frontend-Kopie muss mit dem Backend (Agent-Auswertung) identisch rechnen.
test('titelMerkmale.js ist eine unveraenderte Kopie von backend/src/erfassung/merkmale.js', () => {
  const ohneKopf = (t) => t.replace(/^\/\/ KOPIE[^\n]*\n\/\/[^\n]*\n\n/, '').replace('merkmale as merkmaleAusTitel, ', '').replace(/\r\n/g, '\n');
  const frontend = ohneKopf(readFileSync(new URL('../src/lib/titelMerkmale.js', import.meta.url), 'utf8'));
  const backend = readFileSync(new URL('../../backend/src/erfassung/merkmale.js', import.meta.url), 'utf8').replace(/\r\n/g, '\n');
  assert.equal(frontend, backend);
});

test('Merkmale im Frontend', () => {
  const m = merkmaleAusTitel('EXCEL', 'Nordwind GmbH – Jahresabschluss 2026.xlsx - Excel');
  assert.equal(m.datei, 'Nordwind GmbH – Jahresabschluss 2026.xlsx');
});
