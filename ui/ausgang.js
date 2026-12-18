import { api } from '/api.js';
import { h, symbol } from '/bausteine.js';

const el = id => document.getElementById(id);
const meldung = text => { const m = el('fehler'); m.textContent = text; m.hidden = !text; };
const STATUS = { offen: ['Wartet', 'warn', 'uhr'], gesendet: ['Gesendet', 'gut', 'haken'], aufgegeben: ['Aufgegeben', 'kritisch', 'kreuz'] };
const TYP = { webhook: 'Webhook', csv: 'CSV-Datei', test: 'Test (nur Arbeitsspeicher)' };
const zeit = iso => { const d = new Date(iso); return Number.isNaN(d.getTime()) ? iso : d.toLocaleString('de-DE', { dateStyle: 'short', timeStyle: 'medium' }); };
const chip = status => h('span', { klasse: 'chip ' + STATUS[status][1] }, symbol(STATUS[status][2]), STATUS[status][0]);
const tabelle = (kopf, zeilen) => h('div', { klasse: 'tabelle-huelle' }, h('table', {},
  h('thead', {}, h('tr', {}, kopf.map(t => h('th', { scope: 'col' }, t)))), h('tbody', {}, zeilen)));

function fehlerText(r, standard) {
  if (r.status === 401) { location.replace('/login.html'); return ''; }
  if (r.status === 403) return 'Dafür ist die Rolle „buero“ nötig.';
  return (r.daten && r.daten.fehler && r.daten.fehler.nachricht) || standard;
}

async function testSenden(name) {
  meldung('');
  const r = await api('POST', '/ausgang/test', { ziel: name });
  if (!r.ok) { meldung(fehlerText(r, 'Der Test hat nicht geklappt.')); return; }
  await lade();
}

async function erneut(id) {
  meldung('');
  const r = await api('POST', `/ausgang/lieferungen/${id}/erneut`);
  if (!r.ok) { meldung(fehlerText(r, 'Das hat nicht geklappt.')); return; }
  await lade();
}

function zeigeZiele(items) {
  if (!items.length) {
    el('ziele').replaceChildren(h('p', { klasse: 'klein' }, 'Es ist noch kein Ziel eingerichtet. Ziele trägst Du in config\\config.json unter „ausgang“ ein (Beispiel in der Anleitung, Phase 9). Ohne Ziel werden keine Ereignisse gesendet.'));
    return;
  }
  el('ziele').replaceChildren(tabelle(['Name', 'Art', 'Adresse', 'Ereignisse', ''], items.map(z => h('tr', {},
    h('td', {}, z.name), h('td', {}, TYP[z.typ] || z.typ), h('td', {}, z.adresse),
    h('td', {}, z.ereignisse.includes('*') ? 'alle' : z.ereignisse.join(', ')),
    h('td', {}, (() => { const b = h('button', { klasse: 'knopf', type: 'button' }, 'Test senden'); b.addEventListener('click', () => testSenden(z.name)); return b; })())))));
}

function zeigeLieferungen(d) {
  el('zaehler').replaceChildren(...['offen', 'gesendet', 'aufgegeben'].map(s => h('span', { klasse: 'chip ' + STATUS[s][1] }, symbol(STATUS[s][2]), `${STATUS[s][0]}: ${d.zaehler[s]}`)));
  if (!d.items.length) { el('liste').replaceChildren(h('p', { klasse: 'klein' }, 'Noch keine Lieferungen.')); return; }
  el('liste').replaceChildren(tabelle(['Nr.', 'Entstanden', 'Ereignis', 'Ziel', 'Status', 'Versuche', 'Hinweis', ''], d.items.map(l => h('tr', {},
    h('td', {}, String(l.id)), h('td', {}, zeit(l.erzeugtAm)), h('td', {}, l.ereignis), h('td', {}, l.ziel), h('td', {}, chip(l.status)), h('td', {}, String(l.versuche)),
    h('td', {}, l.status === 'offen' && l.naechsterVersuchAm ? `${l.letzterFehler ? l.letzterFehler + ' ' : ''}Nächster Versuch ${zeit(l.naechsterVersuchAm)}.` : (l.letzterFehler || '')),
    h('td', {}, l.status === 'aufgegeben' ? (() => { const b = h('button', { klasse: 'knopf', type: 'button' }, 'Erneut senden'); b.addEventListener('click', () => erneut(l.id)); return b; })() : null)))));
}

async function lade() {
  const [z, l] = await Promise.all([api('GET', '/ausgang/ziele'), api('GET', '/ausgang/lieferungen?limit=100')]);
  if (z.status === 401 || l.status === 401) { location.replace('/login.html'); return; }
  if (!z.ok || !l.ok) { meldung('Die Daten konnten nicht geladen werden.'); return; }
  zeigeZiele(z.daten.items);
  zeigeLieferungen(l.daten);
}

async function beginne() {
  const s = await api('GET', '/sitzung');
  if (s.status === 401) { location.replace('/login.html'); return; }
  if (s.ok) el('wer').textContent = `${s.daten.name} (${s.daten.rolle})`;
  el('abmelden').addEventListener('click', async () => { await api('DELETE', '/sitzung'); location.replace('/login.html'); });
  el('neu').addEventListener('click', lade);
  el('jetzt').addEventListener('click', async () => {
    meldung('');
    const r = await api('POST', '/ausgang/verarbeiten');
    if (!r.ok) { meldung(fehlerText(r, 'Das hat nicht geklappt.')); return; }
    await lade();
  });
  await lade();
}
beginne();
