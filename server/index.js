'use strict';
/* Startet den Server. Einstellungen kommen aus config/config.json (oder der Datei in AUFTRAGSWERK_CONFIG). */
const fs = require('node:fs');
const path = require('node:path');
const http = require('node:http');
const { ladeConfig } = require('./config');
const { oeffne } = require('./db/open');
const { migriere } = require('./db/migrate');
const { createApp } = require('./app');
const { startDaten } = require('./handlers');

function main() {
  const c = ladeConfig();
  if (c.fehler) {
    console.error('Die Konfiguration ist nicht in Ordnung:');
    for (const f of c.fehler) console.error('  - ' + f);
    process.exit(1);
  }
  const config = c.config;
  fs.mkdirSync(config.datenordner, { recursive: true });
  const db = oeffne(path.join(config.datenordner, 'auftragswerk.sqlite'));
  const m = migriere(db, { ordner: path.join(__dirname, 'db', 'migrationen') });
  if (m.angewendet.length) console.log(`Datenbank aktualisiert: ${m.angewendet.join(', ')}`);
  if (startDaten(db, () => new Date().toISOString())) console.log('Beispielpreisliste angelegt (erfundene Werte). Bitte über POST /api/v1/preisliste eigene Preise eintragen.');

  const app = createApp({ db, config, log: t => console.log(`${new Date().toISOString()} ${t}`) });
  const server = http.createServer(app.handle);
  /* Ausgang: fällige Ereignisse alle 10 Sekunden senden (nur wenn Ziele eingerichtet sind). */
  const takt = app.ausgang.anzahlZiele ? setInterval(() => { app.ausgang.verarbeite().catch(e => console.error('Ausgang: ' + e.message)); }, 10000) : null;
  if (takt) takt.unref();
  server.requestTimeout = 30000;
  server.listen(config.port, config.host, () => {
    const a = server.address();
    console.log(`Auftragswerk läuft auf http://${a.address}:${a.port}/  (Oberfläche) und /api/v1/health`);
    console.log(`Datenordner: ${config.datenordner}`);
    if (config.zugaenge.length === 0) console.log('Es gibt noch keinen Zugang. Lege einen an: zugang.bat (Doppelklick). Mit dem Token meldest Du Dich auch in der Oberfläche an.');
    if (!['127.0.0.1', '::1', 'localhost'].includes(config.host)) {
      console.log('ACHTUNG: Der Server hört nicht nur auf diesem Rechner. Ohne Verschlüsselung (TLS-Proxy) nicht ins Internet stellen.');
    }
    if (app.ausgang.anzahlZiele) console.log(`Ausgang: ${app.ausgang.anzahlZiele} Ziel(e) eingerichtet.`);
    console.log('Zum Beenden Strg+C drücken.');
  });
  const ende = () => { server.close(() => { db.close(); process.exit(0); }); setTimeout(() => process.exit(0), 3000).unref(); };
  process.on('SIGINT', ende);
  process.on('SIGTERM', ende);
}

main();
