'use strict';
/*
  Vergleicht den Kern mit der zweiten Rechnung in Python (tests/python/gegenrechnung.py).
  Eingaben: feste Grenzfälle plus 300 Zufallsfälle mit festem Startwert (immer dieselben Fälle).
*/
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const kern = require('../kern');

function zufall(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6D2B79F5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const ganz = (r, von, bis) => von + Math.floor(r() * (bis - von + 1));
const meter = (cm, r) => {
  const text = (cm / 100).toFixed(2);
  return r() < 0.3 ? text.replace('.', ',') : r() < 0.5 ? text : Number(text);
};

function zufallsListe(r) {
  const art = () => (r() < 0.5 ? 'wand' : 'decke');
  const l = {
    version: 1, gueltigAb: '2026-01-01', mwstProzent: ganz(r, 0, 25), anfahrtCent: r() < 0.2 ? 0 : ganz(r, 1, 20000),
    leistungen: {}
  };
  for (const key of ['a', 'b', 'c']) {
    l.leistungen[key] = {
      bezeichnung: 'Leistung ' + key, flaechenart: art(), preisCent: ganz(r, 0, 5000),
      anstriche: ganz(r, 1, 3), materialMlProM2: r() < 0.25 ? 0 : ganz(r, 1, 300),
      materialCentProLiter: ganz(r, 0, 5000)
    };
  }
  return l;
}

function zufallsFall(r) {
  const preisliste = zufallsListe(r);
  const n = ganz(r, 1, 4);
  const raeume = [];
  for (let i = 0; i < n; i++) {
    const keys = ['a', 'b', 'c'].filter(() => r() < 0.7);
    raeume.push({
      name: 'Raum ' + (i + 1),
      laengeM: meter(ganz(r, 50, 3000), r),
      breiteM: meter(ganz(r, 50, 3000), r),
      hoeheM: meter(ganz(r, 180, 600), r),
      abzugM2: r() < 0.3 ? undefined : meter(ganz(r, 0, 100), r),
      leistungen: keys.length ? keys : ['a']
    });
  }
  return { aufmass: { raeume }, preisliste };
}

function zufallsBuchungen(r) {
  const n = ganz(r, 0, 8);
  return Array.from({ length: n }, () => ({
    art: r() < 0.5 ? 'einnahme' : 'ausgabe', kategorie: 'K', betragCent: ganz(r, 1, 2000000)
  }));
}

function zufallsKennzahlen(r) {
  const waehle = liste => liste[ganz(r, 0, liste.length - 1)];
  const liste = (n, f) => Array.from({ length: n }, f);
  return {
    anfragen: liste(ganz(r, 0, 12), () => ({ status: waehle(['erfasst', 'rueckfrage', 'geprueft', 'angebot_erstellt', 'abgelehnt']) })),
    angebote: liste(ganz(r, 0, 10), () => ({ status: waehle(['entwurf', 'freigegeben', 'angenommen', 'abgelehnt', 'abgelaufen', 'verworfen']), bruttoCent: ganz(r, 0, 5000000) })),
    auftraege: liste(ganz(r, 0, 8), () => ({ status: waehle(['angelegt', 'geplant', 'in_arbeit', 'abgeschlossen', 'storniert']), fortschrittProzent: ganz(r, 0, 100), wertCent: r() < 0.1 ? 0 : ganz(r, 1, 5000000) })),
    aufgaben: liste(ganz(r, 0, 6), () => ({ status: waehle(['offen', 'in_arbeit', 'erledigt']) })),
    nachtraege: liste(ganz(r, 0, 8), () => ({ status: waehle(['offen', 'freigegeben', 'abgelehnt']), betragCent: ganz(r, -500000, 500000) })),
    buchungen: zufallsBuchungen(r)
  };
}

const pad = (n, l = 2) => String(n).padStart(l, '0');
function zufallsZeit(r) {
  const j = [1900, 2000, 2023, 2024, 2026, 2027, 2100][ganz(r, 0, 6)];
  return `${pad(j, 4)}-${pad(ganz(r, 0, 13))}-${pad(ganz(r, 0, 32))}T${pad(ganz(r, 0, 25))}:${pad(ganz(r, 0, 61))}`;
}
/* Gültige Termine in einem engen Fenster, damit es viele Überschneidungen und Berührungen gibt (Viertelstunden-Raster) */
function zufallsTermin(r, id) {
  const tag = ganz(r, 1, 3);
  const b = ganz(r, 0, 40) * 15;
  const l = ganz(r, 1, 16) * 15;
  const zeit = m => `2027-03-${pad(tag + Math.floor(m / 1440))}T${pad(Math.floor((m % 1440) / 60))}:${pad(m % 60)}`;
  const personIds = [1, 2, 3, 4].filter(() => r() < 0.4);
  return { id, beginn: zeit(b), ende: zeit(b + l), personIds, titel: `T${id}` };
}
function zufallsDoppel(r) {
  const vorhandene = Array.from({ length: ganz(r, 0, 8) }, (_, i) => zufallsTermin(r, i + 1));
  const neu = zufallsTermin(r, r() < 0.5 ? ganz(r, 1, 8) : 100);
  return { neu: { id: neu.id === 100 ? undefined : neu.id, beginn: neu.beginn, ende: neu.ende, personIds: neu.personIds }, vorhandene };
}

/* Stündliche Wetterdatensätze für 4 Tage, mit Lücken (null) und Werten rund um die Schwellen */
function zufallsWetter(r) {
  const eins = (lo, hi) => Math.round((lo + r() * (hi - lo)) * 10) / 10;
  const oderNull = (w, p = 0.1) => (r() < p ? null : w);
  const stunden = [];
  for (let tag = 1; tag <= 4; tag++) {
    const art = r();                          // Tagesart: trocken, leichter Regen, nasser Tag
    const kalt = r() < 0.25, boig = r() < 0.3, feucht = r() < 0.3;
    for (let h = 0; h < 24; h++) {
      stunden.push({
        timestamp: `2027-03-${pad(tag)}T${pad(h)}:00:00+01:00`,
        temperature: oderNull(eins(kalt ? 1 : 6, kalt ? 9 : 22)),
        precipitation: oderNull(art < 0.45 ? 0 : art < 0.75 ? (r() < 0.85 ? 0 : eins(0.1, 0.4)) : (r() < 0.5 ? 0 : eins(0.1, 1.5))),
        wind_gust_speed: oderNull(eins(5, boig ? 60 : 32)),
        relative_humidity: oderNull(ganz(r, 50, feucht ? 100 : 80), 0.2)
      });
    }
  }
  return { stunden, abTag: `2027-03-0${ganz(r, 1, 3)}`, maxTage: ganz(r, 1, 7) };
}

const grenzfaelle = () => {
  const pl = kern.beispielPreisliste();
  return [
    { aufmass: { raeume: [{ name: 'A', laengeM: 5, breiteM: 4, hoeheM: '2,5', abzugM2: '3,5', leistungen: ['wand_streichen', 'decke_streichen'] }] }, preisliste: pl },
    // Rundung auf der Kippe: 0,5 Cent und 0,5 ml
    { aufmass: { raeume: [{ name: 'B', laengeM: 1.01, breiteM: 0.5, hoeheM: 1.8, leistungen: ['wand_streichen', 'grundierung_wand', 'decke_streichen'] }] }, preisliste: { ...pl, mwstProzent: 19, anfahrtCent: 5 } },
    { aufmass: { raeume: [{ name: 'C', laengeM: 50, breiteM: 50, hoeheM: 6, abzugM2: 99.99, leistungen: ['wand_streichen'] }] }, preisliste: pl },
    { aufmass: { raeume: [{ name: 'D', laengeM: 0.5, breiteM: 0.5, hoeheM: 1.8, leistungen: ['decke_streichen'] }] }, preisliste: { ...pl, anfahrtCent: 0, mwstProzent: 0 } }
  ];
};

test('Kern und Python-Gegenrechnung liefern dieselben Zahlen (Angebot und Finanzen)', () => {
  const r = zufall(20261215);
  const faelle = [...grenzfaelle(), ...Array.from({ length: 300 }, () => zufallsFall(r))];
  const buchungen = Array.from({ length: 100 }, () => zufallsBuchungen(r));
  const kennzahlen = Array.from({ length: 300 }, () => zufallsKennzahlen(r));
  const wetterFaelle = Array.from({ length: 300 }, () => zufallsWetter(r));
  const fixture = JSON.parse(require('node:fs').readFileSync(path.join(__dirname, 'fixtures', 'brightsky-bayreuth-2026-12-15.json'), 'utf8'));
  wetterFaelle.push({ stunden: fixture.weather, abTag: '2026-12-15', maxTage: 7 });
  const zeiten = Array.from({ length: 2000 }, () => zufallsZeit(r)).concat(['', 'abc', '2026-12-15 08:00', '2026-12-15T8:00', '2024-02-29T23:59', '2023-02-29T00:00', '1970-01-01T00:00']);
  const doppel = Array.from({ length: 600 }, () => zufallsDoppel(r));

  const nodeAngebote = faelle.map((f, i) => {
    const a = kern.berechneAngebot(f.aufmass, f.preisliste);
    assert.equal(a.ok, true, `Fall ${i}: ${JSON.stringify(a.fehler)}`);
    return {
      positionen: a.positionen.map(p => ({ leistung: p.leistung, typ: p.typ, menge: p.menge, betragCent: p.betragCent })),
      nettoCent: a.nettoCent, mwstCent: a.mwstCent, bruttoCent: a.bruttoCent
    };
  });
  const nodeFinanzen = buchungen.map(b => {
    const z = kern.zusammenfassung(b);
    assert.equal(z.ok, true);
    return { einnahmenCent: z.einnahmenCent, ausgabenCent: z.ausgabenCent, saldoCent: z.saldoCent, margePromille: z.margePromille };
  });

  const nodeKennzahlen = kennzahlen.map((e, i) => {
    const k = kern.berechneKennzahlen(e);
    assert.equal(k.ok, true, `Kennzahlen ${i}: ${JSON.stringify(k.fehler)}`);
    return { ...k.kennzahlen, anfragenNachStatus: k.anfragenNachStatus, nachtraege: k.nachtraege, finanzen: k.finanzen };
  });

  const skript = path.join(__dirname, 'python', 'gegenrechnung.py');
  const lauf = spawnSync('python', ['-I', skript], {
    input: JSON.stringify({ faelle, buchungen, kennzahlen, zeiten, doppelbelegung: doppel, wetter: wetterFaelle }), encoding: 'utf8', maxBuffer: 64 * 1024 * 1024
  });
  assert.equal(lauf.error, undefined, 'Python wurde nicht gefunden. Gebraucht wird "python" im PATH.');
  assert.equal(lauf.status, 0, 'Python-Fehler: ' + lauf.stderr);
  const py = JSON.parse(lauf.stdout);

  assert.equal(py.faelle.length, faelle.length);
  let abweichungen = 0;
  py.faelle.forEach((p, i) => {
    try { assert.deepEqual(nodeAngebote[i], p); } catch (e) { abweichungen++; if (abweichungen <= 3) console.error(`Abweichung Fall ${i}:\n`, e.message); }
  });
  py.finanzen.forEach((p, i) => {
    try { assert.deepEqual(nodeFinanzen[i], p); } catch (e) { abweichungen++; if (abweichungen <= 3) console.error(`Abweichung Finanzen ${i}:\n`, e.message); }
  });
  assert.equal(py.kennzahlen.length, kennzahlen.length);
  py.kennzahlen.forEach((p, i) => {
    try { assert.deepEqual(nodeKennzahlen[i], p); } catch (e) { abweichungen++; if (abweichungen <= 3) console.error(`Abweichung Kennzahlen ${i}:\n`, e.message); }
  });
  assert.equal(py.zeiten.length, zeiten.length);
  zeiten.forEach((z, i) => { if (kern.zeitInMinuten(z) !== py.zeiten[i]) { abweichungen++; if (abweichungen <= 3) console.error(`Abweichung Zeit "${z}": Node ${kern.zeitInMinuten(z)}, Python ${py.zeiten[i]}`); } });
  let wetterTage = 0;
  const stufen = { gut: 0, eingeschraenkt: 0, ungeeignet: 0, unbekannt: 0 };
  wetterFaelle.forEach((f, i) => {
    const b = kern.bewerteTage(f.stunden, f.abTag, f.maxTage);
    assert.equal(b.ok, true, JSON.stringify(b.fehler));
    const n = b.tage.map(x => ({ ...x, gruende: x.gruende.length }));
    wetterTage += n.length;
    for (const x of n) stufen[x.bewertung]++;
    try { assert.deepEqual(n, py.wetter[i]); } catch (e) { abweichungen++; if (abweichungen <= 3) console.error(`Abweichung Wetter ${i}:`, JSON.stringify(n.slice(0, 2)), JSON.stringify(py.wetter[i].slice(0, 2))); }
  });
  for (const s of ['gut', 'eingeschraenkt', 'ungeeignet']) assert.ok(stufen[s] >= 20, `Die Zufallsfälle müssen alle Stufen enthalten: ${JSON.stringify(stufen)}`);
  console.log(`Wetter: ${wetterFaelle.length} Fälle, ${wetterTage} Tage, Stufen ${JSON.stringify(stufen)}`);
  let kollisionen = 0;
  doppel.forEach((f, i) => {
    const n = kern.findeDoppelbelegungen(f.neu, f.vorhandene).map(x => [x.personId, x.terminId]);
    kollisionen += n.length;
    try { assert.deepEqual(n, py.doppelbelegung[i]); } catch { abweichungen++; if (abweichungen <= 3) console.error(`Abweichung Doppelbelegung ${i}`, JSON.stringify(f), n, py.doppelbelegung[i]); }
  });
  assert.ok(kollisionen > 100, `Die Zufallsfälle müssen genug Kollisionen enthalten (${kollisionen})`);
  assert.equal(abweichungen, 0, `${abweichungen} Abweichungen zwischen Kern und Python`);
  console.log(`Gegenrechnung: ${faelle.length} Angebote, ${buchungen.length} Finanzfälle, ${kennzahlen.length} Kennzahlen-Fälle, ${zeiten.length} Zeitangaben und ${doppel.length} Doppelbelegungs-Fälle (${kollisionen} Kollisionen), 0 Abweichungen.`);
});
