/* Kleine Bausteine: Elemente bauen (Texte werden nie als HTML gedeutet), Symbole, Balken, Ring, Tooltip. */
const SVG = 'http://www.w3.org/2000/svg';

export function h(tag, attribute = {}, ...kinder) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attribute)) {
    if (v === undefined || v === null || v === false) continue;
    if (k === 'klasse') el.className = v;
    else el.setAttribute(k, v === true ? '' : v);
  }
  for (const k of kinder.flat()) if (k !== null && k !== undefined && k !== false) el.append(k);
  return el;
}

export function svg(tag, attribute = {}, ...kinder) {
  const el = document.createElementNS(SVG, tag);
  for (const [k, v] of Object.entries(attribute)) el.setAttribute(k, v);
  for (const k of kinder.flat()) if (k) el.append(k);
  return el;
}

/* Symbole (24x24, Linien). Nur zur Unterstützung, das Wort steht immer daneben. */
const SYMBOLE = {
  haken: 'M5 12.5l4.5 4.5L19 7.5',
  uhr: 'M12 7v5l3 2M12 3a9 9 0 100 18 9 9 0 000-18z',
  kreuz: 'M6 6l12 12M18 6L6 18',
  achtung: 'M12 4l9 16H3L12 4zM12 10v4M12 17.5v.01',
  wolke: 'M7 18a4 4 0 01-.5-7.97A5.5 5.5 0 0117 9.5a4.25 4.25 0 011 8.4V18H7z',
  punkt: 'M12 9a3 3 0 100 6 3 3 0 000-6z'
};
export function symbol(name) {
  return svg('svg', { viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', 'stroke-width': '2.2', 'stroke-linecap': 'round', 'stroke-linejoin': 'round', 'aria-hidden': 'true', focusable: 'false' },
    svg('path', { d: SYMBOLE[name] }));
}

/* Tooltip: ein gemeinsames Element. Mit Maus und mit Tastatur-Fokus erreichbar. */
let tippEl = null;
export function tippFuer(el, text) {
  if (!tippEl) { tippEl = h('div', { klasse: 'tipp', role: 'tooltip' }); document.body.append(tippEl); }
  const zeige = e => {
    tippEl.textContent = typeof text === 'function' ? text() : text;
    const r = el.getBoundingClientRect();
    const x = e && e.clientX !== undefined && e.type !== 'focus' ? e.clientX : r.left + r.width / 2;
    const y = e && e.clientY !== undefined && e.type !== 'focus' ? e.clientY : r.top;
    tippEl.style.setProperty('left', Math.max(8, Math.min(window.innerWidth - 220, x + 12)) + 'px');
    tippEl.style.setProperty('top', Math.max(8, y - 36) + 'px');
    tippEl.classList.add('an');
  };
  const weg = () => tippEl.classList.remove('an');
  el.addEventListener('mouseenter', zeige);
  el.addEventListener('mousemove', zeige);
  el.addEventListener('mouseleave', weg);
  el.addEventListener('focus', zeige);
  el.addEventListener('blur', weg);
}

/* Balken: Name links, Zahl rechts, darunter die Spur. anteil = 0 bis 100. */
export function balken(name, zahlText, anteil, { zweiteFarbe = false, dick = false, tipp } = {}) {
  const fuell = h('span', { klasse: zweiteFarbe ? 'zwei-farbe' : '' });
  fuell.style.setProperty('--w', String(Math.max(0, Math.min(100, anteil))));
  const spur = h('div', { klasse: 'spur' + (dick ? ' dick' : ''), role: 'img', 'aria-label': `${name}: ${zahlText}`, tabindex: tipp ? '0' : false }, fuell);
  if (tipp) tippFuer(spur, tipp);
  return h('div', { klasse: 'balken' }, h('div', { klasse: 'zeile' }, h('span', {}, name), h('span', { klasse: 'zahl' }, zahlText)), spur);
}

/* Ringdiagramm: Segmente mit 2 Einheiten Lücke, Gesamtzahl in der Mitte. teile: [{name, wert, farbe}] */
function bogen(cx, cy, R, r, a0, a1) {
  const p = (rad, a) => [cx + rad * Math.cos(a), cy + rad * Math.sin(a)];
  const gross = a1 - a0 > Math.PI ? 1 : 0;
  const [x0, y0] = p(R, a0), [x1, y1] = p(R, a1), [x2, y2] = p(r, a1), [x3, y3] = p(r, a0);
  return `M${x0} ${y0}A${R} ${R} 0 ${gross} 1 ${x1} ${y1}L${x2} ${y2}A${r} ${r} 0 ${gross} 0 ${x3} ${y3}Z`;
}
export function ring(teile, gesamtName, beschreibung) {
  const R = 56, r = 38, cx = 60, cy = 60, lueckeRad = 2 / R;
  const summe = teile.reduce((s, t) => s + t.wert, 0);
  const wurzel = svg('svg', { viewBox: '0 0 120 120', klasse: 'ring', role: 'img', 'aria-label': beschreibung });
  wurzel.setAttribute('class', 'ring');
  if (summe === 0) {
    wurzel.append(svg('path', { d: `M${cx - R} ${cy}a${R} ${R} 0 1 0 ${2 * R} 0a${R} ${R} 0 1 0 ${-2 * R} 0zM${cx - r} ${cy}a${r} ${r} 0 1 1 ${2 * r} 0a${r} ${r} 0 1 1 ${-2 * r} 0z`, fill: '#eceff3', 'fill-rule': 'evenodd' }));
  } else {
    let winkel = -Math.PI / 2;
    const sichtbar = teile.filter(t => t.wert > 0);
    for (const t of sichtbar) {
      const breite = (t.wert / summe) * 2 * Math.PI;
      let pfad;
      if (sichtbar.length === 1) {
        pfad = `M${cx - R} ${cy}a${R} ${R} 0 1 0 ${2 * R} 0a${R} ${R} 0 1 0 ${-2 * R} 0zM${cx - r} ${cy}a${r} ${r} 0 1 1 ${2 * r} 0a${r} ${r} 0 1 1 ${-2 * r} 0z`;
      } else {
        const l = Math.min(lueckeRad, breite / 3);
        pfad = bogen(cx, cy, R, r, winkel + l / 2, winkel + breite - l / 2);
      }
      const seg = svg('path', { d: pfad, fill: t.farbe, 'fill-rule': 'evenodd', klasse: 'segment', tabindex: '0', role: 'img', 'aria-label': `${t.name}: ${t.wert}` });
      seg.setAttribute('class', 'segment');
      tippFuer(seg, `${t.name}: ${t.wert} von ${summe}`);
      wurzel.append(seg);
      winkel += breite;
    }
  }
  const zahl = svg('text', { x: cx, y: cy + 4, 'text-anchor': 'middle', klasse: 'gesamt' });
  zahl.setAttribute('class', 'gesamt');
  zahl.textContent = String(summe);
  const name = svg('text', { x: cx, y: cy + 17, 'text-anchor': 'middle' });
  name.setAttribute('class', 'gesamt-name');
  name.textContent = gesamtName;
  wurzel.append(zahl, name);
  return wurzel;
}
