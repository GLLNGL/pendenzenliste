// API der automatischen Zeiterfassung: /api/erfassung/*
// Nur vom eigenen PC (nurLokal) -- Rohaktivitaeten verlassen den PC nicht. Die installierte
// Online-App (GitHub Pages) darf sie vom eigenen PC aus lesen (CORS, Private Network Access).

import express from 'express';
import { nurLokal } from '../outlook.js';

const DATUM = /^\d{4}-\d{2}-\d{2}$/;

function erfassungRouter(dienst, erlaubteHerkuenfte = []) {
  const r = express.Router();

  r.use((req, res, next) => {
    const herkunft = req.headers.origin;
    if (herkunft && erlaubteHerkuenfte.includes(herkunft)) {
      res.setHeader('Access-Control-Allow-Origin', herkunft);
      res.setHeader('Vary', 'Origin');
      res.setHeader('Access-Control-Allow-Private-Network', 'true');
      res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PUT, DELETE');
      res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
    }
    if (req.method === 'OPTIONS') return res.sendStatus(204);
    if (!nurLokal(req)) return res.status(403).json({ fehler: 'Zeiterfassung nur auf diesem PC' });
    if (!dienst) return res.status(503).json({ fehler: 'Zeiterfassung ist nicht aktiv' });
    next();
  });

  r.get('/status', (req, res) => res.json(dienst.status()));

  r.get('/tag', (req, res) => {
    const datum = String(req.query.datum ?? '');
    if (!DATUM.test(datum)) return res.status(400).json({ fehler: 'datum (JJJJ-MM-TT) fehlt' });
    res.json(dienst.speicher.tag(datum));
  });

  r.get('/diagnose', (req, res) => res.json({ abfragen: dienst.diagnose }));

  r.get('/einstellungen', (req, res) => res.json(dienst.speicher.einstellungen()));
  r.put('/einstellungen', (req, res) => res.json(dienst.einstellungenGeaendert(req.body ?? {})));

  r.post('/pause', (req, res) => {
    dienst.setzePausiert(!!req.body?.pausiert);
    res.json(dienst.status());
  });

  r.post('/starten', (req, res) => {
    dienst.agentWiederStarten();
    res.json(dienst.status());
  });

  r.post('/kontext', (req, res) => res.json({ kontext: dienst.setzeKontext(req.body ?? null) }));
  r.delete('/kontext', (req, res) => res.json({ kontext: dienst.setzeKontext(null) }));

  r.get('/inaktivitaet/:id', (req, res) => {
    const i = dienst.speicher.inaktivitaet(Number(req.params.id));
    if (!i) return res.status(404).json({ fehler: 'Nicht gefunden' });
    res.json(i);
  });

  r.get('/inaktivitaet', (req, res) => res.json(dienst.speicher.offeneInaktivitaet(dienst.segmentierer.optionen.inaktivGrenzeMs)));

  r.post('/inaktivitaet/:id', (req, res) => {
    try {
      const ok = dienst.speicher.inaktivitaetEntscheiden(Number(req.params.id), {
        entscheid: req.body?.entscheid,
        mandantId: req.body?.mandantId ? Number(req.body.mandantId) : null,
        taetigkeitId: req.body?.taetigkeitId ? Number(req.body.taetigkeitId) : null,
        notiz: req.body?.notiz ? String(req.body.notiz).slice(0, 500) : null,
      });
      res.json({ gespeichert: ok });
    } catch (err) {
      res.status(400).json({ fehler: err.message });
    }
  });

  // Nach dem Bestaetigen in der Tagesuebersicht: Rohdaten als uebernommen/verworfen markieren.
  r.post('/markieren', (req, res) => {
    const { aktivitaeten = [], inaktivitaeten = [], status, zeiteintragId = null } = req.body ?? {};
    try {
      const n = dienst.speicher.markiere('aktivitaeten', aktivitaeten, status, zeiteintragId)
        + dienst.speicher.markiere('inaktivitaeten', inaktivitaeten, status, zeiteintragId);
      res.json({ markiert: n });
    } catch (err) {
      res.status(400).json({ fehler: err.message });
    }
  });

  r.delete('/tag', (req, res) => {
    const datum = String(req.query.datum ?? '');
    if (!DATUM.test(datum)) return res.status(400).json({ fehler: 'datum (JJJJ-MM-TT) fehlt' });
    res.json({ geloescht: dienst.speicher.tagLoeschen(datum) });
  });

  r.post('/fenster', (req, res) => {
    dienst.aktion(String(req.body?.art ?? 'uebersicht'));
    res.json({ ok: true });
  });

  return r;
}

export { erfassungRouter };
