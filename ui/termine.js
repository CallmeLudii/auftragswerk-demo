import { api, datum } from '/api.js';
import { h, tippFuer } from '/bausteine.js';
import { ladeWetter, bewertungChip } from '/wetter.js';

const TAGE = ['Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa', 'So'];
const el = id => document.getElementById(id);
const pad = n => String(n).padStart(2, '0');
const tagText = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;

/* Montag der Woche, in der Tag d liegt (Ortszeit des Browsers) */
function montag(d) {
  const m = new Date(d.getFullYear(), d.getMonth(), d.getDate());
  m.setDate(m.getDate() - ((m.getDay() + 6) % 7));
  return m;
}
let start = montag(new Date());

function tage() {
  return Array.from({ length: 7 }, (_, i) => { const d = new Date(start); d.setDate(d.getDate() + i); return d; });
}

function zelle(termine, tag) {
  const td = h('td', { klasse: 'tag-zelle' });
  for (const t of termine) {
    /* Termin kann über Mitternacht gehen: in jeder Tageszelle zeigen, die er berührt */
    const von = t.beginn.slice(0, 10) === tag ? t.beginn.slice(11) : '00:00';
    const bis = t.ende.slice(0, 10) === tag ? t.ende.slice(11) : '24:00';
    const chip = h('div', { klasse: 'termin', tabindex: '0' }, h('span', { klasse: 'zeit' }, `${von}–${bis}`), h('span', { klasse: 'tt' }, t.titel));
    tippFuer(chip, () => `${t.titel}\n${t.auftragTitel}${t.einsatzOrt ? ', ' + t.einsatzOrt : ''}\n${t.personen.map(p => p.name).join(', ') || 'Niemand zugewiesen'}`);
    td.append(chip);
  }
  return td;
}

function zeichne(personen, termine, wetter) {
  const tl = tage();
  const heute = tagText(new Date());
  const tageTexte = tl.map(tagText);
  const beruehrt = (t, tag) => t.beginn.slice(0, 10) <= tag && t.ende.slice(0, 10) >= tag && !(t.ende.slice(0, 10) === tag && t.ende.slice(11) === '00:00' && t.beginn.slice(0, 10) !== tag);

  const mitTermin = new Set(termine.flatMap(t => t.personen.map(p => p.id)));
  const zeilen = personen.filter(p => p.aktiv || mitTermin.has(p.id)).map(p => ({ name: p.name, sub: p.rolle || (p.aktiv ? '' : 'nicht aktiv'), filter: t => t.personen.some(q => q.id === p.id) }));
  const ohne = termine.filter(t => t.personen.length === 0);
  if (ohne.length) zeilen.push({ name: 'Ohne Person', sub: 'noch niemand zugewiesen', filter: t => t.personen.length === 0 });

  const kopf = h('tr', {}, h('th', { scope: 'col', klasse: 'person-kopf' }, 'Person'),
    tl.map((d, i) => h('th', { scope: 'col', klasse: tageTexte[i] === heute ? 'heute' : '' }, `${TAGE[i]} ${pad(d.getDate())}.${pad(d.getMonth() + 1)}.`)));
  const wetterZeile = wetter ? h('tr', { klasse: 'wetterzeile' }, h('th', { scope: 'row', klasse: 'person-kopf' }, h('div', { klasse: 'titel' }, 'Wetter'), h('div', { klasse: 'klein' }, `${wetter.ort}, Außenarbeit`)),
    tageTexte.map(tag => { const w = wetter.tage.find(x => x.datum === tag); return h('td', { klasse: 'tag-zelle' }, w ? bewertungChip(w) : null); })) : null;
  const koerper = [wetterZeile, ...zeilen.map(z => h('tr', {},
    h('th', { scope: 'row', klasse: 'person-kopf' }, h('div', { klasse: 'titel' }, z.name), z.sub ? h('div', { klasse: 'klein' }, z.sub) : null),
    tageTexte.map(tag => zelle(termine.filter(t => z.filter(t) && beruehrt(t, tag)), tag))))];

  const huelle = zeilen.length === 0
    ? h('p', { klasse: 'leer' }, 'Noch keine Personen angelegt.')
    : h('div', { klasse: 'tabelle-huelle plan' }, h('table', { klasse: 'wochenplan' }, h('caption', { klasse: 'nur-lesegeraet' }, 'Wochenplan nach Personen'), h('thead', {}, kopf), h('tbody', {}, koerper)));
  const anzahl = termine.length;
  el('inhalt').replaceChildren(h('section', { klasse: 'karte' }, huelle, anzahl === 0 ? h('p', { klasse: 'leer' }, 'In dieser Woche gibt es keine Termine.') : null));
  el('woche').textContent = `${datum(tageTexte[0])} bis ${datum(tageTexte[6])} · ${anzahl} ${anzahl === 1 ? 'Termin' : 'Termine'}`;
}

async function laden() {
  const von = tagText(start);
  const bisD = new Date(start); bisD.setDate(bisD.getDate() + 6);
  const bis = tagText(bisD);
  el('kalender').setAttribute('href', `/api/v1/kalender.ics?von=${von}&bis=${bis}`);
  const meldung = el('fehler');
  try {
    const [p, t, w] = await Promise.all([api('GET', '/personen'), api('GET', `/termine?von=${von}&bis=${bis}&limit=500`), ladeWetter()]);
    if (p.status === 401 || t.status === 401) { location.replace('/login.html'); return; }
    if (!p.ok || !t.ok) throw new Error('Fehler');
    meldung.hidden = true;
    zeichne(p.daten.items, t.daten.items, w.daten || null);
  } catch {
    meldung.textContent = 'Die Termine konnten nicht geladen werden. Bitte die Seite neu laden.';
    meldung.hidden = false;
  }
}

function woche(delta) { start = new Date(start.getFullYear(), start.getMonth(), start.getDate() + delta * 7); laden(); }

async function beginne() {
  const s = await api('GET', '/sitzung');
  if (s.status === 401) { location.replace('/login.html'); return; }
  if (s.ok) el('wer').textContent = `${s.daten.name} (${s.daten.rolle})`;
  el('zurueck').addEventListener('click', () => woche(-1));
  el('vor').addEventListener('click', () => woche(1));
  el('heute').addEventListener('click', () => { start = montag(new Date()); laden(); });
  el('abmelden').addEventListener('click', async () => { await api('DELETE', '/sitzung'); location.replace('/login.html'); });
  await laden();
}
beginne();
