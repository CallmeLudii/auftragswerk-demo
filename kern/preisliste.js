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
