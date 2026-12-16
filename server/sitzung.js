'use strict';
/*
  Sitzungen für Menschen im Browser. Eine Sitzung liegt nur im Arbeitsspeicher des Servers:
  nach einem Neustart muss man sich neu anmelden. Das Token selbst wird nie im Browser gespeichert,
  der Browser bekommt nur ein zufälliges Sitzungs-Cookie (HttpOnly, SameSite=Strict).
*/
const crypto = require('node:crypto');

const COOKIE = 'aw_sid';
const LAUFZEIT_MS = 8 * 60 * 60 * 1000;
const FENSTER_MS = 60 * 1000;
const MAX_FEHLVERSUCHE = 10;
const MAX_SITZUNGEN = 1000;

function erzeugeSitzungen(uhr = Date.now) {
  const sitzungen = new Map();
  let fehlversuche = [];

  function aufraeumen() {
    const jetzt = uhr();
    for (const [id, s] of sitzungen) if (s.ablauf <= jetzt) sitzungen.delete(id);
  }

  return {
    COOKIE,
    /* Gibt die Sitzungs-ID zurück. */
    neu(zugang) {
      aufraeumen();
      if (sitzungen.size >= MAX_SITZUNGEN) sitzungen.delete(sitzungen.keys().next().value);
      const id = crypto.randomBytes(32).toString('base64url');
      sitzungen.set(id, { name: zugang.name, rolle: zugang.rolle, ablauf: uhr() + LAUFZEIT_MS });
      return id;
    },
    hole(id) {
      if (typeof id !== 'string') return null;
      const s = sitzungen.get(id);
      if (!s) return null;
      if (s.ablauf <= uhr()) { sitzungen.delete(id); return null; }
      return { name: s.name, rolle: s.rolle };
    },
    beende(id) { sitzungen.delete(id); },
    /* Zu viele Fehlversuche in der letzten Minute? */
    gesperrt() {
      const grenze = uhr() - FENSTER_MS;
      fehlversuche = fehlversuche.filter(t => t > grenze);
      return fehlversuche.length >= MAX_FEHLVERSUCHE;
    },
    fehlversuch() { fehlversuche.push(uhr()); },
    cookieSetzen(id) { return `${COOKIE}=${id}; HttpOnly; SameSite=Strict; Path=/; Max-Age=${LAUFZEIT_MS / 1000}`; },
    cookieLoeschen() { return `${COOKIE}=; HttpOnly; SameSite=Strict; Path=/; Max-Age=0`; },
    anzahl() { return sitzungen.size; }
  };
}

function leseCookie(kopf, name) {
  for (const teil of String(kopf || '').split(';')) {
    const i = teil.indexOf('=');
    if (i > 0 && teil.slice(0, i).trim() === name) return teil.slice(i + 1).trim();
  }
  return null;
}

module.exports = { erzeugeSitzungen, leseCookie, COOKIE };
