import { createClient } from '@supabase/supabase-js';
import { zeigeToast } from './toast.js';

const supabaseUrl = import.meta.env.VITE_SUPABASE_URL;
const supabaseAnonKey = import.meta.env.VITE_SUPABASE_ANON_KEY;

if (!supabaseUrl || !supabaseAnonKey) {
  throw new Error(
    'VITE_SUPABASE_URL und VITE_SUPABASE_ANON_KEY müssen gesetzt sein (.env.local anlegen, siehe .env.local.example).',
  );
}

// Bestaetigung nach jeder erfolgreichen Aenderung ("Gespeichert", "Gelöscht", "E-Mail gesendet"):
// einheitlich im ganzen Tool, ohne dass jede Stelle selbst daran denken muss. Nur wenn kurz vorher
// eine Eingabe des Menschen war (Klick, Taste) -- Hintergrund-Schreibzugriffe bleiben still.
// Mehrere Zugriffe einer Aktion werden zu einer Meldung zusammengefasst.
const INTERAKTION_MS = 10000;
let letzteEingabe = 0;
if (typeof window !== 'undefined') {
  for (const ereignis of ['pointerdown', 'keydown', 'submit']) {
    window.addEventListener(ereignis, () => { letzteEingabe = Date.now(); }, { capture: true, passive: true });
  }
}

let sammler = null; // { arten: Set, timer }
function aenderungMelden(art) {
  if (!sammler) {
    sammler = { arten: new Set(), timer: setTimeout(() => {
      const { arten } = sammler;
      sammler = null;
      if (arten.has('mail')) zeigeToast('E-Mail gesendet');
      else if (arten.size === 1 && arten.has('loeschen')) zeigeToast('Gelöscht');
      else zeigeToast('Gespeichert');
    }, 400) };
  }
  sammler.arten.add(art);
}

function artVon(url, methode) {
  if (/\/functions\/v1\/send-mail/.test(url)) return methode === 'POST' ? 'mail' : null;
  if (!/\/rest\/v1\//.test(url) || /\/rest\/v1\/rpc\//.test(url)) return null;
  if (methode === 'DELETE') return 'loeschen';
  if (['POST', 'PATCH', 'PUT'].includes(methode)) return 'speichern';
  return null;
}

function meldendesFetch(url, optionen = {}) {
  const adresse = typeof url === 'string' ? url : url.url;
  const methode = String(optionen.method ?? (typeof url === 'object' ? url.method : 'GET') ?? 'GET').toUpperCase();
  const art = artVon(adresse, methode);
  return fetch(url, optionen).then((antwort) => {
    if (art && antwort.ok && Date.now() - letzteEingabe < INTERAKTION_MS) aenderungMelden(art);
    return antwort;
  });
}

export const supabase = createClient(supabaseUrl, supabaseAnonKey, { global: { fetch: meldendesFetch } });
