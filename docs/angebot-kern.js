/* Erzeugt mit npm run build:demo aus kern/geld.js, kern/preisliste.js und kern/angebot.js. */
(() => {
  'use strict';
  const modules = {
  "./geld": (module, require) => {
'use strict';
/*
  Zahlen und Geld im Kern.
  - Geld immer in ganzen Cent.
  - Alle Rundungen mit ganzen Zahlen, kaufmännisch (ab 0,5 wird aufgerundet). So gibt es keine Fließkomma-Fehler.
  - Kein Dateizugriff, kein Netz, keine Uhr.
*/

/* Teilt zwei ganze Zahlen und rundet kaufmännisch. Nur nicht negative Zähler, Nenner größer 0. */
function teileGerundet(zaehler, nenner) {
  if (!Number.isSafeInteger(zaehler) || !Number.isSafeInteger(nenner) || zaehler < 0 || nenner <= 0 ||
      !Number.isSafeInteger(2 * zaehler + nenner) || !Number.isSafeInteger(2 * nenner)) {
    throw new RangeError('teileGerundet: nur ganze, nicht negative Zahlen im sicheren Bereich.');
  }
  const a = 2 * zaehler + nenner;
  const b = 2 * nenner;
  let q = Math.floor(a / b);
  while (q * b > a) q--;
  while ((q + 1) * b <= a) q++;
  return q;
}

/*
  Liest eine Dezimalzahl als ganze Zahl mit festen Nachkommastellen, zum Beispiel "4,5" mit 2 Stellen = 450.
  Komma oder Punkt. Mehr Nachkommastellen als erlaubt werden abgelehnt, nicht stillschweigend gerundet.
  Gibt {wert} oder {fehler} zurück.
*/
function zahlSkaliert(eingabe, stellen) {
  let s;
  if (typeof eingabe === 'number') s = Number.isFinite(eingabe) ? String(eingabe) : '';
  else s = eingabe === undefined || eingabe === null ? '' : String(eingabe).trim();
  if (s === '') return { fehler: 'fehlt' };
  s = s.replace(',', '.');
  if (s.startsWith('-')) return { fehler: 'darf nicht negativ sein' };
  const m = /^(\d+)(?:\.(\d+))?$/.exec(s);
  if (!m) return { fehler: 'ist keine Zahl' };
  const nach = (m[2] || '').replace(/0+$/, '');
  if (nach.length > stellen) return { fehler: `hat mehr als ${stellen} Nachkommastellen` };
  const wert = Number(m[1] + (nach + '0'.repeat(stellen)).slice(0, stellen));
  if (!Number.isSafeInteger(wert)) return { fehler: 'ist zu groß' };
  return { wert };
}

/* Cent als Text, zum Beispiel 123456 -> "1.234,56 €" */
function formatEuro(cent) {
  if (!Number.isSafeInteger(cent)) throw new RangeError('formatEuro: ganze Cent erwartet.');
  const a = Math.abs(cent);
  const euro = String(Math.floor(a / 100)).replace(/\B(?=(\d{3})+(?!\d))/g, '.');
  return (cent < 0 ? '-' : '') + euro + ',' + String(a % 100).padStart(2, '0') + ' €';
}

module.exports = { teileGerundet, zahlSkaliert, formatEuro };

  },
  "./preisliste": (module, require) => {
'use strict';
/*
  Preisliste des Betriebs (Maler).
  Die Werte unten sind ERFUNDENE Beispielwerte (Annahme), keine Marktpreise und keine geprüften Richtwerte.
  Der Betrieb trägt seine eigenen Preise ein.

  Je Leistung:
    flaechenart          'wand' oder 'decke'
    preisCent            Arbeitspreis in Cent je m²
    anstriche            Anzahl Anstriche
    materialMlProM2      Verbrauch in ml je m² und Anstrich (0 = kein Material)
    materialCentProLiter Materialpreis in Cent je Liter
*/

function beispielPreisliste() {
  return {
    version: 1,
    gueltigAb: '2026-01-01',
    mwstProzent: 19,
    anfahrtCent: 4500,
    leistungen: {
      wand_streichen: {
        bezeichnung: 'Wände streichen', flaechenart: 'wand', preisCent: 750,
        anstriche: 2, materialMlProM2: 125, materialCentProLiter: 1200
      },
      decke_streichen: {
        bezeichnung: 'Decke streichen', flaechenart: 'decke', preisCent: 850,
        anstriche: 2, materialMlProM2: 125, materialCentProLiter: 1200
      },
      grundierung_wand: {
        bezeichnung: 'Wände grundieren', flaechenart: 'wand', preisCent: 320,
        anstriche: 1, materialMlProM2: 90, materialCentProLiter: 800
      }
    }
  };
}

const FLAECHENARTEN = ['wand', 'decke'];

function ganz(v, min, max) {
  return Number.isInteger(v) && v >= min && v <= max;
}

/* Gibt eine Liste von Fehlermeldungen zurück, leer wenn alles passt. */
function pruefePreisliste(liste) {
  const f = [];
  if (!liste || typeof liste !== 'object') return ['Preisliste fehlt.'];
  if (!ganz(liste.version, 1, 1000000)) f.push('version: ganze Zahl ab 1 erwartet.');
  if (!ganz(liste.mwstProzent, 0, 30)) f.push('mwstProzent: ganze Zahl von 0 bis 30 erwartet.');
  if (!ganz(liste.anfahrtCent, 0, 10000000)) f.push('anfahrtCent: ganze Cent ab 0 erwartet.');
  const l = liste.leistungen;
  if (!l || typeof l !== 'object' || Object.keys(l).length === 0) {
    f.push('leistungen: mindestens eine Leistung erwartet.');
    return f;
  }
  for (const [key, e] of Object.entries(l)) {
    if (!e || typeof e !== 'object') { f.push(`${key}: Eintrag fehlt.`); continue; }
    if (typeof e.bezeichnung !== 'string' || e.bezeichnung.trim() === '') f.push(`${key}: bezeichnung fehlt.`);
    if (!FLAECHENARTEN.includes(e.flaechenart)) f.push(`${key}: flaechenart muss wand oder decke sein.`);
    if (!ganz(e.preisCent, 0, 10000000)) f.push(`${key}: preisCent muss eine ganze Zahl in Cent sein.`);
    if (!ganz(e.anstriche, 1, 5)) f.push(`${key}: anstriche muss 1 bis 5 sein.`);
    if (!ganz(e.materialMlProM2, 0, 1000)) f.push(`${key}: materialMlProM2 muss 0 bis 1000 sein.`);
    if (!ganz(e.materialCentProLiter, 0, 10000000)) f.push(`${key}: materialCentProLiter muss eine ganze Zahl in Cent sein.`);
  }
  return f;
}

module.exports = { beispielPreisliste, pruefePreisliste, FLAECHENARTEN };

  },
  "./angebot": (module, require) => {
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

  }
  };
  const cache = Object.create(null);
  function load(name) {
    if (!Object.hasOwn(modules, name)) throw new Error('Modul fehlt: ' + name);
    if (!cache[name]) {
      cache[name] = { exports: {} };
      modules[name](cache[name], load);
    }
    return cache[name].exports;
  }
  globalThis.Auftragswerk = { ...load('./angebot'), ...load('./preisliste') };
})();
