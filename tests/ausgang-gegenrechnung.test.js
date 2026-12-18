'use strict';
/* Vergleicht den Ausgang mit Python (tests/python/ausgang_gegen.py): Signatur, Prüfung beim Empfänger, Wiederholungsplan, CSV-Datei. */
const test = require('node:test');
const assert = require('node:assert/strict');
const { spawnSync } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const crypto = require('node:crypto');
const { starte, starteEmpfaenger } = require('./api-helfer');
const { signiere } = require('../server/signatur');
const kern = require('../kern');

const SKRIPT = path.join(__dirname, 'python', 'ausgang_gegen.py');
const py = (args, eingabe) => {
  const p = spawnSync('python', ['-I', SKRIPT, ...args], { encoding: 'utf8', input: eingabe, maxBuffer: 50e6 });
  assert.equal(p.status, 0, p.stderr);
  return JSON.parse(p.stdout);
};
/* Python liest stdin unter Windows nicht als UTF-8: nur ASCII-JSON senden (Umlaute als \uXXXX) */
const ascii = o => JSON.stringify(o).replace(/[\u0080-￿]/g, c => '\\u' + c.charCodeAt(0).toString(16).padStart(4, '0'));
const GEHEIM = 'gegenrechnung-geheimnis-gegenrechnung-1234';
const START_MS = Date.UTC(2026, 2, 1, 8, 0, 0);

/* Zufallsinhalt mit festem Startwert, damit ein Fehlschlag sich wiederholen lässt */
function zufall(startwert) {
  let s = startwert >>> 0;
  return () => { s = (Math.imul(s, 1664525) + 1013904223) >>> 0; return s / 4294967296; };
}
const ALPHABET = ['a', 'Z', '0', ' ', '"', ',', ';', '\n', '\r\n', '{', '}', 'ä', 'ö', 'ü', 'ß', 'é', '€', '日', '本', '😀', '=', "'", '\\', '/'];

test('Signatur: 300 zufällige Inhalte und Geheimnisse, Node und Python rechnen gleich', () => {
  const z = zufall(9);
  const faelle = [];
  for (let i = 0; i < 300; i++) {
    let roh = '';
    const n = Math.floor(z() * 60);
    for (let j = 0; j < n; j++) roh += ALPHABET[Math.floor(z() * ALPHABET.length)];
    const geheimnis = Array.from({ length: 32 + Math.floor(z() * 40) }, () => ALPHABET[Math.floor(z() * ALPHABET.length)]).join('');
    faelle.push({ geheimnis, zeitstempel: String(1700000000 + Math.floor(z() * 100000000)), roh });
  }
  faelle.push({ geheimnis: GEHEIM, zeitstempel: '1772352000', roh: '' });
  const pyErg = py(['signatur'], ascii(faelle));
  const abw = faelle.map((f, i) => (signiere(f.geheimnis, f.zeitstempel, f.roh) === pyErg[i] ? null : i)).filter(i => i !== null);
  assert.deepEqual(abw.slice(0, 5), []);
  console.log(`Signatur-Gegenrechnung: ${faelle.length} Fälle (mit Umlauten, Emoji, Zeilenumbrüchen), 0 Abweichungen.`);
});

test('Empfang: echte gesendete Anfragen werden von einem Python-Empfänger angenommen, veränderte abgelehnt', async () => {
  const emp = await starteEmpfaenger();
  const zeit = { ms: START_MS };
  const t = await starte({ ausgangConfig: { ziele: [{ name: 'n8n', typ: 'webhook', url: emp.url, geheimnis: GEHEIM, ereignisse: ['*'] }] }, uhr: () => zeit.ms });
  try {
    for (let i = 0; i < 30; i++) {
      const r = await t.aufruf('POST', '/anfragen', { rolle: 'erfassen', body: { betreff: `Anfrage ${i}`, quelle: 'manuell' } });
      assert.equal(r.status, 201);
      zeit.ms += 7000;                      /* jeder Zeitstempel ist ein anderer */
      await t.app.ausgang.verarbeite();
    }
    assert.equal(emp.anfragen.length, 30);
    const jetzt = zeit.ms / 1000;
    const echt = emp.anfragen.map(a => ({ geheimnis: GEHEIM, headers: a.headers, body: a.body, jetzt }));
    assert.equal(new Set(emp.anfragen.map(a => a.headers['x-auftragswerk-signatur'])).size, 30, 'jede Signatur ist anders');
    const ok = py(['empfang'], ascii(echt));
    /* die ältesten sind beim Prüfen schon über 5 Minuten alt (30 x 7 s = 210 s: noch nicht). Alle müssen durchgehen. */
    assert.deepEqual(ok.filter(x => !x), []);
    /* Veränderungen: Inhalt, Geheimnis, Zeitstempel zu alt, Signatur kaputt */
    const falsch = [
      { ...echt[0], body: echt[0].body.replace('anfrage.angelegt', 'anfrage.angelegT') },
      { ...echt[1], body: echt[1].body + ' ' },
      { ...echt[2], geheimnis: GEHEIM + 'x' },
      { ...echt[3], jetzt: jetzt + 301 + 30 * 7 },
      { ...echt[4], jetzt: jetzt - 100000 },
      { ...echt[5], headers: { ...echt[5].headers, 'x-auftragswerk-signatur': echt[5].headers['x-auftragswerk-signatur'].slice(0, -1) + (echt[5].headers['x-auftragswerk-signatur'].endsWith('0') ? '1' : '0') } },
      { ...echt[6], headers: { ...echt[6].headers, 'x-auftragswerk-signatur': echt[6].headers['x-auftragswerk-signatur'].replace('sha256=', '') } },
      { ...echt[7], headers: { ...echt[7].headers, 'x-auftragswerk-zeitstempel': String(Number(echt[7].headers['x-auftragswerk-zeitstempel']) + 1) } }
    ];
    const abgelehnt = py(['empfang'], ascii(falsch));
    assert.deepEqual(abgelehnt, falsch.map(() => false));
    console.log(`Empfangs-Gegenrechnung: 30 echte Anfragen angenommen, ${falsch.length} veränderte abgelehnt (Python).`);
  } finally { await t.stop(); await emp.stop(); }
});

test('Wiederholungsplan: Python-Werte, Summe und Höchstzahl stimmen', () => {
  const p = py(['plan']);
  assert.deepEqual([1, 2, 3, 4, 5].map(kern.naechsterVersuchMs), p.pausenMs);
  assert.equal(kern.PAUSEN_SEKUNDEN.reduce((a, b) => a + b, 0), p.summeSekunden);
  assert.equal(kern.MAX_VERSUCHE, p.maxVersuche);
  assert.equal(kern.naechsterVersuchMs(p.maxVersuche), null);
  console.log(`Plan-Gegenrechnung: Pausen ${p.pausenMs.map(x => x / 60000).join(', ')} Minuten, Summe ${p.summeSekunden} s, ${p.maxVersuche} Versuche.`);
});

test('CSV-Ablage: Python liest die Datei mit dem csv-Modul wie erwartet (mit Anführungszeichen im JSON-Feld)', async () => {
  const ordner = fs.mkdtempSync(path.join(os.tmpdir(), 'aw-csv-gegen-'));
  const t = await starte({ ausgangConfig: { ziele: [{ name: 'tabelle', typ: 'csv', datei: 'ereignisse.csv', ereignisse: ['*'] }] }, datenordner: ordner, uhr: () => START_MS });
  try {
    for (let i = 0; i < 12; i++) {
      const r = await t.aufruf('POST', '/anfragen', { rolle: 'erfassen', body: { betreff: `x${i}`, quelle: i % 2 ? 'manuell' : 'email' } });
      assert.equal(r.status, 201);
    }
    await t.app.ausgang.verarbeite();
    const erwartet = t.db.prepare('SELECT * FROM ausgang ORDER BY id').all().map(z => { const n = JSON.parse(z.nutzlast_json); return [n.zeit, n.ereignis, n.ereignisId, JSON.stringify(n.daten)]; });
    const p = py(['csv', path.join(ordner, 'ausgang', 'ereignisse.csv')]);
    assert.equal(p.bom, true);
    assert.deepEqual(p.zeilen[0], kern.CSV_KOPF);
    assert.deepEqual(p.zeilen.slice(1), erwartet);
    assert.ok(p.zeilen[1][3].includes('"'), 'das Feld enthält Anführungszeichen, wurde also gequotet');
    console.log(`CSV-Ablage-Gegenrechnung: ${erwartet.length} Zeilen von Python gleich gelesen.`);
  } finally { await t.stop(); fs.rmSync(ordner, { recursive: true, force: true }); }
});
