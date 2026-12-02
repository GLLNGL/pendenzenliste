// Automatische Zeiterfassung -- reine Logik ohne Datenbank und ohne Windows-Zugriff.
//
// Der Agent meldet alle paar Sekunden eine "Abfrage": welches Fenster im Vordergrund ist und
// wie lange die letzte Eingabe (Maus/Tastatur) her ist. Der Segmentierer macht daraus
// Aktivitaetsabschnitte (gleiches Programm + gleicher Fenstertitel am Stueck) und
// Inaktivitaeten (keine Eingabe laenger als die Grenze, Schlaf, Sperre, Dienst gestoppt).
//
// Grundsaetze:
//  - Es gibt immer nur ein Vordergrundfenster -> nie zwei Abschnitte gleichzeitig.
//  - Inaktivitaet zaehlt nie als Arbeitszeit: der laufende Abschnitt endet beim letzten
//    Tastendruck/Mausklick, nicht erst bei Erreichen der Grenze.
//  - Eine Luecke zwischen zwei Abfragen (Ruhezustand, Absturz, Neustart) wird als
//    Inaktivitaet behandelt, nie als Arbeit.
//  - Ausgeschlossene Programme/Titel werden ohne Titel erfasst (nur "Ausgeschlossen").

const STANDARD_OPTIONEN = {
  inaktivGrenzeMs: 5 * 60 * 1000,
  lueckeMs: 60 * 1000,
  ausgeschlossen: [], // Muster: Programmname oder Titelteil (Gross-/Kleinschreibung egal), '/regex/'
};

const SPERRE = /^(LockApp|LogonUI)$/i;

function musterPasst(muster, text) {
  if (!muster || !text) return false;
  const m = String(muster).trim();
  if (m.length > 2 && m.startsWith('/') && m.lastIndexOf('/') > 0) {
    try {
      const ende = m.lastIndexOf('/');
      return new RegExp(m.slice(1, ende), m.slice(ende + 1) || 'i').test(text);
    } catch {
      return false;
    }
  }
  return String(text).toLowerCase().includes(m.toLowerCase());
}

function istAusgeschlossen(abfrage, ausgeschlossen) {
  return (ausgeschlossen ?? []).some((m) => musterPasst(m, abfrage.programm) || musterPasst(m, abfrage.titel));
}

// Schluessel, an dem ein Fensterwechsel erkannt wird.
function fensterSchluessel(a) {
  return `${(a.programm ?? '').toLowerCase()}|${a.titel ?? ''}`;
}

class Segmentierer {
  constructor(optionen = {}) {
    this.optionen = { ...STANDARD_OPTIONEN, ...optionen };
    this.abschnitt = null; // { start, ende, programm, titel, pfad, ausgeschlossen }
    this.inaktiv = null; // { start }
    this.letzteZeit = null;
    this.pausiert = false;
  }

  setzeOptionen(optionen) {
    this.optionen = { ...this.optionen, ...optionen };
  }

  // Abschnitt bei `zeit` beenden (nie vor seinem Start).
  #beende(zeit, ereignisse) {
    if (!this.abschnitt) return;
    const ende = Math.max(this.abschnitt.start, zeit);
    ereignisse.push({ typ: 'abschnitt_ende', abschnitt: { ...this.abschnitt, ende } });
    this.abschnitt = null;
  }

  #beginneAbschnitt(abfrage, start, ereignisse) {
    const aus = istAusgeschlossen(abfrage, this.optionen.ausgeschlossen);
    this.abschnitt = {
      start,
      ende: start,
      programm: abfrage.programm ?? '',
      titel: aus ? '' : (abfrage.titel ?? ''),
      pfad: aus ? '' : (abfrage.pfad ?? ''),
      ausgeschlossen: aus,
      schluessel: fensterSchluessel(abfrage),
    };
    ereignisse.push({ typ: 'abschnitt_start', abschnitt: { ...this.abschnitt } });
  }

  #beginneInaktiv(start, ereignisse, grund) {
    if (this.inaktiv) return;
    this.inaktiv = { start, grund };
    ereignisse.push({ typ: 'inaktiv_beginn', start, grund });
  }

  #beendeInaktiv(ende, ereignisse) {
    if (!this.inaktiv) return;
    const start = this.inaktiv.start;
    const grund = this.inaktiv.grund;
    this.inaktiv = null;
    if (ende > start) ereignisse.push({ typ: 'inaktiv_ende', start, ende, grund });
  }

  /**
   * Erfassung pausieren / fortsetzen. Waehrend der Pause entstehen weder Abschnitte noch
   * Inaktivitaeten (die Zeit ist schlicht nicht erfasst).
   */
  pausieren(pausiert, zeit) {
    const ereignisse = [];
    if (pausiert && !this.pausiert) {
      this.#beende(zeit, ereignisse);
      // Eine laufende Inaktivitaet endet mit der Pause, wird aber trotzdem gemeldet.
      this.#beendeInaktiv(zeit, ereignisse);
    }
    this.pausiert = pausiert;
    this.letzteZeit = zeit;
    return ereignisse;
  }

  /**
   * Eine Abfrage verarbeiten.
   * @param abfrage { zeit (ms), programm, titel, pfad?, leerlaufMs }
   * @returns Ereignisse in zeitlicher Reihenfolge
   */
  abfrage(abfrage) {
    const ereignisse = [];
    const t = Number(abfrage.zeit);
    const { inaktivGrenzeMs, lueckeMs } = this.optionen;
    const leerlauf = Math.max(0, Number(abfrage.leerlaufMs) || 0);
    // Gesperrter Bildschirm: sofort inaktiv (ab der letzten Eingabe), auch unter der Grenze.
    const gesperrt = SPERRE.test(abfrage.programm ?? '');

    if (this.pausiert) {
      this.letzteZeit = t;
      return ereignisse;
    }

    // Uhr rueckwaerts (Zeitumstellung von Hand, falsche Reihenfolge): ignorieren.
    if (this.letzteZeit != null && t < this.letzteZeit) return ereignisse;

    const letzteEingabe = t - leerlauf;

    // Luecke seit der letzten Abfrage (Ruhezustand, Absturz): bis zur letzten bekannten
    // Abfrage war gearbeitet, danach inaktiv.
    if (this.letzteZeit != null && t - this.letzteZeit > lueckeMs) {
      const luckenBeginn = this.letzteZeit;
      if (this.abschnitt) this.abschnitt.ende = Math.max(this.abschnitt.ende, luckenBeginn);
      this.#beende(luckenBeginn, ereignisse);
      this.#beginneInaktiv(this.inaktiv?.start ?? luckenBeginn, ereignisse, this.inaktiv?.grund ?? 'luecke');
    }
    this.letzteZeit = t;

    if (leerlauf >= inaktivGrenzeMs || gesperrt) {
      // Inaktiv seit der letzten Eingabe. Der laufende Abschnitt endet dort.
      if (!this.inaktiv) {
        const start = Math.max(letzteEingabe, this.abschnitt?.start ?? letzteEingabe);
        this.#beende(start, ereignisse);
        this.#beginneInaktiv(start, ereignisse, gesperrt ? 'gesperrt' : 'leerlauf');
      }
      return ereignisse;
    }

    if (this.inaktiv) {
      // Rueckkehr: Inaktivitaet endet mit der ersten neuen Eingabe.
      const ende = Math.max(this.inaktiv.start, Math.min(t, letzteEingabe));
      this.#beendeInaktiv(ende, ereignisse);
      this.#beginneAbschnitt(abfrage, ende, ereignisse);
      this.abschnitt.ende = t;
      return ereignisse;
    }

    if (!this.abschnitt) {
      this.#beginneAbschnitt(abfrage, t, ereignisse);
      return ereignisse;
    }

    if (this.abschnitt.schluessel !== fensterSchluessel(abfrage)) {
      this.abschnitt.ende = t;
      this.#beende(t, ereignisse);
      this.#beginneAbschnitt(abfrage, t, ereignisse);
      return ereignisse;
    }

    this.abschnitt.ende = t;
    ereignisse.push({ typ: 'abschnitt_weiter', abschnitt: { ...this.abschnitt } });
    return ereignisse;
  }

  /** Beim Herunterfahren: laufenden Abschnitt bzw. Inaktivitaet sauber abschliessen. */
  abschliessen(zeit) {
    const ereignisse = [];
    if (this.abschnitt) this.#beende(Math.min(zeit, this.abschnitt.ende), ereignisse);
    if (this.inaktiv) this.#beendeInaktiv(zeit, ereignisse);
    return ereignisse;
  }
}

export { Segmentierer, musterPasst, istAusgeschlossen, fensterSchluessel, STANDARD_OPTIONEN };
