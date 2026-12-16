'use strict';
/* Vergleicht kern/csv.js und kern/import.js mit Python (tests/python/csv_gegen.py): csv-Modul, Decimal, datetime. */
const test = require('node:test');
const assert = require('node:assert/strict');
const { spawnSync } = require('node:child_process');
const path = require('node:path');
const kern = require('../kern');

const py = (args, eingabe) => {
  const p = spawnSync('python', ['-I', path.join(__dirname, 'python', 'csv_gegen.py'), ...args], { encoding: 'utf8', input: eingabe, maxBuffer: 50e6 });
  assert.equal(p.status, 0, p.stderr);
  return JSON.parse(p.stdout);
};
/* Python liest stdin unter Windows nicht als UTF-8: darum nur ASCII-JSON senden (Umlaute als \\uXXXX) */
const ascii = o => JSON.stringify(o).replace(/[\u0080-\uffff]/g, c => '\\u' + c.charCodeAt(0).toString(16).padStart(4, '0'));
const F = { csv: [], betrag: [], datum: [] };

test('CSV lesen: von Python geschriebene Dateien werden gleich gelesen', () => {
  const d = py(['erzeuge', '200']);
  Object.assign(F, d);
  const abw = [];
  d.csv.forEach((f, i) => {
    const l = kern.leseCsv(f.csv);
    if (!l.ok) { abw.push(`${i}: ${l.fehler}`); return; }
    if (JSON.stringify(l.zeilen) !== JSON.stringify(f.zeilen)) abw.push(`${i}: ${JSON.stringify(l.zeilen)} statt ${JSON.stringify(f.zeilen)}`);
  });
  assert.deepEqual(abw.slice(0, 5), []);
  console.log(`CSV-Gegenrechnung (Lesen): ${d.csv.length} Dateien, 0 Abweichungen.`);
});

test('CSV schreiben: Python liest, was Node schreibt (mit Schutz vor Formeln)', () => {
  const faelle = F.csv.length ? F.csv : py(['erzeuge', '200']).csv;
  const geschrieben = faelle.map(f => ({ csv: kern.schreibeCsv(f.zeilen, { bom: faelle.indexOf(f) % 2 === 0 }) }));
  const gelesen = py(['lies'], ascii(geschrieben));
  const GEFAEHRLICH = /^[=+\-@\t\r\n]/;
  const abw = [];
  faelle.forEach((f, i) => {
    const erwartet = f.zeilen.map(z => z.map(w => (GEFAEHRLICH.test(w) ? "'" + w : w)));
    if (JSON.stringify(gelesen[i]) !== JSON.stringify(erwartet)) abw.push(`${i}: ${JSON.stringify(gelesen[i])} statt ${JSON.stringify(erwartet)}`);
    /* und Node liest seine eigene Datei wieder zurück */
    const zurueck = kern.leseCsv(geschrieben[i].csv);
    if (!zurueck.ok || JSON.stringify(zurueck.zeilen) !== JSON.stringify(f.zeilen)) abw.push(`${i}: Hin und zurück ergibt etwas anderes`);
  });
  assert.deepEqual(abw.slice(0, 5), []);
  const formeln = faelle.flatMap(f => f.zeilen.flat()).filter(w => GEFAEHRLICH.test(w)).length;
  console.log(`CSV-Gegenrechnung (Schreiben): ${faelle.length} Dateien, ${formeln} Felder mit Formelzeichen geschützt, 0 Abweichungen.`);
});

test('Beträge und Datum: gleiche Ergebnisse wie Python (Decimal, datetime)', () => {
  const abw = [];
  let gueltigB = 0; let ungueltigB = 0; let gueltigD = 0; let ungueltigD = 0;
  for (const f of F.betrag) {
    const r = kern.betragZuCent(f.text);
    const ist = r.ok ? r.cent : null;
    if (ist !== f.erwartet) abw.push(`Betrag "${f.text}": ${ist} statt ${f.erwartet}`);
    if (f.erwartet === null) ungueltigB++; else gueltigB++;
  }
  for (const f of F.datum) {
    const r = kern.datumNormal(f.text);
    const ist = r.ok ? r.datum : null;
    if (ist !== f.erwartet) abw.push(`Datum "${f.text}": ${ist} statt ${f.erwartet}`);
    if (f.erwartet === null) ungueltigD++; else gueltigD++;
  }
  assert.deepEqual(abw.slice(0, 8), []);
  assert.ok(gueltigB > 100 && ungueltigB > 20 && gueltigD > 50 && ungueltigD > 50, 'Zufallsfälle müssen beide Seiten treffen');
  console.log(`Betrag/Datum-Gegenrechnung: ${F.betrag.length} Beträge (${gueltigB} gültig, ${ungueltigB} ungültig), ${F.datum.length} Datumsangaben (${gueltigD} gültig, ${ungueltigD} ungültig), 0 Abweichungen.`);
});
