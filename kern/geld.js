'use strict';
/*
  Zahlen und Geld im Kern.
  - Geld immer in ganzen Cent.
  - Alle Rundungen mit ganzen Zahlen, kaufmännisch (ab 0,5 wird aufgerundet). So gibt es keine Fließkomma-Fehler.
  - Kein Dateizugriff, kein Netz, keine Uhr.
*/

/* Teilt zwei ganze Zahlen und rundet kaufmännisch. Nur nicht negative Zähler, Nenner größer 0. */
function teileGerundet(zaehler, nenner) {
  if (!Number.isSafeInteger(zaehler) || !Number.isSafeInteger(nenner) || zaehler < 0 || nenner <= 0 ||
      !Number.isSafeInteger(2 * zaehler + nenner) || !Number.isSafeInteger(2 * nenner)) {
    throw new RangeError('teileGerundet: nur ganze, nicht negative Zahlen im sicheren Bereich.');
  }
  const a = 2 * zaehler + nenner;
  const b = 2 * nenner;
  let q = Math.floor(a / b);
  while (q * b > a) q--;
  while ((q + 1) * b <= a) q++;
  return q;
}

/*
  Liest eine Dezimalzahl als ganze Zahl mit festen Nachkommastellen, zum Beispiel "4,5" mit 2 Stellen = 450.
  Komma oder Punkt. Mehr Nachkommastellen als erlaubt werden abgelehnt, nicht stillschweigend gerundet.
  Gibt {wert} oder {fehler} zurück.
*/
function zahlSkaliert(eingabe, stellen) {
  let s;
  if (typeof eingabe === 'number') s = Number.isFinite(eingabe) ? String(eingabe) : '';
  else s = eingabe === undefined || eingabe === null ? '' : String(eingabe).trim();
  if (s === '') return { fehler: 'fehlt' };
  s = s.replace(',', '.');
  if (s.startsWith('-')) return { fehler: 'darf nicht negativ sein' };
  const m = /^(\d+)(?:\.(\d+))?$/.exec(s);
  if (!m) return { fehler: 'ist keine Zahl' };
  const nach = (m[2] || '').replace(/0+$/, '');
  if (nach.length > stellen) return { fehler: `hat mehr als ${stellen} Nachkommastellen` };
  const wert = Number(m[1] + (nach + '0'.repeat(stellen)).slice(0, stellen));
  if (!Number.isSafeInteger(wert)) return { fehler: 'ist zu groß' };
  return { wert };
}

/* Cent als Text, zum Beispiel 123456 -> "1.234,56 €" */
function formatEuro(cent) {
  if (!Number.isSafeInteger(cent)) throw new RangeError('formatEuro: ganze Cent erwartet.');
  const a = Math.abs(cent);
  const euro = String(Math.floor(a / 100)).replace(/\B(?=(\d{3})+(?!\d))/g, '.');
  return (cent < 0 ? '-' : '') + euro + ',' + String(a % 100).padStart(2, '0') + ' €';
}

module.exports = { teileGerundet, zahlSkaliert, formatEuro };
