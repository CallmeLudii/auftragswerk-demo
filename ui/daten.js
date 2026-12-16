import { api, euro, datum } from '/api.js';
import { h, symbol } from '/bausteine.js';

const el = id => document.getElementById(id);
const meldung = text => { const m = el('fehler'); m.textContent = text; m.hidden = !text; };
const STATUS = { neu: ['Neu', 'gut', 'haken'], doppelt: ['Gibt es schon', 'warn', 'achtung'] };
const ART = { einnahme: 'Einnahme', ausgabe: 'Ausgabe' };

function zeigeErgebnis(daten, geschrieben) {
  const kopf = geschrieben
    ? `${daten.angelegt} Buchungen gespeichert, ${daten.uebersprungen} übersprungen.`
    : `Vorschau, nichts gespeichert: ${daten.zeilen.length} Zeilen, davon ${daten.zeilen.filter(z => z.status === 'neu').length} neu. Einnahmen ${euro(daten.summeEinnahmenCent)}, Ausgaben ${euro(daten.summeAusgabenCent)} (nur die neuen).`;
  const tabelle = h('div', { klasse: 'tabelle-huelle' }, h('table', {},
    h('thead', {}, h('tr', {}, ['Zeile', 'Datum', 'Art', 'Kategorie', 'Betrag', 'Status'].map(t => h('th', { scope: 'col' }, t)))),
    h('tbody', {}, daten.zeilen.map(z => h('tr', {}, h('td', {}, String(z.zeile)), h('td', {}, datum(z.datum)), h('td', {}, ART[z.art]), h('td', {}, z.kategorie), h('td', { klasse: 'zahl' }, euro(z.betragCent)),
      h('td', {}, h('span', { klasse: 'chip ' + STATUS[z.status][1] }, symbol(STATUS[z.status][2]), STATUS[z.status][0])))))));
  el('ergebnis').replaceChildren(h('p', { klasse: 'klein' }, kopf), tabelle);
}

function zeigeFehler(r) {
  const f = r.daten && r.daten.fehler;
  if (r.status === 403) { meldung('Dafür ist die Rolle „buero“ nötig.'); return; }
  if (!f) { meldung('Das hat nicht geklappt.'); return; }
  meldung('');
  el('ergebnis').replaceChildren(h('p', { klasse: 'klein' }, f.nachricht), f.details ? h('ul', { klasse: 'fehlerliste' }, f.details.map(d => h('li', {}, d))) : null);
}

async function los(nurPruefen) {
  const csv = el('csv').value;
  if (!csv.trim()) { meldung('Bitte erst eine Datei wählen oder Text einfügen.'); return; }
  meldung('');
  const r = await api('POST', `/auftraege/${el('auftrag').value}/buchungen/import`, { csv, nurPruefen, doppelte: el('ueberspringen').checked ? 'ueberspringen' : 'ablehnen' });
  if (r.status === 401) { location.replace('/login.html'); return; }
  if (r.ok) { zeigeErgebnis(r.daten, !nurPruefen); if (!nurPruefen) el('csv').value = ''; } else zeigeFehler(r);
}

async function beginne() {
  const s = await api('GET', '/sitzung');
  if (s.status === 401) { location.replace('/login.html'); return; }
  if (s.ok) el('wer').textContent = `${s.daten.name} (${s.daten.rolle})`;
  el('abmelden').addEventListener('click', async () => { await api('DELETE', '/sitzung'); location.replace('/login.html'); });
  const a = await api('GET', '/auftraege?limit=200');
  if (!a.ok) { meldung('Die Aufträge konnten nicht geladen werden.'); return; }
  el('auftrag').replaceChildren(...a.daten.items.map(x => h('option', { value: String(x.id) }, `Nr. ${x.id}: ${x.titel}`)));
  el('datei').addEventListener('change', async e => {
    const f = e.target.files[0];
    if (!f) return;
    if (f.size > 2000000) { meldung('Die Datei ist größer als 2 MB.'); return; }
    el('csv').value = await f.text();
  });
  el('vorschau').addEventListener('click', () => los(true));
  el('importieren').addEventListener('click', () => los(false));
}
beginne();
