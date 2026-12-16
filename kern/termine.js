'use strict';
/*
  Terminregeln. Rein: kein Dateizugriff, kein Netz, keine Uhr.

  Zeitformat: "JJJJ-MM-TTTHH:MM", Ortszeit des Betriebs, ohne Zeitzone (Annahme E31).
  Zwei Termine überschneiden sich, wenn A beginnt, bevor B endet, und B beginnt, bevor A endet.
  Wer um 12:00 aufhört, darf um 12:00 woanders anfangen (Berühren ist keine Überschneidung).
*/
const ZEIT = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})$/;

const schaltjahr = j => (j % 4 === 0 && j % 100 !== 0) || j % 400 === 0;
const tageImMonat = (j, m) => [31, schaltjahr(j) ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31][m - 1];

/* Tage seit 1970-01-01 für ein Datum im gregorianischen Kalender (Verfahren von Howard Hinnant, ohne Date-Objekt). */
function tageSeit1970(j, m, t) {
  const y = m <= 2 ? j - 1 : j;
  const era = Math.floor(y / 400);
  const yoe = y - era * 400;
  const doy = Math.floor((153 * (m + (m > 2 ? -3 : 9)) + 2) / 5) + t - 1;
  const doe = yoe * 365 + Math.floor(yoe / 4) - Math.floor(yoe / 100) + doy;
  return era * 146097 + doe - 719468;
}

/* Gibt Minuten seit 1970-01-01 (Ortszeit, ohne Zeitzone) oder null, wenn die Angabe kein echter Zeitpunkt ist. */
function zeitInMinuten(s) {
  const m = typeof s === 'string' ? ZEIT.exec(s) : null;
  if (!m) return null;
  const [, j, mo, t, h, mi] = m.map(Number);
  if (h > 23 || mi > 59 || mo < 1 || mo > 12 || t < 1 || t > tageImMonat(j, mo)) return null;
  return tageSeit1970(j, mo, t) * 1440 + h * 60 + mi;
}

/* Prüft Beginn und Ende. Gibt eine Liste von Fehlertexten zurück (leer = in Ordnung). */
function pruefeZeitraum(beginn, ende) {
  const fehler = [];
  const b = zeitInMinuten(beginn);
  const e = zeitInMinuten(ende);
  if (b === null) fehler.push(`beginn: "${beginn}" ist kein gültiger Zeitpunkt (erwartet JJJJ-MM-TTTHH:MM).`);
  if (e === null) fehler.push(`ende: "${ende}" ist kein gültiger Zeitpunkt (erwartet JJJJ-MM-TTTHH:MM).`);
  if (b !== null && e !== null) {
    if (e <= b) fehler.push('ende muss nach beginn liegen.');
    else if (e - b > 14 * 24 * 60) fehler.push('Ein Termin darf höchstens 14 Tage dauern.');
  }
  return fehler;
}

function ueberschneidet(a, b) {
  return zeitInMinuten(a.beginn) < zeitInMinuten(b.ende) && zeitInMinuten(b.beginn) < zeitInMinuten(a.ende);
}

/*
  neu: { id?, beginn, ende, personIds: [..] }
  vorhandene: [{ id, titel, beginn, ende, personIds: [..] }]
  Gibt für jede Person und jeden überschneidenden Termin einen Eintrag zurück, sortiert nach Person und Termin.
  Ein Termin kollidiert nie mit sich selbst (gleiche id).
*/
function findeDoppelbelegungen(neu, vorhandene) {
  const treffer = [];
  for (const v of vorhandene) {
    if (neu.id !== undefined && v.id === neu.id) continue;
    if (!ueberschneidet(neu, v)) continue;
    for (const p of neu.personIds) if (v.personIds.includes(p)) treffer.push({ personId: p, terminId: v.id, titel: v.titel, beginn: v.beginn, ende: v.ende });
  }
  return treffer.sort((x, y) => x.personId - y.personId || x.terminId - y.terminId);
}

/* ---------- Kalenderdatei (iCalendar, RFC 5545) ---------- */
function icsText(s) {
  return String(s).replace(/\\/g, '\\\\').replace(/;/g, '\\;').replace(/,/g, '\\,').replace(/\r\n|\r|\n/g, '\\n');
}

/* Zeilen länger als 75 Byte werden gefaltet (Fortsetzung beginnt mit einem Leerzeichen). Nie mitten in einem UTF-8-Zeichen. */
function falte(zeile) {
  const teile = [];
  let aktuell = '';
  let bytes = 0;
  let grenze = 75;
  for (const zeichen of zeile) {
    const n = Buffer.byteLength(zeichen);
    if (bytes + n > grenze) { teile.push(aktuell); aktuell = ' '; bytes = 1; grenze = 75; }
    aktuell += zeichen;
    bytes += n;
  }
  teile.push(aktuell);
  return teile.join('\r\n');
}

const kompakt = s => s.replace(/[-:]/g, '');

/*
  termine: [{ id, titel, beginn, ende, auftragTitel, einsatzOrt, personen: [name, ..] }]
  stempel: Zeitpunkt der Erstellung als "JJJJ-MM-TTTHH:MM:SSZ" (kommt von außen, der Kern hat keine Uhr)
*/
function kalenderText(termine, stempel) {
  const zeilen = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Auftragswerk//Terminplan//DE', 'CALSCALE:GREGORIAN', 'METHOD:PUBLISH', 'X-WR-CALNAME:Auftragswerk'];
  const dtstamp = kompakt(stempel);
  for (const t of termine) {
    const teile = [t.auftragTitel, t.personen.length ? `Personen: ${t.personen.join(', ')}` : 'Niemand zugewiesen'];
    zeilen.push('BEGIN:VEVENT', `UID:termin-${t.id}@auftragswerk.local`, `DTSTAMP:${dtstamp}`,
      `DTSTART:${kompakt(t.beginn)}00`, `DTEND:${kompakt(t.ende)}00`, `SUMMARY:${icsText(t.titel)}`,
      `DESCRIPTION:${icsText(teile.join('\n'))}`);
    if (t.einsatzOrt) zeilen.push(`LOCATION:${icsText(t.einsatzOrt)}`);
    zeilen.push('END:VEVENT');
  }
  zeilen.push('END:VCALENDAR');
  return zeilen.map(falte).join('\r\n') + '\r\n';
}

module.exports = { zeitInMinuten, pruefeZeitraum, ueberschneidet, findeDoppelbelegungen, kalenderText };
