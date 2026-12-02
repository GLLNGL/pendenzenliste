// Erfassungsdienst: verbindet Agent (Windows), Segmentierer (Logik) und Speicher (SQLite).
// Laeuft im lokalen Node-Dienst (server.js). Ohne Windows bzw. mit ERFASSUNG_AUS=1 bleibt
// der Agent aus; Speicher und API funktionieren trotzdem (Tests, andere Systeme).

import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { Segmentierer } from './segmente.js';
import { merkmale } from './merkmale.js';

const FORTSCHREIBEN_MS = 30 * 1000;
const DIAGNOSE_ANZAHL = 40;

function isoTag(zeit) {
  const d = new Date(zeit);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}
function hhmm(zeit) {
  const d = new Date(zeit);
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
}

// Kleines Edge-App-Fenster auf die lokale App (Dialoge Rueckkehr / Schnellerfassung / Mandant).
const FENSTER = {
  rueckkehr: { pfad: '/erfassung/rueckkehr', breite: 520, hoehe: 640 },
  schnell: { pfad: '/erfassung/schnell', breite: 520, hoehe: 680 },
  mandant: { pfad: '/erfassung/mandant', breite: 520, hoehe: 560 },
  tag: { pfad: '/erfassung/tag', breite: 1280, hoehe: 900 },
};

function oeffneEdgeFenster(art, parameter = {}, port = Number(process.env.PORT) || 3001) {
  const f = FENSTER[art] ?? FENSTER.tag;
  const query = new URLSearchParams(Object.entries(parameter).filter(([, v]) => v != null).map(([k, v]) => [k, String(v)])).toString();
  const url = `http://localhost:${port}/#${f.pfad}${query ? `?${query}` : ''}`;
  const kandidaten = [
    join(process.env['ProgramFiles(x86)'] || 'C:\\Program Files (x86)', 'Microsoft', 'Edge', 'Application', 'msedge.exe'),
    join(process.env.ProgramFiles || 'C:\\Program Files', 'Microsoft', 'Edge', 'Application', 'msedge.exe'),
  ];
  const edge = kandidaten.find((k) => existsSync(k));
  const args = edge ? [`--app=${url}`, `--window-size=${f.breite},${f.hoehe}`] : [];
  const kind = edge
    ? spawn(edge, args, { detached: true, stdio: 'ignore', windowsHide: false })
    : spawn('cmd.exe', ['/c', 'start', '', url], { detached: true, stdio: 'ignore', windowsHide: true });
  kind.on('error', () => {});
  kind.unref();
}

class ErfassungsDienst {
  /**
   * @param speicher ErfassungsSpeicher
   * @param agent AgentProzess (oder null = ohne Windows-Agent)
   * @param oeffneFenster (art, parameter) => void
   * @param jetzt () => ms
   */
  constructor({ speicher, agent = null, oeffneFenster = oeffneEdgeFenster, jetzt = () => Date.now(), sicherungsOrdner = null }) {
    this.speicher = speicher;
    this.agent = agent;
    this.oeffneFenster = oeffneFenster;
    this.jetzt = jetzt;
    this.sicherungsOrdner = sicherungsOrdner;
    this.segmentierer = new Segmentierer(this.#segmentOptionen());
    this.abschnittId = null;
    this.inaktivId = null;
    this.zuletztGeschrieben = 0;
    this.letzteAbfrage = null;
    this.diagnose = [];
    this.agentBereit = null;
    this.erinnertAm = null;
    this.gewarteterTag = null;
    this.beendetVomBenutzer = false;
  }

  #segmentOptionen() {
    const e = this.speicher.einstellungen();
    return { inaktivGrenzeMs: e.inaktivMinuten * 60000, lueckeMs: Math.max(60000, e.abfrageSekunden * 1000 * 15), ausgeschlossen: e.ausgeschlossen };
  }

  get pausiert() {
    return !!this.speicher.wert('pausiert', false);
  }

  get kontext() {
    return this.speicher.wert('kontext', null);
  }

  starten() {
    const jetzt = this.jetzt();
    const { luecke } = this.speicher.wiederherstellen(jetzt, this.#segmentOptionen().lueckeMs);
    if (luecke && luecke.ende - luecke.start >= this.#segmentOptionen().inaktivGrenzeMs && isoTag(luecke.start) === isoTag(jetzt)) {
      this.#rueckkehrMelden(luecke.id);
    }
    this.segmentierer.pausieren(this.pausiert, jetzt);
    this.#agentStarten();
    this.#wartung();
    this.takt = setInterval(() => this.#minutenTakt(), 60000);
    this.takt.unref?.();
  }

  #agentStarten() {
    if (!this.agent) return;
    const e = this.speicher.einstellungen();
    this.agent.starten({ intervall: e.abfrageSekunden, tastenSchnell: e.tastenSchnell, tastenMandant: e.tastenMandant });
  }

  stoppen() {
    if (this.takt) clearInterval(this.takt);
    this.#verarbeite(this.segmentierer.abschliessen(this.jetzt()));
    this.agent?.stoppen();
  }

  #statusSenden() {
    const k = this.kontext;
    const text = this.pausiert ? 'Zeiterfassung – pausiert' : k ? `Zeiterfassung – ${k.name ?? 'Mandant gesetzt'}` : 'Zeiterfassung – läuft';
    this.agent?.senden({ befehl: 'status', pausiert: this.pausiert, text });
  }

  /** Eine JSON-Zeile des Agents verarbeiten. */
  zeile(z) {
    if (z.t === 'bereit') {
      this.agentBereit = { zeit: this.jetzt(), tastenSchnell: z.tastenSchnell, tastenMandant: z.tastenMandant };
      this.#statusSenden();
      return;
    }
    if (z.t === 'aktion') { this.aktion(z.aktion); return; }
    if (z.t !== 'abfrage') return;
    const abfrage = { zeit: Number(z.zeit) || this.jetzt(), programm: String(z.programm ?? ''), titel: String(z.titel ?? ''), pfad: String(z.pfad ?? ''), leerlaufMs: Number(z.leerlaufMs) || 0 };
    this.letzteAbfrage = abfrage.zeit;
    this.diagnose.unshift({ zeit: abfrage.zeit, programm: abfrage.programm, titel: abfrage.titel, leerlaufMs: abfrage.leerlaufMs, ...merkmale(abfrage.programm, abfrage.titel) });
    // Diagnose nur bei Wechsel behalten (sonst 40 gleiche Zeilen).
    if (this.diagnose.length > 1 && this.diagnose[1].programm === abfrage.programm && this.diagnose[1].titel === abfrage.titel) this.diagnose.splice(1, 1);
    if (this.diagnose.length > DIAGNOSE_ANZAHL) this.diagnose.length = DIAGNOSE_ANZAHL;
    this.#verarbeite(this.segmentierer.abfrage(abfrage));
    if (abfrage.zeit - this.zuletztGeschrieben >= FORTSCHREIBEN_MS) {
      this.speicher.lebenszeichen(abfrage.zeit);
      this.zuletztGeschrieben = abfrage.zeit;
    }
  }

  #verarbeite(ereignisse) {
    for (const e of ereignisse) {
      switch (e.typ) {
        case 'abschnitt_start': {
          const m = e.abschnitt.ausgeschlossen ? {} : merkmale(e.abschnitt.programm, e.abschnitt.titel);
          this.abschnittId = this.speicher.abschnittBeginnen({ ...e.abschnitt, ...m }, this.kontext);
          break;
        }
        case 'abschnitt_weiter':
          if (this.abschnittId && e.abschnitt.ende - this.zuletztGeschrieben >= FORTSCHREIBEN_MS) {
            this.speicher.abschnittFortschreiben(this.abschnittId, e.abschnitt.ende);
          }
          break;
        case 'abschnitt_ende':
          if (this.abschnittId) this.speicher.abschnittBeenden(this.abschnittId, e.abschnitt.ende);
          this.abschnittId = null;
          break;
        case 'inaktiv_beginn':
          this.inaktivId = this.speicher.inaktivBeginnen(e.start, e.grund);
          break;
        case 'inaktiv_ende': {
          const id = this.inaktivId ?? this.speicher.inaktivitaetSpeichern(e.start, e.ende, e.grund);
          if (this.inaktivId) this.speicher.inaktivBeenden(id, e.ende);
          this.inaktivId = null;
          if (e.ende - e.start >= this.segmentierer.optionen.inaktivGrenzeMs && !this.pausiert) this.#rueckkehrMelden(id);
          break;
        }
        default:
      }
    }
  }

  #rueckkehrMelden(id) {
    if (!this.speicher.einstellungen().dialogBeiRueckkehr) return;
    const i = this.speicher.inaktivitaet(id);
    if (!i) return;
    const min = Math.round((i.ende - i.start) / 60000);
    this.oeffneFenster('rueckkehr', { id });
    this.agent?.senden({ befehl: 'hinweis', titel: 'Willkommen zurück', text: `${hhmm(i.start)}–${hhmm(i.ende)} (${min} Min.) inaktiv – wie zuordnen?`, aktion: 'rueckkehr' });
  }

  aktion(art) {
    switch (art) {
      case 'schnell': this.oeffneFenster('schnell'); break;
      case 'mandant': this.oeffneFenster('mandant'); break;
      case 'uebersicht': this.oeffneFenster('tag'); break;
      case 'rueckkehr': {
        const offen = this.speicher.offeneInaktivitaet(this.segmentierer.optionen.inaktivGrenzeMs);
        this.oeffneFenster(offen ? 'rueckkehr' : 'tag', offen ? { id: offen.id } : {});
        break;
      }
      case 'pausieren': this.setzePausiert(true); break;
      case 'fortsetzen': this.setzePausiert(false); break;
      case 'beenden':
        this.beendetVomBenutzer = true;
        this.#verarbeite(this.segmentierer.abschliessen(this.jetzt()));
        this.agent?.stoppen();
        break;
      default:
    }
  }

  setzePausiert(pausiert) {
    this.speicher.setzeWert('pausiert', !!pausiert);
    this.#verarbeite(this.segmentierer.pausieren(!!pausiert, this.jetzt()));
    this.#statusSenden();
  }

  /** Kontext-Mandant (Tastenkuerzel/Taskleiste) -- gilt fuer alle folgenden Abschnitte bis zum Aufheben. */
  setzeKontext(kontext) {
    const k = kontext && (kontext.mandantId || kontext.taetigkeitId)
      ? { mandantId: kontext.mandantId ? Number(kontext.mandantId) : null, taetigkeitId: kontext.taetigkeitId ? Number(kontext.taetigkeitId) : null, name: String(kontext.name ?? '').slice(0, 120), seit: this.jetzt() }
      : null;
    this.speicher.setzeWert('kontext', k);
    // Laufenden Abschnitt hier trennen, damit der neue Kontext ab jetzt gilt.
    if (this.abschnittId) {
      const jetzt = this.jetzt();
      this.speicher.abschnittBeenden(this.abschnittId, jetzt);
      const s = this.segmentierer.abschnitt;
      if (s) {
        s.start = jetzt; s.ende = jetzt;
        const m = s.ausgeschlossen ? {} : merkmale(s.programm, s.titel);
        this.abschnittId = this.speicher.abschnittBeginnen({ ...s, ...m }, k);
      } else {
        this.abschnittId = null;
      }
    }
    this.#statusSenden();
    return k;
  }

  einstellungenGeaendert(neu) {
    const vorher = this.speicher.einstellungen();
    const e = this.speicher.speichereEinstellungen(neu);
    this.segmentierer.setzeOptionen(this.#segmentOptionen());
    const agentBetroffen = ['abfrageSekunden', 'tastenSchnell', 'tastenMandant'].some((k) => vorher[k] !== e[k]);
    if (agentBetroffen && this.agent && !this.beendetVomBenutzer) {
      this.agent.neuStarten({ intervall: e.abfrageSekunden, tastenSchnell: e.tastenSchnell, tastenMandant: e.tastenMandant });
    }
    return e;
  }

  /** Erfassung nach "Beenden" im Taskleistenmenue wieder starten. */
  agentWiederStarten() {
    this.beendetVomBenutzer = false;
    this.#agentStarten();
  }

  #minutenTakt() {
    const jetzt = this.jetzt();
    this.#wartung();
    const e = this.speicher.einstellungen();
    const tag = isoTag(jetzt);
    if (e.erinnerungZeit && hhmm(jetzt) >= e.erinnerungZeit && this.erinnertAm !== tag) {
      this.erinnertAm = tag;
      const offen = this.speicher.offeneMinuten(tag);
      if (offen >= 5) {
        this.agent?.senden({ befehl: 'hinweis', titel: 'Tagesübersicht prüfen', text: `${Math.floor(offen / 60)}:${String(offen % 60).padStart(2, '0')} h erfasst, noch nicht bestätigt.`, aktion: 'uebersicht' });
      }
    }
  }

  // Einmal pro Tag: Aufbewahrungsfrist anwenden und Sicherung anlegen.
  #wartung() {
    const tag = isoTag(this.jetzt());
    if (this.gewarteterTag === tag) return;
    this.gewarteterTag = tag;
    try {
      this.speicher.aufraeumen(this.speicher.einstellungen().aufbewahrungTage, this.jetzt());
      if (this.sicherungsOrdner) this.speicher.sichern(this.sicherungsOrdner, tag);
    } catch (err) {
      console.error('Zeiterfassung: Wartung fehlgeschlagen:', err.message);
    }
  }

  status() {
    return {
      agent: !!this.agent,
      agentLaeuft: !!this.agent?.laeuft,
      agentBereit: this.agentBereit,
      beendetVomBenutzer: this.beendetVomBenutzer,
      pausiert: this.pausiert,
      kontext: this.kontext,
      letzteAbfrage: this.letzteAbfrage,
      inaktiv: !!this.segmentierer.inaktiv,
      einstellungen: this.speicher.einstellungen(),
      offeneInaktivitaet: this.speicher.offeneInaktivitaet(this.segmentierer.optionen.inaktivGrenzeMs),
    };
  }
}

export { ErfassungsDienst, oeffneEdgeFenster, isoTag };
