// Kurzer Text fuer den Detailrapport aus den internen Details (ohne KI): erste Zeile bzw. erster Satz,
// auf eine Zeile gekuerzt. Ohne Details bleibt der Titel der Pendenz.
function kurztextLokal(details, titel = '', max = 90) {
  const roh = String(details ?? '').trim();
  if (!roh) return String(titel ?? '').trim();
  const zeile = roh.split(/\n+/)[0].replace(/^[-*•\s]+/, '').trim();
  const satz = zeile.split(/(?<=[.!?])\s+/)[0].replace(/[.;:,]+$/, '');
  if (satz.length <= max) return satz;
  const kurz = satz.slice(0, max);
  return `${kurz.slice(0, kurz.lastIndexOf(' ') > 40 ? kurz.lastIndexOf(' ') : max)} …`;
}

export { kurztextLokal };
