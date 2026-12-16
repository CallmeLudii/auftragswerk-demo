'use strict';
/* Vergleicht kern/email.js mit Mails, die Pythons E-Mail-Bibliothek gebaut hat (tests/python/mails.py). */
const test = require('node:test');
const assert = require('node:assert/strict');
const { spawnSync } = require('node:child_process');
const path = require('node:path');
const kern = require('../kern');

const norm = s => s.replace(/\s+/g, ' ').trim();

test('E-Mail lesen: 120 von Python gebaute Mails werden gleich gelesen', () => {
  const p = spawnSync('python', ['-I', path.join(__dirname, 'python', 'mails.py'), '120'], { encoding: 'utf8', maxBuffer: 20e6 });
  assert.equal(p.status, 0, p.stderr);
  const faelle = JSON.parse(p.stdout);
  assert.equal(faelle.length, 120);
  const abweichungen = [];
  const arten = { text: 0, html: 0 };
  faelle.forEach((f, i) => {
    const l = kern.leseEml(f.eml);
    if (!l.ok) { abweichungen.push(`${i}: ${l.fehler}`); return; }
    const m = l.mail;
    const hatHtmlNurInHtml = i % 6 === 3;
    if (m.vonName !== f.name) abweichungen.push(`${i}: Name "${m.vonName}" statt "${f.name}"`);
    if (m.vonEmail !== f.email) abweichungen.push(`${i}: Adresse ${m.vonEmail}`);
    if (m.betreff !== f.betreff) abweichungen.push(`${i}: Betreff "${m.betreff}" statt "${f.betreff}"`);
    if (m.nachrichtenId !== f.id) abweichungen.push(`${i}: ID ${m.nachrichtenId}`);
    /* multipart/alternative: der Text-Teil gewinnt, also muss der Klartext herauskommen, nicht das HTML */
    if (norm(m.text) !== norm(f.text)) abweichungen.push(`${i}: Text "${norm(m.text).slice(0, 60)}" statt "${norm(f.text).slice(0, 60)}"`);
    if (m.text.includes('ANHANG-INHALT') || m.text.includes('<p>')) abweichungen.push(`${i}: Anhang oder HTML im Text`);
    arten[hatHtmlNurInHtml ? 'html' : 'text']++;
  });
  assert.deepEqual(abweichungen, []);
  console.log(`Mail-Gegenrechnung: ${faelle.length} Mails (davon ${arten.html} mehrteilig mit HTML), 0 Abweichungen.`);
});
