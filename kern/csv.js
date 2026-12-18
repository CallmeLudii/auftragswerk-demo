'use strict';
/*
  CSV lesen und schreiben. Rein: kein Dateizugriff, kein Netz, keine Uhr.

  Lesen: Trenner Semikolon, Komma oder Tabulator wird aus der ersten Zeile erkannt. Felder in "..." dürfen
  den Trenner, Anführungszeichen ("" = ein Zeichen) und Zeilenumbrüche enthalten. Eine BOM am Anfang wird entfernt.
  Schreiben: Trenner Semikolon (deutsches Excel), Zeilenende CRLF, auf Wunsch mit BOM.

  Schutz vor Formel-Einschleusung (CSV-Injection): Beginnt ein Text mit = + - @ Tab oder Zeilenumbruch, würde
  Excel ihn als Formel ausführen. Beim Schreiben wird dann ein ' vorangestellt, beim Lesen wieder entfernt.
*/
const MAX_ZEILEN = 5000;
const MAX_SPALTEN = 50;
const GEFAEHRLICH = /^[=+\-@\t\r\n]/;

function erkenneTrenner(text) {
  const zaehler = { ';': 0, ',': 0, '\t': 0 };
  let inAnf = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (c === '"') inAnf = !inAnf;
    else if (!inAnf) {
      if (c === '\n' || c === '\r') break;
      if (c in zaehler) zaehler[c]++;
    }
  }
  let best = ';';
  for (const t of [';', ',', '\t']) if (zaehler[t] > zaehler[best]) best = t;
  return best;
}

const entschuetze = s => (s.length > 1 && s[0] === "'" && GEFAEHRLICH.test(s[1]) ? s.slice(1) : s);

/* Gibt { ok: true, zeilen: [[...]], trenner } oder { ok: false, fehler } zurück. Leere Zeilen werden übersprungen. */
function leseCsv(text) {
  if (typeof text !== 'string') return { ok: false, fehler: 'Der Inhalt ist kein Text.' };
  const t = text.replace(/^\uFEFF/, '');
  if (t.trim() === '') return { ok: false, fehler: 'Die Datei ist leer.' };
  const trenner = erkenneTrenner(t);
  const zeilen = [];
  let feld = '';
  let zeile = [];
  let inAnf = false;
  let feldStart = true; /* noch kein Zeichen im Feld gelesen */
  let istAngefuehrt = false;
  const feldEnde = () => { zeile.push(entschuetze(feld)); feld = ''; feldStart = true; istAngefuehrt = false; };
  const zeileEnde = () => {
    feldEnde();
    if (!(zeile.length === 1 && zeile[0].trim() === '')) zeilen.push(zeile);
    zeile = [];
  };
  for (let i = 0; i < t.length; i++) {
    const c = t[i];
    if (inAnf) {
      if (c === '"') {
        if (t[i + 1] === '"') { feld += '"'; i++; } else inAnf = false;
      } else feld += c;
      continue;
    }
    if (c === '"' && feldStart) { inAnf = true; istAngefuehrt = true; feldStart = false; continue; }
    if (c === trenner) { feldEnde(); continue; }
    if (c === '\r' || c === '\n') {
      if (c === '\r' && t[i + 1] === '\n') i++;
      zeileEnde();
      if (zeilen.length > MAX_ZEILEN) return { ok: false, fehler: `Mehr als ${MAX_ZEILEN} Zeilen.` };
      continue;
    }
    feld += c;
    feldStart = false;
  }
  if (inAnf) return { ok: false, fehler: 'Ein Anführungszeichen wurde nicht geschlossen.' };
  if (feld !== '' || zeile.length > 0 || istAngefuehrt) zeileEnde();
  if (zeilen.length > MAX_ZEILEN) return { ok: false, fehler: `Mehr als ${MAX_ZEILEN} Zeilen.` };
  if (zeilen.some(z => z.length > MAX_SPALTEN)) return { ok: false, fehler: `Mehr als ${MAX_SPALTEN} Spalten.` };
  return { ok: true, zeilen, trenner };
}

function zelle(wert, trenner) {
  let s = wert === null || wert === undefined ? '' : String(wert);
  if (GEFAEHRLICH.test(s)) s = "'" + s;
  if (s.includes(trenner) || /["\r\n]/.test(s) || s !== s.trim()) s = '"' + s.replace(/"/g, '""') + '"';
  return s;
}

function schreibeCsv(zeilen, { trenner = ';', bom = false } = {}) {
  return (bom ? '\uFEFF' : '') + zeilen.map(z => z.map(w => zelle(w, trenner)).join(trenner) + '\r\n').join('');
}

module.exports = { MAX_ZEILEN, leseCsv, schreibeCsv };
