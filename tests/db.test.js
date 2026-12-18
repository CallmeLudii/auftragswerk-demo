'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { oeffne } = require('../server/db/open');
const { migriere } = require('../server/db/migrate');

const ORDNER = path.join(__dirname, '..', 'server', 'db', 'migrationen');
const JETZT = '2026-03-01T08:00:00';

function neueDb() {
  const db = oeffne(':memory:');
  migriere(db, { ordner: ORDNER });
  return db;
}

/* Legt eine kleine, erfundene Beispielkette an: Preisliste, Kunde, Anfrage, Angebot (Entwurf) mit einer Position. */
function beispiel(db) {
  db.prepare('INSERT INTO preisliste (version, gueltig_ab, werte_json, erstellt_am) VALUES (1, ?, ?, ?)').run('2026-01-01', '{}', JETZT);
  db.prepare('INSERT INTO kunde (name, erstellt_am) VALUES (?, ?)').run('Max Beispiel', JETZT);
  db.prepare("INSERT INTO anfrage (kunde_id, eingang_am, quelle) VALUES (1, ?, 'manuell')").run(JETZT);
  db.prepare("INSERT INTO angebot (anfrage_id, nummer, preislisten_version, netto_cent, mwst_prozent, mwst_cent, brutto_cent, erstellt_am) VALUES (1, 'A-0001', 1, 1000, 19, 190, 1190, ?)").run(JETZT);
  db.prepare("INSERT INTO angebot_position (angebot_id, pos, leistung, typ, bezeichnung, menge, menge_skala, einheit, einzel_cent, betrag_cent) VALUES (1, 1, 'wand_streichen', 'arbeit', 'Wände streichen', 1000, 100, 'm²', 100, 1000)").run();
}
const gibFrei = db => db.prepare("UPDATE angebot SET status='freigegeben', freigegeben_von='Erika Muster', freigegeben_am=? WHERE id=1").run(JETZT);
const nimmAn = db => db.prepare("UPDATE angebot SET status='angenommen' WHERE id=1").run();
const legeAuftragAn = db => db.prepare("INSERT INTO auftrag (angebot_id, titel, erstellt_am) VALUES (1, 'Wohnung streichen', ?)").run(JETZT);

test('Migration legt alle Tabellen an und lässt sich wiederholen', () => {
  const db = oeffne(':memory:');
  const a = migriere(db, { ordner: ORDNER });
  assert.deepEqual(a.angewendet, ['0001_grundmodell.sql', '0002_posteingang.sql', '0003_ausgang.sql']);
  const tabellen = db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' ORDER BY name").all().map(r => r.name);
  assert.deepEqual(tabellen, ['aufgabe', 'ausgang', 'angebot', 'angebot_position', 'anfrage', 'auftrag', 'buchung', 'kunde', 'nachtrag', 'person', 'posteingang', 'preisliste', 'schema_version', 'termin', 'webhook_gesehen', 'zuweisung'].sort());
  const b = migriere(db, { ordner: ORDNER });
  assert.deepEqual(b.angewendet, []);
});

test('Migration: nachträglich geänderte Datei wird erkannt', () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'auftragswerk-mig-'));
  try {
    fs.copyFileSync(path.join(ORDNER, '0001_grundmodell.sql'), path.join(tmp, '0001_grundmodell.sql'));
    const db = oeffne(':memory:');
    migriere(db, { ordner: tmp });
    fs.appendFileSync(path.join(tmp, '0001_grundmodell.sql'), '\n-- heimlich geändert\n');
    assert.throws(() => migriere(db, { ordner: tmp }), /nach dem Einspielen geändert/);
  } finally { fs.rmSync(tmp, { recursive: true, force: true }); }
});

test('Migration: Datenbank neuer als der Code wird abgelehnt, Lücken auch', () => {
  const db = neueDb();
  db.prepare("INSERT INTO schema_version VALUES (99, 'zukunft', 'x', ?)").run(JETZT);
  assert.throws(() => migriere(db, { ordner: ORDNER }), /neuer/);
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'auftragswerk-mig-'));
  try {
    fs.writeFileSync(path.join(tmp, '0002_luecke.sql'), 'SELECT 1;');
    assert.throws(() => migriere(oeffne(':memory:'), { ordner: tmp }), /lückenlos/);
  } finally { fs.rmSync(tmp, { recursive: true, force: true }); }
});

test('Migration: fehlerhafte Datei lässt die Datenbank unverändert', () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'auftragswerk-mig-'));
  try {
    fs.writeFileSync(path.join(tmp, '0001_kaputt.sql'), 'CREATE TABLE ok (id INTEGER); CREATE TABLE ok (id INTEGER);');
    const db = oeffne(':memory:');
    assert.throws(() => migriere(db, { ordner: tmp }), /fehlgeschlagen/);
    const t = db.prepare("SELECT name FROM sqlite_master WHERE name='ok'").all();
    assert.equal(t.length, 0);
    assert.equal(db.prepare('SELECT COUNT(*) n FROM schema_version').get().n, 0);
  } finally { fs.rmSync(tmp, { recursive: true, force: true }); }
});

test('Fremdschlüssel sind aktiv', () => {
  const db = neueDb();
  assert.throws(() => db.prepare("INSERT INTO anfrage (kunde_id, eingang_am, quelle) VALUES (999, ?, 'manuell')").run(JETZT), /FOREIGN KEY/);
});

test('Angebot: Freigabe braucht eine benannte Person', () => {
  const db = neueDb(); beispiel(db);
  assert.throws(() => db.prepare("UPDATE angebot SET status='freigegeben' WHERE id=1").run(), /CHECK/);
  assert.throws(() => db.prepare("UPDATE angebot SET status='freigegeben', freigegeben_von='', freigegeben_am=? WHERE id=1").run(JETZT), /CHECK/);
  gibFrei(db);
  assert.equal(db.prepare('SELECT status FROM angebot WHERE id=1').get().status, 'freigegeben');
});

test('Angebot: Brutto muss Netto plus MwSt sein, Status nur aus der Liste', () => {
  const db = neueDb(); beispiel(db);
  assert.throws(() => db.prepare("INSERT INTO angebot (anfrage_id, nummer, preislisten_version, netto_cent, mwst_prozent, mwst_cent, brutto_cent, erstellt_am) VALUES (1, 'A-2', 1, 1000, 19, 190, 1200, ?)").run(JETZT), /CHECK/);
  assert.throws(() => db.prepare("UPDATE angebot SET status='fertig' WHERE id=1").run(), /CHECK/);
});

test('Angebot: nach der Freigabe sind Positionen, Summen und Freigabe gesperrt', () => {
  const db = neueDb(); beispiel(db);
  db.prepare("UPDATE angebot_position SET betrag_cent = 900 WHERE id = 1").run(); // im Entwurf erlaubt
  gibFrei(db);
  assert.throws(() => db.prepare('UPDATE angebot_position SET betrag_cent = 1 WHERE id = 1').run(), /gesperrt/);
  assert.throws(() => db.prepare('DELETE FROM angebot_position WHERE id = 1').run(), /gesperrt/);
  assert.throws(() => db.prepare("INSERT INTO angebot_position (angebot_id, pos, leistung, typ, bezeichnung, menge, menge_skala, einheit, einzel_cent, betrag_cent) VALUES (1, 2, 'x', 'arbeit', 'x', 1, 1, 'x', 1, 1)").run(), /gesperrt/);
  assert.throws(() => db.prepare('UPDATE angebot SET netto_cent = 1, brutto_cent = 1, mwst_cent = 0 WHERE id = 1').run(), /gesperrt/);
  assert.throws(() => db.prepare("UPDATE angebot SET freigegeben_von = 'Jemand anderes' WHERE id = 1").run(), /gesperrt/);
  assert.throws(() => db.prepare('DELETE FROM angebot WHERE id = 1').run(), /nicht gelöscht/);
  nimmAn(db); // Statuswechsel bleibt möglich
  assert.equal(db.prepare('SELECT status FROM angebot WHERE id=1').get().status, 'angenommen');
});

test('Auftrag entsteht nur aus einem angenommenen Angebot', () => {
  const db = neueDb(); beispiel(db);
  assert.throws(() => legeAuftragAn(db), /angenommenen Angebot/);
  gibFrei(db);
  assert.throws(() => legeAuftragAn(db), /angenommenen Angebot/);
  nimmAn(db);
  legeAuftragAn(db);
  assert.throws(() => legeAuftragAn(db), /UNIQUE/); // nur ein Auftrag je Angebot
});

test('Auftrag: Fortschritt 0 bis 100, Ende nicht vor Start', () => {
  const db = neueDb(); beispiel(db); gibFrei(db); nimmAn(db); legeAuftragAn(db);
  assert.throws(() => db.prepare('UPDATE auftrag SET fortschritt_prozent = 101 WHERE id = 1').run(), /CHECK/);
  assert.throws(() => db.prepare("UPDATE auftrag SET start_datum='2026-03-10', ende_datum='2026-03-09' WHERE id = 1").run(), /CHECK/);
  db.prepare("UPDATE auftrag SET start_datum='2026-03-10', ende_datum='2026-03-10', fortschritt_prozent = 40 WHERE id = 1").run();
});

test('Buchung: Betrag größer 0, nie ändern oder löschen', () => {
  const db = neueDb(); beispiel(db); gibFrei(db); nimmAn(db); legeAuftragAn(db);
  const neu = (art, cent) => db.prepare("INSERT INTO buchung (auftrag_id, art, kategorie, betrag_cent, datum, erstellt_am) VALUES (1, ?, 'Material', ?, '2026-03-02', ?)").run(art, cent, JETZT);
  assert.throws(() => neu('einnahme', 0), /CHECK/);
  assert.throws(() => neu('einnahme', -5), /CHECK/);
  assert.throws(() => neu('spende', 5), /CHECK/);
  neu('ausgabe', 1850);
  assert.throws(() => db.prepare('UPDATE buchung SET betrag_cent = 1 WHERE id = 1').run(), /Gegenbuchung/);
  assert.throws(() => db.prepare('DELETE FROM buchung WHERE id = 1').run(), /Gegenbuchung/);
  neu('einnahme', 1850); // Gegenbuchung ist möglich
  assert.equal(db.prepare('SELECT COUNT(*) n FROM buchung').get().n, 2);
});

test('Termin und Zuweisung: Ende nach Beginn, Person nur einmal je Termin', () => {
  const db = neueDb(); beispiel(db); gibFrei(db); nimmAn(db); legeAuftragAn(db);
  db.prepare("INSERT INTO person (name, rolle) VALUES ('Erika Muster', 'Malerin')").run();
  const termin = (b, e) => db.prepare('INSERT INTO termin (auftrag_id, titel, beginn, ende) VALUES (1, ?, ?, ?)').run('Streichen', b, e);
  assert.throws(() => termin('2026-03-10T08:00:00', '2026-03-10T08:00:00'), /CHECK/);
  assert.throws(() => termin('2026-03-10T16:00:00', '2026-03-10T08:00:00'), /CHECK/);
  termin('2026-03-10T08:00:00', '2026-03-10T16:00:00');
  db.prepare('INSERT INTO zuweisung (termin_id, person_id) VALUES (1, 1)').run();
  assert.throws(() => db.prepare('INSERT INTO zuweisung (termin_id, person_id) VALUES (1, 1)').run(), /UNIQUE/);
  assert.throws(() => db.prepare('INSERT INTO zuweisung (termin_id, person_id) VALUES (1, 99)').run(), /FOREIGN KEY/);
});

test('Anfrage: Quelle und Status nur aus der Liste, JSON muss gültig sein', () => {
  const db = neueDb(); beispiel(db);
  assert.throws(() => db.prepare("INSERT INTO anfrage (eingang_am, quelle) VALUES (?, 'fax')").run(JETZT), /CHECK/);
  assert.throws(() => db.prepare("UPDATE anfrage SET status = 'wartet' WHERE id = 1").run(), /CHECK/);
  assert.throws(() => db.prepare("UPDATE anfrage SET daten_json = '{kaputt' WHERE id = 1").run(), /CHECK/);
  db.prepare("INSERT INTO anfrage (eingang_am, quelle) VALUES (?, 'email')").run(JETZT);
});
