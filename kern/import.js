'use strict';
/*
  Import und Export von Buchungen als CSV. Rein: kein Dateizugriff, kein Netz, keine Uhr.

  Strenge Regeln, damit nichts still falsch eingelesen wird: Wer einen Betrag oder ein Datum nicht eindeutig
  lesen kann, bekommt einen Fehler mit Zeilennummer. Es wird nie geraten.
  Zeile 1 ist die Kopfzeile, die Zeilennummern in Meldungen zählen wie in Excel (Kopfzeile = Zeile 1).
*/
const { leseCsv, schreibeCsv } = require('./csv');

const MAX_BETRAG_CENT = 1000000000;
const MAX_FEHLER = 50;
const SPALTEN = ['auftragid', 'datum', 'art', 'kategorie', 'betrag', 'beschreibung'];
const PFLICHT = ['datum', 'art', 'kategorie', 'betrag'];

/*
  Erlaubte Betragsformen (nur positive Beträge, ohne Währungszeichen):
    12 | 12,5 | 12,50 | 1234,56 | 1.234,56 | 1.234.567,89 | 12.50 (Punkt mit 1 bis 2 Stellen = Dezimalpunkt)
  Abgelehnt, weil mehrdeutig: 1.234 (Tausendertrenner oder drei Dezimalstellen?), 1,234.56, Minuszeichen, €.
*/
function betragZuCent(text) {
  const s = typeof text === 'string' ? text.trim() : '';
  if (s === '') return { ok: false, fehler: 'Betrag fehlt.' };
  if (/^\d{1,3}\.\d{3}$/.test(s)) return { ok: false, fehler: `Betrag "${s}" ist mehrdeutig (1.234 kann 1234 oder 1,234 heißen). Bitte mit Komma schreiben, zum Beispiel 1.234,00.` };
  let euro; let cent;
  let m;
  if ((m = /^(\d+)(?:,(\d{1,2}))?$/.exec(s))) { euro = m[1]; cent = m[2]; }
  else if ((m = /^(\d{1,3}(?:\.\d{3})+)(?:,(\d{1,2}))?$/.exec(s))) { euro = m[1].replace(/\./g, ''); cent = m[2]; }
  else if ((m = /^(\d+)\.(\d{1,2})$/.exec(s))) { euro = m[1]; cent = m[2]; }
  else return { ok: false, fehler: `Betrag "${s}" ist nicht lesbar. Erlaubt: 12,50 oder 1.234,56 oder 12.50 (ohne Minus, ohne Währungszeichen).` };
  if (euro.length > 10) return { ok: false, fehler: `Betrag "${s}" ist zu groß.` };
  const gesamt = Number(euro) * 100 + Number((cent || '0').padEnd(2, '0'));
  if (gesamt <= 0) return { ok: false, fehler: 'Betrag muss größer als 0 sein.' };
  if (gesamt > MAX_BETRAG_CENT) return { ok: false, fehler: `Betrag "${s}" ist größer als erlaubt (10.000.000 €).` };
  return { ok: true, cent: gesamt };
}

const schaltjahr = j => (j % 4 === 0 && j % 100 !== 0) || j % 400 === 0;
const TAGE_IM_MONAT = [31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
function echtesDatum(j, m, t) {
  if (m < 1 || m > 12 || t < 1 || j < 1900 || j > 2200) return false;
  return t <= (m === 2 && schaltjahr(j) ? 29 : TAGE_IM_MONAT[m - 1]);
}

/* JJJJ-MM-TT oder TT.MM.JJJJ (auch T.M.JJJJ) -> JJJJ-MM-TT */
function datumNormal(text) {
  const s = typeof text === 'string' ? text.trim() : '';
  let j; let mo; let t;
  let m;
  if ((m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s))) { j = +m[1]; mo = +m[2]; t = +m[3]; }
  else if ((m = /^(\d{1,2})\.(\d{1,2})\.(\d{4})$/.exec(s))) { t = +m[1]; mo = +m[2]; j = +m[3]; }
  else return { ok: false, fehler: `Datum "${s}" ist nicht lesbar. Erlaubt: 2026-12-31 oder 31.12.2026.` };
  if (!echtesDatum(j, mo, t)) return { ok: false, fehler: `Datum "${s}" gibt es nicht.` };
  return { ok: true, datum: `${String(j).padStart(4, '0')}-${String(mo).padStart(2, '0')}-${String(t).padStart(2, '0')}` };
}

/*
  Liest eine Buchungs-CSV für einen Auftrag.
  Spalten: datum, art (einnahme|ausgabe), kategorie, betrag, optional beschreibung und auftragId
  (auftragId muss, falls vorhanden, die Nummer des Auftrags sein).
  Gibt { ok: true, zeilen: [{ zeile, datum, art, kategorie, betragCent, beschreibung }] } oder { ok: false, fehler: [...] } zurück.
*/
function buchungenAusCsv(text, { auftragId } = {}) {
  const gelesen = leseCsv(text);
  if (!gelesen.ok) return { ok: false, fehler: [gelesen.fehler] };
  const [kopfRoh, ...daten] = gelesen.zeilen;
  const kopf = kopfRoh.map(k => k.trim().toLowerCase());
  const fehler = [];
  for (const k of kopf) if (!SPALTEN.includes(k)) fehler.push(`Kopfzeile: unbekannte Spalte "${k}". Erlaubt: datum, art, kategorie, betrag, beschreibung, auftragId.`);
  if (new Set(kopf).size !== kopf.length) fehler.push('Kopfzeile: eine Spalte kommt doppelt vor.');
  for (const p of PFLICHT) if (!kopf.includes(p)) fehler.push(`Kopfzeile: Spalte "${p}" fehlt.`);
  if (fehler.length) return { ok: false, fehler };
  if (daten.length === 0) return { ok: false, fehler: ['Es gibt keine Buchungszeilen unter der Kopfzeile.'] };
  const spalte = n => kopf.indexOf(n);
  const zeilen = [];
  daten.forEach((z, i) => {
    const nr = i + 2;
    const f = [];
    if (z.length !== kopf.length) { fehler.push(`Zeile ${nr}: ${z.length} Felder, erwartet ${kopf.length}.`); return; }
    const wert = n => (spalte(n) < 0 ? '' : z[spalte(n)].trim());
    const d = datumNormal(wert('datum')); if (!d.ok) f.push(d.fehler);
    const art = wert('art').toLowerCase();
    if (art !== 'einnahme' && art !== 'ausgabe') f.push(`Art "${wert('art')}" ist nicht erlaubt. Erlaubt: einnahme oder ausgabe.`);
    const kategorie = wert('kategorie');
    if (kategorie === '') f.push('Kategorie fehlt.'); else if (kategorie.length > 60) f.push('Kategorie ist länger als 60 Zeichen.');
    const b = betragZuCent(wert('betrag')); if (!b.ok) f.push(b.fehler);
    const beschreibung = wert('beschreibung');
    if (beschreibung.length > 500) f.push('Beschreibung ist länger als 500 Zeichen.');
    if (spalte('auftragid') >= 0 && wert('auftragid') !== '' && auftragId !== undefined && wert('auftragid') !== String(auftragId)) {
      f.push(`auftragId ${wert('auftragid')} passt nicht zum Auftrag ${auftragId}.`);
    }
    if (f.length) { for (const x of f) fehler.push(`Zeile ${nr}: ${x}`); return; }
    zeilen.push({ zeile: nr, datum: d.datum, art, kategorie, betragCent: b.cent, beschreibung: beschreibung || null });
  });
  if (fehler.length) return { ok: false, fehler: fehler.slice(0, MAX_FEHLER).concat(fehler.length > MAX_FEHLER ? [`… und ${fehler.length - MAX_FEHLER} weitere Fehler.`] : []) };
  return { ok: true, zeilen };
}

const centText = c => `${Math.floor(c / 100)},${String(c % 100).padStart(2, '0')}`;

/* Buchungen als CSV mit BOM (öffnet in Excel mit richtigen Umlauten). Beträge mit Komma, immer positiv, Art steht in "art". */
function buchungenCsv(buchungen) {
  const zeilen = [['auftragId', 'datum', 'art', 'kategorie', 'betrag', 'beschreibung']];
  for (const b of buchungen) zeilen.push([b.auftragId, b.datum, b.art, b.kategorie, centText(b.betragCent), b.beschreibung]);
  return schreibeCsv(zeilen, { bom: true });
}

module.exports = { MAX_BETRAG_CENT, betragZuCent, datumNormal, buchungenAusCsv, buchungenCsv, centText };
