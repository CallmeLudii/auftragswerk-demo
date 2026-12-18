'use strict';
/* Prüft die OpenAPI-Datei selbst, den Schema-Prüfer und die Konfiguration. */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { ladeSpec, baueRouten, RANG } = require('../server/app');
const { pruefe, loeseAuf } = require('../server/schema-check');
const { pruefeConfig } = require('../server/config');
const { legeZugangAn } = require('../server/zugang');
const { sha } = require('./api-helfer');

const spec = ladeSpec();

function alleVerweise(o, liste = []) {
  if (Array.isArray(o)) o.forEach(x => alleVerweise(x, liste));
  else if (o && typeof o === 'object') for (const [k, v] of Object.entries(o)) { if (k === '$ref') liste.push(v); else alleVerweise(v, liste); }
  return liste;
}

test('OpenAPI: Aufbau, Version in der Adresse, Verweise lösen sich auf', () => {
  assert.equal(spec.openapi, '3.0.3');
  assert.equal(spec.servers[0].url, '/api/v1');
  const verweise = alleVerweise(spec);
  assert.ok(verweise.length > 20);
  for (const v of verweise) assert.doesNotThrow(() => loeseAuf(spec, v), v);
});

test('OpenAPI: jede Operation hat operationId, Rolle, Zusammenfassung und mindestens eine Erfolgsantwort', () => {
  const ids = new Set();
  let n = 0;
  for (const [pfad, item] of Object.entries(spec.paths)) {
    for (const m of ['get', 'post', 'put', 'patch', 'delete']) {
      const op = item[m];
      if (!op) continue;
      n++;
      assert.ok(op.operationId, `${m} ${pfad}: operationId fehlt`);
      assert.ok(!ids.has(op.operationId), `operationId doppelt: ${op.operationId}`);
      ids.add(op.operationId);
      assert.ok(Object.hasOwn(RANG, op['x-rolle']), `${op.operationId}: x-rolle unbekannt`);
      assert.ok(op.summary, `${op.operationId}: summary fehlt`);
      assert.ok(Object.keys(op.responses).some(c => /^2\d\d$/.test(c)), `${op.operationId}: keine Erfolgsantwort`);
      if (op['x-rolle'] !== 'oeffentlich') assert.ok(op.responses['401'], `${op.operationId}: 401 fehlt`);
      if (m === 'get') assert.ok(!op.requestBody, `${op.operationId}: GET ohne Inhalt`);
      if (['post', 'patch'].includes(m) && op.requestBody) assert.ok(op.responses['400'], `${op.operationId}: 400 fehlt`);
    }
  }
  assert.equal(n, 60);
});

test('OpenAPI: lesende Operationen verlangen nie mehr als "lesen", schreibende mindestens "erfassen"', () => {
  for (const item of Object.values(spec.paths)) {
    for (const m of ['get', 'post', 'put', 'patch', 'delete']) {
      const op = item[m];
      if (!op) continue;
      /* Ausnahme mit Absicht: der Gesamtexport ist ein Massenabzug aller Personendaten und braucht buero */
      if (m === 'get') assert.ok(['oeffentlich', 'lesen'].includes(op['x-rolle']) || (op.operationId === 'exportDatenJson' && op['x-rolle'] === 'buero'), `${op.operationId}`);
      else if (op.operationId !== 'sitzungAnmelden' && !op['x-signatur']) assert.ok(RANG[op['x-rolle']] >= RANG.erfassen || op.operationId === 'sitzungAbmelden', `${op.operationId}`);
    }
  }
});

test('OpenAPI: Freigabe, Annahme, Auftrag und Preisliste sind nicht für Automatisierung (Rolle erfassen) offen', () => {
  const rolle = id => Object.values(spec.paths).flatMap(i => Object.values(i)).find(o => o && o.operationId === id)['x-rolle'];
  for (const id of ['angebotFreigeben', 'angebotAnnehmen', 'angebotAblehnen', 'auftragAnlegen', 'angebotErstellen', 'buchungAnlegen']) {
    assert.ok(RANG[rolle(id)] >= RANG.buero, `${id} braucht mindestens buero`);
  }
  assert.equal(rolle('preislisteNeueVersion'), 'admin');
});

test('OpenAPI: Router erkennt Pfade mit Parametern', () => {
  const routen = baueRouten(spec);
  const r = routen.find(x => x.re.test('/api/v1/auftraege/7/buchungen'));
  assert.ok(r);
  assert.deepEqual(r.namen, ['id']);
  assert.ok(r.operationen.GET && r.operationen.POST);
  assert.ok(!routen.some(x => x.re.test('/api/v2/health')));
});

test('Schema-Prüfer: unterstützte Regeln', () => {
  const s = { components: { schemas: { Zahl: { type: 'integer', minimum: 1 } } } };
  const f = (schema, wert) => pruefe(schema, wert, s);
  assert.deepEqual(f({ type: 'string', maxLength: 3 }, 'abc'), []);
  assert.equal(f({ type: 'string', maxLength: 3 }, 'abcd').length, 1);
  assert.equal(f({ type: 'integer' }, 1.5).length, 1);
  assert.equal(f({ type: 'integer' }, '1').length, 1);
  assert.equal(f({ type: 'string' }, null).length, 1);
  assert.deepEqual(f({ type: 'string', nullable: true }, null), []);
  assert.deepEqual(f({ allOf: [{ $ref: '#/components/schemas/Zahl' }], nullable: true }, null), []);
  assert.equal(f({ $ref: '#/components/schemas/Zahl' }, 0).length, 1);
  assert.equal(f({ type: 'object', required: ['a'] }, {}).length, 1);
  assert.equal(f({ type: 'object', additionalProperties: false, properties: { a: { type: 'string' } } }, { a: 'x', b: 1 }).length, 1);
  assert.equal(f({ type: 'object', additionalProperties: { type: 'integer' } }, { a: 1, b: 'x' }).length, 1);
  assert.equal(f({ type: 'object', minProperties: 1 }, {}).length, 1);
  assert.equal(f({ type: 'array', maxItems: 1, items: { type: 'integer' } }, [1, 'x']).length, 2);
  assert.equal(f({ type: 'string', pattern: '^\\d+$' }, 'a1').length, 1);
  assert.equal(f({ type: 'string', enum: ['a', 'b'] }, 'c').length, 1);
  assert.deepEqual(f({ oneOf: [{ type: 'number' }, { type: 'string' }] }, 5), []);
  assert.deepEqual(f({ oneOf: [{ type: 'number' }, { type: 'string' }] }, '5'), []);
  assert.equal(f({ oneOf: [{ type: 'number' }, { type: 'string' }] }, true).length, 1);
  assert.throws(() => f({ $ref: '#/components/schemas/Nichts' }, 1), /nicht gefunden/);
});

test('Konfiguration: Standardwerte, Tippfehler und ungültige Zugänge', () => {
  const g = pruefeConfig({});
  assert.equal(g.config.port, 8090);
  assert.equal(g.config.host, '127.0.0.1');
  assert.deepEqual(g.config.zugaenge, []);
  assert.ok(pruefeConfig({ prot: 1 }).fehler[0].includes('Unbekannter Eintrag'));
  assert.ok(pruefeConfig({ port: '80' }).fehler.length);
  assert.ok(pruefeConfig({ port: 70000 }).fehler.length);
  assert.ok(pruefeConfig([]).fehler.length);
  const z = (extra) => pruefeConfig({ zugaenge: [{ name: 'a', rolle: 'lesen', tokenSha256: sha('x'), ...extra }] });
  assert.ok(z({}).config);
  assert.ok(z({ rolle: 'chef' }).fehler.length);
  assert.ok(z({ tokenSha256: 'zuKurz' }).fehler.length);
  assert.ok(z({ token: 'klartext' }).fehler.length, 'Ein Klartext-Token in der Konfiguration muss abgelehnt werden');
  assert.ok(pruefeConfig({ zugaenge: [{ name: 'a', rolle: 'lesen', tokenSha256: sha('x') }, { name: 'a', rolle: 'lesen', tokenSha256: sha('y') }] }).fehler.length);
});

test('Zugang anlegen: Token wird nur als Hash gespeichert, Name doppelt wird abgelehnt', () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'auftragswerk-cfg-'));
  try {
    const datei = path.join(tmp, 'config', 'config.json');
    const token = legeZugangAn(datei, 'n8n', 'erfassen');
    assert.match(token, /^aw_[A-Za-z0-9_-]{43}$/);
    const text = fs.readFileSync(datei, 'utf8');
    assert.ok(!text.includes(token), 'Das Token darf nicht in der Datei stehen');
    assert.ok(text.includes(sha(token)));
    assert.throws(() => legeZugangAn(datei, 'n8n', 'lesen'), /doppelt/);
    assert.throws(() => legeZugangAn(datei, 'x', 'chef'), /gibt es nicht/);
    assert.throws(() => legeZugangAn(datei, '  ', 'lesen'), /Name fehlt/);
    assert.equal(JSON.parse(text).zugaenge.length, 1);
  } finally { fs.rmSync(tmp, { recursive: true, force: true }); }
});

test('Im Quelltext und in den Beispieldateien steht kein Token', () => {
  const wurzel = path.join(__dirname, '..');
  const dateien = [];
  const lauf = d => { for (const e of fs.readdirSync(d, { withFileTypes: true })) { if (['node_modules', 'daten', 'anleitung'].includes(e.name)) continue; const p = path.join(d, e.name); if (e.isDirectory()) lauf(p); else if (/\.(js|json|bat|md|sql)$/.test(e.name)) dateien.push(p); } };
  lauf(wurzel);
  for (const d of dateien) {
    const text = fs.readFileSync(d, 'utf8');
    assert.doesNotMatch(text, /aw_[A-Za-z0-9_-]{43}/, `${d} enthält etwas, das wie ein echtes Token aussieht`);
  }
  assert.ok(dateien.length > 15, 'Es wurden zu wenige Dateien durchsucht');
});

test('Konfiguration: Ausgang, Ziele werden streng geprüft', () => {
  const g = 'g'.repeat(32);
  const gut = { ausgang: { ziele: [
    { name: 'n8n', typ: 'webhook', url: 'http://127.0.0.1:5678/webhook/abc', geheimnis: g, ereignisse: ['*'] },
    { name: 'tabelle', typ: 'csv', datei: 'ereignisse.csv', ereignisse: ['auftrag.angelegt', 'buchung.angelegt'] },
    { name: 'probe', typ: 'test', ereignisse: ['*'] }
  ] } };
  const c = pruefeConfig(gut);
  assert.equal(c.fehler, undefined);
  assert.equal(c.config.ausgang.ziele.length, 3);
  assert.deepEqual(Object.keys(c.config.ausgang.ziele[2]).sort(), ['ereignisse', 'name', 'typ'], 'leere Felder werden nicht mitgeführt');
  assert.equal(pruefeConfig({}).config.ausgang, null);
  const mit = z => pruefeConfig({ ausgang: { ziele: [z] } }).fehler;
  const web = { name: 'a', typ: 'webhook', url: 'https://n8n.example.test/x', geheimnis: g, ereignisse: ['*'] };
  assert.equal(mit(web), undefined);
  const faelle = [
    [{ ...web, url: 'http://n8n.example.test/x' }, /url: erlaubt sind https/],
    [{ ...web, url: 'https://u:p@n8n.example.test/x' }, /Zugangsdaten/],
    [{ ...web, geheimnis: 'kurz' }, /geheimnis/],
    [{ ...web, geheimnis: undefined }, /geheimnis/],
    [{ ...web, ereignisse: [] }, /ereignisse/],
    [{ ...web, ereignisse: ['gibt.es.nicht'] }, /ereignisse/],
    [{ ...web, name: 'Gross' }, /name/],
    [{ ...web, name: 'x'.repeat(31) }, /name/],
    [{ ...web, typ: 'ftp' }, /typ/],
    [{ ...web, datei: 'x.csv' }, /unbekannter Eintrag "datei"/],
    [{ name: 'c', typ: 'csv', datei: '../x.csv', ereignisse: ['*'] }, /datei/],
    [{ name: 'c', typ: 'csv', datei: 'x.txt', ereignisse: ['*'] }, /datei/],
    [{ name: 'c', typ: 'csv', datei: 'a/b.csv', ereignisse: ['*'] }, /datei/],
    [{ name: 'c', typ: 'csv', datei: 'x.csv', url: 'https://x.example.test', ereignisse: ['*'] }, /unbekannter Eintrag "url"/],
    [{ name: 't', typ: 'test', geheimnis: g, ereignisse: ['*'] }, /unbekannter Eintrag "geheimnis"/],
    [null, /Objekt/]
  ];
  for (const [z, muster] of faelle) assert.match((mit(z) || []).join('\n'), muster, JSON.stringify(z));
  assert.match(pruefeConfig({ ausgang: { ziele: [web, web] } }).fehler.join('\n'), /doppelt/);
  assert.match(pruefeConfig({ ausgang: { ziele: Array.from({ length: 11 }, (_, i) => ({ ...web, name: `z${i}` })) } }).fehler.join('\n'), /höchstens 10/);
  assert.match(pruefeConfig({ ausgang: { ziele: [], extra: 1 } }).fehler.join('\n'), /unbekannter Eintrag "extra"/);
  assert.match(pruefeConfig({ ausgang: [] }).fehler.join('\n'), /Objekt/);
});
