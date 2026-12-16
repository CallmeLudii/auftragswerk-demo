'use strict';
/*
  Wetterbewertung für Außenarbeiten. Rein: kein Netz, keine Uhr. Die Daten kommen von außen
  (stündliche Datensätze im Format von Bright Sky / DWD, Zeitstempel in Ortszeit mit Offset).

  Arbeitszeit: Ein Datensatz mit Zeitstempel 08:00 beschreibt die Stunde davor (07:00 bis 08:00).
  Darum zählen die Datensätze 08:00 bis 17:00 für die Arbeitszeit 07:00 bis 17:00.

  Die Schwellen sind ANNAHMEN (grobe Faustregeln für Anstriche im Außenbereich), keine Herstellervorgabe.
  Maßgeblich ist immer das Datenblatt des Materials und die Entscheidung vor Ort.
*/
const SCHWELLEN = Object.freeze({
  erstesStundenende: 8,          // erster Datensatz der Arbeitszeit (Stunde)
  letztesStundenende: 17,        // letzter Datensatz der Arbeitszeit (Stunde)
  regenUngeeignetZehntelMm: 10,  // ab 1,0 mm in der Arbeitszeit
  regenEingeschraenktZehntelMm: 1, // ab 0,1 mm
  tempUngeeignetUnterC: 5,       // Tiefstwert unter 5 °C
  tempEingeschraenktUnterC: 8,   // Tiefstwert unter 8 °C
  boeUngeeignetAbKmh: 50,        // Böen ab 50 km/h (Gerüst, Leitern)
  boeEingeschraenktAbKmh: 35,    // Böen ab 35 km/h
  feuchteEingeschraenktAbProzent: 85 // relative Luftfeuchte ab 85 %
});

const ZEIT = /^(\d{4}-\d{2}-\d{2})T(\d{2}):\d{2}/;
const istZahlOderNull = v => v === null || v === undefined || (typeof v === 'number' && Number.isFinite(v));
const komma = zehntel => (zehntel / 10).toFixed(1).replace('.', ',');
const RANG = { gut: 0, eingeschraenkt: 1, ungeeignet: 2 };

/*
  stunden: Liste von Datensätzen { timestamp, temperature, precipitation, wind_gust_speed, relative_humidity }
  abTag: "JJJJ-MM-TT", frühere Tage werden ignoriert. maxTage: Anzahl Tage, die zurückgegeben werden.
  Rückgabe: { ok: true, tage: [...] } oder { ok: false, fehler: [...] }
*/
function bewerteTage(stunden, abTag, maxTage = 7) {
  if (!Array.isArray(stunden)) return { ok: false, fehler: ['stunden: Liste erwartet.'] };
  const fehler = [];
  const tage = new Map();
  stunden.forEach((s, i) => {
    const m = s && typeof s.timestamp === 'string' ? ZEIT.exec(s.timestamp) : null;
    if (!m) { fehler.push(`stunden[${i}].timestamp: ungültig.`); return; }
    for (const k of ['temperature', 'precipitation', 'wind_gust_speed', 'relative_humidity']) {
      if (!istZahlOderNull(s[k])) fehler.push(`stunden[${i}].${k}: Zahl oder null erwartet.`);
    }
    const [, tag, h] = m;
    const stunde = Number(h);
    if (tag < abTag || stunde < SCHWELLEN.erstesStundenende || stunde > SCHWELLEN.letztesStundenende) return;
    if (!tage.has(tag)) tage.set(tag, []);
    tage.get(tag).push(s);
  });
  if (fehler.length) return { ok: false, fehler: fehler.slice(0, 10) };

  const ergebnis = [...tage.keys()].sort().slice(0, maxTage).map(datum => {
    const zeilen = tage.get(datum);
    const zahlen = k => zeilen.map(z => z[k]).filter(v => typeof v === 'number');
    const temp = zahlen('temperature');
    const regen = zahlen('precipitation');
    const boe = zahlen('wind_gust_speed');
    const feuchte = zahlen('relative_humidity');
    const tempMinC = temp.length ? Math.min(...temp) : null;
    const tempMaxC = temp.length ? Math.max(...temp) : null;
    const niederschlagZehntelMm = regen.reduce((s, v) => s + Math.round(v * 10), 0);
    const boeMaxKmh = boe.length ? Math.max(...boe) : null;
    const feuchteMaxProzent = feuchte.length ? Math.max(...feuchte) : null;

    let stufe = 'gut';
    const gruende = [];
    const setze = (s, text) => { gruende.push(text); if (RANG[s] > RANG[stufe]) stufe = s; };
    if (regen.length && niederschlagZehntelMm >= SCHWELLEN.regenUngeeignetZehntelMm) setze('ungeeignet', `Regen: ${komma(niederschlagZehntelMm)} mm während der Arbeitszeit`);
    else if (regen.length && niederschlagZehntelMm >= SCHWELLEN.regenEingeschraenktZehntelMm) setze('eingeschraenkt', `Etwas Regen: ${komma(niederschlagZehntelMm)} mm während der Arbeitszeit`);
    if (tempMinC !== null && tempMinC < SCHWELLEN.tempUngeeignetUnterC) setze('ungeeignet', `Zu kalt: Tiefstwert ${tempMinC} °C`);
    else if (tempMinC !== null && tempMinC < SCHWELLEN.tempEingeschraenktUnterC) setze('eingeschraenkt', `Kühl: Tiefstwert ${tempMinC} °C`);
    if (boeMaxKmh !== null && boeMaxKmh >= SCHWELLEN.boeUngeeignetAbKmh) setze('ungeeignet', `Starke Böen bis ${boeMaxKmh} km/h`);
    else if (boeMaxKmh !== null && boeMaxKmh >= SCHWELLEN.boeEingeschraenktAbKmh) setze('eingeschraenkt', `Böen bis ${boeMaxKmh} km/h`);
    if (feuchteMaxProzent !== null && feuchteMaxProzent >= SCHWELLEN.feuchteEingeschraenktAbProzent) setze('eingeschraenkt', `Hohe Luftfeuchte bis ${feuchteMaxProzent} %`);

    const bewertung = temp.length === 0 && regen.length === 0 && boe.length === 0 ? 'unbekannt' : stufe;
    if (bewertung === 'unbekannt') gruende.push('Für diesen Tag fehlen die Messwerte.');
    return { datum, tempMinC, tempMaxC, niederschlagZehntelMm, boeMaxKmh, bewertung, gruende };
  });
  return { ok: true, tage: ergebnis };
}

module.exports = { SCHWELLEN, bewerteTage };
