'use strict';
/*
  Signatur für eingehende Webhooks (HMAC-SHA256).
  Der Absender rechnet: HMAC-SHA256(Geheimnis, Zeitstempel + "." + Rohinhalt) und schickt
    X-Auftragswerk-Zeitstempel: <Unix-Sekunden>
    X-Auftragswerk-Signatur:    sha256=<hex>
  Der Server prüft Signatur (zeitkonstant) und Alter (höchstens 5 Minuten, auch nicht aus der Zukunft).
  Das Geheimnis liegt nur in der Konfiguration, nie im Browser.
*/
const crypto = require('node:crypto');

const TOLERANZ_SEKUNDEN = 300;

function signiere(geheimnis, zeitstempel, roh) {
  return crypto.createHmac('sha256', geheimnis).update(`${zeitstempel}.`).update(roh).digest('hex');
}

/* Gibt { ok: true, signatur } oder { ok: false, grund } zurück. jetztSekunden kommt von außen (Uhr). */
function pruefeSignatur({ geheimnis, zeitstempel, signaturKopf, roh, jetztSekunden }) {
  if (typeof zeitstempel !== 'string' || !/^\d{9,12}$/.test(zeitstempel)) return { ok: false, grund: 'Zeitstempel fehlt oder ist keine Zahl.' };
  const m = typeof signaturKopf === 'string' ? /^sha256=([0-9a-f]{64})$/.exec(signaturKopf.trim()) : null;
  if (!m) return { ok: false, grund: 'Signatur fehlt oder hat nicht die Form sha256=<64 Hexzeichen>.' };
  const alter = jetztSekunden - Number(zeitstempel);
  if (alter > TOLERANZ_SEKUNDEN) return { ok: false, grund: 'Der Zeitstempel ist zu alt.' };
  if (alter < -TOLERANZ_SEKUNDEN) return { ok: false, grund: 'Der Zeitstempel liegt in der Zukunft.' };
  const soll = Buffer.from(signiere(geheimnis, zeitstempel, roh), 'hex');
  const ist = Buffer.from(m[1], 'hex');
  if (!crypto.timingSafeEqual(soll, ist)) return { ok: false, grund: 'Die Signatur stimmt nicht.' };
  return { ok: true, signatur: m[1] };
}

module.exports = { TOLERANZ_SEKUNDEN, signiere, pruefeSignatur };
