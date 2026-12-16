import { api, datum } from '/api.js';
import { h, symbol } from '/bausteine.js';

const el = id => document.getElementById(id);
const KLASSE = { anfrage: ['Anfrage', 'gut', 'haken'], unklar: ['Unklar', 'warn', 'achtung'], sonstiges: ['Sonstiges', '', 'punkt'] };
const STATUS = { neu: ['Neu', 'info', 'punkt'], uebernommen: ['Übernommen', 'gut', 'haken'], verworfen: ['Verworfen', '', 'kreuz'] };
const FILTER = [['', 'Alle'], ['neu', 'Neu'], ['uebernommen', 'Übernommen'], ['verworfen', 'Verworfen']];
let filter = 'neu';

/* Knöpfe mit addEventListener, nicht mit onclick-Attribut (die Inhaltsrichtlinie erlaubt keine Inline-Skripte) */
function knopf(text, klasse, fn) {
  const b = h('button', { klasse: 'knopf' + (klasse ? ' ' + klasse : ''), type: 'button' }, text);
  b.addEventListener('click', fn);
  return b;
}
const chip = ([text, art, sym]) => h('span', { klasse: 'chip' + (art ? ' ' + art : '') }, symbol(sym), text);
const zeit = iso => new Date(iso).toLocaleString('de-DE', { dateStyle: 'short', timeStyle: 'short' });

function meldung(text) { const m = el('fehler'); m.textContent = text; m.hidden = !text; }

async function aktion(pfad) {
  const r = await api('POST', pfad);
  if (r.status === 401) { location.replace('/login.html'); return; }
  if (r.status === 403) meldung('Dafür fehlt diesem Zugang die Rolle „erfassen“.');
  else if (!r.ok) meldung(r.daten && r.daten.fehler ? r.daten.fehler.nachricht : 'Das hat nicht geklappt.');
  else meldung('');
  await laden();
}

function karte(e) {
  const von = e.vonName || e.vonEmail || 'Absender unbekannt';
  const kunde = Object.entries(e.kunde).map(([k, v]) => `${{ name: 'Name', email: 'E-Mail', telefon: 'Telefon' }[k]}: ${v}`).join(' · ');
  const knoepfe = e.status === 'neu'
    ? h('div', { klasse: 'werkzeuge' },
      knopf('Als Anfrage übernehmen', 'primaer', () => aktion(`/posteingang/${e.id}/uebernehmen`)),
      knopf('Verwerfen', '', () => aktion(`/posteingang/${e.id}/verwerfen`)))
    : e.anfrageId ? h('p', { klasse: 'klein' }, `Angelegt als Anfrage Nr. ${e.anfrageId}.`) : null;
  return h('li', { klasse: 'mail' },
    h('div', { klasse: 'kopfzeile' }, h('span', { klasse: 'titel' }, e.betreff || '(ohne Betreff)'), h('span', { klasse: 'chips' }, chip(KLASSE[e.klasse]), chip(STATUS[e.status]))),
    h('div', { klasse: 'klein' }, `${von} · ${zeit(e.eingangAm)} · ${{ webhook: 'automatisch (n8n)', einfuegen: 'eingefügt', eml: 'Datei' }[e.quelle]}`),
    h('details', {}, h('summary', {}, 'Text und Sortierung ansehen'),
      h('pre', { klasse: 'mailtext' }, e.text),
      kunde ? h('p', { klasse: 'klein' }, `Gefunden: ${kunde}`) : h('p', { klasse: 'klein' }, 'Keine Kontaktdaten gefunden.'),
      h('p', { klasse: 'klein' }, `Punkte ${e.punkte}: ${e.gruende.length ? e.gruende.join(', ') : 'keine Treffer'}`)),
    knoepfe);
}

async function laden() {
  const r = await api('GET', '/posteingang' + (filter ? `?status=${filter}` : '') + (filter ? '&' : '?') + 'limit=200');
  if (r.status === 401) { location.replace('/login.html'); return; }
  if (!r.ok) { meldung('Der Posteingang konnte nicht geladen werden. Bitte die Seite neu laden.'); return; }
  const { items, gesamt } = r.daten;
  el('anzahl').textContent = `${gesamt} ${gesamt === 1 ? 'Mail' : 'Mails'}`;
  el('filter').replaceChildren(...FILTER.map(([wert, text]) => { const b = knopf(text, wert === filter ? 'primaer' : '', () => { filter = wert; laden(); }); b.setAttribute('aria-pressed', String(wert === filter)); return b; }));
  el('inhalt').replaceChildren(items.length ? h('ul', { klasse: 'liste maillisten' }, items.map(karte)) : h('p', { klasse: 'leer' }, 'Keine Mails in dieser Ansicht.'));
}

async function beginne() {
  const s = await api('GET', '/sitzung');
  if (s.status === 401) { location.replace('/login.html'); return; }
  if (s.ok) el('wer').textContent = `${s.daten.name} (${s.daten.rolle})`;
  el('abmelden').addEventListener('click', async () => { await api('DELETE', '/sitzung'); location.replace('/login.html'); });
  el('einfuegen').addEventListener('click', async () => {
    const text = el('neuText').value;
    if (!text.trim()) { el('einfuegenInfo').textContent = 'Bitte erst Text einfügen.'; return; }
    const r = await api('POST', '/posteingang', { text });
    if (r.status === 403) { meldung('Dafür fehlt diesem Zugang die Rolle „erfassen“.'); return; }
    if (!r.ok) { meldung(r.daten && r.daten.fehler ? r.daten.fehler.nachricht : 'Das hat nicht geklappt.'); return; }
    meldung('');
    el('neuText').value = '';
    el('einfuegenInfo').textContent = r.status === 200 ? 'Diese Mail war schon im Posteingang.' : `Sortiert als „${KLASSE[r.daten.klasse][0]}“.`;
    filter = 'neu';
    await laden();
  });
  await laden();
}
beginne();
