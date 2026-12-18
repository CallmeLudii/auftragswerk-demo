'use strict';
/*
  HTTP-Schnittstelle, gebaut aus der OpenAPI-Datei (openapi/openapi.json):
  - Die Routen, Rollen und erlaubten Eingaben kommen aus der Datei. Was dort nicht steht, gibt es nicht.
  - Reihenfolge je Anfrage: Route finden, Inhalt lesen (höchstens 1 MiB), Anmeldung, Rolle, Parameter, Eingabe prüfen, Ablauf ausführen.
  - Optional (pruefeAntworten) wird jede Antwort gegen die Datei geprüft. Die Tests schalten das ein.
*/
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { pruefe, loeseAuf } = require('./schema-check');
const { ApiFehler } = require('./fehler');
const { baueHandlers } = require('./handlers');
const { erzeugeWetterDienst } = require('./wetter');
const { erzeugeAusgang } = require('./ausgang');
const { erzeugeSitzungen, leseCookie, COOKIE } = require('./sitzung');

const SPEC_PFAD = path.join(__dirname, '..', 'openapi', 'openapi.json');
const RANG = { oeffentlich: 0, lesen: 1, erfassen: 2, buero: 3, admin: 4 };
const METHODEN = ['get', 'post', 'put', 'patch', 'delete'];
const MAX_BODY = 1024 * 1024;
const UI_ORDNER = path.join(__dirname, '..', 'ui');
const MIME = { '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.svg': 'image/svg+xml' };
/* Keine Skripte, Stile oder Bilder von anderen Adressen, keine eingebetteten Skripte, keine Rahmen. */
const SCHUTZ = {
  'Content-Security-Policy': "default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self' data:; connect-src 'self'; font-src 'self'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'",
  'Referrer-Policy': 'no-referrer',
  'X-Content-Type-Options': 'nosniff',
  'Cache-Control': 'no-store'
};

const ladeSpec = () => JSON.parse(fs.readFileSync(SPEC_PFAD, 'utf8'));
const mitVerweis = (spec, o) => (o && o.$ref ? loeseAuf(spec, o.$ref) : o);

function baueRouten(spec) {
  const basis = spec.servers[0].url;
  const routen = [];
  for (const [pfad, item] of Object.entries(spec.paths)) {
    const namen = [];
    const muster = (basis + pfad).replace(/[.*+?^$()|[\]\\]/g, '\\$&').replace(/\{(\w+)\}/g, (_, n) => { namen.push(n); return '([^/]+)'; });
    const operationen = {};
    for (const m of METHODEN) {
      if (!item[m]) continue;
      const parameter = [...(item.parameters || []), ...(item[m].parameters || [])].map(p => mitVerweis(spec, p));
      operationen[m.toUpperCase()] = { ...item[m], methode: m.toUpperCase(), pfad, parameterListe: parameter };
    }
    routen.push({ re: new RegExp(`^${muster}$`), namen, operationen, pfad });
  }
  return routen;
}

function liesBody(req) {
  return new Promise((resolve, reject) => {
    const teile = [];
    let n = 0;
    req.on('data', c => {
      n += c.length;
      if (n <= MAX_BODY) teile.push(c); /* Zu großer Inhalt wird nicht gespeichert, nur bis zum Ende gelesen, damit die Antwort ankommt. */
    });
    req.on('end', () => {
      if (n > MAX_BODY) reject(new ApiFehler(413, 'zu_gross', 'Die Anfrage ist größer als 1 MiB.'));
      else resolve(Buffer.concat(teile).toString('utf8'));
    });
    req.on('error', reject);
  });
}

function findeZugang(config, token) {
  const h = crypto.createHash('sha256').update(token).digest();
  let treffer = null;
  for (const z of config.zugaenge) {
    if (crypto.timingSafeEqual(h, Buffer.from(z.tokenSha256, 'hex'))) treffer = z;
  }
  return treffer;
}

function leseParameter(op, params, query, spec) {
  const fehler = [];
  const werte = { params: {}, query: {} };
  for (const p of op.parameterListe) {
    const quelle = p.in === 'path' ? params : query;
    let w = quelle[p.name];
    if (w === undefined) {
      if (p.required) fehler.push(`${p.name}: fehlt`);
      continue;
    }
    const s = mitVerweis(spec, p.schema);
    const t = s.$ref ? mitVerweis(spec, s).type : s.type;
    if (t === 'integer') {
      if (!/^\d+$/.test(w)) { fehler.push(`${p.name}: ganze Zahl erwartet`); continue; }
      w = Number(w);
    }
    const f = pruefe(s, w, spec, p.name);
    if (f.length) fehler.push(...f); else werte[p.in === 'path' ? 'params' : 'query'][p.name] = w;
  }
  const erlaubt = new Set(op.parameterListe.filter(p => p.in === 'query').map(p => p.name));
  for (const k of Object.keys(query)) if (!erlaubt.has(k)) fehler.push(`${k}: unbekannter Parameter`);
  if (fehler.length) throw new ApiFehler(400, 'parameter_ungueltig', 'Die Parameter sind ungültig.', fehler);
  return werte;
}

/*
  createApp({ db, config, jetzt, pruefeAntworten, beobachter, log })
  Gibt { handle(req, res), spec, ausgang } zurück. handle ist für http.createServer gedacht.
*/
function createApp({ db, config, jetzt = () => new Date().toISOString(), uhr = Date.now, wetterQuelle = undefined, abrufen = fetch, ausgangAdapter = {}, uiOrdner = UI_ORDNER, pruefeAntworten = false, beobachter = null, log = null }) {
  const spec = ladeSpec();
  const routen = baueRouten(spec);
  const sitzungen = erzeugeSitzungen(uhr);
  const wetterDienst = erzeugeWetterDienst({ quelle: wetterQuelle, uhr });
  const ausgang = erzeugeAusgang({ db, config, jetzt, uhr, abrufen, adapter: ausgangAdapter, log });
  const handlers = baueHandlers({ db, jetzt, spec, sitzungen, config, findeZugang, wetterDienst, ausgang });
  for (const r of routen) for (const op of Object.values(r.operationen)) {
    if (typeof handlers[op.operationId] !== 'function') throw new Error(`Kein Ablauf für operationId "${op.operationId}".`);
  }

  function senden(res, status, body, extra = {}) {
    const text = body === undefined ? '' : JSON.stringify(body);
    res.writeHead(status, {
      'Content-Type': 'application/json; charset=utf-8',
      'Content-Length': Buffer.byteLength(text),
      ...SCHUTZ,
      ...extra
    });
    res.end(text);
  }

  /* Oberfläche: nur Dateien aus ui/, nur lesen. Der Inhalt ist öffentlich (Code), Daten gibt es nur über die API. */
  function statisch(req, res, pfadName) {
    if (req.method !== 'GET' && req.method !== 'HEAD') {
      return senden(res, 405, { fehler: { code: 'methode_nicht_erlaubt', nachricht: 'Hier ist nur GET erlaubt.' } }, { Allow: 'GET, HEAD' });
    }
    let rel;
    try { rel = decodeURIComponent(pfadName); } catch { rel = null; }
    if (rel === '/') rel = '/index.html';
    const ok = rel && !rel.includes('\\') && !rel.includes('\0') && !rel.split('/').includes('..') && !rel.split('/').some(s => s.startsWith('.') && s !== '');
    const voll = ok ? path.join(uiOrdner, rel) : null;
    const art = voll ? MIME[path.extname(voll).toLowerCase()] : null;
    if (!voll || !art || !voll.startsWith(uiOrdner + path.sep) || !fs.existsSync(voll) || !fs.statSync(voll).isFile()) {
      return senden(res, 404, { fehler: { code: 'route_unbekannt', nachricht: 'Diese Seite gibt es nicht.' } });
    }
    const inhalt = fs.readFileSync(voll);
    res.writeHead(200, { 'Content-Type': art, 'Content-Length': inhalt.length, ...SCHUTZ, 'Cache-Control': 'no-cache' });
    res.end(req.method === 'HEAD' ? undefined : inhalt);
  }

  async function handle(req, res) {
    let status = 500;
    let pfadAnzeige = '-';
    let operationId = null;
    try {
      const url = new URL(req.url, 'http://localhost');
      pfadAnzeige = url.pathname;
      if (!url.pathname.startsWith('/api/')) {
        statisch(req, res, url.pathname);
        status = res.statusCode;
        return;
      }
      const roh = await liesBody(req);
      const route = routen.find(r => r.re.test(url.pathname));
      if (!route) throw new ApiFehler(404, 'route_unbekannt', 'Diese Adresse gibt es nicht.');
      const op = route.operationen[req.method];
      if (!op) {
        const erlaubt = Object.keys(route.operationen).join(', ');
        const e = new ApiFehler(405, 'methode_nicht_erlaubt', `Hier ist nur erlaubt: ${erlaubt}.`);
        e.header = { Allow: erlaubt };
        throw e;
      }
      operationId = op.operationId;

      /* Webhooks: Signatur über den Rohinhalt prüfen, bevor irgendetwas davon gelesen wird */
      let signatur = null;
      if (op['x-signatur']) signatur = handlers.signaturPruefen({ roh, headers: req.headers });

      /* Anmeldung und Rolle */
      const rolle = op['x-rolle'];
      let zugang = null;
      let sitzungId = null;
      if (rolle !== 'oeffentlich') {
        const m = /^Bearer\s+(\S+)$/.exec(req.headers.authorization || '');
        if (m) zugang = findeZugang(config, m[1]);
        else if (!req.headers.authorization) {
          const sid = leseCookie(req.headers.cookie, COOKIE);
          const s = sid ? sitzungen.hole(sid) : null;
          if (s) {
            zugang = s;
            sitzungId = sid;
            /* Schutz gegen fremde Seiten: schreibende Aufrufe mit Cookie brauchen einen Kopf, den Formulare anderer Seiten nicht setzen können. */
            if (req.method !== 'GET' && req.method !== 'HEAD' && req.headers['x-auftragswerk'] !== '1') {
              throw new ApiFehler(403, 'kopf_fehlt', 'Schreibende Aufrufe mit Sitzung brauchen den Header X-Auftragswerk: 1.');
            }
          }
        }
        if (!zugang) {
          const e = new ApiFehler(401, 'nicht_angemeldet', 'Anmeldung fehlt oder ist ungültig. Erwartet: Authorization: Bearer <Token> oder eine Sitzung.');
          e.header = { 'WWW-Authenticate': 'Bearer' };
          throw e;
        }
        if (RANG[zugang.rolle] < RANG[rolle]) throw new ApiFehler(403, 'rolle_reicht_nicht', `Dafür ist die Rolle "${rolle}" nötig, dieser Zugang hat "${zugang.rolle}".`);
      }

      /* Parameter */
      const params = {};
      route.namen.forEach((n, i) => { params[n] = decodeURIComponent(route.re.exec(url.pathname)[i + 1]); });
      const query = Object.fromEntries(url.searchParams.entries());
      const werte = leseParameter(op, params, query, spec);

      /* Eingabe */
      let body;
      if (op.requestBody) {
        if (roh.trim() === '') throw new ApiFehler(400, 'eingabe_fehlt', 'Es wird ein JSON-Inhalt erwartet.');
        if (!/^application\/json\b/i.test(req.headers['content-type'] || '')) throw new ApiFehler(415, 'inhaltstyp', 'Erwartet wird Content-Type: application/json.');
        try { body = JSON.parse(roh); } catch { throw new ApiFehler(400, 'json_ungueltig', 'Der Inhalt ist kein gültiges JSON.'); }
        const schema = op.requestBody.content['application/json'].schema;
        const f = pruefe(schema, body, spec, '$');
        if (f.length) throw new ApiFehler(400, 'eingabe_ungueltig', 'Die Eingabe passt nicht zur Beschreibung.', f);
      }

      const ergebnis = await handlers[operationId]({ params: werte.params, query: werte.query, body, zugang, sitzungId, signatur });
      status = ergebnis.status;

      if (pruefeAntworten) {
        const a = op.responses[String(status)];
        if (!a) throw new ApiFehler(500, 'antwort_ungueltig', `Status ${status} ist bei ${operationId} nicht beschrieben.`);
        const inhalt = mitVerweis(spec, a).content;
        const typ = ergebnis.text !== undefined ? ergebnis.contentType.split(';')[0] : 'application/json';
        if (!inhalt[typ]) throw new ApiFehler(500, 'antwort_ungueltig', `Der Inhaltstyp ${typ} ist bei ${operationId} nicht beschrieben.`);
        const f = pruefe(inhalt[typ].schema, ergebnis.text !== undefined ? ergebnis.text : JSON.parse(JSON.stringify(ergebnis.body)), spec, '$');
        if (f.length) throw new ApiFehler(500, 'antwort_ungueltig', `Die Antwort von ${operationId} passt nicht zur Beschreibung.`, f);
      }
      if (ergebnis.text !== undefined) {
        res.writeHead(status, { 'Content-Type': ergebnis.contentType, 'Content-Length': Buffer.byteLength(ergebnis.text), ...SCHUTZ, ...(ergebnis.header || {}) });
        res.end(ergebnis.text);
      } else senden(res, status, ergebnis.body, ergebnis.header || {});
    } catch (e) {
      let fehler = e;
      if (!(e instanceof ApiFehler)) {
        process.stderr.write(`Interner Fehler bei ${req.method} ${pfadAnzeige}: ${e && e.stack}\n`);
        fehler = new ApiFehler(500, 'intern', 'Interner Fehler.');
      }
      status = fehler.status;
      const antwort = { fehler: { code: fehler.code, nachricht: fehler.message } };
      if (fehler.details) antwort.fehler.details = fehler.details;
      if (!res.headersSent) senden(res, status, antwort, fehler.header || {});
    } finally {
      if (beobachter) beobachter({ operationId, status });
      if (log) log(`${req.method} ${pfadAnzeige} ${status}`);
    }
  }

  return { handle, spec, ausgang };
}

module.exports = { createApp, ladeSpec, baueRouten, RANG, findeZugang };
