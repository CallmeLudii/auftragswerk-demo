'use strict';
/*
  Kennzahlen für das Dashboard. Reine Rechnung auf Listen, ohne Datenbank.

  Festlegungen (Annahmen, nicht fachlich bestätigt):
  - offeneAnfragen: Status erfasst, rueckfrage oder geprueft.
  - angebotswertCent: Brutto aller Angebote im Status entwurf oder freigegeben (noch nicht entschieden).
  - auftragswertCent: Brutto der Angebote aller nicht stornierten Aufträge, ohne Nachträge.
  - fortschrittProzent: nach Auftragswert gewichteter Durchschnitt über alle nicht stornierten Aufträge,
    abgeschlossene Aufträge zählen mit 100. Kaufmännisch gerundet. Ohne Auftragswert: null.
  - Nachträge: Anzahl und Summe je Status, Summe mit Vorzeichen.
*/
const { teileGerundet } = require('./geld');
const { zusammenfassung } = require('./finanzen');

const STATUS = {
  anfrage: ['erfasst', 'rueckfrage', 'geprueft', 'angebot_erstellt', 'abgelehnt'],
  auftrag: ['angelegt', 'geplant', 'in_arbeit', 'abgeschlossen', 'storniert'],
  aufgabe: ['offen', 'in_arbeit', 'erledigt'],
  nachtrag: ['offen', 'freigegeben', 'abgelehnt']
};

const ganz = v => Number.isSafeInteger(v);

function zaehle(liste, erlaubt, name, fehler) {
  const o = Object.fromEntries(erlaubt.map(s => [s, 0]));
  liste.forEach((e, i) => {
    if (!e || !Object.hasOwn(o, e.status)) fehler.push(`${name}[${i}]: unbekannter Status "${e && e.status}".`);
    else o[e.status]++;
  });
  return o;
}

/*
  eingabe: { anfragen:[{status}], angebote:[{status, bruttoCent}], auftraege:[{status, fortschrittProzent, wertCent}],
             aufgaben:[{status}], nachtraege:[{status, betragCent}], buchungen:[{art, kategorie, betragCent}] }
*/
function berechneKennzahlen(eingabe) {
  const fehler = [];
  const e = eingabe || {};
  for (const k of ['anfragen', 'angebote', 'auftraege', 'aufgaben', 'nachtraege', 'buchungen']) {
    if (!Array.isArray(e[k])) fehler.push(`${k}: Liste erwartet.`);
  }
  if (fehler.length) return { ok: false, fehler };

  const anfragenNachStatus = zaehle(e.anfragen, STATUS.anfrage, 'anfragen', fehler);
  const auftraegeNachStatus = zaehle(e.auftraege, STATUS.auftrag, 'auftraege', fehler);
  const aufgabenNachStatus = zaehle(e.aufgaben, STATUS.aufgabe, 'aufgaben', fehler);

  let angebotswertCent = 0;
  e.angebote.forEach((a, i) => {
    if (!a || !ganz(a.bruttoCent) || a.bruttoCent < 0) { fehler.push(`angebote[${i}]: bruttoCent ungültig.`); return; }
    if (a.status === 'entwurf' || a.status === 'freigegeben') angebotswertCent += a.bruttoCent;
  });

  let auftragswertCent = 0;
  let gewichtet = 0;
  e.auftraege.forEach((a, i) => {
    if (!a || !ganz(a.wertCent) || a.wertCent < 0) { fehler.push(`auftraege[${i}]: wertCent ungültig.`); return; }
    if (!ganz(a.fortschrittProzent) || a.fortschrittProzent < 0 || a.fortschrittProzent > 100) { fehler.push(`auftraege[${i}]: fortschrittProzent ungültig.`); return; }
    if (a.status === 'storniert') return;
    auftragswertCent += a.wertCent;
    gewichtet += (a.status === 'abgeschlossen' ? 100 : a.fortschrittProzent) * a.wertCent;
  });

  const nachtraege = Object.fromEntries(STATUS.nachtrag.map(s => [s, { anzahl: 0, summeCent: 0 }]));
  e.nachtraege.forEach((n, i) => {
    if (!n || !Object.hasOwn(nachtraege, n.status)) { fehler.push(`nachtraege[${i}]: unbekannter Status.`); return; }
    if (!ganz(n.betragCent)) { fehler.push(`nachtraege[${i}]: betragCent ungültig.`); return; }
    nachtraege[n.status].anzahl++;
    nachtraege[n.status].summeCent += n.betragCent;
  });

  const f = zusammenfassung(e.buchungen);
  if (!f.ok) fehler.push(...f.fehler);
  if (fehler.length) return { ok: false, fehler };

  return {
    ok: true,
    kennzahlen: {
      offeneAnfragen: anfragenNachStatus.erfasst + anfragenNachStatus.rueckfrage + anfragenNachStatus.geprueft,
      angebotswertCent,
      auftragswertCent,
      fortschrittProzent: auftragswertCent > 0 ? teileGerundet(gewichtet, auftragswertCent) : null
    },
    anfragenNachStatus,
    auftraegeNachStatus,
    aufgabenNachStatus,
    nachtraege,
    finanzen: { einnahmenCent: f.einnahmenCent, ausgabenCent: f.ausgabenCent, saldoCent: f.saldoCent, margePromille: f.margePromille }
  };
}

module.exports = { berechneKennzahlen };
