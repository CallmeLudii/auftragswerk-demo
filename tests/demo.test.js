'use strict';
/* Die Beispieldaten entstehen über die echten Abläufe. Dieser Test prüft, dass sie vollständig und regelkonform sind. */
const test = require('node:test');
const assert = require('node:assert/strict');
const { starte } = require('./api-helfer');
const { fuelleDemo } = require('../server/demo');

let t;
let zaehler;
test.before(async () => { t = await starte({ vorbereiten: (db, jetzt) => { zaehler = fuelleDemo(db, jetzt); } }); });
test.after(async () => { await t.stop(); });

test('Demo-Daten: Mengen und alle Zustände sind vertreten', () => {
  assert.deepEqual(zaehler, { anfragen: 10, angebote: 7, auftraege: 4, buchungen: 7, nachtraege: 3, aufgaben: 6, personen: 4, termine: 7 });
});

test('Demo-Daten: Dashboard liefert Kennzahlen, die zur Beschreibung passen', async () => {
  const r = await t.aufruf('GET', '/dashboard', { rolle: 'lesen' });
  assert.equal(r.status, 200, r.text);
  const d = r.body;
  assert.equal(d.kennzahlen.offeneAnfragen, 3);
  assert.deepEqual(d.auftraegeNachStatus, { angelegt: 1, geplant: 1, in_arbeit: 1, abgeschlossen: 1, storniert: 0 });
  assert.deepEqual(d.anfragenNachStatus, { erfasst: 1, rueckfrage: 1, geprueft: 1, angebot_erstellt: 7, abgelehnt: 0 });
  assert.equal(d.nachtraege.offen.anzahl + d.nachtraege.freigegeben.anzahl + d.nachtraege.abgelehnt.anzahl, 3);
  assert.equal(d.finanzen.einnahmenCent, 284000);
  assert.equal(d.finanzen.ausgabenCent, 207850);
  assert.equal(d.aufgaben.nachStatus.erledigt, 1);
  assert.ok(d.aufgaben.naechste.some(a => a.faelligAm && a.faelligAm < d.stand.slice(0, 10)), 'Es soll mindestens eine überfällige Aufgabe geben');
});

test('Demo-Daten: jedes Angebot rechnet nach den Kernregeln (Summe der Positionen)', async () => {
  const r = await t.aufruf('GET', '/angebote', { rolle: 'lesen' });
  assert.equal(r.status, 200);
  for (const a of r.body.items) {
    const netto = a.positionen.reduce((s, p) => s + p.betragCent, 0);
    assert.equal(netto, a.nettoCent, `Angebot ${a.nummer}`);
    assert.equal(a.nettoCent + a.mwstCent, a.bruttoCent);
  }
});

test('Demo-Daten: Termine, Personen und Kalender', async () => {
  let r = await t.aufruf('GET', '/personen', { rolle: 'lesen' });
  assert.equal(r.status, 200);
  assert.equal(r.body.items.filter(p => p.aktiv).length, 3);
  r = await t.aufruf('GET', '/termine', { rolle: 'lesen' });
  assert.equal(r.status, 200);
  assert.equal(r.body.gesamt, 7);
  /* keine Person ist doppelt belegt */
  const alle = r.body.items;
  for (const a of alle) for (const b of alle) {
    if (a.id >= b.id || !(a.beginn < b.ende && b.beginn < a.ende)) continue;
    const gemeinsam = a.personen.filter(p => b.personen.some(q => q.id === p.id));
    assert.deepEqual(gemeinsam, [], `${a.titel} und ${b.titel}`);
  }
  r = await t.aufruf('GET', '/dashboard', { rolle: 'lesen' });
  assert.ok(r.body.naechsteTermine.length >= 1 && r.body.naechsteTermine.length <= 6);
  const heute = r.body.stand.slice(0, 10);
  assert.ok(r.body.naechsteTermine.every(x => x.ende >= heute + 'T00:00'));
  r = await t.aufruf('GET', '/kalender.ics', { rolle: 'lesen' });
  assert.equal(r.status, 200);
  assert.equal((r.text.match(/BEGIN:VEVENT/g) || []).length, 7);
});
