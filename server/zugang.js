'use strict';
/*
  Legt einen Zugang an: node server/zugang.js <name> <rolle>
  Das Token wird einmal angezeigt und nicht gespeichert. In config/config.json landet nur sein SHA-256-Wert.
*/
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { ROLLEN, STANDARD_PFAD, BEISPIEL_PFAD, pruefeConfig } = require('./config');

function legeZugangAn(configPfad, name, rolle) {
  if (!name || typeof name !== 'string' || name.trim() === '') throw new Error('Der Name fehlt.');
  if (!ROLLEN.includes(rolle)) throw new Error(`Rolle "${rolle}" gibt es nicht. Erlaubt: ${ROLLEN.join(', ')}.`);
  if (!fs.existsSync(configPfad)) {
    fs.mkdirSync(path.dirname(configPfad), { recursive: true });
    fs.copyFileSync(BEISPIEL_PFAD, configPfad);
  }
  const roh = JSON.parse(fs.readFileSync(configPfad, 'utf8'));
  roh.zugaenge = roh.zugaenge || [];
  const token = 'aw_' + crypto.randomBytes(32).toString('base64url');
  roh.zugaenge.push({ name: name.trim(), rolle, tokenSha256: crypto.createHash('sha256').update(token).digest('hex') });
  const p = pruefeConfig(roh);
  if (p.fehler) throw new Error(p.fehler.join(' '));
  fs.writeFileSync(configPfad, JSON.stringify(roh, null, 2) + '\n');
  return token;
}

if (require.main === module) {
  const [name, rolle] = process.argv.slice(2);
  try {
    const token = legeZugangAn(process.env.AUFTRAGSWERK_CONFIG || STANDARD_PFAD, name, rolle);
    console.log(`Zugang "${name}" mit der Rolle "${rolle}" ist angelegt.`);
    console.log('');
    console.log('Token (wird nur jetzt angezeigt, bitte sicher aufbewahren):');
    console.log(token);
    console.log('');
    console.log('Benutzung: Header  Authorization: Bearer <Token>');
    console.log('Der Server muss neu gestartet werden, damit der Zugang gilt.');
  } catch (e) {
    console.error('Fehler: ' + e.message);
    process.exit(1);
  }
}

module.exports = { legeZugangAn };
