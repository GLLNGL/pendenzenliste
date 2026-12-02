import { useState } from 'react';
import api from '../../api.js';
import FormularModal from '../../components/FormularModal.jsx';
import { meldeMandantenAenderung } from '../../events.js';
import { ZEIT_ARTEN, artLabel } from '../../lib/zeit.js';
import { FELDER, zuordnen } from '../../lib/zuordnung.js';
import { merkmaleAusTitel } from '../../lib/titelMerkmale.js';
import useStammdaten from './useStammdaten.js';

const feldLabel = (f) => FELDER.find((x) => x.wert === f)?.label ?? f;

// Programm "Zuordnungsregeln": Regeln erstellen, priorisieren, deaktivieren, loeschen;
// Erkennungsmerkmale der Mandanten; Testfeld fuer einen Fenstertitel.
export default function ErfassungRegeln() {
  const { ctx, fehler, neuLaden } = useStammdaten();
  const [offen, setOffen] = useState(null); // { regel } | { mandant }
  const [tab, setTab] = useState('regeln');
  const [test, setTest] = useState({ programm: 'EXCEL', titel: '' });

  if (!ctx) return <div className="erfassung-seite">{fehler ? <div className="hinweis-fehler">{fehler}</div> : 'Laden …'}</div>;
  const { regeln, mandanten, taetigkeiten, mitarbeitende } = ctx;
  const mandantOptionen = mandanten.filter((m) => m.aktiv).map((m) => ({ wert: String(m.id), label: m.name }));
  const taetigkeitOptionen = taetigkeiten.filter((t) => t.aktiv !== false).map((t) => ({ wert: String(t.id), label: `${t.code} ${t.name}` }));

  async function regelVerschieben(r, richtung) {
    await api.zuordnungsregeln.speichern(r.id, { ...regelFormular(r), prioritaet: Math.max(1, (r.prioritaet ?? 100) + richtung * 10) });
    neuLaden();
  }

  async function aktivUmschalten(r) {
    await api.zuordnungsregeln.speichern(r.id, { ...regelFormular(r), aktiv: !r.aktiv });
    neuLaden();
  }

  const tm = test.titel ? merkmaleAusTitel(test.programm, test.titel) : null;
  const testAktivitaet = tm ? {
    programm: test.programm, titel: test.titel, datei: tm.datei, mail_betreff: tm.mailBetreff, seite: tm.seite, abacus_nr: tm.abacusNr, abacus_modul: tm.abacusModul,
  } : null;
  const testErgebnis = testAktivitaet ? zuordnen(testAktivitaet, { regeln, mandanten, taetigkeiten, pauschalenFuer: ctx.pauschalenFuer }) : null;

  return (
    <div className="erfassung-seite">
      <div className="cockpit-kopfzeile">
        <h1 className="seiten-titel">Zuordnungsregeln</h1>
        <span className="cockpit-kopf-hinweis">Erste passende Regel (kleinste Priorität) gewinnt. Ohne Regel: Abacus-Nr., Mandantenname, Stichworte, E-Mail-Domain.</span>
        <span className="kopfzeile-aktionen">
          {tab === 'regeln' && <button type="button" className="btn btn-primary" onClick={() => setOffen({ regel: null })}>+ Neue Regel</button>}
        </span>
      </div>

      <div className="erfassung-tabs">
        <button type="button" className={`btn-klein ${tab === 'regeln' ? 'btn-klein-primaer' : ''}`} onClick={() => setTab('regeln')}>Regeln ({regeln.length})</button>
        <button type="button" className={`btn-klein ${tab === 'mandanten' ? 'btn-klein-primaer' : ''}`} onClick={() => setTab('mandanten')}>Erkennung pro Mandant</button>
      </div>

      <div className="karte erfassung-test">
        <strong>Testen:</strong>
        <input type="text" value={test.programm} onChange={(e) => setTest({ ...test, programm: e.target.value })} aria-label="Programm" className="erfassung-test-programm" />
        <input type="text" value={test.titel} onChange={(e) => setTest({ ...test, titel: e.target.value })} placeholder="Fenstertitel einfügen, z.B. Nordwind GmbH – Jahresabschluss 2026.xlsx - Excel" aria-label="Fenstertitel" />
        {testErgebnis && (
          <span className="erfassung-test-ergebnis">
            → {testErgebnis.ignorieren ? 'ignorieren' : (ctx.mandantName(testErgebnis.mandantId) ?? (testErgebnis.art === 'intern' ? 'Intern' : 'kein Mandant'))}
            {' / '}{ctx.taetigkeit(testErgebnis.taetigkeitId)?.name ?? 'keine Tätigkeit'}
            {testErgebnis.art ? ` / ${artLabel(testErgebnis.art)}` : ''}
            {testErgebnis.regelId ? ` (Regel #${testErgebnis.regelId})` : testErgebnis.quelleMandant ? ` (${testErgebnis.quelleMandant})` : ''}
          </span>
        )}
      </div>

      {fehler && <div className="hinweis-fehler">{fehler}</div>}

      {tab === 'regeln' ? (
        <div className="karte">
          <table className="tabelle">
            <thead><tr><th className="zahl">Prio.</th><th>Feld</th><th>Muster</th><th>Mandant</th><th>Tätigkeit</th><th>Verrechnung</th><th>Status</th><th /></tr></thead>
            <tbody>
              {regeln.map((r) => (
                <tr key={r.id} className={r.aktiv ? 'klickbar' : 'klickbar erfassung-ignoriert'} onClick={() => setOffen({ regel: r })}>
                  <td className="zahl">{r.prioritaet}</td>
                  <td>{feldLabel(r.feld)}</td>
                  <td><code>{r.muster}</code></td>
                  <td>{r.ignorieren ? <em>ignorieren</em> : (r.mandanten?.name ?? '–')}</td>
                  <td>{r.taetigkeiten ? `${r.taetigkeiten.code} ${r.taetigkeiten.name}` : '–'}</td>
                  <td>{r.art ? artLabel(r.art) : 'automatisch'}</td>
                  <td>{r.aktiv ? 'aktiv' : 'inaktiv'}{r.gelernt ? ' · gelernt' : ''}</td>
                  <td className="erfassung-aktionen" onClick={(e) => e.stopPropagation()}>
                    <button type="button" className="btn-klein" title="Höher priorisieren" onClick={() => regelVerschieben(r, -1)}>▲</button>
                    <button type="button" className="btn-klein" title="Tiefer priorisieren" onClick={() => regelVerschieben(r, 1)}>▼</button>
                    <button type="button" className="btn-klein" onClick={() => aktivUmschalten(r)}>{r.aktiv ? 'Deaktivieren' : 'Aktivieren'}</button>
                  </td>
                </tr>
              ))}
              {regeln.length === 0 && <tr><td colSpan={8} className="leer-hinweis">Noch keine Regeln. Korrekturen in der Tagesübersicht mit «Regel merken» legen Regeln automatisch an.</td></tr>}
            </tbody>
          </table>
        </div>
      ) : (
        <div className="karte">
          <table className="tabelle">
            <thead><tr><th>Mandant</th><th>Kunden-Nr.</th><th>Abacus-Nr.</th><th>Stichworte</th><th>E-Mail-Domains</th><th className="zahl">Soll h/Mt.</th></tr></thead>
            <tbody>
              {mandanten.filter((m) => m.aktiv).map((m) => (
                <tr key={m.id} className="klickbar" onClick={() => setOffen({ mandant: m })}>
                  <td>{m.name}</td><td>{m.kunden_nr ?? ''}</td><td>{m.abacus_nr ?? <span className="text-gedaempft">–</span>}</td>
                  <td>{m.erkennung_stichworte ?? ''}</td><td>{m.email_domains ?? ''}</td><td className="zahl">{m.soll_stunden_monat ?? ''}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {offen && 'regel' in offen && (
        <FormularModal
          titel={offen.regel ? `Regel #${offen.regel.id}` : 'Neue Regel'}
          startwerte={offen.regel ? regelFormular(offen.regel) : { prioritaet: '100', feld: 'stichwort', muster: test.titel ? '' : '', mandantId: '', taetigkeitId: '', art: '', ignorieren: false, aktiv: true, notiz: '' }}
          felder={[
            { name: 'feld', label: 'Feld', typ: 'select', leer: false, halb: true, optionen: FELDER },
            { name: 'prioritaet', label: 'Priorität (1 = zuerst)', typ: 'zahl', halb: true },
            { name: 'muster', label: 'Muster', pflicht: true, hinweis: 'Text (enthält, Gross-/Kleinschreibung egal) oder /Regex/' },
            { name: 'ignorieren', label: 'Passende Aktivität nicht als Arbeitszeit vorschlagen', typ: 'checkbox' },
            { name: 'mandantId', label: 'Mandant', typ: 'select', optionen: mandantOptionen, sichtbar: (f) => !f.ignorieren },
            { name: 'taetigkeitId', label: 'Tätigkeit', typ: 'select', optionen: taetigkeitOptionen, sichtbar: (f) => !f.ignorieren },
            { name: 'art', label: 'Verrechnung', typ: 'select', optionen: [{ wert: '', label: 'automatisch (Pauschalen)' }, ...ZEIT_ARTEN.map((a) => ({ wert: a.wert, label: a.lang }))], leer: false, sichtbar: (f) => !f.ignorieren },
            { name: 'aktiv', label: 'Aktiv', typ: 'checkbox' },
            { name: 'notiz', label: 'Notiz', typ: 'text' },
          ]}
          onSpeichern={async (f) => { await api.zuordnungsregeln.speichern(offen.regel?.id ?? null, f); setOffen(null); neuLaden(); }}
          onLoeschen={offen.regel ? async () => { await api.zuordnungsregeln.loeschen(offen.regel.id); setOffen(null); neuLaden(); } : undefined}
          loeschenText="Regel löschen"
          onSchliessen={() => setOffen(null)}
        />
      )}

      {offen && 'mandant' in offen && (
        <FormularModal
          titel={`Erkennung & Stammdaten – ${offen.mandant.name}`}
          breit
          startwerte={{
            abacusNr: offen.mandant.abacus_nr ?? '', stichworte: offen.mandant.erkennung_stichworte ?? '', emailDomains: offen.mandant.email_domains ?? '',
            rechtsform: offen.mandant.rechtsform ?? '', branche: offen.mandant.branche ?? '', mandatsbeginn: offen.mandant.mandatsbeginn ?? '',
            verantwortlichId: offen.mandant.verantwortlich_id ? String(offen.mandant.verantwortlich_id) : '', komplexitaet: offen.mandant.komplexitaet ? String(offen.mandant.komplexitaet) : '',
            belegeVereinbart: offen.mandant.belege_vereinbart ?? '', maVereinbart: offen.mandant.ma_vereinbart ?? '', zielmarge: offen.mandant.zielmarge ?? 25,
            sollStundenMonat: offen.mandant.soll_stunden_monat ?? '', leistungsumfang: offen.mandant.leistungsumfang ?? '',
          }}
          felder={[
            { name: 'abacusNr', label: 'Abacus-Mandantennummer', halb: true },
            { name: 'emailDomains', label: 'E-Mail-Domains', halb: true, hinweis: 'kommagetrennt, z.B. nordwind.ch' },
            { name: 'stichworte', label: 'Erkennungs-Stichworte', hinweis: 'kommagetrennt: Projektnamen, Abkürzungen, Ordnernamen' },
            { name: 'rechtsform', label: 'Rechtsform', halb: true, vorschlaege: ['GmbH', 'AG', 'Einzelfirma', 'Verein', 'Stiftung', 'Privatperson'] },
            { name: 'branche', label: 'Branche', halb: true },
            { name: 'mandatsbeginn', label: 'Mandatsbeginn', typ: 'datum', halb: true },
            { name: 'verantwortlichId', label: 'Mandatsverantwortlich', typ: 'select', halb: true, optionen: mitarbeitende.map((p) => ({ wert: String(p.id), label: p.name })) },
            { name: 'komplexitaet', label: 'Komplexität (1–5)', typ: 'select', halb: true, optionen: ['1', '2', '3', '4', '5'].map((w) => ({ wert: w, label: w })) },
            { name: 'zielmarge', label: 'Zielmarge %', typ: 'zahl', halb: true },
            { name: 'belegeVereinbart', label: 'Vereinbarte Belege/Mt.', typ: 'zahl', halb: true },
            { name: 'maVereinbart', label: 'Vereinbarte Mitarbeitende', typ: 'zahl', halb: true },
            { name: 'sollStundenMonat', label: 'Kalkulierte Soll-Stunden/Mt.', typ: 'zahl', schritt: '0.25', halb: true },
            { name: 'leistungsumfang', label: 'Vereinbarter Leistungsumfang', typ: 'textarea' },
          ]}
          onSpeichern={async (f) => { await api.mandantErkennungSpeichern(offen.mandant.id, f); setOffen(null); meldeMandantenAenderung(); neuLaden(); }}
          onSchliessen={() => setOffen(null)}
        />
      )}
    </div>
  );
}

function regelFormular(r) {
  return {
    prioritaet: String(r.prioritaet ?? 100), feld: r.feld, muster: r.muster, mandantId: r.mandant_id ? String(r.mandant_id) : '',
    taetigkeitId: r.taetigkeit_id ? String(r.taetigkeit_id) : '', art: r.art ?? '', ignorieren: !!r.ignorieren, aktiv: r.aktiv !== false,
    gelernt: !!r.gelernt, notiz: r.notiz ?? '',
  };
}
