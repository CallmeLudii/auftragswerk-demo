import { api, euro, datum } from '/api.js';
import { h, symbol, balken, ring, tippFuer } from '/bausteine.js';
import { wetterKarte } from '/wetter.js';

const ANFRAGE = {
  erfasst: ['Erfasst', '', null], rueckfrage: ['Rückfrage offen', 'warn', 'uhr'], geprueft: ['Geprüft', 'info', 'haken'],
  angebot_erstellt: ['Angebot erstellt', 'gut', 'haken'], abgelehnt: ['Abgelehnt', 'kritisch', 'kreuz']
};
const AUFTRAG = {
  angelegt: 'Angelegt', geplant: 'Geplant', in_arbeit: 'In Arbeit', abgeschlossen: 'Abgeschlossen', storniert: 'Storniert'
};
/* Ring: gleiche Farbe (blau) in vier Stufen von hell nach dunkel entlang des Auftragsverlaufs, Storniert grau. Reihenfolge = Verlauf. */
const AUFTRAG_FARBE = { angelegt: '#84b9f3', geplant: '#338ced', in_arbeit: '#2370cd', abgeschlossen: '#0f4a96', storniert: '#9c9c9c' };
const AUFGABE = { offen: 'Offen', in_arbeit: 'In Arbeit', erledigt: 'Erledigt' };

const el = id => document.getElementById(id);
const prozent = (teil, ganz) => (ganz > 0 ? (teil / ganz) * 100 : 0);

function chip(text, art, symbolName) {
  return h('span', { klasse: 'chip' + (art ? ' ' + art : '') }, symbolName ? symbol(symbolName) : null, text);
}
function karte(titel, unter, ...inhalt) {
  return h('section', { klasse: 'karte' }, h('h2', {}, titel), unter ? h('p', { klasse: 'unter' }, unter) : null, ...inhalt);
}

function kachel(name, wert, zusatz, extra) {
  return h('div', { klasse: 'karte kachel' }, h('div', { klasse: 'name' }, name), h('div', { klasse: 'wert' }, wert), h('div', { klasse: 'zusatz' }, zusatz), extra);
}

function kennzahlen(d) {
  const k = d.kennzahlen;
  const fp = k.fortschrittProzent;
  return h('div', { klasse: 'kennzahlen' },
    kachel('Offene Anfragen', String(k.offeneAnfragen), 'erfasst, in Rückfrage oder geprüft'),
    kachel('Angebotswert', euro(k.angebotswertCent), 'Entwürfe und freigegebene Angebote, brutto'),
    kachel('Auftragswert', euro(k.auftragswertCent), 'ohne stornierte Aufträge und ohne Nachträge, brutto'),
    kachel('Fortschritt', fp === null ? '–' : `${fp} %`, 'nach Auftragswert gewichtet',
      fp === null ? null : balken('Gesamt', `${fp} %`, fp, { dick: true, tipp: `Fortschritt aller Aufträge: ${fp} %` }).querySelector('.spur'))
  );
}

function auftraegeRing(d) {
  const reihenfolge = ['angelegt', 'geplant', 'in_arbeit', 'abgeschlossen', 'storniert'];
  const teile = reihenfolge.map(s => ({ name: AUFTRAG[s], wert: d.auftraegeNachStatus[s], farbe: AUFTRAG_FARBE[s] }));
  const summe = teile.reduce((s, t) => s + t.wert, 0);
  const legende = h('ul', { klasse: 'legende' }, teile.map(t =>
    h('li', {}, h('span', { klasse: 'farbe', 'aria-hidden': 'true' }), h('span', {}, t.name), h('span', { klasse: 'zahl' }, String(t.wert)))));
  legende.querySelectorAll('.farbe').forEach((f, i) => f.style.setProperty('background', teile[i].farbe));
  return karte('Aufträge nach Status', summe === 0 ? 'Noch keine Aufträge.' : 'Verlauf von hell (angelegt) nach dunkel (abgeschlossen)',
    h('div', { klasse: 'ring-bereich' }, ring(teile, 'Aufträge', `Aufträge nach Status, insgesamt ${summe}`), legende));
}

function aufgabenKarte(d) {
  const a = d.aufgaben;
  const gesamt = a.nachStatus.offen + a.nachStatus.in_arbeit + a.nachStatus.erledigt;
  const heute = d.stand.slice(0, 10);
  const liste = a.naechste.length === 0
    ? h('p', { klasse: 'leer' }, 'Keine offenen Aufgaben.')
    : h('ul', { klasse: 'liste' }, a.naechste.map(t => {
      const ueberfaellig = t.faelligAm && t.faelligAm < heute;
      return h('li', {},
        h('div', { klasse: 'kopfzeile' }, h('span', { klasse: 'titel' }, t.titel), chip(AUFGABE[t.status], t.status === 'in_arbeit' ? 'info' : '', null)),
        h('div', { klasse: 'klein' }, t.auftragId ? `Auftrag ${t.auftragId} · ` : '',
          t.faelligAm ? (ueberfaellig ? chip(`überfällig seit ${datum(t.faelligAm)}`, 'kritisch', 'achtung') : `fällig am ${datum(t.faelligAm)}`) : 'ohne Termin'));
    }));
  return karte('Aufgaben', `${gesamt} insgesamt`,
    ...['offen', 'in_arbeit', 'erledigt'].map(s => balken(AUFGABE[s], String(a.nachStatus[s]), prozent(a.nachStatus[s], gesamt), { tipp: `${AUFGABE[s]}: ${a.nachStatus[s]} von ${gesamt}` })),
    h('h3', { klasse: 'nur-lesegeraet' }, 'Nächste Aufgaben'), liste);
}

function geldKarte(d) {
  const f = d.finanzen;
  const max = Math.max(f.einnahmenCent, f.ausgabenCent, 1);
  const marge = f.margePromille === null ? '–' : `${(f.margePromille / 10).toLocaleString('de-DE', { minimumFractionDigits: 1, maximumFractionDigits: 1 })} %`;
  return karte('Einnahmen und Ausgaben', 'Alle Aufträge, nur gebuchte Beträge. Keine Buchhaltung.',
    balken('Einnahmen', euro(f.einnahmenCent), prozent(f.einnahmenCent, max), { dick: true, tipp: `Einnahmen: ${euro(f.einnahmenCent)}` }),
    balken('Ausgaben', euro(f.ausgabenCent), prozent(f.ausgabenCent, max), { dick: true, zweiteFarbe: true, tipp: `Ausgaben: ${euro(f.ausgabenCent)}` }),
    h('div', { klasse: 'zwei' },
      h('div', {}, h('div', { klasse: 'klein' }, 'Saldo'), h('div', { klasse: 'titel' }, euro(f.saldoCent))),
      h('div', {}, h('div', { klasse: 'klein' }, 'Marge'), h('div', { klasse: 'titel' }, marge))));
}

function anfragenKarte(d) {
  const zeilen = d.letzteAnfragen;
  if (zeilen.length === 0) return karte('Aktuelle Anfragen', null, h('p', { klasse: 'leer' }, 'Noch keine Anfragen.'));
  const tabelle = h('table', {},
    h('caption', { klasse: 'nur-lesegeraet' }, 'Die fünf letzten Anfragen'),
    h('thead', {}, h('tr', {}, ['Nr.', 'Kunde', 'Betreff', 'Status', 'Eingang'].map(t => h('th', { scope: 'col' }, t)))),
    h('tbody', {}, zeilen.map(a => {
      const [text, art, sym] = ANFRAGE[a.status];
      return h('tr', {}, h('td', {}, String(a.id)), h('td', {}, a.kundeName || h('span', { klasse: 'klein' }, 'unbekannt')),
        h('td', {}, a.betreff || '–'), h('td', {}, chip(text, art, sym)), h('td', {}, datum(a.eingangAm)));
    })));
  return karte('Aktuelle Anfragen', null, h('div', { klasse: 'tabelle-huelle' }, tabelle));
}

function aenderungenKarte(d) {
  const n = d.nachtraege;
  const zeile = (art, sym, text, e) => h('div', { klasse: `aenderung ${art}` }, h('span', { klasse: 'symbol' }, symbol(sym)),
    h('div', {}, h('div', { klasse: 'was' }, text), h('div', { klasse: 'anzahl' }, `${e.anzahl} ${e.anzahl === 1 ? 'Änderung' : 'Änderungen'}`)),
    h('div', { klasse: 'betrag' }, euro(e.summeCent)));
  return karte('Änderungen am Auftrag', 'Nachträge nach Entscheidung',
    h('div', { klasse: 'aenderungen' },
      zeile('gut', 'haken', 'Freigegeben', n.freigegeben), zeile('warn', 'uhr', 'Offen', n.offen), zeile('kritisch', 'kreuz', 'Abgelehnt', n.abgelehnt)));
}

function laufendeKarte(d) {
  const l = d.laufendeAuftraege;
  return karte('Laufende Aufträge', 'Angelegt, geplant oder in Arbeit',
    l.length === 0 ? h('p', { klasse: 'leer' }, 'Keine laufenden Aufträge.') : h('ul', { klasse: 'liste' }, l.map(a =>
      h('li', {}, h('div', { klasse: 'kopfzeile' }, h('span', { klasse: 'titel' }, a.titel), chip(AUFTRAG[a.status], a.status === 'in_arbeit' ? 'info' : '', null)),
        h('div', { klasse: 'klein' }, a.einsatzOrt || 'Ort unbekannt'),
        balken('Fortschritt', `${a.fortschrittProzent} %`, a.fortschrittProzent, { tipp: `${a.titel}: ${a.fortschrittProzent} %` })))));
}

function termineKarte(d) {
  const l = d.naechsteTermine;
  const zeit = x => {
    const tag = x.beginn.slice(0, 10) === x.ende.slice(0, 10) ? datum(x.beginn.slice(0, 10)) : `${datum(x.beginn.slice(0, 10))} bis ${datum(x.ende.slice(0, 10))}`;
    return `${tag}, ${x.beginn.slice(11)}–${x.ende.slice(11)}`;
  };
  return karte('Nächste Termine', 'Ab heute, nach Beginn',
    l.length === 0 ? h('p', { klasse: 'leer' }, 'Keine Termine geplant.') : h('ul', { klasse: 'liste' }, l.map(x =>
      h('li', {}, h('div', { klasse: 'kopfzeile' }, h('span', { klasse: 'titel' }, x.titel)),
        h('div', { klasse: 'klein' }, zeit(x)),
        h('div', { klasse: 'klein' }, x.personen.length ? x.personen.map(p => p.name).join(', ') : chip('Niemand zugewiesen', 'warn', 'uhr'))))),
    h('p', { klasse: 'klein' }, h('a', { href: '/termine.html' }, 'Zum Terminplan')));
}

function zeichne(d) {
  const wurzel = h('div', { klasse: 'haupt' },
    h('div', { klasse: 'spalte' }, kennzahlen(d), h('div', { klasse: 'zwei' }, auftraegeRing(d), geldKarte(d)), anfragenKarte(d), laufendeKarte(d)),
    h('div', { klasse: 'spalte' }, wetterKarte(), termineKarte(d), aufgabenKarte(d), aenderungenKarte(d)));
  el('inhalt').replaceChildren(wurzel);
  el('stand').textContent = `Stand: ${new Date(d.stand).toLocaleString('de-DE', { dateStyle: 'short', timeStyle: 'short' })}`;
}

async function laden() {
  const meldung = el('fehler');
  try {
    const r = await api('GET', '/dashboard');
    if (r.status === 401) { location.replace('/login.html'); return; }
    if (!r.ok) throw new Error(String(r.status));
    meldung.hidden = true;
    zeichne(r.daten);
  } catch {
    meldung.textContent = 'Die Daten konnten nicht geladen werden. Bitte auf Aktualisieren klicken.';
    meldung.hidden = false;
  }
}

async function start() {
  const s = await api('GET', '/sitzung');
  if (s.status === 401) { location.replace('/login.html'); return; }
  if (s.ok) el('wer').textContent = `${s.daten.name} (${s.daten.rolle})`;
  el('aktualisieren').addEventListener('click', laden);
  el('abmelden').addEventListener('click', async () => { await api('DELETE', '/sitzung'); location.replace('/login.html'); });
  await laden();
  setInterval(() => { if (!document.hidden) laden(); }, 60000);
}
start();
