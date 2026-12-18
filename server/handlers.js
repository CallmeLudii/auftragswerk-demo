'use strict';
/*
  Die Abläufe hinter den Operationen der OpenAPI-Datei. Jeder Schlüssel ist eine operationId.
  Gerechnet und geprüft wird im Kern (kern/), hier wird nur gelesen, gespeichert und der Status gewechselt.
*/
const kern = require('../kern');
const { ApiFehler } = require('./fehler');
const { pruefeSignatur } = require('./signatur');

const PAKET = require('../package.json');

function istDatum(s) {
  if (typeof s !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
  const d = new Date(s + 'T00:00:00Z');
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === s;
}

function baueHandlers({ db, jetzt, spec, sitzungen, config, findeZugang, wetterDienst, ausgang = { meldeEreignis: () => 0 } }) {
  const nein = (status, code, text, details) => { throw new ApiFehler(status, code, text, details); };

  function transaktion(fn) {
    db.exec('BEGIN IMMEDIATE');
    try { const r = fn(); db.exec('COMMIT'); return r; }
    catch (e) { try { db.exec('ROLLBACK'); } catch { /* schon beendet */ } throw e; }
  }

  /* Statuswechsel prüfen: nicht erlaubt = 409, erlaubt aber Bedingung fehlt = 422 */
  function wechsle(art, von, nach, kontext) {
    if (!kern.UEBERGAENGE[art][von] || !kern.UEBERGAENGE[art][von].includes(nach)) {
      nein(409, 'status_nicht_erlaubt', `${art}: von "${von}" nach "${nach}" ist nicht erlaubt.`);
    }
    const p = kern.pruefeUebergang(art, von, nach, kontext);
    if (!p.ok) nein(422, 'bedingung_nicht_erfuellt', p.grund);
  }

  /* ---------- Preisliste ---------- */
  const preislisteZeile = () => db.prepare('SELECT * FROM preisliste ORDER BY version DESC LIMIT 1').get();
  const preislisteAlsKern = z => ({ version: z.version, gueltigAb: z.gueltig_ab, ...JSON.parse(z.werte_json) });
  const aktuellePreisliste = () => {
    const z = preislisteZeile();
    if (!z) nein(500, 'keine_preisliste', 'Es ist keine Preisliste hinterlegt.');
    return preislisteAlsKern(z);
  };

  /* ---------- Anfrage ---------- */
  const holeAnfrage = id => {
    const r = db.prepare('SELECT * FROM anfrage WHERE id = ?').get(id);
    if (!r) nein(404, 'nicht_gefunden', `Anfrage ${id} gibt es nicht.`);
    return r;
  };
  const anfrageDto = r => {
    const d = JSON.parse(r.daten_json);
    return {
      id: r.id, status: r.status, quelle: r.quelle, eingangAm: r.eingang_am, betreff: r.betreff, text: r.text,
      kunde: d.kunde || {}, einsatzort: d.einsatzort || {}, aufmass: d.aufmass || { raeume: [] },
      pruefung: r.pruefung_json ? JSON.parse(r.pruefung_json) : null
    };
  };
  function kundeAbgleichen(anfrageId, daten) {
    const k = daten.kunde || {};
    const name = typeof k.name === 'string' ? k.name.trim() : '';
    if (!name) return;
    const r = holeAnfrage(anfrageId);
    if (r.kunde_id) {
      db.prepare('UPDATE kunde SET name = ?, email = ?, telefon = ? WHERE id = ?').run(name, k.email || null, k.telefon || null, r.kunde_id);
    } else {
      const neu = db.prepare('INSERT INTO kunde (name, email, telefon, erstellt_am) VALUES (?, ?, ?, ?)').run(name, k.email || null, k.telefon || null, jetzt());
      db.prepare('UPDATE anfrage SET kunde_id = ? WHERE id = ?').run(Number(neu.lastInsertRowid), anfrageId);
    }
  }
  const nurDaten = b => {
    const d = {};
    for (const k of ['kunde', 'einsatzort', 'aufmass']) if (b[k] !== undefined) d[k] = b[k];
    return d;
  };

  /* ---------- Angebot ---------- */
  const holeAngebot = id => {
    const r = db.prepare('SELECT * FROM angebot WHERE id = ?').get(id);
    if (!r) nein(404, 'nicht_gefunden', `Angebot ${id} gibt es nicht.`);
    return r;
  };
  const angebotDto = r => ({
    id: r.id, anfrageId: r.anfrage_id, nummer: r.nummer, status: r.status, preislistenVersion: r.preislisten_version,
    nettoCent: r.netto_cent, mwstProzent: r.mwst_prozent, mwstCent: r.mwst_cent, bruttoCent: r.brutto_cent,
    erstelltAm: r.erstellt_am, freigegebenVon: r.freigegeben_von, freigegebenAm: r.freigegeben_am,
    positionen: db.prepare('SELECT * FROM angebot_position WHERE angebot_id = ? ORDER BY pos').all(r.id).map(p => ({
      pos: p.pos, raum: p.raum, leistung: p.leistung, typ: p.typ, bezeichnung: p.bezeichnung, menge: p.menge,
      mengeSkala: p.menge_skala, einheit: p.einheit, einzelCent: p.einzel_cent, betragCent: p.betrag_cent
    }))
  });
  function angebotStatusWechsel(id, nach, kontext, extra) {
    return transaktion(() => {
      const r = holeAngebot(id);
      wechsle('angebot', r.status, nach, kontext);
      if (extra) extra(r);
      else db.prepare('UPDATE angebot SET status = ? WHERE id = ?').run(nach, id);
      ausgang.meldeEreignis(`angebot.${nach}`, { angebotId: r.id, nummer: r.nummer });
      return angebotDto(holeAngebot(id));
    });
  }

  /* ---------- Auftrag ---------- */
  const holeAuftrag = id => {
    const r = db.prepare('SELECT * FROM auftrag WHERE id = ?').get(id);
    if (!r) nein(404, 'nicht_gefunden', `Auftrag ${id} gibt es nicht.`);
    return r;
  };
  const auftragDto = r => ({
    id: r.id, angebotId: r.angebot_id, titel: r.titel, status: r.status, einsatzPlz: r.einsatz_plz, einsatzOrt: r.einsatz_ort,
    startDatum: r.start_datum, endDatum: r.ende_datum, fortschrittProzent: r.fortschritt_prozent, erstelltAm: r.erstellt_am
  });
  const pruefeZeitraum = (start, ende) => {
    for (const [name, wert] of [['startDatum', start], ['endDatum', ende]]) {
      if (wert !== null && wert !== undefined && !istDatum(wert)) nein(422, 'ungueltiges_datum', `${name}: ${wert} ist kein gültiges Datum.`);
    }
    if (start && ende && ende < start) nein(422, 'zeitraum_ungueltig', 'Das Ende liegt vor dem Start.');
  };

  /* ---------- Listen ---------- */
  function liste(tabelle, ctx, dto) {
    const status = ctx.query.status;
    const limit = ctx.query.limit === undefined ? 100 : ctx.query.limit;
    const wo = status ? ' WHERE status = ?' : '';
    const args = status ? [status] : [];
    const gesamt = db.prepare(`SELECT COUNT(*) AS n FROM ${tabelle}${wo}`).get(...args).n;
    const zeilen = db.prepare(`SELECT * FROM ${tabelle}${wo} ORDER BY id DESC LIMIT ?`).all(...args, limit);
    return { status: 200, body: { items: zeilen.map(dto), gesamt } };
  }

  /* ---------- Posteingang ---------- */
  const eingangDto = r => ({
    id: r.id, eingangAm: r.eingang_am, quelle: r.quelle, nachrichtenId: r.nachrichten_id, vonName: r.von_name, vonEmail: r.von_email,
    betreff: r.betreff, text: r.text, klasse: r.klasse, punkte: r.punkte, gruende: JSON.parse(r.gruende_json), status: r.status,
    anfrageId: r.anfrage_id, kunde: kern.ziehKontaktAus({ vonName: r.von_name, vonEmail: r.von_email, text: r.text })
  });
  const holeEingang = id => {
    const r = db.prepare('SELECT * FROM posteingang WHERE id = ?').get(id);
    if (!r) nein(404, 'nicht_gefunden', `Mail ${id} gibt es nicht im Posteingang.`);
    return r;
  };
  /* Speichert eine gelesene Mail. Gleiche Nachrichten-ID: vorhandenen Eintrag liefern (200), sonst neu anlegen (201). */
  function speichereMail(mail, quelle) {
    if (mail.nachrichtenId) {
      const alt = db.prepare('SELECT * FROM posteingang WHERE nachrichten_id = ?').get(mail.nachrichtenId);
      if (alt) return { status: 200, body: eingangDto(alt) };
    }
    if (typeof mail.text !== 'string' || mail.text.trim() === '') nein(422, 'mail_ohne_text', 'In der Mail wurde kein lesbarer Text gefunden.');
    const s = kern.sortiere(mail);
    const neu = db.prepare('INSERT INTO posteingang (eingang_am, quelle, nachrichten_id, von_name, von_email, betreff, text, klasse, punkte, gruende_json) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)')
      .run(jetzt(), quelle, mail.nachrichtenId || null, mail.vonName || null, mail.vonEmail || null, mail.betreff || null, mail.text, s.klasse, s.punkte, JSON.stringify(s.gruende));
    return { status: 201, body: eingangDto(holeEingang(Number(neu.lastInsertRowid))) };
  }
  const gekuerzt = (t, n) => (t === null || t === undefined ? null : t.slice(0, n));

  /* ---------- Aufgaben und Nachträge ---------- */
  const aufgabeDto = r => ({ id: r.id, auftragId: r.auftrag_id, personId: r.person_id, titel: r.titel, status: r.status, faelligAm: r.faellig_am });
  const nachtragDto = r => ({ id: r.id, auftragId: r.auftrag_id, titel: r.titel, betragCent: r.betrag_cent, status: r.status, erstelltAm: r.erstellt_am });
  const holeNachtrag = id => {
    const r = db.prepare('SELECT * FROM nachtrag WHERE id = ?').get(id);
    if (!r) nein(404, 'nicht_gefunden', `Nachtrag ${id} gibt es nicht.`);
    return r;
  };

  /* ---------- Personen und Termine ---------- */
  const personDto = r => ({ id: r.id, name: r.name, rolle: r.rolle, aktiv: r.aktiv === 1 });
  const holePerson = id => {
    const r = db.prepare('SELECT * FROM person WHERE id = ?').get(id);
    if (!r) nein(404, 'nicht_gefunden', `Person ${id} gibt es nicht.`);
    return r;
  };
  const holeTerminZeile = id => {
    const r = db.prepare('SELECT * FROM termin WHERE id = ?').get(id);
    if (!r) nein(404, 'nicht_gefunden', `Termin ${id} gibt es nicht.`);
    return r;
  };
  /* Termine samt Auftrag und Personen laden. wo/args sind feste Textbausteine aus diesem Code, Werte laufen über ?. */
  function termineLaden(wo, args, limit) {
    const zeilen = db.prepare(`SELECT t.*, a.titel AS auftrag_titel, a.einsatz_ort FROM termin t JOIN auftrag a ON a.id = t.auftrag_id ${wo} ORDER BY t.beginn, t.id LIMIT ?`).all(...args, limit);
    if (zeilen.length === 0) return [];
    const ids = zeilen.map(z => z.id);
    const pers = db.prepare(`SELECT z.termin_id, p.id, p.name FROM zuweisung z JOIN person p ON p.id = z.person_id WHERE z.termin_id IN (${ids.map(() => '?').join(',')}) ORDER BY p.name, p.id`).all(...ids);
    return zeilen.map(z => ({
      id: z.id, auftragId: z.auftrag_id, auftragTitel: z.auftrag_titel, einsatzOrt: z.einsatz_ort, titel: z.titel, beginn: z.beginn, ende: z.ende,
      personen: pers.filter(p => p.termin_id === z.id).map(p => ({ id: p.id, name: p.name }))
    }));
  }
  const terminDto = id => termineLaden('WHERE t.id = ?', [id], 1)[0];
  function terminFilter(q) {
    const wo = [];
    const args = [];
    if (q.von !== undefined) { if (!istDatum(q.von)) nein(422, 'ungueltiges_datum', `von: ${q.von} ist kein gültiges Datum.`); wo.push('t.ende > ?'); args.push(q.von + 'T00:00'); }
    if (q.bis !== undefined) {
      if (!istDatum(q.bis)) nein(422, 'ungueltiges_datum', `bis: ${q.bis} ist kein gültiges Datum.`);
      const next = new Date(q.bis + 'T00:00:00Z'); next.setUTCDate(next.getUTCDate() + 1);
      wo.push('t.beginn < ?'); args.push(next.toISOString().slice(0, 10) + 'T00:00');
    }
    if (q.personId !== undefined) { wo.push('EXISTS (SELECT 1 FROM zuweisung z WHERE z.termin_id = t.id AND z.person_id = ?)'); args.push(q.personId); }
    if (q.auftragId !== undefined) { wo.push('t.auftrag_id = ?'); args.push(q.auftragId); }
    return { wo: wo.length ? 'WHERE ' + wo.join(' AND ') : '', args };
  }
  /* Alle Termine, die sich zeitlich mit [beginn, ende) berühren könnten, mit ihren Personen, für die Prüfung im Kern */
  function kandidaten(beginn, ende) {
    const termine = termineLaden('WHERE t.beginn < ? AND t.ende > ?', [ende, beginn], 100000);
    return termine.map(t => ({ id: t.id, titel: t.titel, beginn: t.beginn, ende: t.ende, personIds: t.personen.map(p => p.id) }));
  }
  function pruefeFrei(neu) {
    const treffer = kern.findeDoppelbelegungen(neu, kandidaten(neu.beginn, neu.ende));
    if (treffer.length) {
      const namen = new Map(db.prepare('SELECT id, name FROM person').all().map(p => [p.id, p.name]));
      nein(409, 'doppelbelegung', 'Mindestens eine Person ist zu dieser Zeit schon eingeplant. Es wurde nichts gespeichert.',
        treffer.map(x => `${namen.get(x.personId)} (Person ${x.personId}) ist schon bei Termin ${x.terminId} "${x.titel}" von ${x.beginn} bis ${x.ende}.`));
    }
  }
  const personenVon = terminId => db.prepare('SELECT person_id FROM zuweisung WHERE termin_id = ?').all(terminId).map(r => r.person_id);

  /* ---------- Dashboard ---------- */
  function dashboard() {
    const eingabe = {
      anfragen: db.prepare('SELECT status FROM anfrage').all(),
      angebote: db.prepare('SELECT status, brutto_cent FROM angebot').all().map(a => ({ status: a.status, bruttoCent: a.brutto_cent })),
      auftraege: db.prepare('SELECT a.status, a.fortschritt_prozent, g.brutto_cent AS wert FROM auftrag a JOIN angebot g ON g.id = a.angebot_id').all()
        .map(a => ({ status: a.status, fortschrittProzent: a.fortschritt_prozent, wertCent: a.wert })),
      aufgaben: db.prepare('SELECT status FROM aufgabe').all(),
      nachtraege: db.prepare('SELECT status, betrag_cent FROM nachtrag').all().map(n => ({ status: n.status, betragCent: n.betrag_cent })),
      buchungen: db.prepare('SELECT art, kategorie, betrag_cent FROM buchung').all().map(b => ({ art: b.art, kategorie: b.kategorie, betragCent: b.betrag_cent }))
    };
    const k = kern.berechneKennzahlen(eingabe);
    if (!k.ok) nein(500, 'kennzahlen_ungueltig', 'Gespeicherte Daten sind nicht in Ordnung.', k.fehler);
    const naechste = db.prepare("SELECT * FROM aufgabe WHERE status <> 'erledigt' ORDER BY (faellig_am IS NULL), faellig_am, id LIMIT 5").all().map(aufgabeDto);
    const letzte = db.prepare('SELECT a.*, k.name AS kunde_name FROM anfrage a LEFT JOIN kunde k ON k.id = a.kunde_id ORDER BY a.id DESC LIMIT 5').all()
      .map(a => ({ id: a.id, status: a.status, eingangAm: a.eingang_am, betreff: a.betreff, kundeName: a.kunde_name }));
    const laufend = db.prepare("SELECT * FROM auftrag WHERE status IN ('angelegt', 'geplant', 'in_arbeit') ORDER BY id DESC LIMIT 6").all()
      .map(a => ({ id: a.id, titel: a.titel, status: a.status, einsatzOrt: a.einsatz_ort, fortschrittProzent: a.fortschritt_prozent }));
    const naechsteTermine = termineLaden('WHERE t.ende >= ?', [jetzt().slice(0, 10) + 'T00:00'], 6);
    return {
      stand: jetzt(),
      kennzahlen: k.kennzahlen,
      anfragenNachStatus: k.anfragenNachStatus,
      auftraegeNachStatus: k.auftraegeNachStatus,
      aufgaben: { nachStatus: k.aufgabenNachStatus, naechste },
      nachtraege: k.nachtraege,
      finanzen: k.finanzen,
      letzteAnfragen: letzte,
      laufendeAuftraege: laufend,
      naechsteTermine
    };
  }

  return {
    /* ---------- Sitzung ---------- */
    sitzungAnmelden: ctx => {
      if (sitzungen.gesperrt()) nein(429, 'zu_viele_versuche', 'Zu viele Fehlversuche. Bitte in einer Minute noch einmal versuchen.');
      const z = findeZugang(config, ctx.body.token);
      if (!z) { sitzungen.fehlversuch(); nein(401, 'nicht_angemeldet', 'Das Token ist ungültig.'); }
      const id = sitzungen.neu(z);
      return { status: 200, body: { name: z.name, rolle: z.rolle }, header: { 'Set-Cookie': sitzungen.cookieSetzen(id) } };
    },
    sitzungLesen: ctx => ({ status: 200, body: { name: ctx.zugang.name, rolle: ctx.zugang.rolle } }),
    sitzungAbmelden: ctx => {
      if (ctx.sitzungId) sitzungen.beende(ctx.sitzungId);
      return { status: 200, body: { abgemeldet: true }, header: { 'Set-Cookie': sitzungen.cookieLoeschen() } };
    },

    dashboardLesen: () => ({ status: 200, body: dashboard() }),

    aufgabenListe: ctx => liste('aufgabe', ctx, aufgabeDto),
    aufgabeAnlegen: ctx => transaktion(() => {
      const b = ctx.body;
      if (b.auftragId !== undefined) holeAuftrag(b.auftragId);
      if (b.faelligAm !== undefined && !istDatum(b.faelligAm)) nein(422, 'ungueltiges_datum', `faelligAm: ${b.faelligAm} ist kein gültiges Datum.`);
      const neu = db.prepare('INSERT INTO aufgabe (auftrag_id, titel, faellig_am) VALUES (?, ?, ?)').run(b.auftragId || null, b.titel.trim(), b.faelligAm || null);
      return { status: 201, body: aufgabeDto(db.prepare('SELECT * FROM aufgabe WHERE id = ?').get(Number(neu.lastInsertRowid))) };
    }),
    aufgabeAendern: ctx => transaktion(() => {
      const r = db.prepare('SELECT * FROM aufgabe WHERE id = ?').get(ctx.params.id);
      if (!r) nein(404, 'nicht_gefunden', `Aufgabe ${ctx.params.id} gibt es nicht.`);
      db.prepare('UPDATE aufgabe SET status = ? WHERE id = ?').run(ctx.body.status, r.id);
      return { status: 200, body: aufgabeDto(db.prepare('SELECT * FROM aufgabe WHERE id = ?').get(r.id)) };
    }),

    nachtraegeListe: ctx => liste('nachtrag', ctx, nachtragDto),
    nachtragAnlegen: ctx => transaktion(() => {
      const a = holeAuftrag(ctx.params.id);
      if (a.status === 'abgeschlossen' || a.status === 'storniert') nein(409, 'status_nicht_erlaubt', `Zu einem Auftrag im Status "${a.status}" gibt es keine Änderungen mehr.`);
      const neu = db.prepare('INSERT INTO nachtrag (auftrag_id, titel, betrag_cent, erstellt_am) VALUES (?, ?, ?, ?)').run(a.id, ctx.body.titel.trim(), ctx.body.betragCent, jetzt());
      return { status: 201, body: nachtragDto(holeNachtrag(Number(neu.lastInsertRowid))) };
    }),
    nachtragEntscheiden: ctx => transaktion(() => {
      const r = holeNachtrag(ctx.params.id);
      if (r.status !== 'offen') nein(409, 'status_nicht_erlaubt', `Dieser Nachtrag ist schon entschieden (${r.status}).`);
      db.prepare('UPDATE nachtrag SET status = ? WHERE id = ?').run(ctx.body.status, r.id);
      return { status: 200, body: nachtragDto(holeNachtrag(r.id)) };
    }),

    personenListe: () => ({ status: 200, body: { items: db.prepare('SELECT * FROM person ORDER BY aktiv DESC, name, id').all().map(personDto), gesamt: db.prepare('SELECT COUNT(*) AS n FROM person').get().n } }),
    personAnlegen: ctx => transaktion(() => {
      const name = ctx.body.name.trim();
      if (!name) nein(422, 'name_leer', 'Der Name darf nicht leer sein.');
      const neu = db.prepare('INSERT INTO person (name, rolle) VALUES (?, ?)').run(name, ctx.body.rolle ? ctx.body.rolle.trim() || null : null);
      return { status: 201, body: personDto(holePerson(Number(neu.lastInsertRowid))) };
    }),
    personAendern: ctx => transaktion(() => {
      const r = holePerson(ctx.params.id);
      const b = ctx.body;
      const name = b.name !== undefined ? b.name.trim() : r.name;
      if (!name) nein(422, 'name_leer', 'Der Name darf nicht leer sein.');
      const rolle = b.rolle !== undefined ? (b.rolle === null ? null : b.rolle.trim() || null) : r.rolle;
      const aktiv = b.aktiv !== undefined ? (b.aktiv ? 1 : 0) : r.aktiv;
      db.prepare('UPDATE person SET name = ?, rolle = ?, aktiv = ? WHERE id = ?').run(name, rolle, aktiv, r.id);
      return { status: 200, body: personDto(holePerson(r.id)) };
    }),

    termineListe: ctx => {
      const f = terminFilter(ctx.query);
      const limit = ctx.query.limit === undefined ? 200 : ctx.query.limit;
      const items = termineLaden(f.wo, f.args, limit);
      const gesamt = db.prepare(`SELECT COUNT(*) AS n FROM termin t ${f.wo}`).get(...f.args).n;
      return { status: 200, body: { items, gesamt } };
    },
    terminAnlegen: ctx => transaktion(() => {
      const a = holeAuftrag(ctx.params.id);
      if (a.status === 'abgeschlossen' || a.status === 'storniert') nein(409, 'status_nicht_erlaubt', `Zu einem Auftrag im Status "${a.status}" werden keine Termine mehr angelegt.`);
      const b = ctx.body;
      const f = kern.pruefeZeitraum(b.beginn, b.ende);
      if (f.length) nein(422, 'zeitraum_ungueltig', 'Der Zeitraum ist nicht in Ordnung.', f);
      const titel = b.titel.trim();
      if (!titel) nein(422, 'titel_leer', 'Der Titel darf nicht leer sein.');
      const personIds = [...new Set(b.personIds || [])];
      for (const pid of personIds) {
        const p = holePerson(pid);
        if (!p.aktiv) nein(422, 'person_inaktiv', `${p.name} ist nicht aktiv und kann nicht eingeplant werden.`);
      }
      pruefeFrei({ beginn: b.beginn, ende: b.ende, personIds });
      const neu = db.prepare('INSERT INTO termin (auftrag_id, titel, beginn, ende) VALUES (?, ?, ?, ?)').run(a.id, titel, b.beginn, b.ende);
      const id = Number(neu.lastInsertRowid);
      for (const pid of personIds) db.prepare('INSERT INTO zuweisung (termin_id, person_id) VALUES (?, ?)').run(id, pid);
      return { status: 201, body: terminDto(id) };
    }),
    terminAendern: ctx => transaktion(() => {
      const r = holeTerminZeile(ctx.params.id);
      const b = ctx.body;
      const beginn = b.beginn !== undefined ? b.beginn : r.beginn;
      const ende = b.ende !== undefined ? b.ende : r.ende;
      const f = kern.pruefeZeitraum(beginn, ende);
      if (f.length) nein(422, 'zeitraum_ungueltig', 'Der Zeitraum ist nicht in Ordnung.', f);
      const titel = b.titel !== undefined ? b.titel.trim() : r.titel;
      if (!titel) nein(422, 'titel_leer', 'Der Titel darf nicht leer sein.');
      pruefeFrei({ id: r.id, beginn, ende, personIds: personenVon(r.id) });
      db.prepare('UPDATE termin SET titel = ?, beginn = ?, ende = ? WHERE id = ?').run(titel, beginn, ende, r.id);
      return { status: 200, body: terminDto(r.id) };
    }),
    terminLoeschen: ctx => transaktion(() => {
      const r = holeTerminZeile(ctx.params.id);
      db.prepare('DELETE FROM zuweisung WHERE termin_id = ?').run(r.id);
      db.prepare('DELETE FROM termin WHERE id = ?').run(r.id);
      return { status: 200, body: { geloescht: true, id: r.id } };
    }),
    zuweisungAnlegen: ctx => transaktion(() => {
      const t = holeTerminZeile(ctx.params.id);
      const p = holePerson(ctx.body.personId);
      if (!p.aktiv) nein(422, 'person_inaktiv', `${p.name} ist nicht aktiv und kann nicht eingeplant werden.`);
      if (personenVon(t.id).includes(p.id)) nein(409, 'zuweisung_vorhanden', `${p.name} ist diesem Termin schon zugewiesen.`);
      pruefeFrei({ id: t.id, beginn: t.beginn, ende: t.ende, personIds: [p.id] });
      db.prepare('INSERT INTO zuweisung (termin_id, person_id) VALUES (?, ?)').run(t.id, p.id);
      return { status: 201, body: terminDto(t.id) };
    }),
    zuweisungLoeschen: ctx => transaktion(() => {
      const t = holeTerminZeile(ctx.params.id);
      const r = db.prepare('DELETE FROM zuweisung WHERE termin_id = ? AND person_id = ?').run(t.id, ctx.params.personId);
      if (Number(r.changes) === 0) nein(404, 'nicht_gefunden', `Person ${ctx.params.personId} ist diesem Termin nicht zugewiesen.`);
      return { status: 200, body: terminDto(t.id) };
    }),
    kalenderExport: ctx => {
      const f = terminFilter(ctx.query);
      const termine = termineLaden(f.wo, f.args, 5000).map(x => ({ id: x.id, titel: x.titel, beginn: x.beginn, ende: x.ende, auftragTitel: x.auftragTitel, einsatzOrt: x.einsatzOrt, personen: x.personen.map(p => p.name) }));
      const stempel = jetzt().slice(0, 19) + 'Z';
      return { status: 200, text: kern.kalenderText(termine, stempel), contentType: 'text/calendar; charset=utf-8', header: { 'Content-Disposition': 'inline; filename="auftragswerk.ics"' } };
    },

    wetterLesen: async ctx => {
      const w = config && config.wetter;
      if (!w || !wetterDienst) nein(404, 'wetter_nicht_eingerichtet', 'Es ist kein Ort für das Wetter eingestellt. In config.json den Eintrag "wetter" mit ort, lat und lon ergänzen.');
      const tage = ctx.query.tage === undefined ? 7 : ctx.query.tage;
      const heute = new Date(jetzt()).toLocaleDateString('sv-SE', { timeZone: 'Europe/Berlin' });
      const ende = new Date(heute + 'T00:00:00Z'); ende.setUTCDate(ende.getUTCDate() + tage);
      let geholt;
      try { geholt = await wetterDienst.hole({ lat: w.lat, lon: w.lon, von: heute, bis: ende.toISOString().slice(0, 10) }); }
      catch { nein(503, 'wetter_nicht_verfuegbar', 'Die Wetterquelle ist gerade nicht erreichbar und es gibt keine älteren Daten.'); }
      const b = kern.bewerteTage(geholt.daten.weather, heute, tage);
      if (!b.ok) nein(503, 'wetter_nicht_verfuegbar', 'Die Daten der Wetterquelle sind nicht lesbar.', b.fehler);
      return { status: 200, body: {
        ort: w.ort, lat: w.lat, lon: w.lon,
        quelle: 'Deutscher Wetterdienst (DWD), abgerufen über Bright Sky (brightsky.dev)',
        abgerufenAm: new Date(geholt.ms).toISOString(), veraltet: geholt.veraltet,
        arbeitszeit: '07:00 bis 17:00',
        hinweis: 'Die Bewertung folgt einfachen Faustregeln für Außenarbeiten (Annahme). Maßgeblich sind das Datenblatt des Materials und die Entscheidung vor Ort.',
        tage: b.tage.map(x => ({ datum: x.datum, tempMinC: x.tempMinC, tempMaxC: x.tempMaxC, niederschlagMm: x.niederschlagZehntelMm / 10, boeMaxKmh: x.boeMaxKmh, bewertung: x.bewertung, gruende: x.gruende }))
      } };
    },

    health: () => ({ status: 200, body: { status: 'ok', version: PAKET.version, apiVersion: 'v1' } }),
    openapi: () => ({ status: 200, body: spec }),

    preislisteLesen: () => {
      const l = aktuellePreisliste();
      return { status: 200, body: { version: l.version, gueltigAb: l.gueltigAb, mwstProzent: l.mwstProzent, anfahrtCent: l.anfahrtCent, leistungen: l.leistungen } };
    },
    preislisteNeueVersion: ctx => transaktion(() => {
      const b = ctx.body;
      if (!istDatum(b.gueltigAb)) nein(422, 'ungueltiges_datum', `gueltigAb: ${b.gueltigAb} ist kein gültiges Datum.`);
      const version = (db.prepare('SELECT COALESCE(MAX(version), 0) AS v FROM preisliste').get().v) + 1;
      const f = kern.pruefePreisliste({ version, gueltigAb: b.gueltigAb, mwstProzent: b.mwstProzent, anfahrtCent: b.anfahrtCent, leistungen: b.leistungen });
      if (f.length) nein(422, 'preisliste_ungueltig', 'Die Preisliste ist nicht in Ordnung.', f);
      db.prepare('INSERT INTO preisliste (version, gueltig_ab, werte_json, erstellt_am) VALUES (?, ?, ?, ?)')
        .run(version, b.gueltigAb, JSON.stringify({ mwstProzent: b.mwstProzent, anfahrtCent: b.anfahrtCent, leistungen: b.leistungen }), jetzt());
      return { status: 201, body: { version, gueltigAb: b.gueltigAb, mwstProzent: b.mwstProzent, anfahrtCent: b.anfahrtCent, leistungen: b.leistungen } };
    }),

    /* Vor der Eingabeprüfung aufgerufen (OpenAPI: x-signatur). Gibt die geprüfte Signatur zurück. */
    signaturPruefen: ({ roh, headers }) => {
      if (!config.eingang) nein(404, 'eingang_nicht_eingerichtet', 'Der Webhook-Eingang ist nicht eingerichtet (config.json, Eintrag "eingang").');
      const p = pruefeSignatur({
        geheimnis: config.eingang.geheimnis, zeitstempel: headers['x-auftragswerk-zeitstempel'], signaturKopf: headers['x-auftragswerk-signatur'],
        roh, jetztSekunden: Math.floor(Date.parse(jetzt()) / 1000)
      });
      if (!p.ok) nein(401, 'signatur_ungueltig', p.grund);
      return p.signatur;
    },
    eingangWebhook: ctx => transaktion(() => {
      const nun = jetzt();
      db.prepare('DELETE FROM webhook_gesehen WHERE gesehen_am < ?').run(new Date(Date.parse(nun) - 600000).toISOString());
      if (db.prepare('SELECT 1 FROM webhook_gesehen WHERE signatur = ?').get(ctx.signatur)) nein(409, 'wiederholung', 'Diese Signatur wurde schon einmal angenommen.');
      db.prepare('INSERT INTO webhook_gesehen (signatur, gesehen_am) VALUES (?, ?)').run(ctx.signatur, nun);
      const b = ctx.body;
      if (b.eml !== undefined) {
        const m = kern.leseEml(b.eml);
        if (!m.ok) nein(422, 'mail_unlesbar', m.fehler);
        return speichereMail(m.mail, 'webhook');
      }
      if (b.text === undefined) nein(422, 'mail_ohne_text', 'Es wird "eml" oder "text" erwartet.');
      return speichereMail({ nachrichtenId: b.nachrichtenId || null, vonName: b.vonName || null, vonEmail: b.vonEmail || null, betreff: b.betreff || null, text: b.text }, 'webhook');
    }),
    posteingangListe: ctx => {
      const wo = []; const args = [];
      for (const k of ['status', 'klasse']) if (ctx.query[k]) { wo.push(`${k} = ?`); args.push(ctx.query[k]); }
      const w = wo.length ? ' WHERE ' + wo.join(' AND ') : '';
      const limit = ctx.query.limit === undefined ? 100 : ctx.query.limit;
      const gesamt = db.prepare(`SELECT COUNT(*) AS n FROM posteingang${w}`).get(...args).n;
      const zeilen = db.prepare(`SELECT * FROM posteingang${w} ORDER BY id DESC LIMIT ?`).all(...args, limit);
      return { status: 200, body: { items: zeilen.map(eingangDto), gesamt } };
    },
    posteingangEinfuegen: ctx => transaktion(() => {
      const l = kern.leseEingefuegt(ctx.body.text);
      if (!l.ok) nein(422, 'mail_unlesbar', l.fehler);
      return speichereMail(l.mail, ctx.body.quelle || 'einfuegen');
    }),
    posteingangLesen: ctx => ({ status: 200, body: eingangDto(holeEingang(ctx.params.id)) }),
    posteingangUebernehmen: ctx => transaktion(() => {
      const e = holeEingang(ctx.params.id);
      if (e.status !== 'neu') nein(409, 'status_nicht_erlaubt', `Eine Mail im Status "${e.status}" kann nicht mehr übernommen werden.`);
      const kunde = eingangDto(e).kunde;
      const daten = Object.keys(kunde).length ? { kunde } : {};
      const neu = db.prepare('INSERT INTO anfrage (eingang_am, quelle, betreff, text, daten_json) VALUES (?, ?, ?, ?, ?)')
        .run(jetzt(), 'email', gekuerzt(e.betreff, 200), gekuerzt(e.text, 20000), JSON.stringify(daten));
      const anfrageId = Number(neu.lastInsertRowid);
      kundeAbgleichen(anfrageId, daten);
      ausgang.meldeEreignis('anfrage.angelegt', { anfrageId, quelle: 'email' });
      db.prepare("UPDATE posteingang SET status = 'uebernommen', anfrage_id = ? WHERE id = ?").run(anfrageId, e.id);
      return { status: 201, body: { eingang: eingangDto(holeEingang(e.id)), anfrage: anfrageDto(holeAnfrage(anfrageId)) } };
    }),
    posteingangVerwerfen: ctx => transaktion(() => {
      const e = holeEingang(ctx.params.id);
      if (e.status !== 'neu') nein(409, 'status_nicht_erlaubt', `Eine Mail im Status "${e.status}" kann nicht mehr verworfen werden.`);
      db.prepare("UPDATE posteingang SET status = 'verworfen' WHERE id = ?").run(e.id);
      return { status: 200, body: eingangDto(holeEingang(e.id)) };
    }),
    anfragenListe: ctx => liste('anfrage', ctx, anfrageDto),
    anfrageAnlegen: ctx => transaktion(() => {
      const b = ctx.body;
      const neu = db.prepare('INSERT INTO anfrage (eingang_am, quelle, betreff, text, daten_json) VALUES (?, ?, ?, ?, ?)')
        .run(jetzt(), b.quelle || 'manuell', b.betreff || null, b.text || null, JSON.stringify(nurDaten(b)));
      const id = Number(neu.lastInsertRowid);
      kundeAbgleichen(id, nurDaten(b));
      ausgang.meldeEreignis('anfrage.angelegt', { anfrageId: id, quelle: b.quelle || 'manuell' });
      return { status: 201, body: anfrageDto(holeAnfrage(id)) };
    }),
    anfrageLesen: ctx => ({ status: 200, body: anfrageDto(holeAnfrage(ctx.params.id)) }),
    anfrageAendern: ctx => transaktion(() => {
      const r = holeAnfrage(ctx.params.id);
      if (r.status !== 'erfasst' && r.status !== 'rueckfrage') {
        nein(409, 'status_nicht_erlaubt', `Eine Anfrage im Status "${r.status}" kann nicht mehr geändert werden.`);
      }
      const b = ctx.body;
      const daten = { ...JSON.parse(r.daten_json), ...nurDaten(b) };
      /* Kommen Antworten zu einer Rückfrage, wird die Anfrage wieder zur Prüfung freigegeben. */
      db.prepare('UPDATE anfrage SET daten_json = ?, betreff = ?, text = ?, status = ?, pruefung_json = NULL WHERE id = ?')
        .run(JSON.stringify(daten), b.betreff !== undefined ? b.betreff : r.betreff, b.text !== undefined ? b.text : r.text, 'erfasst', r.id);
      kundeAbgleichen(r.id, daten);
      return { status: 200, body: anfrageDto(holeAnfrage(r.id)) };
    }),
    anfragePruefen: ctx => transaktion(() => {
      const r = holeAnfrage(ctx.params.id);
      if (r.status !== 'erfasst') nein(409, 'status_nicht_erlaubt', `Geprüft wird nur im Status "erfasst", diese Anfrage hat "${r.status}".`);
      const daten = JSON.parse(r.daten_json);
      const p = kern.pruefeAnfrage(daten, aktuellePreisliste());
      const entwurf = kern.rueckfrageEntwurf(p, daten);
      const nach = p.vollstaendig ? 'geprueft' : 'rueckfrage';
      wechsle('anfrage', r.status, nach, { vollstaendig: p.vollstaendig });
      db.prepare('UPDATE anfrage SET status = ?, pruefung_json = ? WHERE id = ?')
        .run(nach, JSON.stringify({ ...p, rueckfrageEntwurf: entwurf }), r.id);
      return { status: 200, body: anfrageDto(holeAnfrage(r.id)) };
    }),

    angebotErstellen: ctx => transaktion(() => {
      const r = holeAnfrage(ctx.params.id);
      if (r.status !== 'geprueft') nein(409, 'status_nicht_erlaubt', `Ein Angebot entsteht nur aus einer geprüften Anfrage, diese hat "${r.status}".`);
      const liste_ = aktuellePreisliste();
      const daten = JSON.parse(r.daten_json);
      const calc = kern.berechneAngebot(daten.aufmass, liste_);
      if (!calc.ok) nein(422, 'berechnung_nicht_moeglich', 'Das Angebot kann nicht berechnet werden.', calc.fehler);
      wechsle('anfrage', r.status, 'angebot_erstellt');
      const nr = db.prepare('SELECT COALESCE(MAX(id), 0) + 1 AS n FROM angebot').get().n;
      const nummer = `A-${jetzt().slice(0, 4)}-${String(nr).padStart(4, '0')}`;
      const neu = db.prepare(`INSERT INTO angebot (anfrage_id, nummer, preislisten_version, netto_cent, mwst_prozent, mwst_cent, brutto_cent, erstellt_am)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?)`).run(r.id, nummer, calc.preislistenVersion, calc.nettoCent, calc.mwstProzent, calc.mwstCent, calc.bruttoCent, jetzt());
      const id = Number(neu.lastInsertRowid);
      const ins = db.prepare(`INSERT INTO angebot_position (angebot_id, pos, raum, leistung, typ, bezeichnung, menge, menge_skala, einheit, einzel_cent, betrag_cent)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`);
      for (const p of calc.positionen) ins.run(id, p.pos, p.raum, p.leistung, p.typ, p.bezeichnung, p.menge, p.mengeSkala, p.einheit, p.einzelCent, p.betragCent);
      db.prepare('UPDATE anfrage SET status = ? WHERE id = ?').run('angebot_erstellt', r.id);
      return { status: 201, body: angebotDto(holeAngebot(id)) };
    }),
    angeboteListe: ctx => liste('angebot', ctx, angebotDto),
    angebotLesen: ctx => ({ status: 200, body: angebotDto(holeAngebot(ctx.params.id)) }),
    angebotFreigeben: ctx => {
      const person = ctx.body.freigegebenVon.trim();
      return {
        status: 200,
        body: angebotStatusWechsel(ctx.params.id, 'freigegeben', { freigegebenVon: person }, r => {
          db.prepare("UPDATE angebot SET status = 'freigegeben', freigegeben_von = ?, freigegeben_am = ? WHERE id = ?").run(person, jetzt(), r.id);
        })
      };
    },
    angebotAnnehmen: ctx => ({ status: 200, body: angebotStatusWechsel(ctx.params.id, 'angenommen') }),
    angebotAblehnen: ctx => ({ status: 200, body: angebotStatusWechsel(ctx.params.id, 'abgelehnt') }),

    auftragAnlegen: ctx => transaktion(() => {
      const a = holeAngebot(ctx.params.id);
      const ok = kern.auftragAnlegenErlaubt(a.status);
      if (!ok.ok) nein(409, 'status_nicht_erlaubt', ok.grund);
      if (db.prepare('SELECT 1 AS x FROM auftrag WHERE angebot_id = ?').get(a.id)) nein(409, 'existiert_bereits', 'Zu diesem Angebot gibt es schon einen Auftrag.');
      const b = ctx.body;
      pruefeZeitraum(b.startDatum, b.endDatum);
      const ort = JSON.parse(holeAnfrage(a.anfrage_id).daten_json).einsatzort || {};
      const neu = db.prepare(`INSERT INTO auftrag (angebot_id, titel, einsatz_plz, einsatz_ort, start_datum, ende_datum, erstellt_am)
        VALUES (?, ?, ?, ?, ?, ?, ?)`).run(a.id, b.titel || `Auftrag ${a.nummer}`, ort.plz || null, ort.ort || null, b.startDatum || null, b.endDatum || null, jetzt());
      const auftragId = Number(neu.lastInsertRowid);
      ausgang.meldeEreignis('auftrag.angelegt', { auftragId, angebotId: a.id });
      return { status: 201, body: auftragDto(holeAuftrag(auftragId)) };
    }),
    auftraegeListe: ctx => liste('auftrag', ctx, auftragDto),
    auftragLesen: ctx => ({ status: 200, body: auftragDto(holeAuftrag(ctx.params.id)) }),
    auftragAendern: ctx => transaktion(() => {
      const r = holeAuftrag(ctx.params.id);
      if (r.status === 'abgeschlossen' || r.status === 'storniert') nein(409, 'status_nicht_erlaubt', `Ein Auftrag im Status "${r.status}" wird nicht mehr geändert.`);
      const b = ctx.body;
      const start = b.startDatum !== undefined ? b.startDatum : r.start_datum;
      const ende = b.endDatum !== undefined ? b.endDatum : r.ende_datum;
      pruefeZeitraum(start, ende);
      db.prepare('UPDATE auftrag SET fortschritt_prozent = ?, start_datum = ?, ende_datum = ? WHERE id = ?')
        .run(b.fortschrittProzent !== undefined ? b.fortschrittProzent : r.fortschritt_prozent, start, ende, r.id);
      return { status: 200, body: auftragDto(holeAuftrag(r.id)) };
    }),
    auftragStatus: ctx => transaktion(() => {
      const r = holeAuftrag(ctx.params.id);
      wechsle('auftrag', r.status, ctx.body.status);
      db.prepare('UPDATE auftrag SET status = ? WHERE id = ?').run(ctx.body.status, r.id);
      ausgang.meldeEreignis('auftrag.status_geaendert', { auftragId: r.id, status: ctx.body.status });
      return { status: 200, body: auftragDto(holeAuftrag(r.id)) };
    }),

    buchungAnlegen: ctx => transaktion(() => {
      const a = holeAuftrag(ctx.params.id);
      const b = ctx.body;
      if (!istDatum(b.datum)) nein(422, 'ungueltiges_datum', `datum: ${b.datum} ist kein gültiges Datum.`);
      const neu = db.prepare('INSERT INTO buchung (auftrag_id, art, kategorie, betrag_cent, datum, beschreibung, erstellt_am) VALUES (?, ?, ?, ?, ?, ?, ?)')
        .run(a.id, b.art, b.kategorie.trim(), b.betragCent, b.datum, b.beschreibung || null, jetzt());
      const buchungId = Number(neu.lastInsertRowid);
      ausgang.meldeEreignis('buchung.angelegt', { buchungId, auftragId: a.id, art: b.art });
      return { status: 201, body: buchungDto(db.prepare('SELECT * FROM buchung WHERE id = ?').get(buchungId)) };
    }),
    buchungenListe: ctx => {
      const a = holeAuftrag(ctx.params.id);
      const zeilen = db.prepare('SELECT * FROM buchung WHERE auftrag_id = ? ORDER BY datum, id').all(a.id);
      return { status: 200, body: { items: zeilen.map(buchungDto), gesamt: zeilen.length } };
    },
    /* ---------- Import und Export ---------- */
    buchungenImportieren: ctx => transaktion(() => {
      const a = holeAuftrag(ctx.params.id);
      const b = ctx.body;
      const gelesen = kern.buchungenAusCsv(b.csv, { auftragId: a.id });
      if (!gelesen.ok) nein(422, 'import_ungueltig', 'Die CSV-Datei hat Fehler. Es wurde nichts gespeichert.', gelesen.fehler);
      /* Doppelte erkennen: jede vorhandene Buchung deckt höchstens eine Zeile der Datei ab */
      const schluessel = x => JSON.stringify([x.datum, x.art, x.kategorie, x.betragCent, x.beschreibung || null]);
      const vorhanden = new Map();
      for (const v of db.prepare('SELECT * FROM buchung WHERE auftrag_id = ?').all(a.id)) {
        const k = schluessel({ datum: v.datum, art: v.art, kategorie: v.kategorie, betragCent: v.betrag_cent, beschreibung: v.beschreibung });
        vorhanden.set(k, (vorhanden.get(k) || 0) + 1);
      }
      const zeilen = gelesen.zeilen.map(z => {
        const k = schluessel(z);
        const rest = vorhanden.get(k) || 0;
        if (rest > 0) { vorhanden.set(k, rest - 1); return { zeile: z.zeile, status: 'doppelt', datum: z.datum, art: z.art, kategorie: z.kategorie, betragCent: z.betragCent }; }
        return { zeile: z.zeile, status: 'neu', datum: z.datum, art: z.art, kategorie: z.kategorie, betragCent: z.betragCent };
      });
      const doppelte = zeilen.filter(z => z.status === 'doppelt');
      const modus = b.doppelte || 'ablehnen';
      if (doppelte.length && modus === 'ablehnen') {
        nein(422, 'doppelte_zeilen', 'Einige Buchungen gibt es schon. Es wurde nichts gespeichert. Mit "doppelte": "ueberspringen" werden sie ausgelassen.', doppelte.map(z => `Zeile ${z.zeile}: gleiche Buchung gibt es schon.`));
      }
      const neue = gelesen.zeilen.filter((_, i) => zeilen[i].status === 'neu');
      if (!b.nurPruefen) {
        const ein = db.prepare("INSERT INTO buchung (auftrag_id, art, kategorie, betrag_cent, datum, beschreibung, quelle, erstellt_am) VALUES (?, ?, ?, ?, ?, ?, 'csv', ?)");
        for (const z of neue) ein.run(a.id, z.art, z.kategorie, z.betragCent, z.datum, z.beschreibung, jetzt());
        if (neue.length) ausgang.meldeEreignis('buchungen.importiert', { auftragId: a.id, anzahl: neue.length });
      }
      const summe = art => neue.filter(z => z.art === art).reduce((s, z) => s + z.betragCent, 0);
      return { status: 200, body: { nurPruefen: !!b.nurPruefen, geprueft: zeilen.length, angelegt: b.nurPruefen ? 0 : neue.length, uebersprungen: doppelte.length, summeEinnahmenCent: summe('einnahme'), summeAusgabenCent: summe('ausgabe'), zeilen } };
    }),
    anfragenImportieren: ctx => transaktion(() => {
      const b = ctx.body;
      const schluessel = x => JSON.stringify([x.betreff || '', x.text || '', (x.kunde && x.kunde.name) || '', (x.kunde && x.kunde.email) || '']);
      const bekannt = new Set(db.prepare('SELECT betreff, text, daten_json FROM anfrage').all().map(r => schluessel({ betreff: r.betreff, text: r.text, kunde: JSON.parse(r.daten_json).kunde })));
      const status = b.anfragen.map(x => { const k = schluessel(x); if (bekannt.has(k)) return 'doppelt'; bekannt.add(k); return 'neu'; }); /* auch doppelte innerhalb der Datei */
      const doppelte = status.map((s, i) => (s === 'doppelt' ? i + 1 : 0)).filter(Boolean);
      if (doppelte.length && (b.doppelte || 'ablehnen') === 'ablehnen') {
        nein(422, 'doppelte_eintraege', 'Einige Anfragen gibt es schon. Es wurde nichts gespeichert. Mit "doppelte": "ueberspringen" werden sie ausgelassen.', doppelte.map(n => `Eintrag ${n}: gleiche Anfrage gibt es schon.`));
      }
      const ids = [];
      if (!b.nurPruefen) {
        b.anfragen.forEach((x, i) => {
          if (status[i] !== 'neu') return;
          const neu = db.prepare('INSERT INTO anfrage (eingang_am, quelle, betreff, text, daten_json) VALUES (?, ?, ?, ?, ?)').run(jetzt(), 'import', x.betreff || null, x.text || null, JSON.stringify(nurDaten(x)));
          const id = Number(neu.lastInsertRowid);
          kundeAbgleichen(id, nurDaten(x));
          ausgang.meldeEreignis('anfrage.angelegt', { anfrageId: id, quelle: 'import' });
          ids.push(id);
        });
      }
      return { status: 200, body: { nurPruefen: !!b.nurPruefen, geprueft: b.anfragen.length, angelegt: ids.length, uebersprungen: doppelte.length, ids } };
    }),
    exportBuchungenCsv: ctx => {
      const wo = []; const args = [];
      if (ctx.query.auftragId !== undefined) { holeAuftrag(ctx.query.auftragId); wo.push('auftrag_id = ?'); args.push(ctx.query.auftragId); }
      for (const [k, op] of [['von', '>='], ['bis', '<=']]) {
        if (ctx.query[k] !== undefined) { if (!istDatum(ctx.query[k])) nein(422, 'ungueltiges_datum', `${k}: ${ctx.query[k]} ist kein gültiges Datum.`); wo.push(`datum ${op} ?`); args.push(ctx.query[k]); }
      }
      const zeilen = db.prepare(`SELECT * FROM buchung${wo.length ? ' WHERE ' + wo.join(' AND ') : ''} ORDER BY auftrag_id, datum, id`).all(...args);
      return { status: 200, text: kern.buchungenCsv(zeilen.map(buchungDto)), contentType: 'text/csv; charset=utf-8', header: { 'Content-Disposition': 'attachment; filename="buchungen.csv"' } };
    },
    exportAuftraegeCsv: () => {
      const zeilen = db.prepare('SELECT a.*, g.brutto_cent FROM auftrag a JOIN angebot g ON g.id = a.angebot_id ORDER BY a.id').all();
      const kopf = ['id', 'titel', 'status', 'einsatzPlz', 'einsatzOrt', 'startDatum', 'endDatum', 'fortschrittProzent', 'angebotBrutto'];
      const csv = kern.schreibeCsv([kopf, ...zeilen.map(r => [r.id, r.titel, r.status, r.einsatz_plz, r.einsatz_ort, r.start_datum, r.ende_datum, r.fortschritt_prozent, kern.centText(r.brutto_cent)])], { bom: true });
      return { status: 200, text: csv, contentType: 'text/csv; charset=utf-8', header: { 'Content-Disposition': 'attachment; filename="auftraege.csv"' } };
    },
    exportDatenJson: () => ({
      status: 200,
      body: {
        exportVersion: 1, erstelltAm: jetzt(),
        anfragen: db.prepare('SELECT * FROM anfrage ORDER BY id').all().map(anfrageDto),
        angebote: db.prepare('SELECT * FROM angebot ORDER BY id').all().map(angebotDto),
        auftraege: db.prepare('SELECT * FROM auftrag ORDER BY id').all().map(auftragDto),
        buchungen: db.prepare('SELECT * FROM buchung ORDER BY id').all().map(buchungDto),
        personen: db.prepare('SELECT * FROM person ORDER BY id').all().map(personDto),
        termine: termineLaden('', [], 100000),
        aufgaben: db.prepare('SELECT * FROM aufgabe ORDER BY id').all().map(aufgabeDto),
        nachtraege: db.prepare('SELECT * FROM nachtrag ORDER BY id').all().map(nachtragDto)
      },
      header: { 'Content-Disposition': 'attachment; filename="auftragswerk-daten.json"' }
    }),
    /* ---------- Ausgang (Ereignisse an Ziele) ---------- */
    ausgangZiele: () => ({ status: 200, body: { items: ausgang.zieleOeffentlich() } }),
    ausgangLieferungen: ctx => {
      const wo = []; const args = [];
      for (const k of ['status', 'ziel']) if (ctx.query[k] !== undefined) { wo.push(`${k} = ?`); args.push(ctx.query[k]); }
      const w = wo.length ? ' WHERE ' + wo.join(' AND ') : '';
      const limit = ctx.query.limit === undefined ? 100 : ctx.query.limit;
      const zeilen = db.prepare(`SELECT * FROM ausgang${w} ORDER BY id DESC LIMIT ?`).all(...args, limit);
      const zaehler = { offen: 0, gesendet: 0, aufgegeben: 0 };
      for (const z of db.prepare('SELECT status, COUNT(*) AS n FROM ausgang GROUP BY status').all()) zaehler[z.status] = z.n;
      return { status: 200, body: { items: zeilen.map(lieferungDto), zaehler } };
    },
    ausgangVerarbeiten: async () => ({ status: 200, body: await ausgang.verarbeite() }),
    ausgangLieferungErneut: ctx => {
      const z = db.prepare('SELECT * FROM ausgang WHERE id = ?').get(ctx.params.id);
      if (!z) nein(404, 'nicht_gefunden', `Lieferung ${ctx.params.id} gibt es nicht.`);
      if (!ausgang.erneut(z.id)) nein(409, 'status_nicht_erlaubt', `Nur aufgegebene Lieferungen lassen sich erneut senden, diese hat "${z.status}".`);
      return { status: 200, body: lieferungDto(db.prepare('SELECT * FROM ausgang WHERE id = ?').get(z.id)) };
    },
    ausgangTest: async ctx => {
      const id = transaktion(() => ausgang.meldeTest(ctx.body.ziel));
      if (id === null) nein(404, 'nicht_gefunden', `Ein Ziel "${ctx.body.ziel}" gibt es nicht in der Konfiguration.`);
      await ausgang.verarbeite();
      return { status: 201, body: lieferungDto(db.prepare('SELECT * FROM ausgang WHERE id = ?').get(id)) };
    },
    finanzenLesen: ctx => {
      const a = holeAuftrag(ctx.params.id);
      const zeilen = db.prepare('SELECT art, kategorie, betrag_cent FROM buchung WHERE auftrag_id = ?').all(a.id);
      const z = kern.zusammenfassung(zeilen.map(b => ({ art: b.art, kategorie: b.kategorie, betragCent: b.betrag_cent })));
      if (!z.ok) nein(500, 'buchungen_ungueltig', 'Gespeicherte Buchungen sind nicht in Ordnung.', z.fehler);
      return { status: 200, body: { einnahmenCent: z.einnahmenCent, ausgabenCent: z.ausgabenCent, saldoCent: z.saldoCent, margePromille: z.margePromille, nachKategorie: z.nachKategorie } };
    }
  };
}

const lieferungDto = r => ({
  id: r.id, ereignis: r.ereignis, ereignisId: r.ereignis_id, ziel: r.ziel, erzeugtAm: r.erzeugt_am, status: r.status, versuche: r.versuche,
  naechsterVersuchAm: r.status === 'offen' ? new Date(r.faellig_ms).toISOString() : null,
  letzterFehler: r.letzter_fehler, letzterStatus: r.letzter_status
});

const buchungDto = r => ({
  id: r.id, auftragId: r.auftrag_id, art: r.art, kategorie: r.kategorie, betragCent: r.betrag_cent, datum: r.datum,
  beschreibung: r.beschreibung, quelle: r.quelle, erstelltAm: r.erstellt_am
});

/* Legt beim ersten Start die Beispielpreisliste an (erfundene Werte, der Betrieb ersetzt sie über POST /preisliste). */
function startDaten(db, jetzt) {
  if (db.prepare('SELECT COUNT(*) AS n FROM preisliste').get().n > 0) return false;
  const l = kern.beispielPreisliste();
  db.prepare('INSERT INTO preisliste (version, gueltig_ab, werte_json, erstellt_am) VALUES (1, ?, ?, ?)')
    .run(l.gueltigAb, JSON.stringify({ mwstProzent: l.mwstProzent, anfahrtCent: l.anfahrtCent, leistungen: l.leistungen }), jetzt());
  return true;
}

module.exports = { baueHandlers, startDaten, istDatum };
