'use strict';
/*
  E-Mails lesen, sortieren und Kontaktdaten ausziehen. Rein: kein Netz, kein Dateizugriff, keine Uhr.

  Grundsatz: Es wird nichts erfunden. Aus einer Mail werden nur Angaben übernommen, die dort wirklich stehen
  (Absendername und -adresse aus dem Kopf, Telefonnummer aus dem Text). Alles andere bleibt leer und wird
  später per Rückfrage erfragt.

  Die Sortierung ist eine einfache Wortliste mit Punkten, keine KI. Die Wörter und Punkte sind ANNAHMEN.
  Eine Mail landet nie automatisch im Papierkorb: "sonstiges" und "unklar" warten auf einen Menschen.
*/
const MAX_TEXT = 100000;

/* ---------- Mail lesen (.eml / Rohtext) ---------- */
function dekodiereBytes(bytes, zeichensatz) {
  let satz = (zeichensatz || 'utf-8').trim().toLowerCase().replace(/^"|"$/g, '');
  if (satz === 'us-ascii' || satz === 'ascii') satz = 'utf-8';
  try { return new TextDecoder(satz).decode(bytes); } catch { return new TextDecoder('utf-8').decode(bytes); }
}

function quotedPrintableBytes(text) {
  const ohneUmbruch = text.replace(/=\r?\n/g, '');
  const bytes = [];
  for (let i = 0; i < ohneUmbruch.length; i++) {
    const c = ohneUmbruch[i];
    if (c === '=' && /^[0-9A-Fa-f]{2}$/.test(ohneUmbruch.slice(i + 1, i + 3))) { bytes.push(parseInt(ohneUmbruch.slice(i + 1, i + 3), 16)); i += 2; }
    else for (const b of Buffer.from(c, 'utf8')) bytes.push(b);
  }
  return Uint8Array.from(bytes);
}

/* Kopfzeilen: Fortsetzungszeilen zusammenziehen, Namen klein. Gibt { kopf: Map, rest } zurück. */
function trenneKopf(roh) {
  const text = roh.replace(/\r\n/g, '\n').replace(/\r/g, '\n');
  const m = /\n\n/.exec(text);
  const kopfText = m ? text.slice(0, m.index) : text;
  const rest = m ? text.slice(m.index + 2) : '';
  const zeilen = [];
  for (const z of kopfText.split('\n')) {
    if (/^[ \t]/.test(z) && zeilen.length) zeilen[zeilen.length - 1] += ' ' + z.trim();
    else zeilen.push(z);
  }
  const kopf = new Map();
  for (const z of zeilen) {
    const i = z.indexOf(':');
    if (i < 1 || /\s/.test(z.slice(0, i))) continue;
    const name = z.slice(0, i).toLowerCase();
    if (!kopf.has(name)) kopf.set(name, z.slice(i + 1).trim());
  }
  return { kopf, rest };
}

/* Kopfwerte mit =?UTF-8?Q?...?= oder =?...?B?...?= (RFC 2047) */
function dekodiereKopfwert(wert) {
  const ohneLeerraum = wert.replace(/(\?=)\s+(=\?)/g, '$1$2');
  return ohneLeerraum.replace(/=\?([^?]+)\?([bBqQ])\?([^?]*)\?=/g, (_, satz, art, daten) => {
    const bytes = art.toLowerCase() === 'b'
      ? Uint8Array.from(Buffer.from(daten, 'base64'))
      : quotedPrintableBytes(daten.replace(/_/g, ' '));
    return dekodiereBytes(bytes, satz);
  });
}

function parameter(wert, name) {
  const m = new RegExp(`${name}\\s*=\\s*(?:"([^"]*)"|([^;\\s]+))`, 'i').exec(wert || '');
  return m ? (m[1] !== undefined ? m[1] : m[2]) : null;
}

/* "Name" <a@b.de>, Name <a@b.de> oder a@b.de */
function leseAbsender(wert) {
  if (!wert) return { name: null, email: null };
  const dek = dekodiereKopfwert(wert);
  const m = /^(.*?)<([^<>\s]+@[^<>\s]+)>/.exec(dek);
  if (m) {
    const name = m[1].trim().replace(/^"(.*)"$/, '$1').trim();
    return { name: name || null, email: m[2].trim() };
  }
  const e = /([^\s<>"]+@[^\s<>"]+)/.exec(dek);
  return { name: null, email: e ? e[1] : null };
}

const ENTITAETEN = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', auml: 'ä', ouml: 'ö', uuml: 'ü', Auml: 'Ä', Ouml: 'Ö', Uuml: 'Ü', szlig: 'ß' };
function htmlZuText(html) {
  return html
    .replace(/<(script|style)[\s\S]*?<\/\1>/gi, '')
    .replace(/<br\s*\/?>|<\/(p|div|tr|li|h[1-6])>/gi, '\n')
    .replace(/<[^>]+>/g, '')
    .replace(/&(#\d+|#x[0-9a-f]+|[a-z]+);/gi, (g, e) => {
      if (e[0] === '#') { const n = e[1].toLowerCase() === 'x' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10); return n > 0 && n < 0x110000 ? String.fromCodePoint(n) : g; }
      return Object.hasOwn(ENTITAETEN, e) ? ENTITAETEN[e] : g;
    });
}

function dekodiereTeil(kopf, rest) {
  const art = (kopf.get('content-transfer-encoding') || '7bit').trim().toLowerCase();
  const satz = parameter(kopf.get('content-type'), 'charset');
  let bytes;
  if (art === 'base64') bytes = Uint8Array.from(Buffer.from(rest.replace(/\s+/g, ''), 'base64'));
  else if (art === 'quoted-printable') bytes = quotedPrintableBytes(rest);
  else bytes = Uint8Array.from(Buffer.from(rest, 'utf8'));
  /* 7bit/8bit-Text wurde schon als Text gelesen, deshalb hier nur noch zurück in Text wandeln */
  return art === 'base64' || art === 'quoted-printable' ? dekodiereBytes(bytes, satz) : rest;
}

/* Sucht den ersten lesbaren Text. Gibt { text, html } zurück. */
function sammleText(kopf, rest, tiefe = 0) {
  const typ = (kopf.get('content-type') || 'text/plain').split(';')[0].trim().toLowerCase();
  const dispo = (kopf.get('content-disposition') || '').toLowerCase();
  if (dispo.startsWith('attachment')) return { text: null, html: null };
  if (typ.startsWith('multipart/') && tiefe < 5) {
    const grenze = parameter(kopf.get('content-type'), 'boundary');
    if (!grenze) return { text: null, html: null };
    const teile = rest.split('--' + grenze).slice(1).filter(t => !t.startsWith('--'));
    let ergebnis = { text: null, html: null };
    for (const t of teile) {
      const { kopf: k, rest: r } = trenneKopf(t.replace(/^\n/, ''));
      const x = sammleText(k, r, tiefe + 1);
      if (ergebnis.text === null && x.text !== null) ergebnis.text = x.text;
      if (ergebnis.html === null && x.html !== null) ergebnis.html = x.html;
    }
    return ergebnis;
  }
  if (typ === 'text/plain') return { text: dekodiereTeil(kopf, rest), html: null };
  if (typ === 'text/html') return { text: null, html: dekodiereTeil(kopf, rest) };
  return { text: null, html: null };
}

const sauber = s => s.replace(/\r\n?/g, '\n').replace(/[ \t]+\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim();

/*
  Liest eine Mail im Rohformat. Gibt { ok: true, mail: { nachrichtenId, vonName, vonEmail, betreff, datum, text } }
  oder { ok: false, fehler }.
*/
function leseEml(roh) {
  if (typeof roh !== 'string' || roh.trim() === '') return { ok: false, fehler: 'Die Mail ist leer.' };
  const { kopf, rest } = trenneKopf(roh);
  if (!kopf.has('from') && !kopf.has('subject') && !kopf.has('content-type')) return { ok: false, fehler: 'Das ist keine Mail im Rohformat (es fehlen Von, Betreff und Inhaltstyp).' };
  const abs = leseAbsender(kopf.get('from'));
  const { text, html } = sammleText(kopf, rest);
  const koerper = text !== null ? text : html !== null ? htmlZuText(html) : '';
  const id = (kopf.get('message-id') || '').replace(/^<|>$/g, '').trim();
  return {
    ok: true,
    mail: {
      nachrichtenId: id || null, vonName: abs.name, vonEmail: abs.email,
      betreff: kopf.has('subject') ? sauber(dekodiereKopfwert(kopf.get('subject'))) : null,
      datum: kopf.get('date') || null,
      text: sauber(koerper).slice(0, MAX_TEXT)
    }
  };
}

/* Eingefügter Text: Mail mit Kopfzeilen (Von:/From:, Betreff:/Subject:) oder nur Fließtext. */
function leseEingefuegt(text) {
  if (typeof text !== 'string' || text.trim() === '') return { ok: false, fehler: 'Der Text ist leer.' };
  const kopfTeil = text.replace(/\r\n?/g, '\n').split('\n\n')[0];
  if (/^(From|Subject|Message-ID|Content-Type|MIME-Version):/im.test(kopfTeil)) return leseEml(text);
  return { ok: true, mail: { nachrichtenId: null, vonName: null, vonEmail: null, betreff: null, datum: null, text: sauber(text).slice(0, MAX_TEXT) } };
}

/* ---------- Sortieren ---------- */
const POSITIV = [
  ['streichen', 2], ['anstrich', 2], ['malerarbeit', 2], ['maler', 1], ['malen', 1], ['tapezier', 2], ['tapete', 1], ['renovier', 2], ['sanier', 1],
  ['fassade', 2], ['lackier', 2], ['spachtel', 1], ['grundier', 1], ['wand', 1], ['wände', 1], ['decke', 1], ['zimmer', 1], ['wohnung', 1], ['haus', 1],
  ['treppenhaus', 1], ['angebot', 2], ['kostenvoranschlag', 2], ['kostenschätzung', 2]
];
const NEGATIV = [
  ['rechnung', 3], ['mahnung', 3], ['zahlungserinnerung', 3], ['newsletter', 3], ['abmelden', 3], ['unsubscribe', 3], ['werbung', 3],
  ['gewinnspiel', 3], ['lieferschein', 3], ['bestellbestätigung', 3], ['sendungsverfolgung', 3], ['passwort', 3], ['kontoauszug', 3], ['out of office', 3], ['abwesenheitsnotiz', 3]
];
const FLAECHE = /\d+(?:[.,]\d+)?\s?(?:m²|m2|qm|quadratmeter)/iu;
const AUTOMAT = /(?:^|[._-])(?:no-?reply|noreply|newsletter|mailer-daemon|postmaster)(?:[._@-]|$)/i;
const SCHWELLE_ANFRAGE = 4;

function enthaelt(text, wort) {
  return new RegExp(`(?<![\\p{L}\\p{N}_])${wort.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}`, 'u').test(text);
}

/*
  Gibt { klasse: 'anfrage' | 'unklar' | 'sonstiges', punkte, gruende } zurück.
  anfrage: mindestens 4 Punkte und kein Gegenhinweis. sonstiges: höchstens 0 Punkte. Dazwischen: unklar.
*/
function sortiere({ betreff, text, vonEmail }) {
  const alles = `${betreff || ''}\n${text || ''}`.toLowerCase();
  let plus = 0;
  let minus = 0;
  const gruende = [];
  for (const [wort, p] of POSITIV) if (enthaelt(alles, wort)) { plus += p; gruende.push(`+${p} Wort "${wort}"`); }
  if (FLAECHE.test(alles)) { plus += 3; gruende.push('+3 Flächenangabe (m²)'); }
  for (const [wort, p] of NEGATIV) if (enthaelt(alles, wort)) { minus += p; gruende.push(`-${p} Wort "${wort}"`); }
  if (vonEmail && AUTOMAT.test(vonEmail.split('@')[0] + '@')) { minus += 3; gruende.push('-3 Absender sieht automatisch aus'); }
  const punkte = plus - minus;
  const klasse = punkte >= SCHWELLE_ANFRAGE && minus === 0 ? 'anfrage' : punkte <= 0 ? 'sonstiges' : 'unklar';
  return { klasse, punkte, gruende };
}

/* ---------- Kontaktdaten ---------- */
const TELEFON = /(?:\+49|0049|0)[\d ()/.-]{6,18}\d/g;

/* Nur was wirklich dasteht: Name und Adresse aus dem Absender, Telefonnummer aus dem Text. */
function ziehKontaktAus({ vonName, vonEmail, text }) {
  const kunde = {};
  if (vonName) kunde.name = vonName;
  if (vonEmail) kunde.email = vonEmail;
  for (const m of (text || '').matchAll(TELEFON)) {
    const ziffern = m[0].replace(/\D/g, '');
    if (ziffern.length >= 8 && ziffern.length <= 15) { kunde.telefon = m[0].trim(); break; }
  }
  return kunde;
}

module.exports = { MAX_TEXT, SCHWELLE_ANFRAGE, leseEml, leseEingefuegt, sortiere, ziehKontaktAus, htmlZuText, dekodiereKopfwert };
