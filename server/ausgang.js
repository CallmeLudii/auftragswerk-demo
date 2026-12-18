'use strict';
/*
  Ausgang: Ereignisse an Ziele senden (Webhook, CSV-Datei, Test).
  - meldeEreignis() schreibt in die Tabelle "ausgang", und zwar innerhalb der Transaktion der Änderung (Postausgang-Muster).
  - verarbeite() sendet fällige Einträge. Bei Fehlern wird nach einem festen Plan wiederholt (kern/ausgang.js), danach "aufgegeben".
  - Zustellung heißt "mindestens einmal": Dasselbe Ereignis kann zweimal ankommen. Wer empfängt, erkennt es an der ereignisId.
  - Ziele stehen nur in der Konfiguration (config.json). Über die Schnittstelle lassen sich keine Ziele anlegen oder ändern.
  - Adapter: ein Adapter bekommt { ziel, nachricht, lieferungId } und gibt { ok: true } oder { ok: false, fehler, status? } zurück.
    Ein neuer Dienst ist ein neuer Eintrag in ADAPTER, der Rest bleibt gleich.
*/
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const kern = require('../kern');
const { signiere } = require('./signatur');

const TIMEOUT_MS = 8000;
const BOM = String.fromCharCode(0xFEFF);   /* Excel erkennt daran UTF-8 */
const STAPEL = 20;
const BEHALTEN_GESENDET_MS = 30 * 24 * 3600 * 1000;
const BEHALTEN_AUFGEGEBEN_MS = 90 * 24 * 3600 * 1000;

/* Webhook: JSON per POST, signiert wie bei eingehenden Webhooks (HMAC-SHA256 über Zeitstempel + "." + Inhalt). */
function webhookAdapter({ abrufen, uhr }) {
  return async ({ ziel, nachricht, lieferungId }) => {
    const roh = JSON.stringify(nachricht);
    const zeitstempel = String(Math.floor(uhr() / 1000));
    const kopf = {
      'Content-Type': 'application/json; charset=utf-8',
      'User-Agent': 'auftragswerk',
      'X-Auftragswerk-Ereignis': nachricht.ereignis,
      'X-Auftragswerk-Ereignis-Id': nachricht.ereignisId,
      'X-Auftragswerk-Lieferung': String(lieferungId),
      'X-Auftragswerk-Zeitstempel': zeitstempel,
      'X-Auftragswerk-Signatur': 'sha256=' + signiere(ziel.geheimnis, zeitstempel, roh)
    };
    let antwort;
    try {
      antwort = await abrufen(ziel.url, { method: 'POST', headers: kopf, body: roh, redirect: 'error', signal: AbortSignal.timeout(TIMEOUT_MS) });
    } catch (e) {
      /* Eigene Texte, nie die Meldung des Gegenübers (sie könnte Adressen oder Pfade enthalten). */
      return { ok: false, fehler: e && e.name === 'TimeoutError' ? `Keine Antwort innerhalb von ${TIMEOUT_MS / 1000} Sekunden.` : 'Verbindung fehlgeschlagen (oder Weiterleitung, die nicht erlaubt ist).' };
    }
    try { await antwort.body?.cancel(); } catch { /* Antwort wird nicht gebraucht */ }
    if (antwort.status >= 200 && antwort.status < 300) return { ok: true, status: antwort.status };
    return { ok: false, status: antwort.status, fehler: `Das Ziel antwortete mit Status ${antwort.status}.` };
  };
}

/* CSV: hängt eine Zeile an <Datenordner>/ausgang/<datei> an. Neue Datei bekommt BOM und Kopfzeile. */
function csvAdapter({ datenordner }) {
  return async ({ ziel, nachricht }) => {
    try {
      const ordner = path.join(datenordner, 'ausgang');
      fs.mkdirSync(ordner, { recursive: true });
      const datei = path.join(ordner, ziel.datei);
      const neu = !fs.existsSync(datei) || fs.statSync(datei).size === 0;
      const text = (neu ? BOM + kern.schreibeCsv([kern.CSV_KOPF]) : '') + kern.schreibeCsv([kern.csvZeile(nachricht)]);
      fs.appendFileSync(datei, text, 'utf8');
      return { ok: true };
    } catch {
      return { ok: false, fehler: 'Die Datei konnte nicht geschrieben werden.' };
    }
  };
}

/* Test: merkt sich die Nachrichten im Arbeitsspeicher (höchstens 200). Kein Netz, keine Datei. */
function testAdapter(gemerkt) {
  return async ({ nachricht }) => {
    gemerkt.push(nachricht);
    if (gemerkt.length > 200) gemerkt.shift();
    return { ok: true };
  };
}

function erzeugeAusgang({ db, config, jetzt, uhr = Date.now, abrufen = fetch, adapter = {}, log = null }) {
  const ziele = (config && config.ausgang && config.ausgang.ziele) || [];
  const nachName = new Map(ziele.map(z => [z.name, z]));
  const gemerkt = [];
  const adapters = {
    webhook: webhookAdapter({ abrufen, uhr }),
    csv: csvAdapter({ datenordner: (config && config.datenordner) || '.' }),
    test: testAdapter(gemerkt),
    ...adapter
  };
  let laufend = null;

  const einfuegen = db.prepare('INSERT INTO ausgang (ereignis, ereignis_id, ziel, erzeugt_am, nutzlast_json, faellig_ms) VALUES (?, ?, ?, ?, ?, ?)');

  /* Muss innerhalb der Transaktion der Änderung aufgerufen werden. Gibt die Zahl der angelegten Einträge zurück. */
  function meldeEreignis(ereignis, daten) {
    const p = kern.pruefeNutzlast(ereignis, daten);
    if (!p.ok) throw new Error('Ungültiges Ereignis: ' + p.fehler);
    const ziel = kern.waehleZiele(ziele, ereignis);
    if (!ziel.length) return 0;
    const nachricht = kern.baueNachricht({ ereignis, ereignisId: crypto.randomUUID(), zeit: jetzt(), daten });
    for (const z of ziel) einfuegen.run(ereignis, nachricht.ereignisId, z.name, nachricht.zeit, JSON.stringify(nachricht), uhr());
    return ziel.length;
  }

  /* Ein Prüfereignis an genau ein Ziel. Gibt die Nummer des Eintrags zurück oder null, wenn es das Ziel nicht gibt. */
  function meldeTest(zielName) {
    if (!nachName.has(zielName)) return null;
    const nachricht = kern.baueNachricht({ ereignis: kern.TEST_EREIGNIS, ereignisId: crypto.randomUUID(), zeit: jetzt(), daten: { ziel: zielName } });
    return Number(einfuegen.run(nachricht.ereignis, nachricht.ereignisId, zielName, nachricht.zeit, JSON.stringify(nachricht), uhr()).lastInsertRowid);
  }

  function aufraeumen(jetztMs) {
    db.prepare("DELETE FROM ausgang WHERE status = 'gesendet' AND abgeschlossen_ms < ?").run(jetztMs - BEHALTEN_GESENDET_MS);
    db.prepare("DELETE FROM ausgang WHERE status = 'aufgegeben' AND abgeschlossen_ms < ?").run(jetztMs - BEHALTEN_AUFGEGEBEN_MS);
  }

  async function einmal() {
    const bilanz = { versucht: 0, gesendet: 0, wiederholt: 0, aufgegeben: 0 };
    aufraeumen(uhr());
    const faellig = db.prepare("SELECT * FROM ausgang WHERE status = 'offen' AND faellig_ms <= ? ORDER BY id LIMIT ?").all(uhr(), STAPEL);
    for (const z of faellig) {
      const ziel = nachName.get(z.ziel);
      const versuche = z.versuche + 1;
      let ergebnis;
      if (!ziel) ergebnis = { ok: false, fehler: 'Das Ziel steht nicht mehr in der Konfiguration.', ende: true };
      else {
        try { ergebnis = await adapters[ziel.typ]({ ziel, nachricht: JSON.parse(z.nutzlast_json), lieferungId: z.id }); }
        catch { ergebnis = { ok: false, fehler: 'Interner Fehler im Adapter.' }; }
      }
      bilanz.versucht++;
      const nun = uhr();
      let ergebnisStatus = null;
      if (ergebnis.ok) {
        ergebnisStatus = 'gesendet';
        db.prepare("UPDATE ausgang SET status = 'gesendet', versuche = ?, abgeschlossen_ms = ?, letzter_fehler = NULL, letzter_status = ? WHERE id = ? AND status = 'offen'")
          .run(versuche, nun, ergebnis.status || null, z.id);
        bilanz.gesendet++;
      } else {
        const warte = ergebnis.ende ? null : kern.naechsterVersuchMs(versuche);
        if (warte === null) {
          db.prepare("UPDATE ausgang SET status = 'aufgegeben', versuche = ?, abgeschlossen_ms = ?, letzter_fehler = ?, letzter_status = ? WHERE id = ? AND status = 'offen'")
            .run(versuche, nun, ergebnis.fehler, ergebnis.status || null, z.id);
          bilanz.aufgegeben++;
        } else {
          db.prepare("UPDATE ausgang SET versuche = ?, faellig_ms = ?, letzter_fehler = ?, letzter_status = ? WHERE id = ? AND status = 'offen'")
            .run(versuche, nun + warte, ergebnis.fehler, ergebnis.status || null, z.id);
          bilanz.wiederholt++;
        }
      }
      if (log) log(`Ausgang ${z.id} (${z.ereignis} an ${z.ziel}): ${ergebnisStatus || (ergebnis.ende ? 'aufgegeben' : 'Fehler, neuer Versuch folgt')}`);
    }
    return bilanz;
  }

  /* Sendet alles, was fällig ist. Läuft schon ein Durchgang, wird auf dessen Ende gewartet (kein doppeltes Senden). */
  function verarbeite() {
    if (!laufend) laufend = einmal().finally(() => { laufend = null; });
    return laufend;
  }

  /* Setzt einen aufgegebenen Eintrag zurück auf "offen". Gibt true zurück, wenn es geklappt hat. */
  function erneut(id) {
    return db.prepare("UPDATE ausgang SET status = 'offen', versuche = 0, faellig_ms = ?, abgeschlossen_ms = NULL, letzter_fehler = NULL, letzter_status = NULL WHERE id = ? AND status = 'aufgegeben'")
      .run(uhr(), id).changes === 1;
  }

  /* Ziele für die Anzeige: ohne Geheimnis, ohne Pfad der Adresse (Pfade können selbst Geheimnisse sein). */
  function zieleOeffentlich() {
    return ziele.map(z => ({
      name: z.name, typ: z.typ, ereignisse: z.ereignisse,
      adresse: z.typ === 'webhook' ? new URL(z.url).origin : z.typ === 'csv' ? `ausgang/${z.datei}` : 'Arbeitsspeicher'
    }));
  }

  return { meldeEreignis, meldeTest, verarbeite, erneut, zieleOeffentlich, hatZiel: n => nachName.has(n), gemerkt, anzahlZiele: ziele.length };
}

module.exports = { erzeugeAusgang, webhookAdapter, csvAdapter, testAdapter, TIMEOUT_MS };
