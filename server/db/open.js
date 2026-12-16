'use strict';
/* Öffnet die eingebaute SQLite-Datenbank von Node (node:sqlite), Fremdschlüssel eingeschaltet. */
const { DatabaseSync } = require('node:sqlite');

function oeffne(pfad) {
  const db = new DatabaseSync(pfad);
  db.exec('PRAGMA foreign_keys = ON');
  if (pfad !== ':memory:') db.exec('PRAGMA journal_mode = WAL');
  return db;
}

module.exports = { oeffne };
