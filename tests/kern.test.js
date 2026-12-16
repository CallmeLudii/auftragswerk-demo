'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const kern = require('../kern');

const liste = kern.beispielPreisliste();

/* ---------- Geld und Zahlen ---------- */
test('teileGerundet rundet kaufmännisch', () => {
  assert.equal(kern.teileGerundet(1, 2), 1);   // 0,5 -> 1
  assert.equal(kern.teileGerundet(1, 3), 0);   // 0,33 -> 0
  assert.equal(kern.teileGerundet(15, 10), 2); // 1,5 -> 2
  assert.equal(kern.teileGerundet(14, 10), 1);
  assert.equal(kern.teileGerundet(950, 100), 10); // 9,5 -> 10
  assert.equal(kern.teileGerundet(0, 7), 0);
  assert.throws(() => kern.teileGerundet(-1, 2), RangeError);
  assert.throws(() => kern.teileGerundet(1.5, 2), RangeError);
  assert.throws(() => kern.teileGerundet(1, 0), RangeError);
});

test('zahlSkaliert liest Komma und Punkt und lehnt Unklares ab', () => {
  assert.deepEqual(kern.zahlSkaliert('4,5', 2), { wert: 450 });
  assert.deepEqual(kern.zahlSkaliert(4.5, 2), { wert: 450 });
  assert.deepEqual(kern.zahlSkaliert('4.50', 2), { wert: 450 });
  assert.deepEqual(kern.zahlSkaliert(' 12 ', 2), { wert: 1200 });
  assert.equal(kern.zahlSkaliert('4,567', 2).fehler, 'hat mehr als 2 Nachkommastellen');
  assert.equal(kern.zahlSkaliert('-1', 2).fehler, 'darf nicht negativ sein');
  assert.equal(kern.zahlSkaliert('abc', 2).fehler, 'ist keine Zahl');
  assert.equal(kern.zahlSkaliert('', 2).fehler, 'fehlt');
  assert.equal(kern.zahlSkaliert(undefined, 2).fehler, 'fehlt');
  assert.equal(kern.zahlSkaliert(NaN, 2).fehler, 'fehlt');
  assert.equal(kern.zahlSkaliert(1e-7, 2).fehler, 'ist keine Zahl');
  assert.equal(kern.zahlSkaliert('1e3', 2).fehler, 'ist keine Zahl');
});

test('formatEuro', () => {
  assert.equal(kern.formatEuro(123456), '1.234,56 €');
  assert.equal(kern.formatEuro(5), '0,05 €');
  assert.equal(kern.formatEuro(-5), '-0,05 €');
  assert.equal(kern.formatEuro(100000000), '1.000.000,00 €');
});

/* ---------- Preisliste ---------- */
test('Beispielpreisliste ist gültig, kaputte Listen werden erkannt', () => {
  assert.deepEqual(kern.pruefePreisliste(liste), []);
  assert.ok(kern.pruefePreisliste(null).length > 0);
  const kaputt = structuredClone(liste);
  kaputt.leistungen.wand_streichen.preisCent = 7.5;
  kaputt.mwstProzent = 'neunzehn';
  const f = kern.pruefePreisliste(kaputt);
  assert.equal(f.length, 2);
});

/* ---------- Angebot: von Hand gerechnet ---------- */
const handFall = {
  raeume: [{
    name: 'Wohnzimmer', laengeM: 5, breiteM: 4, hoeheM: '2,5', abzugM2: '3,5',
    leistungen: ['wand_streichen', 'decke_streichen']
  }]
};

test('Angebot: Handrechnung stimmt', () => {
  /*
    Wand: 2 * (4 + 5) * 2,5 = 45,00 m², minus 3,50 = 41,50 m².  Arbeit 41,5 * 7,50 € = 311,25 €
    Material Wand: 41,5 * 2 * 125 ml = 10.375 ml, bei 12,00 €/l = 124,50 €
    Decke: 20,00 m².                     Arbeit 20 * 8,50 € = 170,00 €
    Material Decke: 20 * 2 * 125 = 5.000 ml = 60,00 €
    Anfahrt 45,00 €
    Netto 710,75 €, MwSt 19 % = 135,0425 -> 135,04 €, Brutto 845,79 €
  */
  const a = kern.berechneAngebot(handFall, liste);
  assert.equal(a.ok, true);
  assert.deepEqual(a.positionen.map(p => p.betragCent), [31125, 12450, 17000, 6000, 4500]);
  assert.equal(a.nettoCent, 71075);
  assert.equal(a.mwstCent, 13504);
  assert.equal(a.bruttoCent, 84579);
  assert.equal(a.positionen[0].menge, 4150);
  assert.equal(a.positionen[1].menge, 10375);
  assert.deepEqual(a.positionen.map(p => p.pos), [1, 2, 3, 4, 5]);
});

test('Angebot: ohne Abzug gibt es einen Hinweis, nie einen stillen Wert', () => {
  const r = structuredClone(handFall);
  delete r.raeume[0].abzugM2;
  const a = kern.berechneAngebot(r, liste);
  assert.equal(a.ok, true);
  assert.equal(a.hinweise.length, 1);
  assert.match(a.hinweise[0], /ohne Abzug/);
  assert.equal(a.positionen[0].menge, 4500);
});

test('Angebot: fehlende oder falsche Angaben ergeben Fehler und keine Positionen', () => {
  const faelle = [
    [null, /Raum fehlt/],
    [{ raeume: [] }, /Raum fehlt/],
    [{ raeume: [{ name: 'Flur', laengeM: 3, breiteM: 1.2, leistungen: ['wand_streichen'] }] }, /Flur: Höhe fehlt/],
    [{ raeume: [{ name: 'Flur', laengeM: 'drei', breiteM: 1.2, hoeheM: 2.5, leistungen: ['wand_streichen'] }] }, /Länge ist keine Zahl/],
    [{ raeume: [{ name: 'Flur', laengeM: 3, breiteM: 1.2, hoeheM: 2.555, leistungen: ['wand_streichen'] }] }, /Nachkommastellen/],
    [{ raeume: [{ name: 'Flur', laengeM: 3, breiteM: 1.2, hoeheM: 2.5, leistungen: [] }] }, /keine Leistung/],
    [{ raeume: [{ name: 'Flur', laengeM: 3, breiteM: 1.2, hoeheM: 2.5, leistungen: ['fliesen_legen'] }] }, /nicht in der Preisliste/],
    [{ raeume: [{ name: 'Flur', laengeM: 3, breiteM: 1.2, hoeheM: 2.5, leistungen: ['constructor'] }] }, /nicht in der Preisliste/],
    [{ raeume: [{ name: 'Flur', laengeM: 3, breiteM: 1.2, hoeheM: 2.5, leistungen: ['wand_streichen', 'wand_streichen'] }] }, /doppelt/],
    [{ raeume: [{ name: 'Flur', laengeM: 3, breiteM: 1.2, hoeheM: 2.5, abzugM2: 50, leistungen: ['wand_streichen'] }] }, /nach Abzug 0 oder negativ/]
  ];
  for (const [aufmass, muster] of faelle) {
    const a = kern.berechneAngebot(aufmass, liste);
    assert.equal(a.ok, false, JSON.stringify(aufmass));
    assert.equal(a.positionen, undefined);
    assert.ok(a.fehler.some(t => muster.test(t)), `${muster} nicht in ${JSON.stringify(a.fehler)}`);
  }
  const kaputteListe = structuredClone(liste);
  kaputteListe.anfahrtCent = -1;
  assert.equal(kern.berechneAngebot(handFall, kaputteListe).ok, false);
});

test('Angebot ändert seine Eingaben nicht', () => {
  const kopie = structuredClone(handFall);
  kern.berechneAngebot(handFall, liste);
  assert.deepEqual(handFall, kopie);
});

/* ---------- Prüfung und Rückfrage ---------- */
const vollstaendig = () => ({
  kunde: { name: 'Max Beispiel', email: 'max@beispiel.example' },
  einsatzort: { plz: '12345', ort: 'Beispielstadt' },
  aufmass: { raeume: [{ name: 'Flur', laengeM: 4, breiteM: 1.5, hoeheM: 2.5, abzugM2: 2, leistungen: ['wand_streichen'] }] }
});

test('Prüfung: vollständige Anfrage', () => {
  const p = kern.pruefeAnfrage(vollstaendig(), liste);
  assert.equal(p.vollstaendig, true);
  assert.deepEqual(p.fehlend, []);
  assert.equal(kern.rueckfrageEntwurf(p, vollstaendig()), null);
});

test('Prüfung: leere Anfrage fragt nach, erfindet nichts', () => {
  const p = kern.pruefeAnfrage({}, liste);
  assert.equal(p.vollstaendig, false);
  const felder = p.fehlend.map(f => f.feld);
  assert.deepEqual(felder, ['kunde.name', 'kunde.kontakt', 'einsatzort.plz', 'einsatzort.ort', 'aufmass.raeume']);
  assert.deepEqual(p.unplausibel, []);
});

test('Prüfung: fehlende Maße je Raum', () => {
  const a = vollstaendig();
  delete a.aufmass.raeume[0].hoeheM;
  delete a.aufmass.raeume[0].leistungen;
  const p = kern.pruefeAnfrage(a, liste);
  assert.deepEqual(p.fehlend.map(f => f.feld), ['aufmass.raeume[0].hoeheM', 'aufmass.raeume[0].leistungen']);
});

test('Prüfung: unplausible Werte werden benannt', () => {
  const a = vollstaendig();
  a.kunde.email = 'kein-mail';
  a.einsatzort.plz = '1234';
  a.aufmass.raeume[0].hoeheM = 9;
  a.aufmass.raeume[0].leistungen = ['fliesen_legen'];
  a.aufmass.raeume[0].abzugM2 = 500;
  const p = kern.pruefeAnfrage(a, liste);
  assert.equal(p.vollstaendig, false);
  const felder = p.unplausibel.map(u => u.feld).sort();
  assert.deepEqual(felder, ['aufmass.raeume[0].hoeheM', 'aufmass.raeume[0].leistungen', 'einsatzort.plz', 'kunde.email'].sort());
});

test('Prüfung: Abzug größer als die Wand', () => {
  const a = vollstaendig();
  a.aufmass.raeume[0].abzugM2 = 500;
  const p = kern.pruefeAnfrage(a, liste);
  assert.ok(p.unplausibel.some(u => u.feld === 'aufmass.raeume[0].abzugM2'));
});

test('Rückfrage-Entwurf ist ein Entwurf und wird nicht versendet', () => {
  const a = vollstaendig();
  delete a.aufmass.raeume[0].hoeheM;
  a.kunde.email = 'max@beispiel.example';
  const p = kern.pruefeAnfrage(a, liste);
  const e = kern.rueckfrageEntwurf(p, a);
  assert.equal(e.status, 'entwurf');
  assert.equal(e.versendet, false);
  assert.equal(e.an, 'max@beispiel.example');
  assert.match(e.text, /^Guten Tag Max Beispiel,/);
  assert.match(e.text, /Flur: Wie hoch ist der Raum/);
});

/* ---------- Status ---------- */
test('Status: erlaubte und verbotene Übergänge', () => {
  assert.equal(kern.pruefeUebergang('auftrag', 'angelegt', 'geplant').ok, true);
  assert.equal(kern.pruefeUebergang('auftrag', 'angelegt', 'abgeschlossen').ok, false);
  assert.equal(kern.pruefeUebergang('auftrag', 'abgeschlossen', 'in_arbeit').ok, false);
  assert.equal(kern.pruefeUebergang('angebot', 'entwurf', 'angenommen').ok, false);
  assert.equal(kern.pruefeUebergang('anfrage', 'erfasst', 'angebot_erstellt').ok, false);
  assert.equal(kern.pruefeUebergang('gewerk', 'a', 'b').ok, false);
  assert.equal(kern.pruefeUebergang('auftrag', 'constructor', 'geplant').ok, false);
});

test('Status: Freigabe braucht eine Person, Prüfung braucht Vollständigkeit', () => {
  assert.equal(kern.pruefeUebergang('angebot', 'entwurf', 'freigegeben').ok, false);
  assert.equal(kern.pruefeUebergang('angebot', 'entwurf', 'freigegeben', { freigegebenVon: '  ' }).ok, false);
  assert.equal(kern.pruefeUebergang('angebot', 'entwurf', 'freigegeben', { freigegebenVon: 'Erika Muster' }).ok, true);
  assert.equal(kern.pruefeUebergang('anfrage', 'erfasst', 'geprueft').ok, false);
  assert.equal(kern.pruefeUebergang('anfrage', 'erfasst', 'geprueft', { vollstaendig: true }).ok, true);
});

test('Status: Auftrag nur aus angenommenem Angebot', () => {
  assert.equal(kern.auftragAnlegenErlaubt('angenommen').ok, true);
  for (const s of ['entwurf', 'freigegeben', 'abgelehnt', undefined]) assert.equal(kern.auftragAnlegenErlaubt(s).ok, false);
});

/* ---------- Finanzen ---------- */
test('Finanzen: Summen, Saldo und Marge', () => {
  const z = kern.zusammenfassung([
    { art: 'einnahme', kategorie: 'Anzahlung', betragCent: 50000 },
    { art: 'einnahme', kategorie: 'Schlusszahlung', betragCent: 34579 },
    { art: 'ausgabe', kategorie: 'Material', betragCent: 18450 },
    { art: 'ausgabe', kategorie: 'Lohn', betragCent: 40000 }
  ]);
  assert.equal(z.ok, true);
  assert.equal(z.einnahmenCent, 84579);
  assert.equal(z.ausgabenCent, 58450);
  assert.equal(z.saldoCent, 26129);
  assert.equal(z.margePromille, 309); // 26129 * 1000 / 84579 = 308,9
  assert.equal(z.nachKategorie['ausgabe:Material'], 18450);
});

test('Finanzen: Verlust, keine Einnahmen, ungültige Buchungen', () => {
  const v = kern.zusammenfassung([{ art: 'einnahme', kategorie: 'A', betragCent: 1000 }, { art: 'ausgabe', kategorie: 'M', betragCent: 1500 }]);
  assert.equal(v.saldoCent, -500);
  assert.equal(v.margePromille, -500);
  assert.equal(kern.zusammenfassung([]).margePromille, null);
  assert.equal(kern.zusammenfassung([{ art: 'ausgabe', kategorie: 'M', betragCent: 100 }]).margePromille, null);
  for (const schlecht of [
    { art: 'einnahme', kategorie: 'A', betragCent: 0 },
    { art: 'einnahme', kategorie: 'A', betragCent: -5 },
    { art: 'einnahme', kategorie: 'A', betragCent: 1.5 },
    { art: 'spende', kategorie: 'A', betragCent: 5 },
    { art: 'ausgabe', kategorie: '', betragCent: 5 }
  ]) assert.equal(kern.zusammenfassung([schlecht]).ok, false);
});

/* ---------- Kennzahlen ---------- */
test('Kennzahlen: Handrechnung', () => {
  const k = kern.berechneKennzahlen({
    anfragen: [{ status: 'erfasst' }, { status: 'rueckfrage' }, { status: 'geprueft' }, { status: 'abgelehnt' }, { status: 'angebot_erstellt' }],
    angebote: [{ status: 'entwurf', bruttoCent: 10000 }, { status: 'freigegeben', bruttoCent: 20000 }, { status: 'angenommen', bruttoCent: 99999 }],
    auftraege: [
      { status: 'in_arbeit', fortschrittProzent: 50, wertCent: 100000 },
      { status: 'abgeschlossen', fortschrittProzent: 10, wertCent: 100000 }, // zählt mit 100
      { status: 'storniert', fortschrittProzent: 0, wertCent: 900000 },       // zählt nicht
      { status: 'geplant', fortschrittProzent: 0, wertCent: 200000 }
    ],
    aufgaben: [{ status: 'offen' }, { status: 'erledigt' }, { status: 'erledigt' }],
    nachtraege: [{ status: 'offen', betragCent: -500 }, { status: 'offen', betragCent: 1500 }, { status: 'freigegeben', betragCent: 700 }],
    buchungen: [{ art: 'einnahme', kategorie: 'A', betragCent: 1000 }, { art: 'ausgabe', kategorie: 'M', betragCent: 250 }]
  });
  assert.equal(k.ok, true);
  assert.equal(k.kennzahlen.offeneAnfragen, 3);
  assert.equal(k.kennzahlen.angebotswertCent, 30000);
  assert.equal(k.kennzahlen.auftragswertCent, 400000);
  // (50*100000 + 100*100000 + 0*200000) / 400000 = 37,5 -> 38
  assert.equal(k.kennzahlen.fortschrittProzent, 38);
  assert.deepEqual(k.nachtraege.offen, { anzahl: 2, summeCent: 1000 });
  assert.deepEqual(k.aufgabenNachStatus, { offen: 1, in_arbeit: 0, erledigt: 2 });
  assert.equal(k.finanzen.saldoCent, 750);
  assert.equal(k.finanzen.margePromille, 750);
});

test('Kennzahlen: leer und fehlerhaft', () => {
  const leer = kern.berechneKennzahlen({ anfragen: [], angebote: [], auftraege: [], aufgaben: [], nachtraege: [], buchungen: [] });
  assert.equal(leer.ok, true);
  assert.equal(leer.kennzahlen.fortschrittProzent, null);
  assert.equal(leer.finanzen.margePromille, null);
  assert.equal(kern.berechneKennzahlen(null).ok, false);
  assert.equal(kern.berechneKennzahlen({ anfragen: [{ status: 'quatsch' }], angebote: [], auftraege: [], aufgaben: [], nachtraege: [], buchungen: [] }).ok, false);
  assert.equal(kern.berechneKennzahlen({ anfragen: [], angebote: [{ status: 'entwurf', bruttoCent: 1.5 }], auftraege: [], aufgaben: [], nachtraege: [], buchungen: [] }).ok, false);
  assert.equal(kern.berechneKennzahlen({ anfragen: [], angebote: [], auftraege: [{ status: 'geplant', fortschrittProzent: 101, wertCent: 1 }], aufgaben: [], nachtraege: [], buchungen: [] }).ok, false);
});

/* ---------- Termine ---------- */
test('Termine: Zeitpunkte und Zeitraum', () => {
  assert.equal(kern.zeitInMinuten('1970-01-01T00:00'), 0);
  assert.equal(kern.zeitInMinuten('1970-01-02T00:01'), 1441);
  assert.equal(kern.zeitInMinuten('2024-02-29T12:00') - kern.zeitInMinuten('2024-02-28T12:00'), 1440);
  assert.equal(kern.zeitInMinuten('2023-02-29T12:00'), null);
  assert.equal(kern.zeitInMinuten('1900-02-29T12:00'), null);   // 1900 ist kein Schaltjahr
  assert.notEqual(kern.zeitInMinuten('2000-02-29T12:00'), null); // 2000 schon
  assert.equal(kern.zeitInMinuten('2026-04-31T12:00'), null);
  assert.equal(kern.zeitInMinuten('2026-12-15T24:00'), null);
  assert.equal(kern.zeitInMinuten('2026-12-15T23:60'), null);
  assert.equal(kern.zeitInMinuten('2026-12-15 12:00'), null);
  assert.equal(kern.zeitInMinuten(42), null);
  assert.deepEqual(kern.pruefeZeitraum('2026-12-15T08:00', '2026-12-15T09:00'), []);
  assert.equal(kern.pruefeZeitraum('2026-12-15T08:00', '2026-12-15T08:00').length, 1);
  assert.equal(kern.pruefeZeitraum('2026-12-15T09:00', '2026-12-15T08:00').length, 1);
  assert.equal(kern.pruefeZeitraum('2026-12-15T08:00', '2026-12-29T08:01').length, 1); // länger als 14 Tage
  assert.deepEqual(kern.pruefeZeitraum('2026-12-15T08:00', '2026-12-29T08:00'), []);
  assert.equal(kern.pruefeZeitraum('quatsch', 'auch').length, 2);
});

test('Termine: Doppelbelegung', () => {
  const v = [
    { id: 1, titel: 'A', beginn: '2027-01-11T08:00', ende: '2027-01-11T12:00', personIds: [1, 2] },
    { id: 2, titel: 'B', beginn: '2027-01-11T12:00', ende: '2027-01-11T14:00', personIds: [1] }
  ];
  const f = (beginn, ende, personIds, id) => kern.findeDoppelbelegungen({ id, beginn, ende, personIds }, v).map(x => [x.personId, x.terminId]);
  assert.deepEqual(f('2027-01-11T12:00', '2027-01-11T13:00', [2]), [], 'Berühren ist keine Überschneidung');
  assert.deepEqual(f('2027-01-11T11:59', '2027-01-11T12:01', [1, 2]), [[1, 1], [1, 2], [2, 1]]);
  assert.deepEqual(f('2027-01-11T07:00', '2027-01-11T08:00', [1]), []);
  assert.deepEqual(f('2027-01-11T09:00', '2027-01-11T10:00', [3]), [], 'andere Person');
  assert.deepEqual(f('2027-01-11T09:00', '2027-01-11T10:00', []), [], 'ohne Personen');
  assert.deepEqual(f('2027-01-11T09:00', '2027-01-11T10:00', [1], 1), [], 'mit sich selbst nie');
  assert.deepEqual(f('2027-01-10T00:00', '2027-01-12T00:00', [2]), [[2, 1]], 'ein langer Termin umschließt');
});

test('Termine: Kalenderdatei (Maskierung, Faltung, Zeilenende)', () => {
  const text = kern.kalenderText([
    { id: 7, titel: 'Streichen; Flur, EG', beginn: '2027-01-11T08:00', ende: '2027-01-11T12:30', auftragTitel: 'Wohnung\nBeispielstadt', einsatzOrt: 'Beispielstadt', personen: ['Jonas Beispiel', 'Mira Muster'] },
    { id: 8, titel: 'Ä'.repeat(60) + ' sehr langer Titel mit Umlauten öüß', beginn: '2027-01-12T08:00', ende: '2027-01-12T09:00', auftragTitel: 'X', einsatzOrt: null, personen: [] }
  ], '2027-01-01T10:00:00Z');
  assert.ok(text.startsWith('BEGIN:VCALENDAR\r\nVERSION:2.0\r\n'));
  assert.ok(text.endsWith('END:VCALENDAR\r\n'));
  assert.ok(!/[^\r]\n/.test(text), 'nur CRLF als Zeilenende');
  assert.match(text, /UID:termin-7@auftragswerk\.local\r\n/);
  assert.match(text, /DTSTAMP:20270101T100000Z\r\n/);
  assert.match(text, /DTSTART:20270111T080000\r\nDTEND:20270111T123000\r\n/);
  assert.ok(text.includes('SUMMARY:Streichen\\; Flur\\, EG\r\n'));
  assert.match(text, /DESCRIPTION:Wohnung\\nBeispielstadt\\nPersonen: Jonas Beispiel\\, Mira Muster\r\n/);
  assert.match(text, /LOCATION:Beispielstadt\r\n/);
  assert.equal((text.match(/LOCATION/g) || []).length, 1, 'ohne Ort keine LOCATION-Zeile');
  assert.match(text, /Niemand zugewiesen/);
  const zeilen = text.split('\r\n');
  for (const z of zeilen) assert.ok(Buffer.byteLength(z) <= 75, `zu lang: ${z}`);
  /* Entfalten ergibt den vollständigen Titel zurück */
  const entfaltet = text.replace(/\r\n /g, '');
  assert.ok(entfaltet.includes('SUMMARY:' + 'Ä'.repeat(60) + ' sehr langer Titel mit Umlauten öüß'));
  assert.equal(kern.kalenderText([], '2027-01-01T10:00:00Z').split('\r\n').length, 8);
});

/* ---------- Wetter ---------- */
const std = (tag, h, w = {}) => ({ timestamp: `${tag}T${String(h).padStart(2, '0')}:00:00+01:00`, temperature: 15, precipitation: 0, wind_gust_speed: 10, relative_humidity: 60, ...w });
const tagMit = (tag, w, stundenListe = [8, 9, 10, 11, 12, 13, 14, 15, 16, 17]) => stundenListe.map(h => std(tag, h, w));

test('Wetter: Bewertung nach Handrechnung', () => {
  const b = kern.bewerteTage([
    ...tagMit('2027-03-01', {}),                                              // gut
    ...tagMit('2027-03-02', { precipitation: 0.1 }, [8, 9, 10]),              // 0,3 mm -> eingeschränkt
    ...tagMit('2027-03-03', { precipitation: 0.1 }),                          // 1,0 mm -> ungeeignet (Grenze)
    ...tagMit('2027-03-04', { temperature: 7.9 }),                            // kühl -> eingeschränkt
    ...tagMit('2027-03-05', { temperature: 4.9 }),                            // kalt -> ungeeignet
    ...tagMit('2027-03-06', { wind_gust_speed: 35 }),                         // Grenze -> eingeschränkt
    ...tagMit('2027-03-07', { wind_gust_speed: 50 })                          // Grenze -> ungeeignet
  ], '2027-03-01', 7);
  assert.equal(b.ok, true);
  assert.deepEqual(b.tage.map(x => x.bewertung), ['gut', 'eingeschraenkt', 'ungeeignet', 'eingeschraenkt', 'ungeeignet', 'eingeschraenkt', 'ungeeignet']);
  assert.deepEqual(b.tage[0].gruende, []);
  assert.equal(b.tage[1].niederschlagZehntelMm, 3);
  assert.equal(b.tage[2].niederschlagZehntelMm, 10);
  assert.match(b.tage[2].gruende[0], /Regen: 1,0 mm/);
  assert.equal(b.tage[3].tempMinC, 7.9);
});

test('Wetter: Arbeitszeit, Abschneiden, Fehlwerte, ungültige Daten', () => {
  /* Regen nachts und um 07:00 (Stunde vor 07:00) und um 18:00 zählt nicht, 08:00 und 17:00 zählen */
  const nachts = [std('2027-03-01', 3, { precipitation: 9 }), std('2027-03-01', 7, { precipitation: 9 }), std('2027-03-01', 18, { precipitation: 9 }), ...tagMit('2027-03-01', {})];
  assert.equal(kern.bewerteTage(nachts, '2027-03-01').tage[0].bewertung, 'gut');
  assert.equal(kern.bewerteTage([std('2027-03-01', 8, { precipitation: 1 })], '2027-03-01').tage[0].bewertung, 'ungeeignet');
  assert.equal(kern.bewerteTage([std('2027-03-01', 17, { precipitation: 1 })], '2027-03-01').tage[0].bewertung, 'ungeeignet');
  /* frühere Tage und mehr als maxTage fallen weg */
  const drei = [...tagMit('2027-02-28', {}), ...tagMit('2027-03-01', {}), ...tagMit('2027-03-02', {}), ...tagMit('2027-03-03', {})];
  assert.deepEqual(kern.bewerteTage(drei, '2027-03-01', 2).tage.map(x => x.datum), ['2027-03-01', '2027-03-02']);
  /* nur Fehlwerte -> unbekannt, nicht "gut" */
  const leer = tagMit('2027-03-01', { temperature: null, precipitation: null, wind_gust_speed: null, relative_humidity: null });
  const u = kern.bewerteTage(leer, '2027-03-01').tage[0];
  assert.equal(u.bewertung, 'unbekannt'); assert.equal(u.tempMinC, null); assert.equal(u.boeMaxKmh, null);
  /* einzelne Lücken ändern die Bewertung der übrigen Werte nicht */
  const luecke = tagMit('2027-03-01', { precipitation: null, wind_gust_speed: null });
  assert.equal(kern.bewerteTage(luecke, '2027-03-01').tage[0].bewertung, 'gut');
  /* Luftfeuchte */
  assert.equal(kern.bewerteTage(tagMit('2027-03-01', { relative_humidity: 85 }), '2027-03-01').tage[0].bewertung, 'eingeschraenkt');
  /* ungültig */
  assert.equal(kern.bewerteTage('x', '2027-03-01').ok, false);
  assert.equal(kern.bewerteTage([{ timestamp: 'kaputt' }], '2027-03-01').ok, false);
  assert.equal(kern.bewerteTage([std('2027-03-01', 8, { temperature: '15' })], '2027-03-01').ok, false);
  assert.equal(kern.bewerteTage([std('2027-03-01', 8, { precipitation: NaN })], '2027-03-01').ok, false);
  assert.deepEqual(kern.bewerteTage([], '2027-03-01').tage, []);
});

/* ---------- E-Mail ---------- */
test('E-Mail: Kopf, Kodierungen, mehrteilige Mails, HTML', () => {
  const einfach = kern.leseEml('From: "Müller, Hans" <hans@example.test>\r\nSubject: =?UTF-8?B?QW5mcmFnZSBmw7xyIFfDpG5kZQ==?=\r\nMessage-ID: <x1@example.test>\r\nContent-Type: text/plain; charset=utf-8\r\n\r\nHallo\r\n\r\n\r\n\r\nWelt\r\n');
  assert.equal(einfach.ok, true);
  assert.deepEqual(einfach.mail, { nachrichtenId: 'x1@example.test', vonName: 'Müller, Hans', vonEmail: 'hans@example.test', betreff: 'Anfrage für Wände', datum: null, text: 'Hallo\n\nWelt' });
  /* Quoted-Printable in Kopf und Text, Fortsetzungszeile, Latin-1 */
  const qp = kern.leseEml('From: =?ISO-8859-1?Q?J=FCrgen_Test?= <j@example.test>\nSubject: Sehr\n lange Zeile\nContent-Type: text/plain; charset=iso-8859-1\nContent-Transfer-Encoding: quoted-printable\n\nGr=FC=DFe, die W=E4nde sind gro=\n=DF.');
  assert.equal(qp.mail.vonName, 'Jürgen Test'); assert.equal(qp.mail.betreff, 'Sehr lange Zeile'); assert.equal(qp.mail.text, 'Grüße, die Wände sind groß.');
  /* multipart/alternative: Text hat Vorrang vor HTML, Anhang wird ignoriert */
  const mp = kern.leseEml('From: a@example.test\nContent-Type: multipart/mixed; boundary="B1"\n\n--B1\nContent-Type: multipart/alternative; boundary="B2"\n\n--B2\nContent-Type: text/html; charset=utf-8\n\n<p>HTML-Teil</p>\n--B2\nContent-Type: text/plain; charset=utf-8\nContent-Transfer-Encoding: base64\n\nVGV4dC1UZWlsIG1pdCDDvA==\n--B2--\n--B1\nContent-Type: text/plain\nContent-Disposition: attachment; filename="a.txt"\n\nANHANG\n--B1--\n');
  assert.equal(mp.mail.text, 'Text-Teil mit ü'); assert.equal(mp.mail.vonEmail, 'a@example.test'); assert.equal(mp.mail.vonName, null);
  /* nur HTML */
  const ht = kern.leseEml('From: a@example.test\nContent-Type: text/html; charset=utf-8\n\n<div>Zimmer &amp; Flur</div><script>böse()</script><p>streichen&nbsp;bitte</p>');
  assert.equal(ht.mail.text, 'Zimmer & Flur\nstreichen bitte');
  /* ungültig */
  assert.equal(kern.leseEml('').ok, false); assert.equal(kern.leseEml(5).ok, false); assert.equal(kern.leseEml('einfach nur Text ohne Kopf').ok, false);
  /* eingefügter Text */
  assert.equal(kern.leseEingefuegt('Hallo Welt').mail.vonEmail, null);
  assert.equal(kern.leseEingefuegt('Subject: Betreff\n\nText').mail.betreff, 'Betreff');
  assert.equal(kern.leseEingefuegt('Wichtig: bitte melden\n\nText').mail.text, 'Wichtig: bitte melden\n\nText');
  assert.equal(kern.leseEingefuegt('  ').ok, false);
});

test('E-Mail: Sortierung nach Handrechnung', () => {
  /* streichen 2 + wohnzimmer(zimmer nur am Wortanfang: "wohnzimmer" zählt nicht) ... */
  let s = kern.sortiere({ betreff: 'Wohnzimmer streichen', text: 'Bitte um ein Angebot, 25 m².', vonEmail: 'a@example.test' });
  assert.equal(s.punkte, 2 + 2 + 3); assert.equal(s.klasse, 'anfrage');           // streichen 2, angebot 2, Fläche 3
  s = kern.sortiere({ betreff: 'Rechnung Nr. 5', text: 'Wir haben Wände gestrichen.', vonEmail: 'a@example.test' });
  assert.equal(s.klasse, 'sonstiges'); assert.equal(s.punkte, 1 - 3);               // wände 1, rechnung -3
  s = kern.sortiere({ betreff: 'Frage', text: 'Haben Sie Zeit für die Wand? Danke', vonEmail: null });
  assert.equal(s.punkte, 1); assert.equal(s.klasse, 'unklar');                      // wand 1
  s = kern.sortiere({ betreff: 'Angebot', text: 'streichen, 30 qm. Und die letzte Rechnung', vonEmail: null });
  assert.equal(s.punkte, 2 + 2 + 3 - 3); assert.equal(s.klasse, 'unklar', 'Gegenhinweis verhindert "anfrage" auch bei 4 Punkten');
  s = kern.sortiere({ betreff: 'Maler gesucht', text: 'streichen, 40 m2, Angebot', vonEmail: 'noreply@shop.example.test' });
  assert.equal(s.klasse, 'unklar'); assert.ok(s.gruende.some(g => /automatisch/.test(g)));
  /* Wortanfang: "Anstrich" zählt in "Anstrichfarbe", "maler" aber nicht in "Gemälde" */
  assert.equal(kern.sortiere({ betreff: '', text: 'Gemälde', vonEmail: null }).punkte, 0);
  assert.equal(kern.sortiere({ betreff: '', text: '', vonEmail: null }).klasse, 'sonstiges');
  assert.equal(kern.sortiere({}).klasse, 'sonstiges');
});

test('E-Mail: Kontaktdaten nur aus dem, was dasteht', () => {
  assert.deepEqual(kern.ziehKontaktAus({ vonName: null, vonEmail: null, text: 'Hallo, ich bin 2027 unterwegs, Haus 1234.' }), {});
  assert.deepEqual(kern.ziehKontaktAus({ vonName: 'A', vonEmail: 'a@example.test', text: 'Rufen Sie an: +49 921 555-123 oder 0171/9876543' }), { name: 'A', email: 'a@example.test', telefon: '+49 921 555-123' });
  assert.equal(kern.ziehKontaktAus({ text: 'Nummer 0921 12' }).telefon, undefined);
});

/* ---------- CSV und Import ---------- */
test('CSV: Handbeispiele und Fehler', () => {
  assert.deepEqual(kern.leseCsv('a,b\n1,2\n').zeilen, [['a', 'b'], ['1', '2']]);
  assert.equal(kern.leseCsv('a;b,c\n').trenner, ';');                        // gleich viele: Semikolon bevorzugt
  assert.equal(kern.leseCsv('a\tb\tc\n').trenner, '\t');
  assert.deepEqual(kern.leseCsv('"a\nb";"c""d"').zeilen, [['a\nb', 'c"d']]);   // Umbruch und "" in Anführungszeichen
  assert.deepEqual(kern.leseCsv('a;b\n\n\n1;2').zeilen, [['a', 'b'], ['1', '2']]); // Leerzeilen weg
  assert.equal(kern.leseCsv('').ok, false); assert.equal(kern.leseCsv('"offen;x').ok, false); assert.equal(kern.leseCsv(5).ok, false);
  assert.equal(kern.leseCsv('a;b\n' + '1;2\n'.repeat(5001)).ok, false);
  assert.equal(kern.schreibeCsv([['a', 'b;c', '=1+1', null]]), "a;\"b;c\";'=1+1;\r\n");
  assert.equal(kern.schreibeCsv([['x']], { bom: true }).charCodeAt(0), 0xFEFF);
  assert.deepEqual(kern.leseCsv(kern.schreibeCsv([['@a', '-1', ' x ']], { bom: true })).zeilen, [['@a', '-1', ' x ']]);
});

test('Import: Beträge und Daten nach Handrechnung', () => {
  const b = t => { const r = kern.betragZuCent(t); return r.ok ? r.cent : null; };
  assert.deepEqual(['12', '12,5', '12,50', '1.234,56', '1.234.567,89', '12.50', ' 7 ', '0,01', '10000000,00'].map(b), [1200, 1250, 1250, 123456, 123456789, 1250, 700, 1, 1000000000]);
  assert.deepEqual(['', '0', '1.234', '-5', '5 €', '1,234.56', '12,345', '10000000,01', 'abc'].map(b), [null, null, null, null, null, null, null, null, null]);
  assert.match(kern.betragZuCent('1.234').fehler, /mehrdeutig/);
  const d = t => { const r = kern.datumNormal(t); return r.ok ? r.datum : null; };
  assert.deepEqual(['2026-12-31', '31.12.2026', '1.3.2028', '29.02.2028'].map(d), ['2026-12-31', '2026-12-31', '2028-03-01', '2028-02-29']);
  assert.deepEqual(['29.02.2027', '31.04.2026', '2026-13-01', '2026-1-5', '00.01.2026'].map(d), [null, null, null, null, null]);
  assert.equal(d('29.02.2100'), null); assert.equal(d('29.02.2000'), '2000-02-29');   // 2100 ist kein Schaltjahr, 2000 schon
});

test('Import: Buchungs-CSV prüfen, alles oder nichts', () => {
  const ok = kern.buchungenAusCsv('Datum;Art;Kategorie;Betrag;Beschreibung\r\n01.03.2026;Einnahme;Anzahlung;1.000,00;Teil 1\r\n2026-03-02;ausgabe;Material;12,5;\r\n', { auftragId: 3 });
  assert.equal(ok.ok, true);
  assert.deepEqual(ok.zeilen, [
    { zeile: 2, datum: '2026-03-01', art: 'einnahme', kategorie: 'Anzahlung', betragCent: 100000, beschreibung: 'Teil 1' },
    { zeile: 3, datum: '2026-03-02', art: 'ausgabe', kategorie: 'Material', betragCent: 1250, beschreibung: null }]);
  const schlecht = kern.buchungenAusCsv('datum;art;kategorie;betrag\n31.02.2026;gewinn;;-5\n2026-03-01;einnahme;X;10\n', { auftragId: 1 });
  assert.equal(schlecht.ok, false);
  assert.equal(schlecht.fehler.length, 4);                               // Datum, Art, Kategorie, Betrag in Zeile 2
  assert.ok(schlecht.fehler.every(f => f.startsWith('Zeile 2:')));
  for (const [csv, muster] of [['datum;art;kategorie\n1;2;3', /Spalte "betrag" fehlt/], ['datum;art;kategorie;betrag;foo\n', /unbekannte Spalte "foo"/], ['datum;datum;art;kategorie;betrag\n', /doppelt/],
    ['datum;art;kategorie;betrag\n', /keine Buchungszeilen/], ['datum;art;kategorie;betrag\n2026-01-01;einnahme;X', /3 Felder, erwartet 4/],
    ['auftragId;datum;art;kategorie;betrag\n7;2026-01-01;einnahme;X;5', /auftragId 7 passt nicht zum Auftrag 3/]]) {
    const r = kern.buchungenAusCsv(csv, { auftragId: 3 });
    assert.equal(r.ok, false, csv); assert.match(r.fehler.join(' '), muster, csv);
  }
  /* viele Fehler werden gekürzt */
  const viele = 'datum;art;kategorie;betrag\n' + 'x;y;z;w\n'.repeat(40);
  const v = kern.buchungenAusCsv(viele); assert.equal(v.fehler.length, 51); assert.match(v.fehler[50], /weitere Fehler/);
});

test('Export: Buchungen als CSV und wieder einlesen', () => {
  const buchungen = [{ auftragId: 3, datum: '2026-03-01', art: 'einnahme', kategorie: 'Anzahlung', betragCent: 123456, beschreibung: '=HYPERLINK("x")' }, { auftragId: 3, datum: '2026-03-02', art: 'ausgabe', kategorie: 'Farbe; Lack', betragCent: 5, beschreibung: null }];
  const csv = kern.buchungenCsv(buchungen);
  assert.ok(csv.startsWith('\uFEFFauftragId;datum;art;kategorie;betrag;beschreibung\r\n'));
  assert.ok(csv.includes("3;2026-03-01;einnahme;Anzahlung;1234,56;'=HYPERLINK(\"x\")") || csv.includes("'=HYPERLINK(\"\"x\"\")"));
  const zurueck = kern.buchungenAusCsv(csv, { auftragId: 3 });
  assert.equal(zurueck.ok, true);
  assert.deepEqual(zurueck.zeilen.map(z => [z.betragCent, z.beschreibung, z.kategorie]), [[123456, '=HYPERLINK("x")', 'Anzahlung'], [5, null, 'Farbe; Lack']]);
});

/* ---------- Struktur: Der Kern bleibt rein ---------- */
test('Kern: kein Dateizugriff, kein Netz, keine Uhr, nur Module aus dem Kern', () => {
  const ordner = path.join(__dirname, '..', 'kern');
  const dateien = fs.readdirSync(ordner).filter(f => f.endsWith('.js'));
  assert.ok(dateien.length >= 7);
  for (const f of dateien) {
    const code = fs.readFileSync(path.join(ordner, f), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '');
    for (const m of code.matchAll(/require\(\s*['"]([^'"]+)['"]\s*\)/g)) {
      assert.match(m[1], /^\.\//, `${f} lädt ${m[1]}, im Kern sind nur ./-Module erlaubt`);
    }
    assert.doesNotMatch(code, /\b(process|fetch|XMLHttpRequest|Date\.now|new Date|Math\.random|setTimeout|setInterval)\b/, `${f} nutzt Umgebung, Uhr oder Zufall`);
  }
});
