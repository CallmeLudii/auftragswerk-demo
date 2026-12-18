'use strict';
/*
  Ausgehende Ereignisse (rein, ohne Netz, ohne Uhr, ohne Dateien).
  Hier steht nur, WAS gesendet wird und WANN ein neuer Versuch fällig ist. Das Senden selbst machen die Adapter im Server.
  Die Nutzlast enthält nur Nummern und Status, keine Namen, Adressen oder Beträge. Wer mehr braucht, fragt über die Schnittstelle nach.
*/

const EREIGNISSE = [
  'anfrage.angelegt',
  'angebot.freigegeben',
  'angebot.angenommen',
  'angebot.abgelehnt',
  'auftrag.angelegt',
  'auftrag.status_geaendert',
  'buchung.angelegt',
  'buchungen.importiert'
];
const TEST_EREIGNIS = 'test.ping';
const ZIEL_TYPEN = ['webhook', 'csv', 'test'];

/* Pause nach dem n-ten gescheiterten Versuch (in Sekunden). Nach dem sechsten Fehlschlag wird aufgegeben. */
const PAUSEN_SEKUNDEN = [60, 300, 1800, 7200, 43200];
const MAX_VERSUCHE = PAUSEN_SEKUNDEN.length + 1;

/* Gibt die Wartezeit in Millisekunden bis zum nächsten Versuch zurück, oder null = aufgeben. versuche = Anzahl bisheriger Versuche (mindestens 1). */
function naechsterVersuchMs(versuche) {
  if (!Number.isInteger(versuche) || versuche < 1) throw new Error('versuche muss eine ganze Zahl ab 1 sein.');
  if (versuche >= MAX_VERSUCHE) return null;
  return PAUSEN_SEKUNDEN[versuche - 1] * 1000;
}

/* Nur diese Felder dürfen in die Nutzlast. Alles andere wird abgelehnt, damit nie aus Versehen Personendaten hinausgehen. */
const ERLAUBTE_FELDER = {
  'anfrage.angelegt': { anfrageId: 'int', quelle: 'text' },
  'angebot.freigegeben': { angebotId: 'int', nummer: 'text' },
  'angebot.angenommen': { angebotId: 'int', nummer: 'text' },
  'angebot.abgelehnt': { angebotId: 'int', nummer: 'text' },
  'auftrag.angelegt': { auftragId: 'int', angebotId: 'int' },
  'auftrag.status_geaendert': { auftragId: 'int', status: 'text' },
  'buchung.angelegt': { buchungId: 'int', auftragId: 'int', art: 'text' },
  'buchungen.importiert': { auftragId: 'int', anzahl: 'int' },
  'test.ping': { ziel: 'text' }
};

/* Prüft die Nutzlast eines Ereignisses. Gibt { ok: true } oder { ok: false, fehler }. */
function pruefeNutzlast(ereignis, daten) {
  const erlaubt = ERLAUBTE_FELDER[ereignis];
  if (!erlaubt) return { ok: false, fehler: `Unbekanntes Ereignis "${ereignis}".` };
  if (!daten || typeof daten !== 'object' || Array.isArray(daten)) return { ok: false, fehler: 'Die Daten müssen ein Objekt sein.' };
  for (const k of Object.keys(daten)) if (!(k in erlaubt)) return { ok: false, fehler: `${ereignis}: Feld "${k}" ist nicht erlaubt.` };
  for (const [k, typ] of Object.entries(erlaubt)) {
    const w = daten[k];
    if (typ === 'int' && !(Number.isInteger(w) && w >= 0)) return { ok: false, fehler: `${ereignis}: "${k}" muss eine ganze Zahl ab 0 sein.` };
    if (typ === 'text' && !(typeof w === 'string' && w.length >= 1 && w.length <= 80)) return { ok: false, fehler: `${ereignis}: "${k}" muss ein Text mit 1 bis 80 Zeichen sein.` };
  }
  return { ok: true };
}

/* Der Inhalt, der an das Ziel geht. zeit ist ein Text (ISO), ereignisId bleibt bei jedem Versuch und bei jedem Ziel gleich. */
function baueNachricht({ ereignis, ereignisId, zeit, daten }) {
  return { ereignis, ereignisId, zeit, daten };
}

/* Welche Ziele bekommen das Ereignis? ziel.ereignisse ist eine Liste oder ["*"]. test.ping geht nie an alle. */
function waehleZiele(ziele, ereignis) {
  if (ereignis === TEST_EREIGNIS) return [];
  return ziele.filter(z => z.ereignisse.includes('*') || z.ereignisse.includes(ereignis));
}

/* Adresse prüfen: https immer erlaubt, http nur für den eigenen Rechner. Keine Zugangsdaten in der Adresse, kein Fragment. */
function pruefeZielUrl(text) {
  let u;
  try { u = new URL(text); } catch { return { ok: false, fehler: 'keine gültige Adresse' }; }
  if (u.username || u.password) return { ok: false, fehler: 'keine Zugangsdaten in der Adresse erlaubt' };
  if (u.hash) return { ok: false, fehler: 'kein # in der Adresse erlaubt' };
  const host = u.hostname.replace(/^\[|\]$/g, '');
  const eigener = host === 'localhost' || host === '127.0.0.1' || host === '::1' || host.endsWith('.localhost');
  if (u.protocol === 'https:') return { ok: true };
  if (u.protocol === 'http:' && eigener) return { ok: true };
  return { ok: false, fehler: 'erlaubt sind https, oder http nur für localhost, 127.0.0.1 und ::1' };
}

/* Eine Zeile für die CSV-Ablage. Spalten: zeit;ereignis;ereignisId;daten (JSON als Text). */
const CSV_KOPF = ['zeit', 'ereignis', 'ereignisId', 'daten'];
function csvZeile(nachricht) {
  return [nachricht.zeit, nachricht.ereignis, nachricht.ereignisId, JSON.stringify(nachricht.daten)];
}

module.exports = { EREIGNISSE, TEST_EREIGNIS, ZIEL_TYPEN, PAUSEN_SEKUNDEN, MAX_VERSUCHE, ERLAUBTE_FELDER, naechsterVersuchMs, pruefeNutzlast, baueNachricht, waehleZiele, pruefeZielUrl, CSV_KOPF, csvZeile };
