'use strict';
/*
  Einnahmen und Ausgaben je Auftrag: nur eine Übersicht, keine Buchhaltung.
  Beträge sind immer positiv, die Art (einnahme oder ausgabe) bestimmt die Richtung.
  Marge = (Einnahmen minus Ausgaben) durch Einnahmen, in Promille, kaufmännisch gerundet (Annahme zur Definition).
*/
const { teileGerundet } = require('./geld');

function zusammenfassung(buchungen) {
  if (!Array.isArray(buchungen)) return { ok: false, fehler: ['Buchungen: Liste erwartet.'] };
  const fehler = [];
  let einnahmenCent = 0;
  let ausgabenCent = 0;
  const nachKategorie = {};
  buchungen.forEach((b, i) => {
    if (!b || (b.art !== 'einnahme' && b.art !== 'ausgabe')) { fehler.push(`Buchung ${i + 1}: art muss einnahme oder ausgabe sein.`); return; }
    if (!Number.isSafeInteger(b.betragCent) || b.betragCent <= 0) { fehler.push(`Buchung ${i + 1}: betragCent muss eine ganze Zahl größer 0 sein.`); return; }
    if (typeof b.kategorie !== 'string' || b.kategorie.trim() === '') { fehler.push(`Buchung ${i + 1}: kategorie fehlt.`); return; }
    if (b.art === 'einnahme') einnahmenCent += b.betragCent; else ausgabenCent += b.betragCent;
    const key = `${b.art}:${b.kategorie.trim()}`;
    nachKategorie[key] = (nachKategorie[key] || 0) + b.betragCent;
  });
  if (fehler.length) return { ok: false, fehler };
  const saldoCent = einnahmenCent - ausgabenCent;
  let margePromille = null;
  if (einnahmenCent > 0) {
    const p = teileGerundet(Math.abs(saldoCent) * 1000, einnahmenCent);
    margePromille = saldoCent < 0 ? -p : p;
  }
  return { ok: true, einnahmenCent, ausgabenCent, saldoCent, margePromille, nachKategorie };
}

module.exports = { zusammenfassung };
