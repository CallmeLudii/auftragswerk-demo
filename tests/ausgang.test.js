'use strict';
/*
  Phase 9: Ausgehende Ereignisse. Echter HTTP-Server der App, echter kleiner Empfänger, gesteuerte Uhr.
  Geprüft werden: Ereignis nur bei echter Änderung, Nutzlast ohne Personendaten, Signatur, Wiederholungsplan, Aufgeben, erneut senden,
  Weiterleitungen, Zeitüberschreitung, CSV-Ablage, Test-Adapter, Rollen, Aufräumen.
*/
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const crypto = require('node:crypto');
const { starte, starteEmpfaenger, BEISPIEL_ANFRAGE } = require('./api-helfer');
const { pruefeSignatur } = require('../server/signatur');
const { erzeugeAusgang } = require('../server/ausgang');
const { oeffne } = require('../server/db/open');
const { migriere } = require('../server/db/migrate');
const kern = require('../kern');

const GEHEIM = 'ausgang-geheimnis-ausgang-geheimnis-1234';
const START_MS = Date.UTC(2026, 2, 1, 8, 0, 0);
const TAG = 24 * 3600 * 1000;
const ok = (r, status) => assert.equal(r.status, status, `Erwartet ${status}, bekommen ${r.status}: ${r.text}`);
const zeilen = (t, wo = '') => t.db.prepare(`SELECT * FROM ausgang ${wo} ORDER BY id`).all();

async function umgebung({ ziele, abrufen } = {}) {
  const emp = await starteEmpfaenger();
  const zeit = { ms: START_MS };
  const ordner = fs.mkdtempSync(path.join(os.tmpdir(), 'aw-ausgang-'));
  const zielListe = (ziele || (e => [{ name: 'n8n', typ: 'webhook', url: e.url, geheimnis: GEHEIM, ereignisse: ['*'] }]))(emp);
  const t = await starte({ ausgangConfig: { ziele: zielListe }, datenordner: ordner, uhr: () => zeit.ms, ...(abrufen ? { abrufen } : {}) });
  const stop = async () => { await t.stop(); await emp.stop(); fs.rmSync(ordner, { recursive: true, force: true }); };
  return { t, emp, zeit, ordner, stop };
}

/* Anfrage anlegen, prüfen und ein Angebot (Entwurf) daraus erstellen */
async function anfrageBisAngebot(aufruf) {
  let r = await aufruf('POST', '/anfragen', { rolle: 'erfassen', body: BEISPIEL_ANFRAGE }); ok(r, 201);
  const anfrageId = r.body.id;
  r = await aufruf('POST', `/anfragen/${anfrageId}/pruefung`, { rolle: 'erfassen' }); ok(r, 200);
  r = await aufruf('POST', `/anfragen/${anfrageId}/angebot`, { rolle: 'buero' }); ok(r, 201);
  return { anfrageId, angebotId: r.body.id, nummer: r.body.nummer };
}

/* ---------- Kern ---------- */
test('Kern: Wiederholungsplan 1, 5, 30 Minuten, 2, 12 Stunden, danach aufgeben', () => {
  assert.deepEqual([1, 2, 3, 4, 5].map(kern.naechsterVersuchMs), [60000, 300000, 1800000, 7200000, 43200000]);
  assert.equal(kern.naechsterVersuchMs(6), null);
  assert.equal(kern.naechsterVersuchMs(7), null);
  assert.equal(kern.MAX_VERSUCHE, 6);
  for (const falsch of [0, -1, 1.5, '1', null]) assert.throws(() => kern.naechsterVersuchMs(falsch), /ganze Zahl/);
});

test('Kern: Nutzlast erlaubt nur Nummern und Status, keine Personendaten', () => {
  assert.deepEqual(kern.pruefeNutzlast('auftrag.angelegt', { auftragId: 1, angebotId: 2 }), { ok: true });
  assert.deepEqual(kern.pruefeNutzlast('angebot.freigegeben', { angebotId: 1, nummer: 'A-2026-0001' }), { ok: true });
  const schlecht = [
    ['auftrag.angelegt', { auftragId: 1, angebotId: 2, kunde: 'Max Beispiel' }, /nicht erlaubt/],
    ['auftrag.angelegt', { auftragId: 1 }, /angebotId/],
    ['auftrag.angelegt', { auftragId: '1', angebotId: 2 }, /auftragId/],
    ['auftrag.angelegt', { auftragId: -1, angebotId: 2 }, /auftragId/],
    ['anfrage.angelegt', { anfrageId: 1, quelle: '' }, /quelle/],
    ['anfrage.angelegt', { anfrageId: 1, quelle: 'x'.repeat(81) }, /quelle/],
    ['gibt.es.nicht', {}, /Unbekanntes Ereignis/],
    ['anfrage.angelegt', null, /Objekt/],
    ['anfrage.angelegt', [], /Objekt/]
  ];
  for (const [e, d, muster] of schlecht) assert.match(kern.pruefeNutzlast(e, d).fehler, muster, `${e} ${JSON.stringify(d)}`);
  /* Jedes Ereignis der Liste hat eine Beschreibung der erlaubten Felder, und kein Feld heißt wie ein Personendatum */
  for (const e of [...kern.EREIGNISSE, kern.TEST_EREIGNIS]) {
    assert.ok(kern.ERLAUBTE_FELDER[e], e);
    for (const feld of Object.keys(kern.ERLAUBTE_FELDER[e])) assert.doesNotMatch(feld, /name|mail|telefon|adresse|betrag|kunde|text/i, `${e}.${feld}`);
  }
});

test('Kern: Ziele auswählen und Adressen prüfen', () => {
  const z = [{ name: 'a', ereignisse: ['*'] }, { name: 'b', ereignisse: ['angebot.freigegeben'] }, { name: 'c', ereignisse: ['auftrag.angelegt', 'buchung.angelegt'] }];
  assert.deepEqual(kern.waehleZiele(z, 'angebot.freigegeben').map(x => x.name), ['a', 'b']);
  assert.deepEqual(kern.waehleZiele(z, 'buchung.angelegt').map(x => x.name), ['a', 'c']);
  assert.deepEqual(kern.waehleZiele(z, 'anfrage.angelegt').map(x => x.name), ['a']);
  assert.deepEqual(kern.waehleZiele(z, 'test.ping'), [], 'test.ping geht nie an alle');
  assert.deepEqual(kern.waehleZiele([], 'auftrag.angelegt'), []);
  const gut = ['https://n8n.example.test/webhook/abc', 'http://127.0.0.1:5678/webhook/x', 'http://localhost:5678/x', 'http://[::1]:5678/x', 'https://10.0.0.5/x', 'http://n8n.localhost/x'];
  const schlecht = ['http://n8n.example.test/x', 'http://192.168.1.5:5678/x', 'ftp://127.0.0.1/x', 'https://user:pw@example.test/x', 'https://example.test/x#teil', 'kein url', '', 'http://127.0.0.1.example.test/x', 'file:///etc/passwd'];
  for (const u of gut) assert.equal(kern.pruefeZielUrl(u).ok, true, u);
  for (const u of schlecht) assert.equal(kern.pruefeZielUrl(u).ok, false, u);
});

test('Kern: CSV-Zeile des Ereignisses', () => {
  const n = kern.baueNachricht({ ereignis: 'auftrag.angelegt', ereignisId: '00000000-0000-4000-8000-000000000000', zeit: '2026-03-01T08:00:00.000Z', daten: { auftragId: 1, angebotId: 2 } });
  assert.deepEqual(kern.csvZeile(n), ['2026-03-01T08:00:00.000Z', 'auftrag.angelegt', '00000000-0000-4000-8000-000000000000', '{"auftragId":1,"angebotId":2}']);
  assert.deepEqual(kern.CSV_KOPF, ['zeit', 'ereignis', 'ereignisId', 'daten']);
});

/* ---------- Server ---------- */
test('Postausgang: Ereignis und Änderung leben und sterben zusammen (Rücknahme der Transaktion)', () => {
  const db = oeffne(':memory:');
  migriere(db, { ordner: path.join(__dirname, '..', 'server', 'db', 'migrationen') });
  const a = erzeugeAusgang({ db, config: { datenordner: '.', ausgang: { ziele: [{ name: 'x', typ: 'test', ereignisse: ['*'] }] } }, jetzt: () => '2026-03-01T08:00:00.000Z', uhr: () => START_MS });
  db.exec('BEGIN IMMEDIATE');
  assert.equal(a.meldeEreignis('anfrage.angelegt', { anfrageId: 1, quelle: 'manuell' }), 1);
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM ausgang').get().n, 1);
  db.exec('ROLLBACK');
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM ausgang').get().n, 0);
  assert.throws(() => a.meldeEreignis('anfrage.angelegt', { anfrageId: 1, quelle: 'manuell', kunde: 'Max' }), /nicht erlaubt/);
  assert.throws(() => a.meldeEreignis('gibt.es.nicht', {}), /Unbekanntes Ereignis/);
  db.close();
});

test('Ereignisse entstehen nur bei gelungener Änderung, mit schlanker Nutzlast', async () => {
  const u = await umgebung();
  try {
    const { aufruf } = u.t;
    /* gescheitert: nichts wird gemeldet */
    let r = await aufruf('POST', '/anfragen', { rolle: 'erfassen', body: { quelle: 'fax' } }); ok(r, 400);
    r = await aufruf('POST', '/angebote/1/auftrag', { rolle: 'buero', body: {} }); ok(r, 404);
    assert.equal(zeilen(u.t).length, 0);

    const { anfrageId, angebotId, nummer } = await anfrageBisAngebot(aufruf);
    r = await aufruf('POST', `/angebote/${angebotId}/auftrag`, { rolle: 'buero', body: {} }); ok(r, 409);   /* Angebot ist noch ein Entwurf */
    r = await aufruf('POST', `/angebote/${angebotId}/freigabe`, { rolle: 'buero', body: { freigegebenVon: 'Erika Muster' } }); ok(r, 200);
    r = await aufruf('POST', `/angebote/${angebotId}/annahme`, { rolle: 'buero' }); ok(r, 200);
    r = await aufruf('POST', `/angebote/${angebotId}/auftrag`, { rolle: 'buero', body: {} }); ok(r, 201);
    const auftragId = r.body.id;
    r = await aufruf('POST', `/auftraege/${auftragId}/status`, { rolle: 'buero', body: { status: 'abgeschlossen' } }); ok(r, 409);
    r = await aufruf('POST', `/auftraege/${auftragId}/status`, { rolle: 'buero', body: { status: 'geplant' } }); ok(r, 200);
    r = await aufruf('POST', `/auftraege/${auftragId}/buchungen`, { rolle: 'buero', body: { art: 'einnahme', kategorie: 'Anzahlung', betragCent: 50000, datum: '2026-03-05' } }); ok(r, 201);
    const buchungId = r.body.id;
    r = await aufruf('POST', `/auftraege/${auftragId}/buchungen`, { rolle: 'buero', body: { art: 'ausgabe', kategorie: 'Material', betragCent: 100, datum: '2026-02-30' } }); ok(r, 422);
    const csv = 'datum;art;kategorie;betrag\n05.03.2026;ausgabe;Material;12,50\n06.03.2026;ausgabe;Material;7,00';
    r = await aufruf('POST', `/auftraege/${auftragId}/buchungen/import`, { rolle: 'buero', body: { csv, nurPruefen: true } }); ok(r, 200);
    r = await aufruf('POST', `/auftraege/${auftragId}/buchungen/import`, { rolle: 'buero', body: { csv } }); ok(r, 200);
    r = await aufruf('POST', '/import/anfragen', { rolle: 'erfassen', body: { anfragen: [{ betreff: 'Import 1', text: 'a' }, { betreff: 'Import 2', text: 'b' }] } }); ok(r, 200);

    const e = zeilen(u.t).map(z => ({ ereignis: z.ereignis, daten: JSON.parse(z.nutzlast_json).daten }));
    assert.deepEqual(e, [
      { ereignis: 'anfrage.angelegt', daten: { anfrageId, quelle: 'manuell' } },
      { ereignis: 'angebot.freigegeben', daten: { angebotId, nummer } },
      { ereignis: 'angebot.angenommen', daten: { angebotId, nummer } },
      { ereignis: 'auftrag.angelegt', daten: { auftragId, angebotId } },
      { ereignis: 'auftrag.status_geaendert', daten: { auftragId, status: 'geplant' } },
      { ereignis: 'buchung.angelegt', daten: { buchungId, auftragId, art: 'einnahme' } },
      { ereignis: 'buchungen.importiert', daten: { auftragId, anzahl: 2 } },
      { ereignis: 'anfrage.angelegt', daten: { anfrageId: anfrageId + 1, quelle: 'import' } },
      { ereignis: 'anfrage.angelegt', daten: { anfrageId: anfrageId + 2, quelle: 'import' } }
    ]);
    /* keine Personendaten, keine Beträge in irgendeiner Nutzlast */
    const alles = zeilen(u.t).map(z => z.nutzlast_json).join('\n');
    for (const verboten of ['Max Beispiel', 'beispiel.example', 'Erika', '0000 000000', 'Beispielstadt', '50000', 'Wohnzimmer']) assert.ok(!alles.includes(verboten), verboten);
    /* Ablehnung */
    const zweite = await anfrageBisAngebot(aufruf);
    const vorAblehnung = zeilen(u.t).length;
    r = await aufruf('POST', `/angebote/${zweite.angebotId}/ablehnung`, { rolle: 'buero' }); ok(r, 409);   /* aus dem Entwurf nicht möglich */
    assert.equal(zeilen(u.t).length, vorAblehnung);
    r = await aufruf('POST', `/angebote/${zweite.angebotId}/freigabe`, { rolle: 'buero', body: { freigegebenVon: 'Erika Muster' } }); ok(r, 200);
    r = await aufruf('POST', `/angebote/${zweite.angebotId}/ablehnung`, { rolle: 'buero' }); ok(r, 200);
    assert.deepEqual(zeilen(u.t).slice(-2).map(z => z.ereignis), ['angebot.freigegeben', 'angebot.abgelehnt']);
    /* Posteingang übernehmen */
    r = await aufruf('POST', '/posteingang', { rolle: 'erfassen', body: { text: 'Von: Test <t@beispiel.example>\nBetreff: Anfrage Maler\n\nBitte Angebot für zwei Zimmer.' } }); ok(r, 201);
    const eingangId = r.body.id;
    const vorher = zeilen(u.t).length;
    r = await aufruf('POST', `/posteingang/${eingangId}/uebernehmen`, { rolle: 'erfassen' }); ok(r, 201);
    assert.equal(zeilen(u.t).length, vorher + 1);
    assert.equal(JSON.parse(zeilen(u.t).at(-1).nutzlast_json).daten.quelle, 'email');
    /* nur Verwerfen: kein Ereignis */
    r = await aufruf('POST', '/posteingang', { rolle: 'erfassen', body: { text: 'Von: A <a@beispiel.example>\nBetreff: Newsletter\n\nAbmelden' } }); ok(r, 201);
    r = await aufruf('POST', `/posteingang/${r.body.id}/verwerfen`, { rolle: 'erfassen' }); ok(r, 200);
    assert.equal(zeilen(u.t).length, vorher + 1);
  } finally { await u.stop(); }
});

test('Filter: ein Ziel bekommt nur die Ereignisse, die es abonniert hat', async () => {
  const u = await umgebung({ ziele: emp => [
    { name: 'alle', typ: 'test', ereignisse: ['*'] },
    { name: 'angebote', typ: 'test', ereignisse: ['angebot.freigegeben'] },
    { name: 'webhook', typ: 'webhook', url: emp.url, geheimnis: GEHEIM, ereignisse: ['auftrag.angelegt'] }
  ] });
  try {
    const { aufruf } = u.t;
    const { angebotId } = await anfrageBisAngebot(aufruf);
    const r = await aufruf('POST', `/angebote/${angebotId}/freigabe`, { rolle: 'buero', body: { freigegebenVon: 'Erika Muster' } }); ok(r, 200);
    const nach = z => zeilen(u.t, `WHERE ziel = '${z}'`).map(x => x.ereignis);
    assert.deepEqual(nach('alle'), ['anfrage.angelegt', 'angebot.freigegeben']);
    assert.deepEqual(nach('angebote'), ['angebot.freigegeben']);
    assert.deepEqual(nach('webhook'), []);
    /* dasselbe Ereignis hat bei jedem Ziel dieselbe ereignisId */
    const ids = zeilen(u.t, "WHERE ereignis = 'angebot.freigegeben'").map(x => x.ereignis_id);
    assert.equal(ids.length, 2); assert.equal(ids[0], ids[1]); assert.equal(ids[0].length, 36);
  } finally { await u.stop(); }
});

test('Senden: signierte Anfrage mit Kopfzeilen, Empfänger kann Signatur prüfen', async () => {
  const u = await umgebung();
  try {
    const { aufruf } = u.t;
    let r = await aufruf('POST', '/anfragen', { rolle: 'erfassen', body: { betreff: 'x' } }); ok(r, 201);
    r = await aufruf('POST', '/ausgang/verarbeiten', { rolle: 'buero' });
    ok(r, 200); assert.deepEqual(r.body, { versucht: 1, gesendet: 1, wiederholt: 0, aufgegeben: 0 });
    assert.equal(u.emp.anfragen.length, 1);
    const a = u.emp.anfragen[0];
    assert.equal(a.url, '/webhook/geheimer-pfad');
    assert.match(a.headers['content-type'], /^application\/json/);
    assert.equal(a.headers['x-auftragswerk-ereignis'], 'anfrage.angelegt');
    const row = zeilen(u.t)[0];
    assert.equal(a.headers['x-auftragswerk-ereignis-id'], row.ereignis_id);
    assert.equal(a.headers['x-auftragswerk-lieferung'], String(row.id));
    assert.equal(a.body, row.nutzlast_json, 'gesendet wird genau das Gespeicherte');
    const n = JSON.parse(a.body);
    assert.deepEqual(Object.keys(n), ['ereignis', 'ereignisId', 'zeit', 'daten']);
    assert.equal(n.ereignisId, row.ereignis_id);
    const pr = (g, roh) => pruefeSignatur({ geheimnis: g, zeitstempel: a.headers['x-auftragswerk-zeitstempel'], signaturKopf: a.headers['x-auftragswerk-signatur'], roh, jetztSekunden: START_MS / 1000 });
    assert.equal(pr(GEHEIM, a.body).ok, true, pr(GEHEIM, a.body).grund);
    assert.equal(a.headers['x-auftragswerk-zeitstempel'], String(START_MS / 1000));
    assert.equal(pr(GEHEIM + 'x', a.body).ok, false, 'falsches Geheimnis');
    assert.equal(pr(GEHEIM, a.body + ' ').ok, false, 'verändertes Byte');
    const lies = zeilen(u.t)[0];
    assert.equal(lies.status, 'gesendet'); assert.equal(lies.versuche, 1); assert.equal(lies.letzter_status, 200); assert.equal(lies.letzter_fehler, null);
    /* nichts mehr fällig: zweiter Durchgang sendet nichts */
    r = await aufruf('POST', '/ausgang/verarbeiten', { rolle: 'buero' });
    assert.deepEqual(r.body, { versucht: 0, gesendet: 0, wiederholt: 0, aufgegeben: 0 });
    assert.equal(u.emp.anfragen.length, 1);
  } finally { await u.stop(); }
});

test('Wiederholung: festes Raster, gleiche ereignisId, neue Signatur, nie zu früh', async () => {
  const u = await umgebung();
  try {
    const { aufruf } = u.t;
    const r = await aufruf('POST', '/anfragen', { rolle: 'erfassen', body: { betreff: 'x' } }); ok(r, 201);
    u.emp.standard = 500;
    await u.t.app.ausgang.verarbeite();
    assert.equal(u.emp.anfragen.length, 1);
    let z = zeilen(u.t)[0];
    assert.equal(z.status, 'offen'); assert.equal(z.versuche, 1); assert.equal(z.letzter_status, 500);
    assert.equal(z.faellig_ms, START_MS + 60000);
    assert.equal(z.letzter_fehler, 'Das Ziel antwortete mit Status 500.');
    assert.ok(!z.letzter_fehler.includes('geheimer'), 'der Text des Empfängers wird nicht übernommen');
    /* knapp vor der Zeit: nichts. genau zur Zeit: zweiter Versuch (jetzt erfolgreich) */
    u.zeit.ms = START_MS + 59999;
    await u.t.app.ausgang.verarbeite();
    assert.equal(u.emp.anfragen.length, 1);
    u.emp.standard = 200;
    u.zeit.ms = START_MS + 60000;
    await u.t.app.ausgang.verarbeite();
    assert.equal(u.emp.anfragen.length, 2);
    z = zeilen(u.t)[0];
    assert.equal(z.status, 'gesendet'); assert.equal(z.versuche, 2); assert.equal(z.letzter_fehler, null); assert.equal(z.abgeschlossen_ms, START_MS + 60000);
    const [a1, a2] = u.emp.anfragen;
    assert.equal(a1.body, a2.body, 'gleicher Inhalt');
    assert.equal(a1.headers['x-auftragswerk-ereignis-id'], a2.headers['x-auftragswerk-ereignis-id']);
    assert.notEqual(a1.headers['x-auftragswerk-signatur'], a2.headers['x-auftragswerk-signatur'], 'neuer Zeitstempel, neue Signatur');
    assert.equal(pruefeSignatur({ geheimnis: GEHEIM, zeitstempel: a2.headers['x-auftragswerk-zeitstempel'], signaturKopf: a2.headers['x-auftragswerk-signatur'], roh: a2.body, jetztSekunden: (START_MS + 60000) / 1000 }).ok, true);
  } finally { await u.stop(); }
});

test('Aufgeben nach sechs Versuchen, danach erneut senden von Hand', async () => {
  const u = await umgebung();
  try {
    const { aufruf } = u.t;
    let r = await aufruf('POST', '/anfragen', { rolle: 'erfassen', body: { betreff: 'x' } }); ok(r, 201);
    u.emp.standard = 503;
    let jetzt = START_MS;
    for (let n = 1; n <= 6; n++) {
      u.zeit.ms = jetzt;
      await u.t.app.ausgang.verarbeite();
      assert.equal(u.emp.anfragen.length, n, `Versuch ${n}`);
      const z = zeilen(u.t)[0];
      assert.equal(z.versuche, n);
      if (n < 6) {
        const warte = kern.PAUSEN_SEKUNDEN[n - 1] * 1000;
        assert.equal(z.status, 'offen');
        assert.equal(z.faellig_ms, jetzt + warte);
        u.zeit.ms = jetzt + warte - 1;
        await u.t.app.ausgang.verarbeite();
        assert.equal(u.emp.anfragen.length, n, 'eine Millisekunde zu früh');
        jetzt += warte;
      }
    }
    let z = zeilen(u.t)[0];
    assert.equal(z.status, 'aufgegeben'); assert.equal(z.versuche, 6); assert.equal(z.letzter_status, 503);
    assert.equal(jetzt - START_MS, (60 + 300 + 1800 + 7200 + 43200) * 1000, 'insgesamt 52.560 Sekunden bis zum letzten Versuch');
    /* danach passiert nichts mehr von allein */
    u.zeit.ms = jetzt + 30 * TAG - 1;
    await u.t.app.ausgang.verarbeite();
    assert.equal(u.emp.anfragen.length, 6);
    /* erneut: nur aus "aufgegeben", beginnt bei null */
    r = await aufruf('POST', `/ausgang/lieferungen/${z.id}/erneut`, { rolle: 'lesen' }); ok(r, 403);
    r = await aufruf('POST', '/ausgang/lieferungen/999/erneut', { rolle: 'buero' }); ok(r, 404);
    u.emp.standard = 200;
    r = await aufruf('POST', `/ausgang/lieferungen/${z.id}/erneut`, { rolle: 'buero' });
    ok(r, 200); assert.equal(r.body.status, 'offen'); assert.equal(r.body.versuche, 0); assert.equal(r.body.letzterFehler, null);
    r = await aufruf('POST', '/ausgang/verarbeiten', { rolle: 'buero' }); ok(r, 200);
    z = zeilen(u.t)[0];
    assert.equal(z.status, 'gesendet'); assert.equal(z.versuche, 1);
    r = await aufruf('POST', `/ausgang/lieferungen/${z.id}/erneut`, { rolle: 'buero' }); ok(r, 409);
  } finally { await u.stop(); }
});

test('Fehlerfälle: Weiterleitung, nicht erreichbar, Zeitüberschreitung, unbekanntes Ziel', async () => {
  let abruf = null;
  const u = await umgebung({ abrufen: (...a) => (abruf ? abruf(...a) : fetch(...a)) });
  try {
    const { aufruf } = u.t;
    const letzte = () => zeilen(u.t).at(-1);
    const spaeter = async () => { u.zeit.ms += 10 * TAG; await u.t.app.ausgang.verarbeite(); };
    const r = await aufruf('POST', '/anfragen', { rolle: 'erfassen', body: { betreff: 'x' } }); ok(r, 201);
    /* Weiterleitung wird nicht verfolgt */
    u.emp.standard = 302;
    await u.t.app.ausgang.verarbeite();
    assert.equal(u.emp.anfragen.length, 1, 'die Weiterleitung wurde nicht verfolgt (sonst wäre eine zweite Anfrage am Empfänger angekommen)');
    assert.equal(u.emp.anfragen[0].url, '/webhook/geheimer-pfad');
    assert.match(letzte().letzter_fehler, /Verbindung fehlgeschlagen/);
    assert.equal(letzte().versuche, 1);
    /* Empfänger nicht erreichbar, Meldung der Netzbibliothek enthält Adresse und wird nicht übernommen */
    u.emp.standard = 200;
    abruf = async () => { throw new TypeError('fetch failed http://127.0.0.1/webhook/geheimer-pfad'); };
    await spaeter();
    assert.equal(letzte().versuche, 2);
    assert.equal(letzte().letzter_fehler, 'Verbindung fehlgeschlagen (oder Weiterleitung, die nicht erlaubt ist).');
    /* Zeitüberschreitung */
    abruf = async () => { throw Object.assign(new Error('x'), { name: 'TimeoutError' }); };
    await spaeter();
    assert.equal(letzte().versuche, 3);
    assert.equal(letzte().letzter_fehler, 'Keine Antwort innerhalb von 8 Sekunden.');
    /* wieder normal */
    abruf = null;
    await spaeter();
    assert.equal(letzte().status, 'gesendet'); assert.equal(letzte().versuche, 4);
    /* Ziel steht nicht mehr in der Konfiguration: sofort aufgegeben, kein Netz */
    u.t.db.prepare("INSERT INTO ausgang (ereignis, ereignis_id, ziel, erzeugt_am, nutzlast_json, faellig_ms) VALUES ('anfrage.angelegt', ?, 'weg', 'x', '{}', ?)").run('1'.repeat(36), u.zeit.ms);
    const n = u.emp.anfragen.length;
    await u.t.app.ausgang.verarbeite();
    assert.equal(letzte().status, 'aufgegeben'); assert.equal(letzte().letzter_fehler, 'Das Ziel steht nicht mehr in der Konfiguration.'); assert.equal(u.emp.anfragen.length, n);
  } finally { await u.stop(); }
});

test('Zwei Durchgänge gleichzeitig senden nur einmal', async () => {
  const u = await umgebung();
  try {
    const { aufruf } = u.t;
    for (let i = 0; i < 3; i++) { const r = await aufruf('POST', '/anfragen', { rolle: 'erfassen', body: { betreff: `x${i}` } }); ok(r, 201); }
    const [a, b] = await Promise.all([u.t.app.ausgang.verarbeite(), u.t.app.ausgang.verarbeite()]);
    assert.deepEqual(a, b);
    assert.equal(u.emp.anfragen.length, 3);
    assert.deepEqual(zeilen(u.t).map(z => z.versuche), [1, 1, 1]);
  } finally { await u.stop(); }
});

test('Ein Durchgang sendet höchstens 20, der Rest kommt beim nächsten', async () => {
  const u = await umgebung();
  try {
    for (let i = 0; i < 25; i++) u.t.app.ausgang.meldeEreignis('anfrage.angelegt', { anfrageId: i + 1, quelle: 'manuell' });
    let r = await u.t.aufruf('POST', '/ausgang/verarbeiten', { rolle: 'buero' });
    assert.equal(r.body.gesendet, 20);
    r = await u.t.aufruf('POST', '/ausgang/verarbeiten', { rolle: 'buero' });
    assert.equal(r.body.gesendet, 5);
    assert.deepEqual(u.emp.anfragen.map(a => JSON.parse(a.body).daten.anfrageId), Array.from({ length: 25 }, (_, i) => i + 1), 'in der Reihenfolge der Entstehung');
  } finally { await u.stop(); }
});

test('CSV-Ablage: Datei mit BOM und Kopfzeile, jede Zeile einmal, von unserem Leser lesbar', async () => {
  const u = await umgebung({ ziele: () => [{ name: 'tabelle', typ: 'csv', datei: 'ereignisse.csv', ereignisse: ['*'] }] });
  try {
    const { aufruf } = u.t;
    for (const b of ['a', 'b']) { const r = await aufruf('POST', '/anfragen', { rolle: 'erfassen', body: { betreff: b } }); ok(r, 201); }
    await u.t.app.ausgang.verarbeite();
    const datei = path.join(u.ordner, 'ausgang', 'ereignisse.csv');
    const roh = fs.readFileSync(datei);
    assert.deepEqual([...roh.subarray(0, 3)], [0xEF, 0xBB, 0xBF], 'BOM');
    assert.ok(roh.toString('utf8').includes('\r\n'));
    const l = kern.leseCsv(roh.toString('utf8'));
    assert.equal(l.ok, true);
    assert.deepEqual(l.zeilen[0], kern.CSV_KOPF);
    assert.equal(l.zeilen.length, 3);
    assert.deepEqual(l.zeilen.slice(1).map(z => JSON.parse(z[3])), [{ anfrageId: 1, quelle: 'manuell' }, { anfrageId: 2, quelle: 'manuell' }]);
    assert.deepEqual(zeilen(u.t).map(z => z.ereignis_id), l.zeilen.slice(1).map(z => z[2]));
    /* weiter anhängen, Kopfzeile nicht noch einmal */
    const r = await aufruf('POST', '/anfragen', { rolle: 'erfassen', body: { betreff: 'c' } }); ok(r, 201);
    await u.t.app.ausgang.verarbeite();
    assert.equal(kern.leseCsv(fs.readFileSync(datei, 'utf8')).zeilen.length, 4);
    /* Datei nicht beschreibbar (Ordner an ihrer Stelle): Fehler mit eigenem Text, kein Absturz */
    fs.rmSync(datei); fs.mkdirSync(datei);
    const r2 = await aufruf('POST', '/anfragen', { rolle: 'erfassen', body: { betreff: 'd' } }); ok(r2, 201);
    await u.t.app.ausgang.verarbeite();
    assert.equal(zeilen(u.t).at(-1).letzter_fehler, 'Die Datei konnte nicht geschrieben werden.');
    assert.equal(zeilen(u.t).at(-1).status, 'offen');
  } finally { await u.stop(); }
});

test('Test-Adapter und Prüfaufruf: Schnittstelle, Rollen, nichts Geheimes in den Antworten', async () => {
  const u = await umgebung({ ziele: emp => [
    { name: 'n8n', typ: 'webhook', url: emp.url, geheimnis: GEHEIM, ereignisse: ['*'] },
    { name: 'tabelle', typ: 'csv', datei: 'ereignisse.csv', ereignisse: ['auftrag.angelegt'] },
    { name: 'probe', typ: 'test', ereignisse: ['buchung.angelegt'] }
  ] });
  try {
    const { aufruf } = u.t;
    let r = await aufruf('GET', '/ausgang/ziele', { rolle: 'lesen' });
    ok(r, 200);
    assert.deepEqual(r.body.items.map(z => [z.name, z.typ, z.adresse]), [['n8n', 'webhook', u.emp.origin], ['tabelle', 'csv', 'ausgang/ereignisse.csv'], ['probe', 'test', 'Arbeitsspeicher']]);
    assert.ok(!r.text.includes(GEHEIM), 'Geheimnis nie in der Antwort');
    assert.ok(!r.text.includes('geheimer-pfad'), 'Pfad der Adresse nie in der Antwort');
    r = await aufruf('GET', '/ausgang/ziele', { rolle: null }); ok(r, 401);

    /* Prüfaufruf an das Test-Ziel */
    r = await aufruf('POST', '/ausgang/test', { rolle: 'lesen', body: { ziel: 'probe' } }); ok(r, 403);
    r = await aufruf('POST', '/ausgang/test', { rolle: 'erfassen', body: { ziel: 'probe' } }); ok(r, 403);
    r = await aufruf('POST', '/ausgang/test', { rolle: 'buero', body: { ziel: 'gibtsnicht' } }); ok(r, 404);
    r = await aufruf('POST', '/ausgang/test', { rolle: 'buero', body: { ziel: 'probe', extra: 1 } }); ok(r, 400);
    r = await aufruf('POST', '/ausgang/test', { rolle: 'buero', body: {} }); ok(r, 400);
    r = await aufruf('POST', '/ausgang/test', { rolle: 'buero', body: { ziel: 'probe' } });
    ok(r, 201);
    assert.equal(r.body.ereignis, 'test.ping'); assert.equal(r.body.ziel, 'probe'); assert.equal(r.body.status, 'gesendet'); assert.equal(r.body.versuche, 1);
    assert.equal(u.t.app.ausgang.gemerkt.length, 1);
    assert.deepEqual(u.t.app.ausgang.gemerkt[0].daten, { ziel: 'probe' });
    assert.equal(u.emp.anfragen.length, 0, 'ein Test an ein Ziel geht nicht an die anderen');
    /* Prüfaufruf an den Webhook */
    r = await aufruf('POST', '/ausgang/test', { rolle: 'admin', body: { ziel: 'n8n' } });
    ok(r, 201); assert.equal(r.body.status, 'gesendet');
    assert.equal(u.emp.anfragen.length, 1); assert.equal(u.emp.anfragen[0].headers['x-auftragswerk-ereignis'], 'test.ping');

    /* Liste, Filter, Zähler */
    r = await aufruf('GET', '/ausgang/lieferungen', { rolle: 'lesen' });
    ok(r, 200); assert.equal(r.body.items.length, 2); assert.deepEqual(r.body.zaehler, { offen: 0, gesendet: 2, aufgegeben: 0 });
    assert.equal(r.body.items[0].ziel, 'n8n', 'neueste zuerst');
    r = await aufruf('GET', '/ausgang/lieferungen?ziel=probe', { rolle: 'lesen' }); ok(r, 200); assert.equal(r.body.items.length, 1);
    r = await aufruf('GET', '/ausgang/lieferungen?status=offen', { rolle: 'lesen' }); ok(r, 200); assert.equal(r.body.items.length, 0);
    r = await aufruf('GET', '/ausgang/lieferungen?status=kaputt', { rolle: 'lesen' }); ok(r, 400);
    r = await aufruf('GET', '/ausgang/lieferungen?limit=1', { rolle: 'lesen' }); ok(r, 200); assert.equal(r.body.items.length, 1);
    r = await aufruf('POST', '/ausgang/verarbeiten', { rolle: 'lesen' }); ok(r, 403);
    r = await aufruf('POST', '/ausgang/verarbeiten', { rolle: 'erfassen' }); ok(r, 403);
  } finally { await u.stop(); }
});

test('Aufräumen: gesendete Einträge nach 30 Tagen, aufgegebene nach 90 Tagen', async () => {
  const u = await umgebung({ ziele: () => [{ name: 'probe', typ: 'test', ereignisse: ['*'] }] });
  try {
    const a = u.t.app.ausgang;
    a.meldeEreignis('anfrage.angelegt', { anfrageId: 1, quelle: 'manuell' });
    await a.verarbeite();
    u.t.db.prepare("INSERT INTO ausgang (ereignis, ereignis_id, ziel, erzeugt_am, nutzlast_json, status, versuche, faellig_ms, abgeschlossen_ms, letzter_fehler) VALUES ('anfrage.angelegt', ?, 'weg', 'x', '{}', 'aufgegeben', 6, ?, ?, 'x')").run('2'.repeat(36), START_MS, START_MS);
    u.zeit.ms = START_MS + 30 * TAG;       /* genau 30 Tage: bleibt */
    await a.verarbeite();
    assert.equal(zeilen(u.t).length, 2);
    u.zeit.ms = START_MS + 30 * TAG + 1;   /* eine Millisekunde mehr: der gesendete geht */
    await a.verarbeite();
    assert.deepEqual(zeilen(u.t).map(z => z.status), ['aufgegeben']);
    u.zeit.ms = START_MS + 90 * TAG + 1;
    await a.verarbeite();
    assert.equal(zeilen(u.t).length, 0);
  } finally { await u.stop(); }
});

test('Ohne eingerichtete Ziele: keine Einträge, Schnittstelle antwortet leer', async () => {
  const t = await starte({});
  try {
    const r = await t.aufruf('POST', '/anfragen', { rolle: 'erfassen', body: { betreff: 'x' } }); ok(r, 201);
    assert.equal(t.db.prepare('SELECT COUNT(*) AS n FROM ausgang').get().n, 0);
    let a = await t.aufruf('GET', '/ausgang/ziele', { rolle: 'lesen' }); ok(a, 200); assert.deepEqual(a.body, { items: [] });
    a = await t.aufruf('GET', '/ausgang/lieferungen', { rolle: 'lesen' }); ok(a, 200); assert.deepEqual(a.body, { items: [], zaehler: { offen: 0, gesendet: 0, aufgegeben: 0 } });
    a = await t.aufruf('POST', '/ausgang/test', { rolle: 'buero', body: { ziel: 'x' } }); ok(a, 404);
  } finally { await t.stop(); }
});

test('Zeitüberschreitung (echt, 8 Sekunden): ein Empfänger, der nie antwortet, blockiert den Ausgang nicht endlos', async () => {
  const u = await umgebung();
  try {
    const r = await u.t.aufruf('POST', '/anfragen', { rolle: 'erfassen', body: { betreff: 'x' } }); ok(r, 201);
    u.emp.haengt = true;
    const start = Date.now();
    await u.t.app.ausgang.verarbeite();
    const dauer = Date.now() - start;
    assert.ok(dauer >= 7500 && dauer < 15000, `Dauer ${dauer} ms`);
    assert.equal(u.emp.anfragen.length, 1);
    assert.equal(zeilen(u.t)[0].letzter_fehler, 'Keine Antwort innerhalb von 8 Sekunden.');
    assert.equal(zeilen(u.t)[0].status, 'offen');
  } finally { await u.stop(); }
});

test('Jeder Ereignistext lässt sich verlustfrei lesen und wieder schreiben (n8n baut den Text daraus neu)', async () => {
  const u = await umgebung({ ziele: () => [{ name: 'probe', typ: 'test', ereignisse: ['*'] }] });
  try {
    const a = u.t.app.ausgang;
    const beispiele = {
      'anfrage.angelegt': { anfrageId: 7, quelle: 'e-mail ä ö ü ß €' },
      'angebot.freigegeben': { angebotId: 1, nummer: 'A-2026-0001' },
      'angebot.angenommen': { angebotId: 1, nummer: '"Anführungszeichen" und \\ Rückstrich' },
      'angebot.abgelehnt': { angebotId: 1, nummer: 'x/y' },
      'auftrag.angelegt': { auftragId: 3, angebotId: 1 },
      'auftrag.status_geaendert': { auftragId: 3, status: 'geplant' },
      'buchung.angelegt': { buchungId: 12, auftragId: 3, art: 'einnahme' },
      'buchungen.importiert': { auftragId: 3, anzahl: 250 }
    };
    for (const [e, d] of Object.entries(beispiele)) a.meldeEreignis(e, d);
    for (const z of zeilen(u.t)) assert.equal(JSON.stringify(JSON.parse(z.nutzlast_json)), z.nutzlast_json, z.ereignis);
    assert.equal(zeilen(u.t).length, Object.keys(beispiele).length);
  } finally { await u.stop(); }
});

test('n8n-Workflow zum Empfangen: sein Code und seine Ausdrücke prüfen eine echte Anfrage richtig (nachgespielt, nicht in n8n selbst)', async () => {
  const w = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'n8n', 'auftragswerk-ereignis-empfang.json'), 'utf8'));
  const node = n => w.nodes.find(x => x.name === n);
  const code = node('2 Paket vorbereiten').parameters.jsCode;
  const krypto = node('3 Signatur rechnen').parameters;
  const bedingungen = node('4 If Stempel stimmt').parameters.conditions.conditions;
  /* Ausdrücke wie "={{ ... }}" nachspielen: nur $json und $env sind bekannt */
  const auswerten = (ausdruck, json, env) => new Function('$json', '$env', `return (${ausdruck.replace(/^=\{\{\s*/, '').replace(/\s*\}\}$/, '')});`)(json, env);
  const env = { AUFTRAGSWERK_EREIGNIS_GEHEIMNIS: GEHEIM };
  assert.equal(krypto.secret, '={{ $env.AUFTRAGSWERK_EREIGNIS_GEHEIMNIS }}', 'das Geheimnis steht nicht im Workflow, nur der Name der Variable');
  assert.ok(!JSON.stringify(w).includes(GEHEIM));

  const u = await umgebung();
  try {
    u.t.app.ausgang.meldeEreignis('auftrag.angelegt', { auftragId: 3, angebotId: 1 });
    await u.t.app.ausgang.verarbeite();
    const gesendet = u.emp.anfragen[0];
    /* wie n8n das Paket nach dem Webhook-Eingang liefert: Kopfzeilen (klein geschrieben) und der gelesene JSON-Inhalt */
    const eingabe = (kopf = gesendet.headers, body = JSON.parse(gesendet.body)) => ({ first: () => ({ json: { headers: kopf, body } }) });
    const pruefe = (uhrMs, kopf, body) => {
      const paket = new Function('$input', 'Date', code)(eingabe(kopf, body), { now: () => uhrMs })[0].json;
      paket.signatur = crypto.createHmac('sha256', auswerten(krypto.secret, paket, env)).update(auswerten(krypto.value, paket, env)).digest('hex');
      assert.equal(krypto.encoding, 'hex'); assert.equal(krypto.type, 'SHA256');
      return { paket, echt: bedingungen.every(b => { const l = auswerten(b.leftValue, paket, env); return b.operator.type === 'boolean' ? l === true : l === auswerten(b.rightValue, paket, env); }) };
    };
    const jetzt = START_MS + 5000;
    const gut = pruefe(jetzt, gesendet.headers);
    assert.equal(gut.echt, true);
    assert.equal(gut.paket.ereignis, 'auftrag.angelegt'); assert.deepEqual(gut.paket.daten, { auftragId: 3, angebotId: 1 });
    assert.equal(gut.paket.ereignisId, zeilen(u.t)[0].ereignis_id);
    assert.equal(gut.paket.roh, gesendet.body, 'derselbe Text, der signiert wurde');
    /* verändert, zu spät, fehlende oder falsche Kopfzeilen */
    const body = JSON.parse(gesendet.body);
    assert.equal(pruefe(jetzt, gesendet.headers, { ...body, daten: { ...body.daten, auftragId: 4 } }).echt, false, 'Inhalt verändert');
    assert.equal(pruefe(jetzt + 301000, gesendet.headers).echt, false, 'zu alt');
    assert.equal(pruefe(START_MS - 301000, gesendet.headers).echt, false, 'aus der Zukunft');
    assert.equal(pruefe(jetzt, { ...gesendet.headers, 'x-auftragswerk-signatur': 'sha256=' + '0'.repeat(64) }).echt, false, 'falsche Signatur');
    assert.equal(pruefe(jetzt, { ...gesendet.headers, 'x-auftragswerk-signatur': undefined }).echt, false, 'Signatur fehlt');
    assert.equal(pruefe(jetzt, { ...gesendet.headers, 'x-auftragswerk-zeitstempel': undefined }).echt, false, 'Zeitstempel fehlt');
    assert.equal(pruefe(jetzt, {}).echt, false, 'keine Kopfzeilen');
  } finally { await u.stop(); }

  /* Aufbau: Weiche oben (echt) zu "Dein Ablauf", unten (unecht) zu "Antwort 401"; beide Antworten mit passendem Status */
  assert.deepEqual(w.connections['4 If Stempel stimmt'].main.map(a => a.map(x => x.node)), [['5 Dein Ablauf'], ['7 Antwort 401']]);
  assert.equal(node('6 Antwort 200').parameters.options.responseCode, 200);
  assert.equal(node('7 Antwort 401').parameters.options.responseCode, 401);
  assert.equal(node('1 Ereignis-Eingang').parameters.responseMode, 'responseNode');
});
