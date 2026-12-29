import test from 'node:test';
import assert from 'node:assert/strict';
import { quadrant, ordneNachWichtigkeit, nachWichtigkeit } from '../src/lib/eisenhower.js';

const heute = '2026-03-02'; // Montag
const p = (id, faelligkeit, prioritaet, extra = {}) => ({ id, titel: `P${id}`, faelligkeit, prioritaet, status: 'Offen', ...extra });

test('Eisenhower: Quadranten', () => {
  assert.equal(quadrant(p(1, '2026-03-04', 'A'), heute), 1);
  assert.equal(quadrant(p(2, '2026-02-20', 'B'), heute), 1); // ueberfaellig + wichtig
  assert.equal(quadrant(p(3, '2026-04-30', 'B'), heute), 2);
  assert.equal(quadrant(p(4, '2026-03-03', 'C'), heute), 3);
  assert.equal(quadrant(p(5, '2026-05-01', 'C'), heute), 4);
});

test('Eisenhower: Wichtigstes zuoberst, Projekt bleibt als Block', () => {
  const liste = [
    p(1, '2026-05-01', 'C'),
    p(2, '2026-04-30', 'B'),
    p(3, '2026-03-03', 'A'),
    p(10, '2026-06-01', 'B', { teilaufgaben_gesamt: 2 }),
    p(11, '2026-06-01', 'B', { uebergeordnete_pendenz_id: 10, reihenfolge: 1 }),
    p(12, '2026-03-04', 'A', { uebergeordnete_pendenz_id: 10, reihenfolge: 2 }),
  ];
  const ids = ordneNachWichtigkeit(liste, heute).map((x) => x.id);
  // 3 und Projekt 10 (dringender A-Schritt 12) sind Quadrant 1; 3 hat die frueheste Frist. Projekt bleibt als Block, Kopf zuerst.
  assert.deepEqual(ids, [3, 10, 11, 12, 2, 1]);
});

test('Eisenhower: wartende Pendenzen nach aktiven im gleichen Quadranten', () => {
  const liste = [p(1, '2026-03-03', 'A', { status: 'Warten auf' }), p(2, '2026-03-05', 'A')];
  assert.deepEqual(liste.sort(nachWichtigkeit(heute)).map((x) => x.id), [2, 1]);
});
