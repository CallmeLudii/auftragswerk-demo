'use strict';
/*
  Test je Schnittstelle: Jeder Aufruf geht über echtes HTTP. Der Server prüft Eingabe und Antwort gegen openapi/openapi.json
  (pruefeAntworten ist in den Tests an, eine Abweichung ergibt Status 500 und lässt den Test scheitern).
  Am Ende prüft ein Test, dass JEDE Operation der Datei mindestens einmal erfolgreich aufgerufen wurde.
*/
const test = require('node:test');
const assert = require('node:assert/strict');
const { starte, BEISPIEL_ANFRAGE } = require('./api-helfer');
const { pruefe } = require('../server/schema-check');

/* Wetter-Fixture: echte Antwort der Quelle vom 15.12.2026 (Bayreuth). Die Tage werden auf den Test-Tag 01.03.2026 verschoben. */
const fs = require('node:fs');
const path = require('node:path');
const FIXTURE = fs.readFileSync(path.join(__dirname, 'fixtures', 'brightsky-bayreuth-2026-12-15.json'), 'utf8');
const verschoben = () => JSON.parse(FIXTURE.replace(/2026-12-(\d{2})/g, (_, d) => `2026-03-${String(Number(d) - 14).padStart(2, '0')}`));
const wetter = { aufrufe: [], modus: 'ok' };
const wetterQuelle = async p => {
  wetter.aufrufe.push(p);
  if (wetter.modus === 'aus') throw new Error('Quelle nicht erreichbar');
  return verschoben();
};

let t;
test.before(async () => { t = await starte({ ausgangConfig: { ziele: [{ name: 'probe', typ: 'test', ereignisse: ['*'] }] }, eingangConfig: { geheimnis: 'test-geheimnis-test-geheimnis-test-1234' }, wetterConfig: { ort: 'Bayreuth', lat: 49.94, lon: 11.58 }, wetterQuelle }); });
test.after(async () => { await t.stop(); });

const ok = (r, status) => assert.equal(r.status, status, `Erwartet ${status}, bekommen ${r.status}: ${r.text}`);

test('Ablauf von der Anfrage bis zur Finanzübersicht (alle Rollen und Statuswechsel)', async () => {
  const { aufruf } = t;

  /* offen ohne Anmeldung */
  let r = await aufruf('GET', '/health', { rolle: null });
  ok(r, 200); assert.equal(r.body.apiVersion, 'v1');
  r = await aufruf('GET', '/openapi.json', { rolle: null });
  ok(r, 200); assert.equal(r.body.openapi, '3.0.3');

  /* Preisliste */
  r = await aufruf('GET', '/preisliste', { rolle: 'lesen' });
  ok(r, 200); assert.equal(r.body.version, 1);

  /* unvollständige Anfrage aus einer E-Mail, erfasst mit der Rolle "erfassen" (zum Beispiel n8n) */
  r = await aufruf('POST', '/anfragen', { rolle: 'erfassen', body: { quelle: 'email', betreff: 'Anfrage', text: 'Hallo, ich brauche einen Maler.', kunde: { email: 'max@beispiel.example' } } });
  ok(r, 201); assert.equal(r.body.status, 'erfasst'); assert.equal(r.body.id, 1);

  r = await aufruf('POST', '/anfragen/1/pruefung', { rolle: 'erfassen' });
  ok(r, 200);
  assert.equal(r.body.status, 'rueckfrage');
  assert.equal(r.body.pruefung.vollstaendig, false);
  assert.equal(r.body.pruefung.rueckfrageEntwurf.versendet, false);
  assert.match(r.body.pruefung.rueckfrageEntwurf.text, /Wie ist Ihr Name\?/);

  /* Antworten kommen: Anfrage ergänzen, dann erneut prüfen */
  r = await aufruf('PATCH', '/anfragen/1', { rolle: 'erfassen', body: { kunde: BEISPIEL_ANFRAGE.kunde, einsatzort: BEISPIEL_ANFRAGE.einsatzort, aufmass: BEISPIEL_ANFRAGE.aufmass } });
  ok(r, 200); assert.equal(r.body.status, 'erfasst'); assert.equal(r.body.pruefung, null);
  r = await aufruf('POST', '/anfragen/1/pruefung', { rolle: 'erfassen' });
  ok(r, 200); assert.equal(r.body.status, 'geprueft'); assert.equal(r.body.pruefung.vollstaendig, true);
  assert.equal(r.body.pruefung.rueckfrageEntwurf, null);

  /* Angebot: nicht mit der Rolle "erfassen" */
  r = await aufruf('POST', '/anfragen/1/angebot', { rolle: 'erfassen' });
  ok(r, 403); assert.equal(r.body.fehler.code, 'rolle_reicht_nicht');
  r = await aufruf('POST', '/anfragen/1/angebot', { rolle: 'buero' });
  ok(r, 201);
  assert.equal(r.body.status, 'entwurf');
  assert.equal(r.body.nummer, 'A-2026-0001');
  assert.equal(r.body.nettoCent, 71075);   // Handrechnung aus tests/kern.test.js
  assert.equal(r.body.mwstCent, 13504);
  assert.equal(r.body.bruttoCent, 84579);
  assert.equal(r.body.positionen.length, 5);

  r = await aufruf('GET', '/anfragen/1', { rolle: 'lesen' });
  ok(r, 200); assert.equal(r.body.status, 'angebot_erstellt');
  r = await aufruf('PATCH', '/anfragen/1', { rolle: 'erfassen', body: { betreff: 'zu spät' } });
  ok(r, 409);

  r = await aufruf('GET', '/angebote/1', { rolle: 'lesen' });
  ok(r, 200); assert.equal(r.body.freigegebenVon, null);

  /* Freigabe durch einen Menschen: Automatisierung darf nicht, ohne Name geht es nicht, doppelt geht es nicht */
  r = await aufruf('POST', '/angebote/1/freigabe', { rolle: 'erfassen', body: { freigegebenVon: 'Erika Muster' } });
  ok(r, 403);
  r = await aufruf('POST', '/angebote/1/freigabe', { rolle: 'buero', body: { freigegebenVon: '   ' } });
  ok(r, 422);
  r = await aufruf('POST', '/angebote/1/freigabe', { rolle: 'buero', body: { freigegebenVon: 'Erika Muster' } });
  ok(r, 200); assert.equal(r.body.status, 'freigegeben'); assert.equal(r.body.freigegebenVon, 'Erika Muster');
  r = await aufruf('POST', '/angebote/1/freigabe', { rolle: 'buero', body: { freigegebenVon: 'Erika Muster' } });
  ok(r, 409);

  /* Auftrag erst nach Annahme */
  r = await aufruf('POST', '/angebote/1/auftrag', { rolle: 'buero', body: {} });
  ok(r, 409);
  r = await aufruf('POST', '/angebote/1/annahme', { rolle: 'buero' });
  ok(r, 200); assert.equal(r.body.status, 'angenommen');
  r = await aufruf('POST', '/angebote/1/auftrag', { rolle: 'buero', body: { startDatum: '2026-03-10', endDatum: '2026-03-09' } });
  ok(r, 422);
  r = await aufruf('POST', '/angebote/1/auftrag', { rolle: 'buero', body: { startDatum: '2026-03-10', endDatum: '2026-03-12' } });
  ok(r, 201);
  assert.equal(r.body.titel, 'Auftrag A-2026-0001');
  assert.equal(r.body.einsatzOrt, 'Beispielstadt');
  assert.equal(r.body.status, 'angelegt');
  r = await aufruf('POST', '/angebote/1/auftrag', { rolle: 'buero', body: {} });
  ok(r, 409);

  /* Auftrag führen */
  r = await aufruf('PATCH', '/auftraege/1', { rolle: 'buero', body: { fortschrittProzent: 40 } });
  ok(r, 200); assert.equal(r.body.fortschrittProzent, 40);
  r = await aufruf('PATCH', '/auftraege/1', { rolle: 'buero', body: { endDatum: '2026-03-01' } });
  ok(r, 422);
  r = await aufruf('POST', '/auftraege/1/status', { rolle: 'buero', body: { status: 'abgeschlossen' } });
  ok(r, 409);
  r = await aufruf('POST', '/auftraege/1/status', { rolle: 'buero', body: { status: 'geplant' } });
  ok(r, 200); assert.equal(r.body.status, 'geplant');
  r = await aufruf('GET', '/auftraege/1', { rolle: 'lesen' });
  ok(r, 200); assert.equal(r.body.status, 'geplant');

  /* Einnahmen und Ausgaben */
  r = await aufruf('POST', '/auftraege/1/buchungen', { rolle: 'buero', body: { art: 'einnahme', kategorie: 'Anzahlung', betragCent: 50000, datum: '2026-03-05' } });
  ok(r, 201); assert.equal(r.body.quelle, 'manuell');
  r = await aufruf('POST', '/auftraege/1/buchungen', { rolle: 'buero', body: { art: 'ausgabe', kategorie: 'Material', betragCent: 18450, datum: '2026-03-06', beschreibung: 'Farbe' } });
  ok(r, 201);
  r = await aufruf('POST', '/auftraege/1/buchungen', { rolle: 'buero', body: { art: 'ausgabe', kategorie: 'Material', betragCent: 100, datum: '2026-02-30' } });
  ok(r, 422);
  r = await aufruf('POST', '/auftraege/1/buchungen', { rolle: 'buero', body: { art: 'ausgabe', kategorie: 'Material', betragCent: 0, datum: '2026-03-06' } });
  ok(r, 400);
  r = await aufruf('GET', '/auftraege/1/buchungen', { rolle: 'lesen' });
  ok(r, 200); assert.equal(r.body.gesamt, 2);
  r = await aufruf('GET', '/auftraege/1/finanzen', { rolle: 'lesen' });
  ok(r, 200);
  assert.equal(r.body.einnahmenCent, 50000);
  assert.equal(r.body.ausgabenCent, 18450);
  assert.equal(r.body.saldoCent, 31550);
  assert.equal(r.body.margePromille, 631); // 31550 * 1000 / 50000 = 631,0
  assert.equal(r.body.nachKategorie['ausgabe:Material'], 18450);

  /* Listen */
  r = await aufruf('GET', '/anfragen', { rolle: 'lesen' });
  ok(r, 200); assert.equal(r.body.gesamt, 1);
  r = await aufruf('GET', '/anfragen?status=erfasst', { rolle: 'lesen' });
  ok(r, 200); assert.equal(r.body.gesamt, 0);
  r = await aufruf('GET', '/angebote?limit=1', { rolle: 'lesen' });
  ok(r, 200); assert.equal(r.body.items.length, 1);
  r = await aufruf('GET', '/auftraege?status=geplant', { rolle: 'lesen' });
  ok(r, 200); assert.equal(r.body.gesamt, 1);

  /* Zweites Angebot: ablehnen */
  r = await aufruf('POST', '/anfragen', { rolle: 'erfassen', body: BEISPIEL_ANFRAGE });
  ok(r, 201);
  const id2 = r.body.id;
  r = await aufruf('POST', `/anfragen/${id2}/angebot`, { rolle: 'buero' });
  ok(r, 409); // noch nicht geprüft
  r = await aufruf('POST', `/anfragen/${id2}/pruefung`, { rolle: 'erfassen' });
  ok(r, 200); assert.equal(r.body.status, 'geprueft');
  r = await aufruf('POST', `/anfragen/${id2}/angebot`, { rolle: 'buero' });
  ok(r, 201);
  const ang2 = r.body.id;
  r = await aufruf('POST', `/angebote/${ang2}/ablehnung`, { rolle: 'buero' });
  ok(r, 409); // Entwurf kann nicht abgelehnt werden, nur freigegeben und dann abgelehnt
  r = await aufruf('POST', `/angebote/${ang2}/freigabe`, { rolle: 'buero', body: { freigegebenVon: 'Erika Muster' } });
  ok(r, 200);
  r = await aufruf('POST', `/angebote/${ang2}/ablehnung`, { rolle: 'buero' });
  ok(r, 200); assert.equal(r.body.status, 'abgelehnt');

  /* Preisliste: nur admin, neue Version, danach 422 beim Berechnen mit entfernter Leistung */
  r = await aufruf('POST', '/anfragen', { rolle: 'erfassen', body: BEISPIEL_ANFRAGE });
  const id3 = r.body.id;
  r = await aufruf('POST', `/anfragen/${id3}/pruefung`, { rolle: 'erfassen' });
  ok(r, 200); assert.equal(r.body.status, 'geprueft');
  const nur = { gueltigAb: '2026-06-01', mwstProzent: 19, anfahrtCent: 5000, leistungen: { wand_streichen: { bezeichnung: 'Wände streichen', flaechenart: 'wand', preisCent: 800, anstriche: 2, materialMlProM2: 125, materialCentProLiter: 1200 } } };
  r = await aufruf('POST', '/preisliste', { rolle: 'buero', body: nur });
  ok(r, 403);
  r = await aufruf('POST', '/preisliste', { rolle: 'admin', body: { ...nur, gueltigAb: '2026-13-01' } });
  ok(r, 422);
  r = await aufruf('POST', '/preisliste', { rolle: 'admin', body: nur });
  ok(r, 201); assert.equal(r.body.version, 2);
  r = await aufruf('POST', `/anfragen/${id3}/angebot`, { rolle: 'buero' });
  ok(r, 422); assert.equal(r.body.fehler.code, 'berechnung_nicht_moeglich');
  assert.ok(r.body.fehler.details.some(d => /decke_streichen/.test(d)));
  r = await aufruf('GET', '/preisliste', { rolle: 'lesen' });
  ok(r, 200); assert.equal(r.body.version, 2);
});

test('Anmeldung, Rollen und ungültige Eingaben', async () => {
  const { aufruf } = t;
  let r;
  /* ohne oder mit falschem Token */
  r = await aufruf('GET', '/anfragen', { rolle: null });
  ok(r, 401); assert.equal(r.kopf.get('www-authenticate'), 'Bearer');
  r = await aufruf('GET', '/anfragen', { token: 'falsch' });
  ok(r, 401);
  r = await aufruf('GET', '/anfragen', { token: '' });
  ok(r, 401);
  /* Rollen: jede niedrigere Rolle scheitert an einer höheren Operation */
  r = await aufruf('POST', '/anfragen', { rolle: 'lesen', body: {} });
  ok(r, 403);
  r = await aufruf('POST', '/angebote/1/annahme', { rolle: 'erfassen' });
  ok(r, 403);
  r = await aufruf('POST', '/preisliste', { rolle: 'buero', body: {} });
  ok(r, 403);
  /* Rolle wird vor der Eingabe geprüft: ohne Recht kein Hinweis auf den Aufbau */
  r = await aufruf('POST', '/preisliste', { rolle: 'lesen', body: { unsinn: 1 } });
  ok(r, 403);
  /* Eingaben */
  r = await aufruf('POST', '/anfragen', { rolle: 'erfassen', body: { betrefff: 'Tippfehler' } });
  ok(r, 400); assert.ok(r.body.fehler.details.some(d => /unbekanntes Feld/.test(d)));
  r = await aufruf('POST', '/anfragen', { rolle: 'erfassen', body: { quelle: 'fax' } });
  ok(r, 400);
  r = await aufruf('POST', '/anfragen', { rolle: 'erfassen', body: { aufmass: { raeume: [{ laengeM: [] }] } } });
  ok(r, 400);
  r = await aufruf('POST', '/anfragen', { rolle: 'erfassen', roh: '{kaputt' });
  ok(r, 400); assert.equal(r.body.fehler.code, 'json_ungueltig');
  r = await aufruf('POST', '/anfragen', { rolle: 'erfassen', roh: '{}', typ: 'text/plain' });
  ok(r, 415);
  r = await aufruf('POST', '/angebote/1/freigabe', { rolle: 'buero' });
  ok(r, 400); assert.equal(r.body.fehler.code, 'eingabe_fehlt');
  r = await aufruf('PATCH', '/anfragen/1', { rolle: 'erfassen', body: {} });
  ok(r, 400);
  r = await aufruf('POST', '/anfragen', { rolle: 'erfassen', roh: JSON.stringify({ text: 'x'.repeat(1024 * 1024 + 10) }) });
  ok(r, 413);
  /* Parameter */
  r = await aufruf('GET', '/anfragen/abc', { rolle: 'lesen' });
  ok(r, 400);
  r = await aufruf('GET', '/anfragen/0', { rolle: 'lesen' });
  ok(r, 400);
  r = await aufruf('GET', '/anfragen?status=unbekannt', { rolle: 'lesen' });
  ok(r, 400);
  r = await aufruf('GET', '/anfragen?limit=500', { rolle: 'lesen' });
  ok(r, 400);
  r = await aufruf('GET', '/anfragen?sortiere=id', { rolle: 'lesen' });
  ok(r, 400);
  /* nicht gefunden, falsche Methode, unbekannte Adresse */
  for (const pfad of ['/anfragen/9999', '/angebote/9999', '/auftraege/9999', '/auftraege/9999/finanzen', '/auftraege/9999/buchungen']) {
    r = await aufruf('GET', pfad, { rolle: 'lesen' });
    ok(r, 404);
  }
  r = await aufruf('POST', '/auftraege/9999/status', { rolle: 'buero', body: { status: 'geplant' } });
  ok(r, 404);
  r = await aufruf('DELETE', '/anfragen/1', { rolle: 'admin' });
  ok(r, 405); assert.match(r.kopf.get('allow'), /GET/);
  r = await aufruf('GET', '/gibt-es-nicht', { rolle: 'admin' });
  ok(r, 404);
});

test('Antworten tragen Schutz-Kopfzeilen, Fehler verraten keine Interna', async () => {
  const r = await t.aufruf('GET', '/anfragen/9999', { rolle: 'lesen' });
  assert.equal(r.kopf.get('cache-control'), 'no-store');
  assert.equal(r.kopf.get('x-content-type-options'), 'nosniff');
  assert.match(r.kopf.get('content-type'), /application\/json/);
  assert.deepEqual(Object.keys(r.body), ['fehler']);
  assert.doesNotMatch(r.text, /node:|at .*\.js|sqlite/i);
});

test('Gespeicherte Anfrage-Daten stimmen mit den Eingaben überein (Kunde in eigener Tabelle)', () => {
  const k = t.db.prepare('SELECT name, email FROM kunde WHERE id = 1').get();
  assert.equal(k.name, 'Max Beispiel');
  assert.equal(k.email, 'max@beispiel.example');
  const a = t.db.prepare('SELECT kunde_id FROM anfrage WHERE id = 1').get();
  assert.equal(a.kunde_id, 1);
});

test('Der Prüfer erkennt eine absichtlich falsche Antwort (Gegenprobe für die Tests selbst)', () => {
  const schema = t.app.spec.components.schemas.Auftrag;
  const gut = { id: 1, angebotId: 1, titel: 'x', status: 'angelegt', einsatzPlz: null, einsatzOrt: null, startDatum: null, endDatum: null, fortschrittProzent: 0, erstelltAm: 'x' };
  assert.deepEqual(pruefe(schema, gut, t.app.spec), []);
  assert.ok(pruefe(schema, { ...gut, status: 'fertig' }, t.app.spec).length > 0);
  assert.ok(pruefe(schema, { ...gut, fortschrittProzent: '0' }, t.app.spec).length > 0);
  const ohne = { ...gut }; delete ohne.titel;
  assert.ok(pruefe(schema, ohne, t.app.spec).length > 0);
});

/* ---------- Phase 4: Sitzung, Aufgaben, Änderungen, Dashboard, Oberfläche ---------- */
const COOKIE = antwort => {
  const c = antwort.kopf.get('set-cookie');
  return c ? c.split(';')[0] : null;
};

test('Sitzung im Browser: Cookie, Schutzkopf, Rollen, Abmeldung', async () => {
  const { aufruf } = t;
  let r = await aufruf('POST', '/sitzung', { rolle: null, body: { token: 'falsch' } });
  ok(r, 401);
  r = await aufruf('POST', '/sitzung', { rolle: null, body: { token: 'test-buero' } });
  ok(r, 200);
  assert.deepEqual(r.body, { name: 'zugang-buero', rolle: 'buero' });
  const set = r.kopf.get('set-cookie');
  assert.match(set, /^aw_sid=[A-Za-z0-9_-]{43};/);
  assert.match(set, /HttpOnly/); assert.match(set, /SameSite=Strict/); assert.match(set, /Path=\//);
  assert.ok(!set.includes('test-buero') && !r.text.includes('test-buero'), 'Das Token darf weder im Cookie noch in der Antwort stehen');
  const cookie = COOKIE(r);

  r = await aufruf('GET', '/sitzung', { rolle: null, kopfExtra: { Cookie: cookie } });
  ok(r, 200); assert.equal(r.body.name, 'zugang-buero');
  r = await aufruf('GET', '/dashboard', { rolle: null, kopfExtra: { Cookie: cookie } });
  ok(r, 200);
  /* Schreiben mit Cookie braucht den Schutzkopf */
  r = await aufruf('POST', '/aufgaben', { rolle: null, kopfExtra: { Cookie: cookie }, body: { titel: 'Test' } });
  ok(r, 403); assert.equal(r.body.fehler.code, 'kopf_fehlt');
  r = await aufruf('POST', '/aufgaben', { rolle: null, kopfExtra: { Cookie: cookie, 'X-Auftragswerk': '1' }, body: { titel: 'Von der Oberfläche' } });
  ok(r, 201);
  /* Ein ungültiges Bearer-Token wird nicht durch ein gültiges Cookie ersetzt */
  r = await aufruf('GET', '/sitzung', { token: 'falsch', kopfExtra: { Cookie: cookie } });
  ok(r, 401);
  /* ungültiges oder ausgedachtes Cookie */
  r = await aufruf('GET', '/sitzung', { rolle: null, kopfExtra: { Cookie: 'aw_sid=ausgedacht' } });
  ok(r, 401);
  r = await aufruf('GET', '/sitzung', { rolle: null, kopfExtra: { Cookie: 'anderes=1; aw_sid=' } });
  ok(r, 401);

  /* Rolle "lesen" per Sitzung: lesen ja, schreiben nein */
  r = await aufruf('POST', '/sitzung', { rolle: null, body: { token: 'test-lesen' } });
  const lese = COOKIE(r);
  r = await aufruf('POST', '/aufgaben', { rolle: null, kopfExtra: { Cookie: lese, 'X-Auftragswerk': '1' }, body: { titel: 'Nein' } });
  ok(r, 403); assert.equal(r.body.fehler.code, 'rolle_reicht_nicht');

  /* Abmelden: Cookie wird gelöscht, die Sitzung ist danach ungültig */
  r = await aufruf('DELETE', '/sitzung', { rolle: null, kopfExtra: { Cookie: cookie } });
  ok(r, 403); // ohne Schutzkopf
  r = await aufruf('DELETE', '/sitzung', { rolle: null, kopfExtra: { Cookie: cookie, 'X-Auftragswerk': '1' } });
  ok(r, 200); assert.match(r.kopf.get('set-cookie'), /Max-Age=0/);
  r = await aufruf('GET', '/sitzung', { rolle: null, kopfExtra: { Cookie: cookie } });
  ok(r, 401);
  /* Abmelden mit Bearer-Token ist harmlos */
  r = await aufruf('DELETE', '/sitzung', { rolle: 'lesen' });
  ok(r, 200);
});

test('Anmeldung: Fehlversuche werden gebremst und nach einer Minute wieder erlaubt', async () => {
  let zeit = 1_000_000;
  const x = await starte({ uhr: () => zeit });
  try {
    for (let i = 0; i < 10; i++) { const r = await x.aufruf('POST', '/sitzung', { rolle: null, body: { token: 'falsch' + i } }); ok(r, 401); }
    let r = await x.aufruf('POST', '/sitzung', { rolle: null, body: { token: 'test-admin' } });
    ok(r, 429); assert.equal(r.body.fehler.code, 'zu_viele_versuche');
    zeit += 61_000;
    r = await x.aufruf('POST', '/sitzung', { rolle: null, body: { token: 'test-admin' } });
    ok(r, 200);
  } finally { await x.stop(); }
});

test('Sitzungen laufen nach 8 Stunden ab', async () => {
  let zeit = 5_000_000;
  const x = await starte({ uhr: () => zeit });
  try {
    let r = await x.aufruf('POST', '/sitzung', { rolle: null, body: { token: 'test-lesen' } });
    const c = COOKIE(r);
    r = await x.aufruf('GET', '/sitzung', { rolle: null, kopfExtra: { Cookie: c } });
    ok(r, 200);
    zeit += 8 * 3600 * 1000 + 1;
    r = await x.aufruf('GET', '/sitzung', { rolle: null, kopfExtra: { Cookie: c } });
    ok(r, 401);
  } finally { await x.stop(); }
});

test('Aufgaben und Änderungen am Auftrag', async () => {
  const { aufruf } = t;
  let r = await aufruf('POST', '/aufgaben', { rolle: 'buero', body: { titel: 'Farbe bestellen', auftragId: 1, faelligAm: '2026-03-05' } });
  ok(r, 201); assert.equal(r.body.status, 'offen'); assert.equal(r.body.auftragId, 1);
  const id = r.body.id;
  r = await aufruf('POST', '/aufgaben', { rolle: 'buero', body: { titel: 'x', auftragId: 9999 } });
  ok(r, 404);
  r = await aufruf('POST', '/aufgaben', { rolle: 'buero', body: { titel: 'x', faelligAm: '2026-02-30' } });
  ok(r, 422);
  r = await aufruf('POST', '/aufgaben', { rolle: 'erfassen', body: { titel: 'x' } });
  ok(r, 403);
  r = await aufruf('GET', '/aufgaben?status=offen', { rolle: 'lesen' });
  ok(r, 200); assert.ok(r.body.gesamt >= 2);
  r = await aufruf('PATCH', `/aufgaben/${id}`, { rolle: 'buero', body: { status: 'erledigt' } });
  ok(r, 200); assert.equal(r.body.status, 'erledigt');
  r = await aufruf('PATCH', '/aufgaben/9999', { rolle: 'buero', body: { status: 'erledigt' } });
  ok(r, 404);
  r = await aufruf('PATCH', `/aufgaben/${id}`, { rolle: 'buero', body: { status: 'fertig' } });
  ok(r, 400);

  r = await aufruf('POST', '/auftraege/1/nachtraege', { rolle: 'buero', body: { titel: 'Zusätzliche Flurwand', betragCent: 18500 } });
  ok(r, 201); assert.equal(r.body.status, 'offen');
  const nid = r.body.id;
  r = await aufruf('POST', '/auftraege/1/nachtraege', { rolle: 'buero', body: { titel: 'Nachlass wegen Verzögerung', betragCent: -5000 } });
  ok(r, 201); assert.equal(r.body.betragCent, -5000);
  r = await aufruf('POST', '/auftraege/9999/nachtraege', { rolle: 'buero', body: { titel: 'x', betragCent: 1 } });
  ok(r, 404);
  r = await aufruf('POST', '/auftraege/1/nachtraege', { rolle: 'erfassen', body: { titel: 'x', betragCent: 1 } });
  ok(r, 403);
  r = await aufruf('GET', '/nachtraege', { rolle: 'lesen' });
  ok(r, 200); assert.equal(r.body.gesamt, 2);
  r = await aufruf('POST', `/nachtraege/${nid}/entscheidung`, { rolle: 'buero', body: { status: 'offen' } });
  ok(r, 400);
  r = await aufruf('POST', `/nachtraege/${nid}/entscheidung`, { rolle: 'erfassen', body: { status: 'freigegeben' } });
  ok(r, 403);
  r = await aufruf('POST', `/nachtraege/${nid}/entscheidung`, { rolle: 'buero', body: { status: 'freigegeben' } });
  ok(r, 200); assert.equal(r.body.status, 'freigegeben');
  r = await aufruf('POST', `/nachtraege/${nid}/entscheidung`, { rolle: 'buero', body: { status: 'abgelehnt' } });
  ok(r, 409);
  r = await aufruf('POST', '/nachtraege/9999/entscheidung', { rolle: 'buero', body: { status: 'abgelehnt' } });
  ok(r, 404);
  r = await aufruf('GET', '/nachtraege?status=freigegeben', { rolle: 'lesen' });
  ok(r, 200); assert.equal(r.body.gesamt, 1);
});

test('Dashboard: Kennzahlen stimmen mit dem Ablauf überein', async () => {
  const r = await t.aufruf('GET', '/dashboard', { rolle: 'lesen' });
  ok(r, 200);
  const d = r.body;
  assert.equal(d.kennzahlen.offeneAnfragen, 1);          // Anfrage 3 ist geprüft, ohne Angebot
  assert.equal(d.kennzahlen.angebotswertCent, 0);        // Angebot 1 angenommen, Angebot 2 abgelehnt
  assert.equal(d.kennzahlen.auftragswertCent, 84579);    // Brutto aus der Handrechnung
  assert.equal(d.kennzahlen.fortschrittProzent, 40);
  assert.equal(d.anfragenNachStatus.angebot_erstellt, 2);
  assert.equal(d.auftraegeNachStatus.geplant, 1);
  assert.equal(d.finanzen.saldoCent, 31550);
  assert.equal(d.finanzen.margePromille, 631);
  assert.equal(d.nachtraege.freigegeben.summeCent, 18500);
  assert.equal(d.nachtraege.offen.summeCent, -5000);
  assert.equal(d.letzteAnfragen[0].id, 3);
  assert.equal(d.letzteAnfragen.length, 3);
  assert.equal(d.laufendeAuftraege.length, 1);
  assert.equal(d.aufgaben.nachStatus.erledigt, 1);
  assert.ok(d.aufgaben.naechste.every(a => a.status !== 'erledigt'));
});

test('Oberfläche: Seiten, Schutzkopfzeilen, kein Zugriff außerhalb von ui/', async () => {
  const { roh } = t;
  let r = await roh('/');
  assert.equal(r.status, 200);
  assert.match(r.kopf['content-type'], /text\/html/);
  assert.match(r.text, /<title>Auftragswerk/);
  const csp = r.kopf['content-security-policy'];
  assert.match(csp, /default-src 'none'/); assert.match(csp, /script-src 'self'/); assert.match(csp, /frame-ancestors 'none'/);
  assert.doesNotMatch(csp, /unsafe-inline|unsafe-eval|\*/);
  assert.equal(r.kopf['x-content-type-options'], 'nosniff');
  for (const [pfad, typ] of [['/login.html', /text\/html/], ['/app.css', /text\/css/], ['/dashboard.js', /text\/javascript/], ['/api.js', /text\/javascript/]]) {
    r = await roh(pfad); assert.equal(r.status, 200, pfad); assert.match(r.kopf['content-type'], typ);
  }
  for (const pfad of ['/%2e%2e/package.json', '/..%2fpackage.json', '/..%5cpackage.json', '/nicht-da.html', '/.git', '/%00.html', '/ui/index.html', '/package.json', '/server/app.js', '/config/config.beispiel.json']) {
    r = await roh(pfad); assert.equal(r.status, 404, `${pfad} muss 404 geben, gab ${r.status}`);
  }
  r = await roh('/', 'POST'); assert.equal(r.status, 405);
  r = await roh('/api/v2/health'); assert.equal(r.status, 404);
  r = await roh('/api/v1/gibt-es-nicht'); assert.equal(r.status, 404);
  assert.match(r.kopf['content-type'], /application\/json/);
});

test('Oberfläche: keine eingebetteten Skripte, keine fremden Adressen, kein Token im Browser-Speicher', () => {
  const fs = require('node:fs');
  const path = require('node:path');
  const ordner = path.join(__dirname, '..', 'ui');
  const dateien = fs.readdirSync(ordner);
  assert.ok(dateien.length >= 7, 'Es wurden zu wenige Dateien der Oberfläche gefunden');
  for (const f of dateien) {
    const text = fs.readFileSync(path.join(ordner, f), 'utf8');
    if (f.endsWith('.html')) {
      assert.doesNotMatch(text, /<script(?![^>]*\bsrc=)/i, `${f}: eingebettetes Skript`);
      assert.doesNotMatch(text, /\son[a-z]+\s*=/i, `${f}: Ereignis-Attribut im HTML`);
      assert.doesNotMatch(text, /\sstyle\s*=/i, `${f}: Inline-Stil (von der Schutzregel blockiert)`);
    }
    assert.doesNotMatch(text, /https?:\/\/(?!www\.w3\.org)/i, `${f}: Adresse außerhalb des Servers`);
    if (f.endsWith('.js')) {
      assert.doesNotMatch(text, /localStorage|sessionStorage|indexedDB|document\.cookie/, `${f}: Browser-Speicher`);
      assert.doesNotMatch(text, /innerHTML|outerHTML|insertAdjacentHTML|eval\(|new Function|document\.write/, `${f}: unsichere Ausgabe`);
    }
  }
});

/* ---------- Phase 5: Personen, Termine, Zuweisung, Kalender ---------- */
test('Personen: anlegen, ändern, Rollen und Eingabeprüfung', async () => {
  const { aufruf } = t;
  let r = await aufruf('POST', '/personen', { rolle: 'buero', body: { name: '  Jonas Beispiel ', rolle: 'Malergeselle' } });
  ok(r, 201); assert.deepEqual(r.body, { id: 1, name: 'Jonas Beispiel', rolle: 'Malergeselle', aktiv: true });
  r = await aufruf('POST', '/personen', { rolle: 'buero', body: { name: 'Mira Muster' } });
  ok(r, 201); assert.equal(r.body.rolle, null);
  r = await aufruf('POST', '/personen', { rolle: 'buero', body: { name: 'Tom Probe' } });
  ok(r, 201);
  r = await aufruf('POST', '/personen', { rolle: 'buero', body: { name: '   ' } });
  ok(r, 422);
  r = await aufruf('POST', '/personen', { rolle: 'buero', body: { name: 'X', unbekannt: 1 } });
  ok(r, 400);
  r = await aufruf('POST', '/personen', { rolle: 'erfassen', body: { name: 'Nein' } });
  ok(r, 403);
  r = await aufruf('GET', '/personen', { rolle: 'lesen' });
  ok(r, 200); assert.equal(r.body.gesamt, 3);
  r = await aufruf('PATCH', '/personen/2', { rolle: 'buero', body: { rolle: 'Malerin' } });
  ok(r, 200); assert.equal(r.body.rolle, 'Malerin'); assert.equal(r.body.name, 'Mira Muster');
  r = await aufruf('PATCH', '/personen/2', { rolle: 'buero', body: { rolle: null } });
  ok(r, 200); assert.equal(r.body.rolle, null);
  r = await aufruf('PATCH', '/personen/2', { rolle: 'buero', body: {} });
  ok(r, 400);
  r = await aufruf('PATCH', '/personen/99', { rolle: 'buero', body: { aktiv: false } });
  ok(r, 404);
});

test('Termine: Doppelbelegung wird verhindert, Berühren ist erlaubt, nichts wird halb gespeichert', async () => {
  const { aufruf, db } = t;
  const neu = (auftrag, titel, beginn, ende, personIds, rolle = 'buero') => aufruf('POST', `/auftraege/${auftrag}/termine`, { rolle, body: { titel, beginn, ende, ...(personIds ? { personIds } : {}) } });

  let r = await neu(1, 'Wohnzimmer streichen', '2027-01-11T08:00', '2027-01-11T12:00', [1, 2]);
  ok(r, 201);
  assert.deepEqual(r.body.personen, [{ id: 1, name: 'Jonas Beispiel' }, { id: 2, name: 'Mira Muster' }]);
  assert.equal(r.body.auftragId, 1);
  const t1 = r.body.id;

  /* genau anschließend: erlaubt */
  r = await neu(1, 'Nachmittag', '2027-01-11T12:00', '2027-01-11T16:00', [1]);
  ok(r, 201);
  /* Überschneidung für Person 1: 409, Person 3 wäre frei, es darf trotzdem nichts gespeichert werden */
  const vorher = db.prepare('SELECT COUNT(*) AS n FROM termin').get().n;
  const zvorher = db.prepare('SELECT COUNT(*) AS n FROM zuweisung').get().n;
  r = await neu(1, 'Kollision', '2027-01-11T11:00', '2027-01-11T13:00', [3, 1]);
  ok(r, 409); assert.equal(r.body.fehler.code, 'doppelbelegung');
  assert.equal(r.body.fehler.details.length, 2); // Person 1 kollidiert mit zwei Terminen
  assert.match(r.body.fehler.details[0], /Jonas Beispiel/);
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM termin').get().n, vorher);
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM zuweisung').get().n, zvorher);
  /* ganz ohne Personen ist nie eine Doppelbelegung möglich */
  r = await neu(1, 'Ohne Personen', '2027-01-11T08:00', '2027-01-11T12:00');
  ok(r, 201); assert.deepEqual(r.body.personen, []);
  const leer = r.body.id;
  /* dieselbe Person doppelt in der Liste zählt einmal */
  r = await neu(1, 'Doppelt genannt', '2027-01-12T08:00', '2027-01-12T09:00', [3, 3]);
  ok(r, 201); assert.equal(r.body.personen.length, 1);

  /* Zuweisen: erst frei, dann Kollision, dann doppelt */
  r = await aufruf('POST', `/termine/${leer}/zuweisungen`, { rolle: 'buero', body: { personId: 1 } });
  ok(r, 409); assert.equal(r.body.fehler.code, 'doppelbelegung');
  r = await aufruf('POST', `/termine/${leer}/zuweisungen`, { rolle: 'buero', body: { personId: 3 } });
  ok(r, 201); assert.deepEqual(r.body.personen.map(p => p.id), [3]);
  r = await aufruf('POST', `/termine/${leer}/zuweisungen`, { rolle: 'buero', body: { personId: 3 } });
  ok(r, 409); assert.equal(r.body.fehler.code, 'zuweisung_vorhanden');
  r = await aufruf('POST', `/termine/${leer}/zuweisungen`, { rolle: 'buero', body: { personId: 99 } });
  ok(r, 404);
  r = await aufruf('POST', '/termine/9999/zuweisungen', { rolle: 'buero', body: { personId: 3 } });
  ok(r, 404);
  r = await aufruf('POST', `/termine/${leer}/zuweisungen`, { rolle: 'erfassen', body: { personId: 3 } });
  ok(r, 403);

  /* Ändern: Verschieben auf Kollision wird abgelehnt, auf freie Zeit geht, mit sich selbst kollidiert ein Termin nie */
  r = await aufruf('PATCH', `/termine/${t1}`, { rolle: 'buero', body: { ende: '2027-01-11T13:00' } });
  ok(r, 409); assert.equal(r.body.fehler.code, 'doppelbelegung');
  r = await aufruf('PATCH', `/termine/${t1}`, { rolle: 'buero', body: { beginn: '2027-01-11T09:00', titel: 'Wohnzimmer, 2. Anstrich' } });
  ok(r, 200); assert.equal(r.body.beginn, '2027-01-11T09:00'); assert.equal(r.body.titel, 'Wohnzimmer, 2. Anstrich');
  r = await aufruf('PATCH', `/termine/${t1}`, { rolle: 'buero', body: { beginn: '2027-01-11T13:00' } });
  ok(r, 422); // Beginn nach Ende
  r = await aufruf('PATCH', '/termine/9999', { rolle: 'buero', body: { titel: 'x' } });
  ok(r, 404);
  r = await aufruf('PATCH', `/termine/${t1}`, { rolle: 'buero', body: {} });
  ok(r, 400);

  /* ungültige Eingaben */
  r = await neu(1, 'x', '2027-02-30T08:00', '2027-02-30T09:00', [1]); ok(r, 422);
  r = await neu(1, 'x', '2027-01-13T08:00', '2027-01-13T08:00', [1]); ok(r, 422);
  r = await neu(1, 'x', '2027-01-13T09:00', '2027-01-13T08:00', [1]); ok(r, 422);
  r = await neu(1, 'x', '2027-01-13T08:00', '2027-02-13T08:00', [1]); ok(r, 422);
  r = await neu(1, 'x', '2027-01-13 08:00', '2027-01-13T09:00', [1]); ok(r, 400);
  r = await neu(1, 'x', '2027-01-13T24:00', '2027-01-14T01:00', [1]); ok(r, 422);
  r = await neu(1, '   ', '2027-01-13T08:00', '2027-01-13T09:00', [1]); ok(r, 422);
  r = await neu(1, 'x', '2027-01-13T08:00', '2027-01-13T09:00', [99]); ok(r, 404);
  r = await neu(99, 'x', '2027-01-13T08:00', '2027-01-13T09:00', [1]); ok(r, 404);
  r = await neu(1, 'x', '2027-01-13T08:00', '2027-01-13T09:00', [1], 'erfassen'); ok(r, 403);

  /* inaktive Person */
  r = await aufruf('PATCH', '/personen/3', { rolle: 'buero', body: { aktiv: false } });
  ok(r, 200); assert.equal(r.body.aktiv, false);
  r = await neu(1, 'x', '2027-01-20T08:00', '2027-01-20T09:00', [3]); ok(r, 422); assert.equal(r.body.fehler.code, 'person_inaktiv');
  r = await aufruf('POST', `/termine/${leer}/zuweisungen`, { rolle: 'buero', body: { personId: 3 } });
  ok(r, 422); // inaktiv, die alte Zuweisung bleibt aber bestehen (siehe nächste Zeile)
  assert.deepEqual((await aufruf('GET', `/termine?auftragId=1`, { rolle: 'lesen' })).body.items.find(x => x.id === leer).personen.map(p => p.id), [3]);

  /* Zuweisung aufheben */
  r = await aufruf('DELETE', `/termine/${leer}/zuweisungen/3`, { rolle: 'buero' });
  ok(r, 200); assert.deepEqual(r.body.personen, []);
  r = await aufruf('DELETE', `/termine/${leer}/zuweisungen/3`, { rolle: 'buero' });
  ok(r, 404);
  r = await aufruf('DELETE', `/termine/${leer}/zuweisungen/3`, { rolle: 'lesen' });
  ok(r, 403);

  /* Auftrag ohne Termine mehr: abgeschlossen/storniert */
  const a = db.prepare("SELECT id FROM auftrag WHERE status IN ('abgeschlossen','storniert') LIMIT 1").get();
  if (a) { r = await neu(a.id, 'x', '2027-01-20T08:00', '2027-01-20T09:00', [1]); ok(r, 409); }
});

test('Termine: Liste mit Filtern, Kalenderdatei und Löschen', async () => {
  const { aufruf } = t;
  let r = await aufruf('GET', '/termine', { rolle: 'lesen' });
  ok(r, 200);
  const alle = r.body.items;
  assert.equal(r.body.gesamt, alle.length);
  assert.deepEqual(alle.map(x => x.beginn), [...alle.map(x => x.beginn)].sort(), 'nach Beginn sortiert');

  r = await aufruf('GET', '/termine?von=2027-01-12&bis=2027-01-12', { rolle: 'lesen' });
  ok(r, 200); assert.ok(r.body.items.length >= 1 && r.body.items.every(x => x.beginn.startsWith('2027-01-12')));
  r = await aufruf('GET', '/termine?von=2027-01-11&bis=2027-01-11&personId=2', { rolle: 'lesen' });
  ok(r, 200); assert.equal(r.body.items.length, 1); assert.ok(r.body.items[0].personen.some(p => p.id === 2));
  r = await aufruf('GET', '/termine?personId=99', { rolle: 'lesen' });
  ok(r, 200); assert.equal(r.body.gesamt, 0);
  r = await aufruf('GET', '/termine?von=2027-13-01', { rolle: 'lesen' }); ok(r, 422);
  r = await aufruf('GET', '/termine?von=morgen', { rolle: 'lesen' }); ok(r, 400);
  r = await aufruf('GET', '/termine?x=1', { rolle: 'lesen' }); ok(r, 400);
  r = await aufruf('GET', '/termine', { rolle: null }); ok(r, 401);

  /* Kalenderdatei */
  r = await aufruf('GET', '/kalender.ics?von=2027-01-11&bis=2027-01-11', { rolle: 'lesen' });
  ok(r, 200);
  assert.match(r.kopf.get('content-type'), /^text\/calendar/);
  assert.ok(r.text.startsWith('BEGIN:VCALENDAR\r\n') && r.text.endsWith('END:VCALENDAR\r\n'));
  assert.match(r.text, /DTSTART:20270111T090000\r\n/);
  assert.match(r.text, /SUMMARY:Wohnzimmer\\, 2\. Anstrich\r\n/); // Komma maskiert
  assert.equal((r.text.match(/BEGIN:VEVENT/g) || []).length, (r.text.match(/END:VEVENT/g) || []).length);
  for (const zeile of r.text.split('\r\n')) assert.ok(Buffer.byteLength(zeile) <= 75, `Zeile zu lang: ${zeile}`);
  r = await aufruf('GET', '/kalender.ics', { rolle: null }); ok(r, 401);

  /* Löschen */
  const id = alle[alle.length - 1].id;
  r = await aufruf('DELETE', `/termine/${id}`, { rolle: 'lesen' }); ok(r, 403);
  r = await aufruf('DELETE', `/termine/${id}`, { rolle: 'buero' });
  ok(r, 200); assert.deepEqual(r.body, { geloescht: true, id });
  r = await aufruf('DELETE', `/termine/${id}`, { rolle: 'buero' }); ok(r, 404);
  r = await aufruf('GET', '/termine', { rolle: 'lesen' });
  assert.equal(r.body.gesamt, alle.length - 1);
  assert.equal(t.db.prepare('SELECT COUNT(*) AS n FROM zuweisung WHERE termin_id = ?').get(id).n, 0);
});

/* ---------- Phase 6: Wetter ---------- */
test('Wetter: Vorhersage, Bewertung, Zwischenspeicher, Ausfall der Quelle', async () => {
  const { aufruf } = t;
  let r = await aufruf('GET', '/wetter', { rolle: 'lesen' });
  ok(r, 200);
  assert.equal(r.body.ort, 'Bayreuth');
  assert.equal(r.body.veraltet, false);
  assert.equal(r.body.tage.length, 7);
  assert.equal(r.body.tage[0].datum, '2026-03-01');
  assert.equal(r.body.tage[6].datum, '2026-03-07');
  assert.match(r.body.quelle, /Deutscher Wetterdienst/);
  assert.match(r.body.hinweis, /Annahme/);
  for (const tag of r.body.tage) {
    assert.ok(['gut', 'eingeschraenkt', 'ungeeignet', 'unbekannt'].includes(tag.bewertung));
    if (tag.bewertung === 'gut') assert.deepEqual(tag.gruende, []);
    else assert.ok(tag.gruende.length >= 1);
  }
  /* Anfrage an die Quelle: nur Koordinaten und Zeitraum */
  assert.deepEqual(wetter.aufrufe[0], { lat: 49.94, lon: 11.58, von: '2026-03-01', bis: '2026-03-08' });

  /* Zwischenspeicher: zweiter Aufruf geht nicht erneut zur Quelle */
  const n = wetter.aufrufe.length;
  r = await aufruf('GET', '/wetter', { rolle: 'lesen' });
  ok(r, 200); assert.equal(wetter.aufrufe.length, n);

  /* tage-Parameter */
  r = await aufruf('GET', '/wetter?tage=2', { rolle: 'lesen' });
  ok(r, 200); assert.equal(r.body.tage.length, 2);
  r = await aufruf('GET', '/wetter?tage=8', { rolle: 'lesen' }); ok(r, 400);
  r = await aufruf('GET', '/wetter?tage=0', { rolle: 'lesen' }); ok(r, 400);
  r = await aufruf('GET', '/wetter?ort=Berlin', { rolle: 'lesen' }); ok(r, 400); // Ort ist nicht von außen einstellbar
  r = await aufruf('GET', '/wetter', { rolle: null }); ok(r, 401);

  /* Ausfall: ohne ältere Daten für einen neuen Zeitraum 503, bei vorhandenen alten Daten "veraltet" */
  wetter.modus = 'aus';
  r = await aufruf('GET', '/wetter?tage=3', { rolle: 'lesen' });
  ok(r, 503); assert.equal(r.body.fehler.code, 'wetter_nicht_verfuegbar');
  assert.ok(!r.text.includes('Quelle nicht erreichbar'), 'die technische Fehlermeldung der Quelle wird nicht weitergegeben');
  wetter.modus = 'ok';
});

test('Wetter: veraltete Daten bei Ausfall, nicht eingerichtet, Zeitablauf', async () => {
  let zeit = 10_000_000;
  let aus = false;
  const x = await starte({ wetterConfig: { ort: 'Teststadt', lat: 50, lon: 11 }, uhr: () => zeit, wetterQuelle: async () => { if (aus) throw new Error('weg'); return verschoben(); } });
  try {
    let r = await x.aufruf('GET', '/wetter', { rolle: 'lesen' });
    ok(r, 200); assert.equal(r.body.veraltet, false);
    zeit += 3_600_001; aus = true;
    r = await x.aufruf('GET', '/wetter', { rolle: 'lesen' });
    ok(r, 200); assert.equal(r.body.veraltet, true, 'ältere Daten werden als veraltet gekennzeichnet');
    assert.equal(r.body.abgerufenAm, new Date(10_000_000).toISOString());
    aus = false;
    r = await x.aufruf('GET', '/wetter', { rolle: 'lesen' });
    ok(r, 200); assert.equal(r.body.veraltet, false);
  } finally { await x.stop(); }

  const y = await starte();
  try {
    const r = await y.aufruf('GET', '/wetter', { rolle: 'lesen' });
    ok(r, 404); assert.equal(r.body.fehler.code, 'wetter_nicht_eingerichtet');
  } finally { await y.stop(); }

  /* Quelle liefert Unsinn */
  const z = await starte({ wetterConfig: { ort: 'X', lat: 1, lon: 1 }, wetterQuelle: async () => ({ weather: [{ timestamp: 'kaputt' }] }) });
  try {
    const r = await z.aufruf('GET', '/wetter', { rolle: 'lesen' });
    ok(r, 503);
  } finally { await z.stop(); }
});

test('Wetter: Quelle (Abruf) fragt die feste Adresse mit Koordinaten, prüft Status und Format', async () => {
  const { brightSky } = require('../server/wetter');
  let url;
  const gut = async u => { url = u; return { status: 200, text: async () => FIXTURE }; };
  const j = await brightSky({ lat: 49.94, lon: 11.58, von: '2026-12-15', bis: '2026-12-22' }, gut);
  assert.ok(Array.isArray(j.weather));
  assert.equal(url.origin + url.pathname, 'https://api.brightsky.dev/weather');
  assert.equal(url.searchParams.get('lat'), '49.94');
  assert.equal(url.searchParams.get('tz'), 'Europe/Berlin');
  assert.equal(url.searchParams.get('units'), 'dwd');
  assert.deepEqual([...url.searchParams.keys()].sort(), ['date', 'last_date', 'lat', 'lon', 'tz', 'units']);
  await assert.rejects(brightSky({ lat: 1, lon: 1, von: 'a', bis: 'b' }, async () => ({ status: 500, text: async () => '' })), /Status 500/);
  await assert.rejects(brightSky({ lat: 1, lon: 1, von: 'a', bis: 'b' }, async () => ({ status: 200, text: async () => '<html>' })), /kein JSON/);
  await assert.rejects(brightSky({ lat: 1, lon: 1, von: 'a', bis: 'b' }, async () => ({ status: 200, text: async () => '{"x":1}' })), /Format/);
  await assert.rejects(brightSky({ lat: 1, lon: 1, von: 'a', bis: 'b' }, async () => ({ status: 200, text: async () => ' '.repeat(6 * 1024 * 1024) })), /zu groß/);
});

test('Konfiguration: Wetter-Ort wird geprüft', () => {
  const { pruefeConfig } = require('../server/config');
  assert.equal(pruefeConfig({ wetter: { ort: 'A', lat: 50, lon: 11 } }).config.wetter.ort, 'A');
  assert.equal(pruefeConfig({}).config.wetter, null);
  for (const w of [{ ort: '', lat: 50, lon: 11 }, { ort: 'A', lat: 91, lon: 11 }, { ort: 'A', lat: 50, lon: '11' }, { ort: 'A', lat: 50, lon: 11, url: 'x' }, 'Bayreuth', { ort: 'A', lat: NaN, lon: 1 }]) {
    assert.ok(pruefeConfig({ wetter: w }).fehler, JSON.stringify(w));
  }
});

/* ---------- Phase 7: Posteingang und Webhook ---------- */
const { signiere } = require('../server/signatur');
const GEHEIMNIS = 'test-geheimnis-test-geheimnis-test-1234';
const ZEIT0 = Math.floor(Date.parse('2026-03-01T08:00:00Z') / 1000);
const MAIL_ANFRAGE = 'From: =?UTF-8?Q?Hans_M=C3=BCller?= <hans@example.test>\nSubject: Anfrage Wohnzimmer streichen\nMessage-ID: <abc-1@example.test>\nContent-Type: text/plain; charset=utf-8\n\nHallo, wir möchten unser Wohnzimmer (25 m²) streichen lassen. Bitte schickt ein Angebot. Tel. 0921 123456\n';
async function webhook(body, { zeit = ZEIT0, geheimnis = GEHEIMNIS, signatur, rolle = null, roh } = {}) {
  const text = roh !== undefined ? roh : JSON.stringify(body);
  const sig = signatur !== undefined ? signatur : 'sha256=' + signiere(geheimnis, String(zeit), text);
  return t.aufruf('POST', '/eingang/webhook', { rolle, roh: text, kopfExtra: { 'X-Auftragswerk-Zeitstempel': String(zeit), 'X-Auftragswerk-Signatur': sig } });
}

test('Webhook: Signatur, Alter, Wiederholung, Mail als .eml', async () => {
  const { aufruf } = t;
  /* ohne Einrichtung */
  const leer = await starte();
  let r = await leer.aufruf('POST', '/eingang/webhook', { rolle: null, body: { text: 'x' } });
  assert.equal(r.status, 404); assert.equal(r.body.fehler.code, 'eingang_nicht_eingerichtet');
  await leer.stop();

  const body = { eml: MAIL_ANFRAGE };
  r = await aufruf('POST', '/eingang/webhook', { rolle: null, body });
  assert.equal(r.status, 401); // ohne Signatur
  r = await webhook(body, { signatur: 'sha256=' + 'a'.repeat(64) }); assert.equal(r.status, 401);
  r = await webhook(body, { geheimnis: 'ein-anderes-geheimnis-ein-anderes-123' }); assert.equal(r.status, 401);
  r = await webhook(body, { zeit: ZEIT0 - 301 }); assert.equal(r.status, 401); assert.match(r.body.fehler.nachricht, /zu alt/);
  r = await webhook(body, { zeit: ZEIT0 + 400 }); assert.equal(r.status, 401); assert.match(r.body.fehler.nachricht, /Zukunft/);
  /* kaputtes JSON mit falscher Signatur: erst 401, nicht 400 (Signatur wird vor dem Lesen geprüft) */
  r = await webhook(null, { roh: '{kaputt', signatur: 'sha256=' + 'b'.repeat(64) }); assert.equal(r.status, 401);
  assert.equal(t.db.prepare('SELECT COUNT(*) n FROM posteingang').get().n, 0, 'nichts gespeichert');

  r = await webhook(body);
  assert.equal(r.status, 201);
  assert.equal(r.body.klasse, 'anfrage'); assert.equal(r.body.vonName, 'Hans Müller'); assert.equal(r.body.vonEmail, 'hans@example.test');
  assert.equal(r.body.betreff, 'Anfrage Wohnzimmer streichen'); assert.equal(r.body.quelle, 'webhook');
  assert.deepEqual(r.body.kunde, { name: 'Hans Müller', email: 'hans@example.test', telefon: '0921 123456' });
  const erste = r.body.id;
  /* dieselbe Signatur nochmal: Wiederholung */
  r = await webhook(body); assert.equal(r.status, 409); assert.equal(r.body.fehler.code, 'wiederholung');
  /* neue Signatur (anderer Zeitstempel), dieselbe Nachrichten-ID: vorhandener Eintrag, kein zweiter */
  r = await webhook(body, { zeit: ZEIT0 + 1 }); assert.equal(r.status, 200); assert.equal(r.body.id, erste);
  assert.equal(t.db.prepare('SELECT COUNT(*) n FROM posteingang').get().n, 1);
  /* Felder statt .eml */
  r = await webhook({ vonEmail: 'info@newsletter.example.test', betreff: 'Newsletter Dezember', text: 'Jetzt abmelden: unsubscribe' }, { zeit: ZEIT0 + 2 });
  assert.equal(r.status, 201); assert.equal(r.body.klasse, 'sonstiges');
  /* ungültige Eingaben (richtig signiert) */
  r = await webhook({ eml: 'das ist keine mail' }, { zeit: ZEIT0 + 3 }); assert.equal(r.status, 422);
  r = await webhook({ betreff: 'nur Betreff' }, { zeit: ZEIT0 + 4 }); assert.equal(r.status, 422);
  r = await webhook({ unbekannt: 1 }, { zeit: ZEIT0 + 5 }); assert.equal(r.status, 400);
  r = await webhook({}, { zeit: ZEIT0 + 6 }); assert.equal(r.status, 400);
});

test('Posteingang: einfügen, filtern, übernehmen, verwerfen', async () => {
  const { aufruf } = t;
  let r = await aufruf('POST', '/posteingang', { rolle: 'lesen', body: { text: 'x' } }); assert.equal(r.status, 403);
  r = await aufruf('POST', '/posteingang', { rolle: 'erfassen', body: { text: 'Wir wollen die Fassade streichen, ca. 120 qm. Bitte Angebot. Gruß Eva Beispiel' } });
  assert.equal(r.status, 201); assert.equal(r.body.klasse, 'anfrage'); assert.equal(r.body.quelle, 'einfuegen'); assert.deepEqual(r.body.kunde, {});
  const a = r.body.id;
  r = await aufruf('POST', '/posteingang', { rolle: 'erfassen', body: { text: 'Hallo, wie geht es Dir?' } });
  assert.equal(r.status, 201); assert.equal(r.body.klasse, 'sonstiges');
  const b = r.body.id;
  r = await aufruf('POST', '/posteingang', { rolle: 'erfassen', body: { text: '   ' } }); assert.equal(r.status, 422);

  r = await aufruf('GET', '/posteingang?klasse=anfrage&status=neu', { rolle: 'lesen' });
  assert.equal(r.status, 200); assert.ok(r.body.items.every(x => x.klasse === 'anfrage' && x.status === 'neu')); assert.ok(r.body.items.some(x => x.id === a));
  r = await aufruf('GET', '/posteingang?klasse=egal', { rolle: 'lesen' }); assert.equal(r.status, 400);
  r = await aufruf('GET', '/posteingang', { rolle: null }); assert.equal(r.status, 401);
  r = await aufruf('GET', `/posteingang/${a}`, { rolle: 'lesen' }); assert.equal(r.status, 200);
  r = await aufruf('GET', '/posteingang/99999', { rolle: 'lesen' }); assert.equal(r.status, 404);

  const anfragenVorher = t.db.prepare('SELECT COUNT(*) n FROM anfrage').get().n;
  r = await aufruf('POST', `/posteingang/${a}/uebernehmen`, { rolle: 'lesen' }); assert.equal(r.status, 403);
  r = await aufruf('POST', `/posteingang/${a}/uebernehmen`, { rolle: 'erfassen' });
  assert.equal(r.status, 201); assert.equal(r.body.eingang.status, 'uebernommen'); assert.equal(r.body.anfrage.quelle, 'email'); assert.equal(r.body.anfrage.status, 'erfasst');
  assert.equal(r.body.eingang.anfrageId, r.body.anfrage.id); assert.match(r.body.anfrage.text, /Fassade/);
  assert.equal(t.db.prepare('SELECT COUNT(*) n FROM anfrage').get().n, anfragenVorher + 1);
  r = await aufruf('POST', `/posteingang/${a}/uebernehmen`, { rolle: 'erfassen' }); assert.equal(r.status, 409);
  r = await aufruf('POST', `/posteingang/${a}/verwerfen`, { rolle: 'erfassen' }); assert.equal(r.status, 409);
  r = await aufruf('POST', `/posteingang/${b}/verwerfen`, { rolle: 'erfassen' }); assert.equal(r.status, 200); assert.equal(r.body.status, 'verworfen');
  r = await aufruf('POST', `/posteingang/${b}/uebernehmen`, { rolle: 'erfassen' }); assert.equal(r.status, 409);
  r = await aufruf('POST', '/posteingang/99999/verwerfen', { rolle: 'erfassen' }); assert.equal(r.status, 404);
  assert.equal(t.db.prepare('SELECT COUNT(*) n FROM anfrage').get().n, anfragenVorher + 1, 'Verwerfen legt nichts an');

  /* Mail mit Kontakt aus dem Kopf: Kunde wird mit angelegt */
  r = await aufruf('POST', '/posteingang', { rolle: 'erfassen', body: { text: 'From: Lisa Probe <lisa@example.test>\nSubject: Zimmer streichen\n\nBitte Angebot für 2 Zimmer streichen.' } });
  assert.equal(r.status, 201); assert.equal(r.body.vonName, 'Lisa Probe');
  const u = await aufruf('POST', `/posteingang/${r.body.id}/uebernehmen`, { rolle: 'erfassen' });
  assert.equal(u.status, 201); assert.equal(u.body.anfrage.kunde.name, 'Lisa Probe'); assert.equal(u.body.anfrage.kunde.email, 'lisa@example.test');
  assert.equal(t.db.prepare("SELECT COUNT(*) n FROM kunde WHERE email = 'lisa@example.test'").get().n, 1);
});

test('Konfiguration: Webhook-Geheimnis wird geprüft', () => {
  const { pruefeConfig } = require('../server/config');
  assert.equal(pruefeConfig({ eingang: { geheimnis: 'x'.repeat(32) } }).config.eingang.geheimnis.length, 32);
  assert.equal(pruefeConfig({}).config.eingang, null);
  for (const e of [{ geheimnis: 'kurz' }, {}, { geheimnis: 'x'.repeat(32), url: 'a' }, 'geheim', { geheimnis: 5 }]) assert.ok(pruefeConfig({ eingang: e }).fehler, JSON.stringify(e));
});

/* ---------- Phase 8: Import und Export ---------- */
const anzahl = tab => t.db.prepare(`SELECT COUNT(*) n FROM ${tab}`).get().n;

test('Buchungen importieren: Vorschau, alles oder nichts, Doppelte, Rollen', async () => {
  const { aufruf } = t;
  const kopf = 'datum;art;kategorie;betrag;beschreibung\r\n';
  const gut = kopf + '10.03.2026;einnahme;Schlusszahlung;1.250,50;Import A\r\n11.03.2026;ausgabe;Lohn;300;Import B\r\n';
  const vorher = anzahl('buchung');
  let r = await aufruf('POST', '/auftraege/1/buchungen/import', { rolle: 'erfassen', body: { csv: gut } }); assert.equal(r.status, 403);
  r = await aufruf('POST', '/auftraege/1/buchungen/import', { rolle: null, body: { csv: gut } }); assert.equal(r.status, 401);
  r = await aufruf('POST', '/auftraege/9999/buchungen/import', { rolle: 'buero', body: { csv: gut } }); assert.equal(r.status, 404);
  r = await aufruf('POST', '/auftraege/1/buchungen/import', { rolle: 'buero', body: { csv: gut, extra: 1 } }); assert.equal(r.status, 400);

  /* Vorschau speichert nichts */
  r = await aufruf('POST', '/auftraege/1/buchungen/import', { rolle: 'buero', body: { csv: gut, nurPruefen: true } });
  assert.equal(r.status, 200); assert.equal(r.body.nurPruefen, true); assert.equal(r.body.geprueft, 2); assert.equal(r.body.angelegt, 0);
  assert.equal(r.body.summeEinnahmenCent, 125050); assert.equal(r.body.summeAusgabenCent, 30000); assert.deepEqual(r.body.zeilen.map(z => z.status), ['neu', 'neu']);
  assert.equal(anzahl('buchung'), vorher);

  /* ein Fehler: nichts gespeichert, Fehler mit Zeilennummer */
  r = await aufruf('POST', '/auftraege/1/buchungen/import', { rolle: 'buero', body: { csv: gut + '31.02.2026;einnahme;X;5;\r\n' } });
  assert.equal(r.status, 422); assert.equal(r.body.fehler.code, 'import_ungueltig'); assert.match(r.body.fehler.details[0], /^Zeile 4: Datum/);
  assert.equal(anzahl('buchung'), vorher);

  /* echter Import */
  r = await aufruf('POST', '/auftraege/1/buchungen/import', { rolle: 'buero', body: { csv: gut } });
  assert.equal(r.status, 200); assert.equal(r.body.angelegt, 2); assert.equal(anzahl('buchung'), vorher + 2);
  const neue = t.db.prepare("SELECT * FROM buchung WHERE beschreibung LIKE 'Import %' ORDER BY id").all();
  assert.deepEqual(neue.map(x => [x.quelle, x.betrag_cent, x.datum, x.art]), [['csv', 125050, '2026-03-10', 'einnahme'], ['csv', 30000, '2026-03-11', 'ausgabe']]);

  /* gleiche Datei nochmal: abgelehnt, mit "ueberspringen" ausgelassen */
  r = await aufruf('POST', '/auftraege/1/buchungen/import', { rolle: 'buero', body: { csv: gut } });
  assert.equal(r.status, 422); assert.equal(r.body.fehler.code, 'doppelte_zeilen'); assert.equal(r.body.fehler.details.length, 2);
  assert.equal(anzahl('buchung'), vorher + 2);
  r = await aufruf('POST', '/auftraege/1/buchungen/import', { rolle: 'buero', body: { csv: gut + '12.03.2026;ausgabe;Neu;1,00;Import C\r\n', doppelte: 'ueberspringen' } });
  assert.equal(r.status, 200); assert.equal(r.body.angelegt, 1); assert.equal(r.body.uebersprungen, 2); assert.deepEqual(r.body.zeilen.map(z => z.status), ['doppelt', 'doppelt', 'neu']);
  /* zwei gleiche Zeilen in der Datei, eine schon vorhanden: nur eine zählt als doppelt */
  const zweimal = kopf + '10.03.2026;einnahme;Schlusszahlung;1.250,50;Import A\r\n10.03.2026;einnahme;Schlusszahlung;1.250,50;Import A\r\n';
  r = await aufruf('POST', '/auftraege/1/buchungen/import', { rolle: 'buero', body: { csv: zweimal, doppelte: 'ueberspringen', nurPruefen: true } });
  assert.deepEqual(r.body.zeilen.map(z => z.status), ['doppelt', 'neu']);
  /* auftragId in der Datei muss passen */
  r = await aufruf('POST', '/auftraege/1/buchungen/import', { rolle: 'buero', body: { csv: 'auftragId;datum;art;kategorie;betrag\n2;2026-03-01;einnahme;X;5' } });
  assert.equal(r.status, 422); assert.match(r.body.fehler.details[0], /passt nicht/);
  r = await aufruf('POST', '/auftraege/1/buchungen/import', { rolle: 'buero', body: { csv: '   ' } }); assert.equal(r.status, 422);
});

test('Anfragen importieren: Vorschau, Quelle import, Doppelte', async () => {
  const { aufruf } = t;
  const a = (n) => ({ betreff: `Import ${n}`, text: 'Zimmer streichen', kunde: { name: `Kunde Import ${n}`, email: `k${n}@example.test` }, quelle: 'manuell' });
  const vorher = anzahl('anfrage'); const kundenVorher = anzahl('kunde');
  let r = await aufruf('POST', '/import/anfragen', { rolle: 'lesen', body: { anfragen: [a(1)] } }); assert.equal(r.status, 403);
  r = await aufruf('POST', '/import/anfragen', { rolle: 'erfassen', body: { anfragen: [] } }); assert.equal(r.status, 400);
  r = await aufruf('POST', '/import/anfragen', { rolle: 'erfassen', body: { anfragen: [{ unbekannt: 1 }] } }); assert.equal(r.status, 400);
  r = await aufruf('POST', '/import/anfragen', { rolle: 'erfassen', body: { anfragen: [a(1), a(2)], nurPruefen: true } });
  assert.equal(r.status, 200); assert.equal(r.body.angelegt, 0); assert.equal(r.body.geprueft, 2); assert.equal(anzahl('anfrage'), vorher);
  r = await aufruf('POST', '/import/anfragen', { rolle: 'erfassen', body: { anfragen: [a(1), a(2)] } });
  assert.equal(r.status, 200); assert.equal(r.body.angelegt, 2); assert.equal(r.body.ids.length, 2);
  assert.equal(anzahl('anfrage'), vorher + 2); assert.equal(anzahl('kunde'), kundenVorher + 2);
  assert.deepEqual(t.db.prepare('SELECT DISTINCT quelle FROM anfrage WHERE id IN (?, ?)').all(...r.body.ids).map(x => x.quelle), ['import'], 'Quelle wird immer import');
  r = await aufruf('POST', '/import/anfragen', { rolle: 'erfassen', body: { anfragen: [a(2), a(3)] } });
  assert.equal(r.status, 422); assert.equal(r.body.fehler.code, 'doppelte_eintraege'); assert.equal(anzahl('anfrage'), vorher + 2);
  r = await aufruf('POST', '/import/anfragen', { rolle: 'erfassen', body: { anfragen: [a(2), a(3), a(3)], doppelte: 'ueberspringen' } });
  assert.equal(r.status, 200); assert.equal(r.body.angelegt, 1); assert.equal(r.body.uebersprungen, 2);
});

test('Export: Buchungen und Aufträge als CSV, Gesamtexport als JSON', async () => {
  const { aufruf } = t;
  let r = await aufruf('GET', '/export/buchungen.csv', { rolle: null }); assert.equal(r.status, 401);
  r = await aufruf('GET', '/export/buchungen.csv', { rolle: 'lesen' });
  assert.equal(r.status, 200); assert.match(r.kopf.get('content-type'), /^text\/csv/); assert.match(r.kopf.get('content-disposition'), /attachment/);
  assert.ok(r.text.startsWith('auftragId;datum;art;kategorie;betrag;beschreibung\r\n'));
  const bytes = new Uint8Array(await (await fetch(t.basis + '/api/v1/export/buchungen.csv', { headers: { Authorization: 'Bearer test-lesen' } })).arrayBuffer());
  assert.deepEqual([...bytes.slice(0, 3)], [0xEF, 0xBB, 0xBF], 'Datei beginnt mit BOM (Excel erkennt UTF-8)');
  assert.equal(r.text.trim().split('\r\n').length - 1, anzahl('buchung'));
  /* Rundlauf: Export eines Auftrags wieder einlesen ergibt lauter Doppelte */
  const eins = await aufruf('GET', '/export/buchungen.csv?auftragId=1', { rolle: 'lesen' });
  const rund = await aufruf('POST', '/auftraege/1/buchungen/import', { rolle: 'buero', body: { csv: eins.text, doppelte: 'ueberspringen', nurPruefen: true } });
  assert.equal(rund.status, 200); assert.ok(rund.body.zeilen.length >= 2); assert.ok(rund.body.zeilen.every(z => z.status === 'doppelt'), 'Export und Import passen zusammen');
  r = await aufruf('GET', '/export/buchungen.csv?von=2026-03-10&bis=2026-03-11', { rolle: 'lesen' });
  assert.ok(r.text.trim().split('\r\n').slice(1).every(z => /;2026-03-1[01];/.test(z)));
  r = await aufruf('GET', '/export/buchungen.csv?auftragId=9999', { rolle: 'lesen' }); assert.equal(r.status, 404);
  r = await aufruf('GET', '/export/buchungen.csv?von=2026-02-30', { rolle: 'lesen' }); assert.equal(r.status, 422);
  r = await aufruf('GET', '/export/auftraege.csv', { rolle: 'lesen' });
  assert.equal(r.status, 200); assert.ok(r.text.includes('id;titel;status;einsatzPlz;einsatzOrt;startDatum;endDatum;fortschrittProzent;angebotBrutto'));
  assert.equal(r.text.trim().split('\r\n').length - 1, anzahl('auftrag'));
  r = await aufruf('GET', '/export/daten.json', { rolle: 'lesen' }); assert.equal(r.status, 403);
  r = await aufruf('GET', '/export/daten.json', { rolle: 'buero' });
  assert.equal(r.status, 200); assert.equal(r.body.exportVersion, 1);
  for (const [feld, tab] of [['anfragen', 'anfrage'], ['angebote', 'angebot'], ['auftraege', 'auftrag'], ['buchungen', 'buchung'], ['personen', 'person'], ['termine', 'termin'], ['aufgaben', 'aufgabe'], ['nachtraege', 'nachtrag']]) {
    assert.equal(r.body[feld].length, anzahl(tab), feld);
  }
});

test('Ausgang: Ziele, Lieferungen, Prüfaufruf, Verarbeiten, erneut senden (Einzelheiten in ausgang.test.js)', async () => {
  const { aufruf } = t;
  let r = await aufruf('GET', '/ausgang/ziele', { rolle: 'lesen' });
  ok(r, 200); assert.deepEqual(r.body.items, [{ name: 'probe', typ: 'test', ereignisse: ['*'], adresse: 'Arbeitsspeicher' }]);
  r = await aufruf('GET', '/ausgang/lieferungen', { rolle: 'lesen' });
  ok(r, 200); assert.ok(r.body.zaehler.offen > 0, 'die Änderungen der Tests davor haben Ereignisse erzeugt');
  r = await aufruf('POST', '/ausgang/verarbeiten', { rolle: 'buero' });
  ok(r, 200); assert.ok(r.body.gesendet > 0);
  r = await aufruf('POST', '/ausgang/test', { rolle: 'buero', body: { ziel: 'probe' } });
  ok(r, 201); assert.equal(r.body.status, 'gesendet');
  t.db.prepare("INSERT INTO ausgang (ereignis, ereignis_id, ziel, erzeugt_am, nutzlast_json, status, versuche, faellig_ms, abgeschlossen_ms, letzter_fehler) VALUES ('anfrage.angelegt', ?, 'probe', 'x', '{\"ereignis\":\"anfrage.angelegt\",\"ereignisId\":\"" + '3'.repeat(36) + "\",\"zeit\":\"x\",\"daten\":{\"anfrageId\":1,\"quelle\":\"manuell\"}}', 'aufgegeben', 6, 0, 0, 'x')").run('3'.repeat(36));
  const id = t.db.prepare("SELECT id FROM ausgang WHERE status = 'aufgegeben'").get().id;
  r = await aufruf('POST', `/ausgang/lieferungen/${id}/erneut`, { rolle: 'buero' });
  ok(r, 200); assert.equal(r.body.status, 'offen');
});

test('Jede Operation der OpenAPI-Datei wurde erfolgreich aufgerufen', () => {
  const alle = [];
  for (const [pfad, item] of Object.entries(t.app.spec.paths)) {
    for (const m of ['get', 'post', 'put', 'patch', 'delete']) if (item[m]) alle.push(item[m].operationId);
  }
  assert.equal(alle.length, 60);
  const erfolgreich = new Set(t.beobachtet.filter(b => b.status >= 200 && b.status < 300).map(b => b.operationId));
  const fehlt = alle.filter(id => !erfolgreich.has(id));
  assert.deepEqual(fehlt, [], `Nie erfolgreich aufgerufen: ${fehlt.join(', ')}`);
});

