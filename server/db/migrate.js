'use strict';
/*
  Migrationen: nummerierte SQL-Dateien (0001_name.sql, 0002_name.sql, ...), nur vorwärts.
  - Jede Datei läuft in einer eigenen Transaktion. Bei einem Fehler bleibt die Datenbank unverändert.
  - Tabelle schema_version merkt sich Prüfsumme und Zeitpunkt je Datei.
  - Eine bereits eingespielte Datei darf nie nachträglich geändert werden (Prüfsumme).
  - Eine Datenbank, die neuer ist als der Code, wird abgelehnt.
*/
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');

const DATEINAME = /^(\d{4})_([a-z0-9_]+)\.sql$/;

function pruefsumme(sql) {
  return crypto.createHash('sha256').update(sql.replace(/\r\n/g, '\n')).digest('hex');
}

function lade(ordner) {
  const dateien = fs.readdirSync(ordner).filter(f => f.endsWith('.sql')).sort();
  return dateien.map((f, i) => {
    const m = DATEINAME.exec(f);
    if (!m) throw new Error(`Migrationsdatei ${f} hat einen ungültigen Namen. Erwartet: 0001_beschreibung.sql`);
    if (Number(m[1]) !== i + 1) throw new Error(`Migrationen müssen lückenlos ab 0001 nummeriert sein. Gefunden ${f} an Stelle ${i + 1}.`);
    const sql = fs.readFileSync(path.join(ordner, f), 'utf8');
    return { version: Number(m[1]), name: m[2], datei: f, sql, pruefsumme: pruefsumme(sql) };
  });
}

function migriere(db, { ordner, jetzt = () => new Date().toISOString() }) {
  db.exec(`CREATE TABLE IF NOT EXISTS schema_version (
    version INTEGER PRIMARY KEY,
    name TEXT NOT NULL,
    pruefsumme TEXT NOT NULL,
    angewendet_am TEXT NOT NULL
  )`);
  const migrationen = lade(ordner);
  const stand = new Map(db.prepare('SELECT version, pruefsumme FROM schema_version').all().map(r => [r.version, r.pruefsumme]));

  for (const v of stand.keys()) {
    if (v > migrationen.length) throw new Error(`Die Datenbank ist neuer (Version ${v}) als dieser Code (Version ${migrationen.length}).`);
  }
  const neu = [];
  for (const m of migrationen) {
    if (stand.has(m.version)) {
      if (stand.get(m.version) !== m.pruefsumme) {
        throw new Error(`Migration ${m.datei} wurde nach dem Einspielen geändert. Bestehende Migrationen nie ändern, stattdessen eine neue anlegen.`);
      }
      continue;
    }
    db.exec('BEGIN');
    try {
      db.exec(m.sql);
      db.prepare('INSERT INTO schema_version (version, name, pruefsumme, angewendet_am) VALUES (?, ?, ?, ?)')
        .run(m.version, m.name, m.pruefsumme, jetzt());
      db.exec('COMMIT');
    } catch (e) {
      db.exec('ROLLBACK');
      throw new Error(`Migration ${m.datei} fehlgeschlagen: ${e.message}`);
    }
    neu.push(m.datei);
  }
  return { angewendet: neu, version: migrationen.length };
}

module.exports = { migriere, lade, pruefsumme };
