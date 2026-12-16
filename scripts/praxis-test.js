'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { spawnSync } = require('node:child_process');
const { performance } = require('node:perf_hooks');
const { berechneAngebot } = require('../kern/angebot');
const { beispielPreisliste } = require('../kern/preisliste');
const { BEISPIEL_ANFRAGE, starte } = require('../tests/api-helfer');

const wohnzimmer = BEISPIEL_ANFRAGE.aufmass.raeume[0];
const standard = [{ ...wohnzimmer }];
const faelle = [
  { name: 'Wohnzimmer – Wände und Decke', raeume: standard },
  { name: 'Wohnzimmer – nur Wände', raeume: [{ ...wohnzimmer, leistungen: ['wand_streichen'] }] },
  { name: 'Wohnzimmer und Flur – zweites Aufmaß mit Rundung', raeume: [...standard, {
    name: 'Flur', laengeM: '3,15', breiteM: '2,70', hoeheM: 2.45, abzugM2: 1.21,
    leistungen: ['wand_streichen', 'decke_streichen']
  }] }
];
const fehlerfaelle = [
  { name: 'Höhe fehlt', feld: 'hoeheM', raum: { ...wohnzimmer, hoeheM: undefined }, meldung: /Höhe/i },
  { name: 'Abzug verbraucht die gesamte Wandfläche', feld: 'abzugM2', raum: { ...wohnzimmer, abzugM2: 45 }, meldung: /Fläche.*0 oder negativ/i }
];

const preisliste = beispielPreisliste();
const alsErgebnis = ({ positionen, nettoCent, mwstCent, bruttoCent }) => ({
  positionen: Array.from(positionen, ({ leistung, typ, menge, betragCent }) => ({ leistung, typ, menge, betragCent })),
  nettoCent, mwstCent, bruttoCent
});

function referenz() {
  const script = path.join(__dirname, '../tests/python/gegenrechnung.py');
  const result = spawnSync(process.env.PYTHON || 'python', ['-I', script], {
    encoding: 'utf8',
    input: JSON.stringify({ faelle: faelle.map(({ raeume }) => ({ aufmass: { raeume }, preisliste })), buchungen: [] })
  });
  if (result.error) throw result.error;
  assert.equal(result.status, 0, result.stderr);
  return JSON.parse(result.stdout).faelle;
}

function browserRechnung() {
  const context = vm.createContext({});
  const datei = path.join(__dirname, '../docs/angebot-kern.js');
  vm.runInContext(fs.readFileSync(datei, 'utf8'), context, { filename: datei });
  return context.Auftragswerk.berechneAngebot;
}

function status(antwort, erwartet) {
  assert.equal(antwort.status, erwartet, antwort.text);
  return antwort.body;
}

function quantil(werte, anteil) {
  return werte[Math.ceil(werte.length * anteil) - 1];
}

async function main() {
  const gegenrechnung = referenz();
  const browser = browserRechnung();
  assert.deepEqual(gegenrechnung[0].positionen.map(p => p.betragCent), [31125, 12450, 17000, 6000, 4500]);
  assert.equal(gegenrechnung[0].bruttoCent, 84579);
  for (const [i, { raeume }] of faelle.entries()) {
    assert.deepEqual(alsErgebnis(berechneAngebot({ raeume }, preisliste)), gegenrechnung[i]);
    assert.deepEqual(alsErgebnis(browser({ raeume }, preisliste)), gegenrechnung[i]);
  }
  for (const { raum, meldung } of fehlerfaelle) {
    for (const rechnung of [berechneAngebot, browser]) {
      const ergebnis = rechnung({ raeume: [raum] }, preisliste);
      assert.equal(ergebnis.ok, false);
      assert.match(ergebnis.fehler.join(' '), meldung);
      assert.equal(ergebnis.bruttoCent, undefined);
    }
  }

  const server = await starte({});
  try {
    const { aufruf } = server;
    async function anlegen(raeume, name) {
      const body = { ...BEISPIEL_ANFRAGE, betreff: name, aufmass: { raeume } };
      return status(await aufruf('POST', '/anfragen', { rolle: 'erfassen', body }), 201).id;
    }
    async function entwurf(i) {
      const id = await anlegen(faelle[i].raeume, faelle[i].name);
      const geprueft = status(await aufruf('POST', '/anfragen/' + id + '/pruefung', { rolle: 'erfassen' }), 200);
      assert.equal(geprueft.status, 'geprueft');
      const vorher = performance.now();
      const antwort = await aufruf('POST', '/anfragen/' + id + '/angebot', { rolle: 'buero' });
      const dauer = performance.now() - vorher;
      const angebot = status(antwort, 201);
      assert.equal(angebot.status, 'entwurf');
      assert.deepEqual(alsErgebnis(angebot), gegenrechnung[i]);
      return { angebot, dauer };
    }

    for (const { raum, feld, name } of fehlerfaelle) {
      const id = await anlegen([raum], name);
      const pruefung = status(await aufruf('POST', '/anfragen/' + id + '/pruefung', { rolle: 'erfassen' }), 200);
      assert.equal(pruefung.status, 'rueckfrage');
      assert.equal(pruefung.pruefung.vollstaendig, false);
      const { fehlend, unplausibel } = pruefung.pruefung;
      assert.ok([...fehlend, ...unplausibel].some(eintrag => eintrag.feld === 'aufmass.raeume[0].' + feld));
      assert.equal(pruefung.pruefung.rueckfrageEntwurf.versendet, false);
      status(await aufruf('POST', '/anfragen/' + id + '/angebot', { rolle: 'buero' }), 409);

      status(await aufruf('PATCH', '/anfragen/' + id, { rolle: 'erfassen', body: { aufmass: { raeume: standard } } }), 200);
      const korrigiert = status(await aufruf('POST', '/anfragen/' + id + '/pruefung', { rolle: 'erfassen' }), 200);
      assert.equal(korrigiert.status, 'geprueft');
      const nachgeholt = status(await aufruf('POST', '/anfragen/' + id + '/angebot', { rolle: 'buero' }), 201);
      assert.deepEqual(alsErgebnis(nachgeholt), gegenrechnung[0]);
    }

    const { angebot } = await entwurf(0);
    const angebotPfad = '/angebote/' + angebot.id;
    status(await aufruf('POST', angebotPfad + '/freigabe', { rolle: 'erfassen', body: { freigegebenVon: 'Demo-Büro' } }), 403);
    status(await aufruf('POST', angebotPfad + '/auftrag', { rolle: 'buero', body: {} }), 409);
    const freigabe = status(await aufruf('POST', angebotPfad + '/freigabe', { rolle: 'buero', body: { freigegebenVon: 'Demo-Büro' } }), 200);
    assert.equal(freigabe.status, 'freigegeben');
    status(await aufruf('POST', angebotPfad + '/auftrag', { rolle: 'buero', body: {} }), 409);
    assert.equal(status(await aufruf('POST', angebotPfad + '/annahme', { rolle: 'buero' }), 200).status, 'angenommen');
    assert.equal(status(await aufruf('POST', angebotPfad + '/auftrag', { rolle: 'buero', body: {} }), 201).status, 'angelegt');

    const aufwaermen = 6;
    const anzahl = 30;
    for (let i = 0; i < aufwaermen; i++) await entwurf(i % faelle.length);
    const zeiten = [];
    for (let i = 0; i < anzahl; i++) zeiten.push((await entwurf(i % faelle.length)).dauer);
    zeiten.sort((a, b) => a - b);
    const ms = wert => Math.round(wert * 100) / 100;
    const median = ms((zeiten[anzahl / 2 - 1] + zeiten[anzahl / 2]) / 2);
    console.log(JSON.stringify({
      gueltigeFaelle: faelle.map(({ name }, i) => ({ name,
        positionen: gegenrechnung[i].positionen.length, bruttoCent: gegenrechnung[i].bruttoCent })),
      fehlerfaelle: fehlerfaelle.map(fall => fall.name),
      freigabeUndAnnahme: 'Sperren und genehmigter Ablauf geprüft',
      apiDauerMs: { aufwaermen, anzahl, median, p95: ms(quantil(zeiten, 0.95)), min: ms(zeiten[0]), max: ms(zeiten.at(-1)) },
      umgebung: { node: process.version, platform: process.platform, arch: process.arch }
    }, null, 2));
  } finally {
    await server.stop();
  }
}

main().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
