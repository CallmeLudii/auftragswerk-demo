'use strict';
/*
  Angebotsberechnung für Maler: Fläche mal Preis je m², dazu Material und eine Anfahrtspauschale.

  Rechenregeln (alles in ganzen Zahlen, kaufmännisch gerundet):
  - Maße in Meter mit höchstens 2 Nachkommastellen (= ganze Zentimeter).
  - Wandfläche = 2 mal (Länge + Breite) mal Höhe, auf 0,01 m² gerundet, danach Abzug (Fenster, Türen) abgezogen.
  - Deckenfläche = Länge mal Breite, auf 0,01 m² gerundet.
  - Arbeit je Position = Fläche mal Preis je m², auf Cent gerundet.
  - Material je Position: Verbrauch in ml = Fläche mal Anstriche mal ml je m², auf ml gerundet.
    Kosten = ml mal Preis je Liter, auf Cent gerundet.
  - Anfahrt einmal pro Angebot, wenn mindestens eine Position besteht.
  - Summe netto = Summe der gerundeten Positionen. MwSt = netto mal Satz, auf Cent gerundet.
  Fehlende oder unlesbare Angaben führen zu einer Fehlermeldung, nie zu einem geschätzten Wert.
*/
const { teileGerundet, zahlSkaliert } = require('./geld');
const { pruefePreisliste } = require('./preisliste');

/*
  aufmass: { raeume: [ { name, laengeM, breiteM, hoeheM, abzugM2?, leistungen: ['wand_streichen', ...] } ] }
  Gibt { ok:true, ... } oder { ok:false, fehler:[...] } zurück.
*/
function berechneAngebot(aufmass, preisliste) {
  const pf = pruefePreisliste(preisliste);
  if (pf.length) return { ok: false, fehler: pf.map(t => 'Preisliste: ' + t) };
  if (!aufmass || !Array.isArray(aufmass.raeume) || aufmass.raeume.length === 0) {
    return { ok: false, fehler: ['Aufmaß: mindestens ein Raum fehlt.'] };
  }

  const fehler = [];
  const hinweise = [];
  const positionen = [];
  const neu = p => { positionen.push({ pos: positionen.length + 1, ...p }); };

  aufmass.raeume.forEach((raum, i) => {
    const r = raum && typeof raum === 'object' ? raum : {};
    const name = typeof r.name === 'string' && r.name.trim() !== '' ? r.name.trim() : `Raum ${i + 1}`;
    const mass = {};
    let massOk = true;
    for (const [feld, label] of [['laengeM', 'Länge'], ['breiteM', 'Breite'], ['hoeheM', 'Höhe']]) {
      const z = zahlSkaliert(r[feld], 2);
      if (z.fehler || z.wert <= 0) {
        fehler.push(`${name}: ${label} ${z.fehler || 'muss größer als 0 sein'}.`);
        massOk = false;
      } else mass[feld] = z.wert;
    }
    let abzug = 0;
    const leerAbzug = r.abzugM2 === undefined || r.abzugM2 === null || String(r.abzugM2).trim() === '';
    if (leerAbzug) {
      hinweise.push(`${name}: kein Abzug für Fenster und Türen angegeben, es wird ohne Abzug gerechnet.`);
    } else {
      const z = zahlSkaliert(r.abzugM2, 2);
      if (z.fehler) { fehler.push(`${name}: Abzug ${z.fehler}.`); massOk = false; } else abzug = z.wert;
    }
    if (!Array.isArray(r.leistungen) || r.leistungen.length === 0) {
      fehler.push(`${name}: keine Leistung gewählt.`);
      return;
    }
    const gesehen = new Set();
    const bekannt = r.leistungen.filter(key => {
      if (typeof key !== 'string' || !Object.hasOwn(preisliste.leistungen, key)) {
        fehler.push(`${name}: Leistung "${key}" ist nicht in der Preisliste.`);
        return false;
      }
      if (gesehen.has(key)) { fehler.push(`${name}: Leistung "${key}" ist doppelt.`); return false; }
      gesehen.add(key);
      return true;
    });
    if (!massOk) return;

    /* Flächen in 1/100 m². Maße sind Zentimeter, Zentimeter mal Zentimeter durch 100 ergibt 1/100 m². */
    const wand100 = teileGerundet(2 * (mass.laengeM + mass.breiteM) * mass.hoeheM, 100) - abzug;
    const decke100 = teileGerundet(mass.laengeM * mass.breiteM, 100);
    for (const key of bekannt) {
      const L = preisliste.leistungen[key];
      const flaeche100 = L.flaechenart === 'wand' ? wand100 : decke100;
      if (flaeche100 <= 0) {
        fehler.push(`${name}: Fläche für "${L.bezeichnung}" ist nach Abzug 0 oder negativ.`);
        continue;
      }
      neu({
        raum: name, leistung: key, typ: 'arbeit', bezeichnung: L.bezeichnung,
        menge: flaeche100, mengeSkala: 100, einheit: 'm²',
        einzelCent: L.preisCent, einzelProEinheit: 'm²',
        betragCent: teileGerundet(flaeche100 * L.preisCent, 100)
      });
      if (L.materialMlProM2 > 0) {
        const ml = teileGerundet(flaeche100 * L.anstriche * L.materialMlProM2, 100);
        neu({
          raum: name, leistung: key, typ: 'material', bezeichnung: 'Material: ' + L.bezeichnung,
          menge: ml, mengeSkala: 1, einheit: 'ml',
          einzelCent: L.materialCentProLiter, einzelProEinheit: 'l',
          betragCent: teileGerundet(ml * L.materialCentProLiter, 1000)
        });
      }
    }
  });

  if (fehler.length) return { ok: false, fehler };

  if (positionen.length > 0 && preisliste.anfahrtCent > 0) {
    neu({
      raum: null, leistung: 'anfahrt', typ: 'pauschal', bezeichnung: 'An- und Abfahrt pauschal',
      menge: 1, mengeSkala: 1, einheit: 'pauschal',
      einzelCent: preisliste.anfahrtCent, einzelProEinheit: null, betragCent: preisliste.anfahrtCent
    });
  }
  const nettoCent = positionen.reduce((s, p) => s + p.betragCent, 0);
  const mwstCent = teileGerundet(nettoCent * preisliste.mwstProzent, 100);
  return {
    ok: true,
    preislistenVersion: preisliste.version,
    positionen,
    nettoCent,
    mwstProzent: preisliste.mwstProzent,
    mwstCent,
    bruttoCent: nettoCent + mwstCent,
    hinweise
  };
}

module.exports = { berechneAngebot };
