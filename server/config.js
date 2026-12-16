'use strict';
/*
  Konfiguration aus einer Datei (config/config.json). Zugangsdaten und Einstellungen liegen nur hier, serverseitig.
  Zugänge speichern nur den SHA-256-Wert des Tokens, nie das Token selbst.
*/
const fs = require('node:fs');
const path = require('node:path');

const WURZEL = path.join(__dirname, '..');
const ROLLEN = ['lesen', 'erfassen', 'buero', 'admin'];
const STANDARD_PFAD = path.join(WURZEL, 'config', 'config.json');
const BEISPIEL_PFAD = path.join(WURZEL, 'config', 'config.beispiel.json');
const BEKANNT = ['port', 'host', 'datenordner', 'zugaenge', 'wetter', 'eingang'];

/* Prüft eine eingelesene Konfiguration. Gibt { config } oder { fehler: [...] } zurück. */
function pruefeConfig(roh, basis = WURZEL) {
  const fehler = [];
  if (!roh || typeof roh !== 'object' || Array.isArray(roh)) return { fehler: ['Die Konfiguration muss ein JSON-Objekt sein.'] };
  for (const k of Object.keys(roh)) if (!BEKANNT.includes(k)) fehler.push(`Unbekannter Eintrag "${k}". Erlaubt: ${BEKANNT.join(', ')}.`);
  const port = roh.port === undefined ? 8090 : roh.port;
  if (!Number.isInteger(port) || port < 0 || port > 65535) fehler.push('port: ganze Zahl von 0 bis 65535 erwartet.');
  const host = roh.host === undefined ? '127.0.0.1' : roh.host;
  if (typeof host !== 'string' || host.trim() === '') fehler.push('host: Text erwartet, zum Beispiel 127.0.0.1.');
  const ordner = roh.datenordner === undefined ? 'daten' : roh.datenordner;
  if (typeof ordner !== 'string' || ordner.trim() === '') fehler.push('datenordner: Text erwartet.');
  const zugaenge = roh.zugaenge === undefined ? [] : roh.zugaenge;
  const namen = new Set();
  if (!Array.isArray(zugaenge)) fehler.push('zugaenge: Liste erwartet.');
  else zugaenge.forEach((z, i) => {
    const wo = `zugaenge[${i}]`;
    if (!z || typeof z !== 'object') { fehler.push(`${wo}: Objekt erwartet.`); return; }
    for (const k of Object.keys(z)) if (!['name', 'rolle', 'tokenSha256'].includes(k)) fehler.push(`${wo}: unbekannter Eintrag "${k}".`);
    if (typeof z.name !== 'string' || z.name.trim() === '') fehler.push(`${wo}.name: Text erwartet.`);
    else if (namen.has(z.name)) fehler.push(`${wo}.name: "${z.name}" kommt doppelt vor.`);
    else namen.add(z.name);
    if (!ROLLEN.includes(z.rolle)) fehler.push(`${wo}.rolle: erlaubt sind ${ROLLEN.join(', ')}.`);
    if (typeof z.tokenSha256 !== 'string' || !/^[0-9a-f]{64}$/.test(z.tokenSha256)) fehler.push(`${wo}.tokenSha256: 64 Hexzeichen erwartet.`);
  });
  let wetter = null;
  if (roh.wetter !== undefined && roh.wetter !== null) {
    const w = roh.wetter;
    if (typeof w !== 'object' || Array.isArray(w)) fehler.push('wetter: Objekt mit ort, lat und lon erwartet.');
    else {
      for (const k of Object.keys(w)) if (!['ort', 'lat', 'lon'].includes(k)) fehler.push(`wetter: unbekannter Eintrag "${k}".`);
      if (typeof w.ort !== 'string' || w.ort.trim() === '' || w.ort.length > 80) fehler.push('wetter.ort: Text mit 1 bis 80 Zeichen erwartet.');
      if (typeof w.lat !== 'number' || !(w.lat >= -90 && w.lat <= 90)) fehler.push('wetter.lat: Zahl von -90 bis 90 erwartet.');
      if (typeof w.lon !== 'number' || !(w.lon >= -180 && w.lon <= 180)) fehler.push('wetter.lon: Zahl von -180 bis 180 erwartet.');
      if (!fehler.length) wetter = { ort: w.ort.trim(), lat: w.lat, lon: w.lon };
    }
  }
  let eingang = null;
  if (roh.eingang !== undefined && roh.eingang !== null) {
    const e = roh.eingang;
    if (typeof e !== 'object' || Array.isArray(e)) fehler.push('eingang: Objekt mit geheimnis erwartet.');
    else {
      for (const k of Object.keys(e)) if (k !== 'geheimnis') fehler.push(`eingang: unbekannter Eintrag "${k}".`);
      if (typeof e.geheimnis !== 'string' || e.geheimnis.length < 32 || e.geheimnis.length > 200) fehler.push('eingang.geheimnis: Text mit 32 bis 200 Zeichen erwartet (zufällig, nur auf dem Server).');
      if (!fehler.length) eingang = { geheimnis: e.geheimnis };
    }
  }
  if (fehler.length) return { fehler };
  return { config: { port, host, datenordner: path.resolve(basis, ordner), zugaenge: zugaenge.map(z => ({ name: z.name, rolle: z.rolle, tokenSha256: z.tokenSha256 })), wetter, eingang } };
}

function ladeConfig(pfad = process.env.AUFTRAGSWERK_CONFIG || STANDARD_PFAD) {
  if (!fs.existsSync(pfad)) return { fehler: [`Konfigurationsdatei fehlt: ${pfad}. Kopiere config\\config.beispiel.json nach config\\config.json.`] };
  let roh;
  try { roh = JSON.parse(fs.readFileSync(pfad, 'utf8')); } catch (e) { return { fehler: [`Konfigurationsdatei ist kein gültiges JSON: ${e.message}`] }; }
  return pruefeConfig(roh, WURZEL);
}

module.exports = { ROLLEN, STANDARD_PFAD, BEISPIEL_PFAD, pruefeConfig, ladeConfig };
