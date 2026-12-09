// Kurze Bestaetigung ("Gespeichert") fuer das ganze Tool. Jede Komponente kann zeigeToast() rufen;
// die Schreibzugriffe auf Supabase (lib/supabaseClient.js) melden sich automatisch.
const EREIGNIS = 'am-toast';

function zeigeToast(text, art = 'ok') {
  window.dispatchEvent(new CustomEvent(EREIGNIS, { detail: { text, art } }));
}

function aufToastHoeren(fn) {
  const h = (e) => fn(e.detail);
  window.addEventListener(EREIGNIS, h);
  return () => window.removeEventListener(EREIGNIS, h);
}

export { zeigeToast, aufToastHoeren };
