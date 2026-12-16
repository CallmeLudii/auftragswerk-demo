import { api } from '/api.js';
import { h, symbol, tippFuer } from '/bausteine.js';

/* Eignung für Außenarbeiten: immer Symbol, Farbe und Wort zusammen */
export const BEWERTUNG = {
  gut: ['Gut', 'gut', 'haken'],
  eingeschraenkt: ['Eingeschränkt', 'warn', 'achtung'],
  ungeeignet: ['Ungeeignet', 'kritisch', 'kreuz'],
  unbekannt: ['Unbekannt', '', 'uhr']
};

export function bewertungChip(tag) {
  const [text, art, sym] = BEWERTUNG[tag.bewertung];
  const chip = h('span', { klasse: 'chip' + (art ? ' ' + art : ''), tabindex: '0' }, symbol(sym), text);
  tippFuer(chip, () => `${tag.gruende.length ? tag.gruende.join('\n') : 'Keine Einschränkung zur Arbeitszeit'}`);
  return chip;
}

const zahl = (v, einheit) => (v === null ? '–' : `${String(v).replace('.', ',')} ${einheit}`);
export const tagKurz = datum => new Date(datum + 'T12:00:00').toLocaleDateString('de-DE', { weekday: 'short', day: '2-digit', month: '2-digit' });

/* Lädt die Vorhersage. Gibt { daten } oder { fehler: Text } zurück. */
export async function ladeWetter() {
  try {
    const r = await api('GET', '/wetter');
    if (r.ok) return { daten: r.daten };
    if (r.status === 404) return { fehler: 'Für das Wetter ist noch kein Ort eingestellt (config.json, Eintrag "wetter").' };
    if (r.status === 503) return { fehler: 'Die Wetterquelle ist gerade nicht erreichbar.' };
    if (r.status === 401) { location.replace('/login.html'); return { fehler: '' }; }
    return { fehler: 'Das Wetter konnte nicht geladen werden.' };
  } catch {
    return { fehler: 'Das Wetter konnte nicht geladen werden.' };
  }
}

/* Karte fürs Dashboard */
export function wetterKarte() {
  const karte = h('section', { klasse: 'karte' }, h('h2', {}, 'Wetter'), h('p', { klasse: 'unter' }, 'Wird geladen …'));
  ladeWetter().then(({ daten, fehler }) => {
    const unter = karte.querySelector('.unter');
    if (fehler !== undefined) { unter.textContent = fehler; return; }
    unter.textContent = `${daten.ort}, Eignung für Außenarbeiten ${daten.arbeitszeit.replace(' bis ', '–')} Uhr`;
    const liste = h('ul', { klasse: 'liste wetterliste' }, daten.tage.map(t => h('li', {},
      h('div', { klasse: 'kopfzeile' }, h('span', { klasse: 'titel' }, tagKurz(t.datum)), bewertungChip(t)),
      h('div', { klasse: 'klein' }, `${zahl(t.tempMinC, '°C').replace(' °C', '')} bis ${zahl(t.tempMaxC, '°C')} · Regen ${String(t.niederschlagMm).replace('.', ',')} mm · Böen ${zahl(t.boeMaxKmh, 'km/h')}`))));
    karte.append(liste);
    if (daten.veraltet) karte.append(h('p', { klasse: 'klein' }, chipVeraltet(daten)));
    karte.append(h('p', { klasse: 'klein quelle' }, `Quelle: ${daten.quelle}. ${daten.hinweis}`));
  });
  return karte;
}
const chipVeraltet = d => h('span', { klasse: 'chip warn' }, symbol('achtung'), `Veraltet, Stand ${new Date(d.abgerufenAm).toLocaleString('de-DE', { dateStyle: 'short', timeStyle: 'short' })}`);
