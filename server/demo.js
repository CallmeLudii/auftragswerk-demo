'use strict';
/*
  Beispieldaten für die Vorführung und für Screenshots. ALLES ERFUNDEN: Namen, Orte, Maße, Beträge.
  Die Daten entstehen über dieselben Abläufe wie bei echter Nutzung (handlers.js), nicht durch direktes Schreiben in Tabellen.

  Aufruf: node server/demo.js
  - legt config/config.demo.json an (Port 8091, Datenordner daten-demo, Zugang "demo" mit Rolle admin, Token wird einmal angezeigt)
  - füllt daten-demo/ mit Beispieldaten, aber nur, wenn dort noch keine Datenbank liegt. Es wird nichts überschrieben oder gelöscht.
  Der normale Datenordner (daten/) wird nie angefasst.
*/
const fs = require('node:fs');
const path = require('node:path');
const { oeffne } = require('./db/open');
const { migriere } = require('./db/migrate');
const { baueHandlers, startDaten } = require('./handlers');
const { legeZugangAn } = require('./zugang');

const WURZEL = path.join(__dirname, '..');
/* Zwei Ziele ohne Netz: eins im Arbeitsspeicher (Test) und eine CSV-Datei in daten-demo\ausgang. */
const DEMO_AUSGANG = { ziele: [{ name: 'probe', typ: 'test', ereignisse: ['*'] }, { name: 'tabelle', typ: 'csv', datei: 'ereignisse.csv', ereignisse: ['*'] }] };
const DEMO_CONFIG = path.join(WURZEL, 'config', 'config.demo.json');
const DEMO_ORDNER = path.join(WURZEL, 'daten-demo');

function tagePlus(basis, tage) {
  const d = new Date(basis);
  d.setUTCDate(d.getUTCDate() + tage);
  return d.toISOString().slice(0, 10);
}

/* Füllt eine frische, migrierte Datenbank. Gibt Zähler zurück. */
function fuelleDemo(db, jetzt) {
  const h = baueHandlers({ db, jetzt, spec: {}, sitzungen: null, config: null, findeZugang: null });
  const basis = jetzt();
  const rufe = (op, ctx = {}) => h[op]({ params: {}, query: {}, ...ctx }).body;

  const raum = (name, l, b, hoehe, abzug, leistungen) => ({ name, laengeM: l, breiteM: b, hoeheM: hoehe, abzugM2: abzug, leistungen });
  const WAND = 'wand_streichen', DECKE = 'decke_streichen', GRUND = 'grundierung_wand';
  const anfrage = (kunde, ort, raeume, extra = {}) => rufe('anfrageAnlegen', {
    body: { quelle: extra.quelle || 'manuell', betreff: extra.betreff, text: extra.text, kunde, einsatzort: ort, aufmass: { raeume } }
  });
  const pruefen = a => rufe('anfragePruefen', { params: { id: a.id } });
  const angebot = a => rufe('angebotErstellen', { params: { id: a.id } });
  const freigeben = (an, wer) => rufe('angebotFreigeben', { params: { id: an.id }, body: { freigegebenVon: wer } });
  const annehmen = an => rufe('angebotAnnehmen', { params: { id: an.id } });
  const auftrag = (an, body = {}) => rufe('auftragAnlegen', { params: { id: an.id }, body });
  const status = (au, s) => rufe('auftragStatus', { params: { id: au.id }, body: { status: s } });
  const fortschritt = (au, p) => rufe('auftragAendern', { params: { id: au.id }, body: { fortschrittProzent: p } });
  const buche = (au, art, kategorie, betragCent, tage, beschreibung) => rufe('buchungAnlegen', {
    params: { id: au.id }, body: { art, kategorie, betragCent, datum: tagePlus(basis, tage), ...(beschreibung ? { beschreibung } : {}) }
  });
  const nachtrag = (au, titel, betragCent) => rufe('nachtragAnlegen', { params: { id: au.id }, body: { titel, betragCent } });
  const entscheide = (n, s) => rufe('nachtragEntscheiden', { params: { id: n.id }, body: { status: s } });
  const aufgabe = (titel, auftragId, tage) => rufe('aufgabeAnlegen', { body: { titel, ...(auftragId ? { auftragId } : {}), ...(tage !== undefined ? { faelligAm: tagePlus(basis, tage) } : {}) } });
  const person = (name, rolle) => rufe('personAnlegen', { body: { name, rolle } });
  const termin = (au, titel, tag, von, bis, personen) => rufe('terminAnlegen', {
    params: { id: au.id }, body: { titel, beginn: `${tagePlus(basis, tag)}T${von}`, ende: `${tagePlus(basis, tag)}T${bis}`, personIds: personen.map(p => p.id) }
  });
  const k = (name, email) => ({ name, email, telefon: '0000 000000' });

  /* Personen (erfunden) */
  const jonas = person('Jonas Beispiel', 'Malergeselle');
  const mira = person('Mira Muster', 'Malerin');
  const tom = person('Tom Probe', 'Auszubildender');
  const lea = person('Lea Test', 'Praktikantin');
  rufe('personAendern', { params: { id: lea.id }, body: { aktiv: false } });

  /* 1. Unvollständige E-Mail-Anfrage: Rückfrage-Entwurf */
  const a1 = rufe('anfrageAnlegen', { body: { quelle: 'email', betreff: 'Maler gesucht', text: 'Guten Tag, wir suchen einen Maler für unser Haus.', kunde: { email: 'lena@test.example' } } });
  pruefen(a1);
  /* 2. Neu erfasst, noch ungeprüft */
  anfrage(k('Familie Demo', 'demo@beispiel.example'), { plz: '54321', ort: 'Musterdorf' }, [raum('Kinderzimmer', 3.5, 3.2, 2.5, 2.4, [WAND, DECKE])], { betreff: 'Kinderzimmer' });
  /* 3. Geprüft, noch ohne Angebot */
  pruefen(anfrage(k('Hans Probe', 'probe@beispiel.example'), { plz: '11111', ort: 'Probenhausen' }, [raum('Büro', 6, 4.5, 2.8, 6, [WAND, DECKE])], { betreff: 'Büro streichen' }));
  /* 4. Angebotsentwurf */
  const a4 = anfrage(k('Praxis Beispiel', 'praxis@beispiel.example'), { plz: '12345', ort: 'Beispielstadt' }, [raum('Wartezimmer', 5.5, 4, 2.7, 5, [GRUND, WAND, DECKE]), raum('Flur', 8, 1.8, 2.7, 3, [WAND])]);
  pruefen(a4); angebot(a4);
  /* 5. Freigegebenes Angebot */
  const a5 = anfrage(k('Kita Muster', 'kita@beispiel.example'), { plz: '22222', ort: 'Musterhausen' }, [raum('Gruppenraum', 7, 6, 3, 9, [WAND, DECKE]), raum('Garderobe', 4, 2.5, 3, 2, [WAND])]);
  pruefen(a5); freigeben(angebot(a5), 'Erika Muster');
  /* 6. Abgelehntes Angebot */
  const a6 = anfrage(k('Test GmbH', 'test@beispiel.example'), { plz: '33333', ort: 'Testdorf' }, [raum('Halle', 20, 12, 5, 20, [WAND])]);
  pruefen(a6); const an6 = angebot(a6); freigeben(an6, 'Erika Muster'); rufe('angebotAblehnen', { params: { id: an6.id } });

  /* 7. Auftrag in Arbeit mit Buchungen, Nachträgen */
  const a7 = anfrage(k('Max Beispiel', 'max@beispiel.example'), { plz: '12345', ort: 'Beispielstadt' }, [raum('Wohnzimmer', 5, 4, 2.5, 3.5, [WAND, DECKE]), raum('Schlafzimmer', 4, 3.5, 2.5, 2.8, [WAND, DECKE])], { betreff: 'Wohnung streichen' });
  pruefen(a7); const an7 = angebot(a7); freigeben(an7, 'Erika Muster'); annehmen(an7);
  const au7 = auftrag(an7, { titel: 'Wohnung Beispielstadt', startDatum: tagePlus(basis, -3), endDatum: tagePlus(basis, 4) });
  status(au7, 'geplant'); status(au7, 'in_arbeit'); fortschritt(au7, 60);
  termin(au7, 'Wohnzimmer streichen', -1, '08:00', '16:00', [jonas, mira]);
  termin(au7, 'Schlafzimmer streichen', 0, '08:00', '16:00', [jonas, tom]);
  termin(au7, 'Decken streichen', 1, '08:00', '12:00', [mira, tom]);
  termin(au7, 'Abnahme mit Kunde', 4, '14:00', '15:00', [jonas]);
  buche(au7, 'einnahme', 'Anzahlung', 60000, -3);
  buche(au7, 'ausgabe', 'Material', 21850, -2, 'Farbe und Abdeckmaterial');
  buche(au7, 'ausgabe', 'Lohn', 38000, -1);
  const n7a = nachtrag(au7, 'Zusätzlich Flurdecke streichen', 18500); entscheide(n7a, 'freigegeben');
  nachtrag(au7, 'Schimmelbehandlung Ecke Schlafzimmer', 24000);

  /* 8. Auftrag geplant */
  const a8 = anfrage(k('Erika Muster', 'erika@beispiel.example'), { plz: '44444', ort: 'Beispieldorf' }, [raum('Küche', 4.5, 3.8, 2.6, 4.2, [GRUND, WAND, DECKE])]);
  pruefen(a8); const an8 = angebot(a8); freigeben(an8, 'Erika Muster'); annehmen(an8);
  const au8 = auftrag(an8, { startDatum: tagePlus(basis, 6), endDatum: tagePlus(basis, 8) });
  status(au8, 'geplant');
  termin(au8, 'Küche grundieren', 6, '08:00', '12:00', [mira]);
  termin(au8, 'Küche streichen', 7, '08:00', '16:00', [mira, tom]);
  const n8 = nachtrag(au8, 'Wunschfarbe Sonderton', 6500); entscheide(n8, 'abgelehnt');

  /* 9. Abgeschlossener Auftrag */
  const a9 = anfrage(k('Hausverwaltung Beispiel', 'hv@beispiel.example'), { plz: '55555', ort: 'Beispielhafen' }, [raum('Treppenhaus', 6, 3, 5.5, 8, [WAND]), raum('Keller', 10, 5, 2.4, 4, [WAND, DECKE])]);
  pruefen(a9); const an9 = angebot(a9); freigeben(an9, 'Erika Muster'); annehmen(an9);
  const au9 = auftrag(an9, { startDatum: tagePlus(basis, -20), endDatum: tagePlus(basis, -14) });
  termin(au9, 'Treppenhaus streichen', -18, '07:30', '16:30', [jonas, mira]);
  status(au9, 'geplant'); status(au9, 'in_arbeit'); status(au9, 'abgeschlossen');
  buche(au9, 'einnahme', 'Anzahlung', 100000, -20);
  buche(au9, 'einnahme', 'Schlusszahlung', 124000, -12);
  buche(au9, 'ausgabe', 'Material', 52000, -19);
  buche(au9, 'ausgabe', 'Lohn', 96000, -14);

  /* 10. Neu angelegter Auftrag */
  const a10 = anfrage(k('Lena Test', 'lena@test.example'), { plz: '66666', ort: 'Probenstadt' }, [raum('Atelier', 8, 6, 3.2, 7, [WAND, DECKE])]);
  pruefen(a10); const an10 = angebot(a10); freigeben(an10, 'Erika Muster'); annehmen(an10);
  auftrag(an10);

  /* Aufgaben */
  aufgabe('Farbe für Wohnung bestellen', au7.id, -1);
  const af2 = aufgabe('Rückfrage an Familie Demo klären', undefined, 1);
  aufgabe('Material für Küche abholen', au8.id, 5);
  const af4 = aufgabe('Abnahmeprotokoll Treppenhaus ablegen', au9.id, -10);
  aufgabe('Angebot für Kita nachfassen', undefined, 3);
  aufgabe('Gerüst für Treppenhaus zurückgeben', au9.id, -13);
  rufe('aufgabeAendern', { params: { id: af4.id }, body: { status: 'erledigt' } });
  rufe('aufgabeAendern', { params: { id: af2.id }, body: { status: 'in_arbeit' } });

  /* Posteingang: erfundene Mails, die Newsletter-Mail ist schon verworfen (Anfragen werden hier nicht angelegt, das bliebe sonst nicht bei den Kennzahlen) */
  const mail = text => rufe('posteingangEinfuegen', { body: { text } });
  mail('From: Karin Beispielfrau <karin@beispiel.example>\nSubject: Anfrage: Kinderzimmer und Flur streichen\n\nGuten Tag, wir möchten im Haus das Kinderzimmer (ca. 14 m²) und den Flur streichen lassen. Bitte schicken Sie uns ein Angebot. Telefon: 0921 555 0199');
  const news = mail('From: Newsletter Farbenwelt <newsletter@farben.example>\nSubject: Dezember-Angebote bei Farbenwelt\n\nSparen Sie jetzt. Hier abmelden: unsubscribe');
  mail('From: Dieter Probe <dieter@probe.example>\nSubject: Frage zu Terminen\n\nHallo, haben Sie nächste Woche Zeit für eine Besichtigung der Wand im Treppenhaus? Danke.');
  mail('From: Familie Muster <fam@muster.example>\nSubject: Fassade streichen\n\nHallo, unsere Fassade (ca. 90 qm) braucht einen neuen Anstrich. Können Sie ein Angebot machen?');
  rufe('posteingangVerwerfen', { params: { id: news.id } });

  const zaehle = t => db.prepare(`SELECT COUNT(*) AS n FROM ${t}`).get().n;
  return { anfragen: zaehle('anfrage'), angebote: zaehle('angebot'), auftraege: zaehle('auftrag'), buchungen: zaehle('buchung'), nachtraege: zaehle('nachtrag'), aufgaben: zaehle('aufgabe'), personen: zaehle('person'), termine: zaehle('termin') };
}

function main() {
  let token = null;
  if (!fs.existsSync(DEMO_CONFIG)) {
    fs.mkdirSync(path.dirname(DEMO_CONFIG), { recursive: true });
    fs.writeFileSync(DEMO_CONFIG, JSON.stringify({ port: 8091, host: '127.0.0.1', datenordner: 'daten-demo', zugaenge: [], wetter: { ort: 'Bayreuth', lat: 49.94, lon: 11.58 }, eingang: { geheimnis: require('node:crypto').randomBytes(24).toString('hex') }, ausgang: DEMO_AUSGANG }, null, 2) + '\n');
    token = legeZugangAn(DEMO_CONFIG, 'demo', 'admin');
  }
  const dbPfad = path.join(DEMO_ORDNER, 'auftragswerk.sqlite');
  if (fs.existsSync(dbPfad)) {
    console.log('Die Demo-Datenbank gibt es schon (daten-demo). Es wird nichts verändert. Zum Neubeginn den Ordner daten-demo selbst löschen.');
  } else {
    fs.mkdirSync(DEMO_ORDNER, { recursive: true });
    const db = oeffne(dbPfad);
    migriere(db, { ordner: path.join(__dirname, 'db', 'migrationen') });
    const jetzt = () => new Date().toISOString();
    startDaten(db, jetzt);
    const z = fuelleDemo(db, jetzt);
    db.close();
    console.log(`Demo-Daten angelegt (alles erfunden): ${z.anfragen} Anfragen, ${z.angebote} Angebote, ${z.auftraege} Aufträge, ${z.buchungen} Buchungen, ${z.nachtraege} Nachträge, ${z.aufgaben} Aufgaben, ${z.personen} Personen, ${z.termine} Termine.`);
  }
  if (token) {
    console.log('');
    console.log('Zugang "demo" (Rolle admin) angelegt. Dieses Token wird nur jetzt angezeigt, Du brauchst es zur Anmeldung:');
    console.log(token);
    console.log('');
  }
}

if (require.main === module) main();

module.exports = { fuelleDemo };
