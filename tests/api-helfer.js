'use strict';
/* Gemeinsame Hilfen für die Schnittstellen-Tests: echter HTTP-Server auf einem freien Port, Datenbank im Speicher. */
const http = require('node:http');
const path = require('node:path');
const crypto = require('node:crypto');
const { oeffne } = require('../server/db/open');
const { migriere } = require('../server/db/migrate');
const { createApp } = require('../server/app');
const { startDaten } = require('../server/handlers');

const ORDNER = path.join(__dirname, '..', 'server', 'db', 'migrationen');
const sha = t => crypto.createHash('sha256').update(t).digest('hex');

const TOKEN = { admin: 'test-admin', buero: 'test-buero', erfassen: 'test-erfassen', lesen: 'test-lesen' };

async function starte({ vorbereiten, wetterConfig, eingangConfig, ausgangConfig, datenordner, ...optionen } = {}) {
  const db = oeffne(':memory:');
  migriere(db, { ordner: ORDNER });
  let tick = 0;
  const jetzt = () => `2026-03-01T08:00:${String(tick++ % 60).padStart(2, '0')}.000Z`;
  startDaten(db, jetzt);
  if (vorbereiten) vorbereiten(db, jetzt);
  const beobachtet = [];
  const config = {
    port: 0, host: '127.0.0.1', datenordner: datenordner || '.',
    zugaenge: Object.entries(TOKEN).map(([rolle, t]) => ({ name: `zugang-${rolle}`, rolle, tokenSha256: sha(t) })),
    wetter: wetterConfig || null,
    eingang: eingangConfig || null,
    ausgang: ausgangConfig || null
  };
  const app = createApp({ db, config, jetzt, pruefeAntworten: true, beobachter: b => beobachtet.push(b), ...optionen });
  const server = http.createServer(app.handle);
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  const basis = `http://127.0.0.1:${server.address().port}`;

  /* rolle: 'admin' | ... | null (ohne Anmeldung). Gibt { status, body, kopf } zurück. */
  async function aufruf(methode, pfad, { rolle = 'admin', body, roh, typ = 'application/json', token, kopfExtra = {} } = {}) {
    const kopf = { ...kopfExtra };
    const t = token !== undefined ? token : rolle ? TOKEN[rolle] : null;
    if (t) kopf.Authorization = `Bearer ${t}`;
    let inhalt;
    if (roh !== undefined) inhalt = roh; else if (body !== undefined) inhalt = JSON.stringify(body);
    if (inhalt !== undefined && typ) kopf['Content-Type'] = typ;
    const r = await fetch(basis + '/api/v1' + pfad, { method: methode, headers: kopf, body: inhalt });
    const text = await r.text();
    let json = null;
    try { json = text ? JSON.parse(text) : null; } catch { /* kein JSON */ }
    return { status: r.status, body: json, kopf: r.headers, text };
  }
  /* Roher Aufruf mit beliebigem Pfad (ohne Umschreiben von ../ durch fetch), für Tests der Oberfläche. */
  const roh = (pfad, methode = 'GET', kopf = {}) => new Promise((ok, fehler) => {
    const q = http.request({ host: '127.0.0.1', port: server.address().port, path: pfad, method: methode, headers: kopf }, r => {
      const teile = [];
      r.on('data', c => teile.push(c));
      r.on('end', () => ok({ status: r.statusCode, kopf: r.headers, text: Buffer.concat(teile).toString('utf8') }));
    });
    q.on('error', fehler);
    q.end();
  });
  const stop = async () => { await new Promise(r => server.close(r)); db.close(); };
  return { db, app, aufruf, roh, stop, beobachtet, basis };
}

/* Ein kleiner Empfänger, der alles aufzeichnet. antworten: Liste von Statuscodes, die der Reihe nach beantwortet werden, danach standard. */
async function starteEmpfaenger() {
  const e = { anfragen: [], antworten: [], standard: 200, haengt: false };
  const server = http.createServer((req, res) => {
    const teile = [];
    req.on('data', c => teile.push(c));
    req.on('end', () => {
      e.anfragen.push({ url: req.url, headers: req.headers, body: Buffer.concat(teile).toString('utf8') });
      if (e.haengt) return;   /* antwortet nie (für den Test der Zeitüberschreitung) */
      const st = e.antworten.length ? e.antworten.shift() : e.standard;
      if (st === 302) res.writeHead(302, { Location: `http://${req.headers.host}/weitergeleitet` });
      else res.writeHead(st);
      res.end('Antworttext mit /geheimer/pfad');
    });
  });
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  e.url = `http://127.0.0.1:${server.address().port}/webhook/geheimer-pfad`;
  e.origin = `http://127.0.0.1:${server.address().port}`;
  e.stop = () => new Promise(r => { server.close(r); server.closeAllConnections(); });
  return e;
}

/* Ein vollständiges, erfundenes Beispiel (entspricht der Handrechnung aus den Kerntests). */
const BEISPIEL_ANFRAGE = {
  quelle: 'manuell',
  betreff: 'Wohnzimmer streichen',
  kunde: { name: 'Max Beispiel', email: 'max@beispiel.example', telefon: '0000 000000' },
  einsatzort: { plz: '12345', ort: 'Beispielstadt' },
  aufmass: { raeume: [{ name: 'Wohnzimmer', laengeM: 5, breiteM: 4, hoeheM: '2,5', abzugM2: '3,5', leistungen: ['wand_streichen', 'decke_streichen'] }] }
};

module.exports = { starte, starteEmpfaenger, TOKEN, sha, BEISPIEL_ANFRAGE };
