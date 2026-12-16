-- Grundmodell: Preisliste, Kunde, Anfrage, Angebot, Auftrag, Person, Termin, Buchung, Nachtrag, Aufgabe.
-- Geld in ganzen Cent. Zeiten als Text im Format ISO 8601 (zum Beispiel 2026-03-01T08:00:00).
-- Nur erfundene Beispieldaten verwenden.

CREATE TABLE preisliste (
  id INTEGER PRIMARY KEY,
  version INTEGER NOT NULL UNIQUE CHECK (version >= 1),
  gueltig_ab TEXT NOT NULL,
  werte_json TEXT NOT NULL CHECK (json_valid(werte_json)),
  erstellt_am TEXT NOT NULL
);

CREATE TABLE kunde (
  id INTEGER PRIMARY KEY,
  name TEXT NOT NULL CHECK (name <> ''),
  email TEXT,
  telefon TEXT,
  strasse TEXT,
  plz TEXT,
  ort TEXT,
  erstellt_am TEXT NOT NULL
);

CREATE TABLE anfrage (
  id INTEGER PRIMARY KEY,
  kunde_id INTEGER REFERENCES kunde(id),
  eingang_am TEXT NOT NULL,
  quelle TEXT NOT NULL CHECK (quelle IN ('manuell', 'email', 'import', 'webhook')),
  betreff TEXT,
  text TEXT,
  status TEXT NOT NULL DEFAULT 'erfasst'
    CHECK (status IN ('erfasst', 'rueckfrage', 'geprueft', 'angebot_erstellt', 'abgelehnt')),
  daten_json TEXT NOT NULL DEFAULT '{}' CHECK (json_valid(daten_json)),
  pruefung_json TEXT CHECK (pruefung_json IS NULL OR json_valid(pruefung_json))
);

CREATE TABLE angebot (
  id INTEGER PRIMARY KEY,
  anfrage_id INTEGER NOT NULL REFERENCES anfrage(id),
  nummer TEXT NOT NULL UNIQUE CHECK (nummer <> ''),
  status TEXT NOT NULL DEFAULT 'entwurf'
    CHECK (status IN ('entwurf', 'freigegeben', 'angenommen', 'abgelehnt', 'abgelaufen', 'verworfen')),
  preislisten_version INTEGER NOT NULL REFERENCES preisliste(version),
  netto_cent INTEGER NOT NULL CHECK (netto_cent >= 0),
  mwst_prozent INTEGER NOT NULL CHECK (mwst_prozent BETWEEN 0 AND 30),
  mwst_cent INTEGER NOT NULL CHECK (mwst_cent >= 0),
  brutto_cent INTEGER NOT NULL,
  erstellt_am TEXT NOT NULL,
  freigegeben_von TEXT,
  freigegeben_am TEXT,
  CHECK (brutto_cent = netto_cent + mwst_cent),
  -- Alles außer Entwurf und Verworfen braucht eine Freigabe durch eine benannte Person.
  CHECK (status IN ('entwurf', 'verworfen')
         OR (freigegeben_von IS NOT NULL AND freigegeben_von <> '' AND freigegeben_am IS NOT NULL))
);

CREATE TABLE angebot_position (
  id INTEGER PRIMARY KEY,
  angebot_id INTEGER NOT NULL REFERENCES angebot(id),
  pos INTEGER NOT NULL CHECK (pos >= 1),
  raum TEXT,
  leistung TEXT NOT NULL,
  typ TEXT NOT NULL CHECK (typ IN ('arbeit', 'material', 'pauschal')),
  bezeichnung TEXT NOT NULL,
  menge INTEGER NOT NULL CHECK (menge >= 0),
  menge_skala INTEGER NOT NULL CHECK (menge_skala IN (1, 100)),
  einheit TEXT NOT NULL,
  einzel_cent INTEGER NOT NULL CHECK (einzel_cent >= 0),
  betrag_cent INTEGER NOT NULL CHECK (betrag_cent >= 0),
  UNIQUE (angebot_id, pos)
);

-- Ein freigegebenes Angebot und seine Positionen sind gesperrt.
CREATE TRIGGER angebot_position_sperre_insert BEFORE INSERT ON angebot_position
WHEN (SELECT status FROM angebot WHERE id = NEW.angebot_id) <> 'entwurf'
BEGIN
  SELECT RAISE(ABORT, 'Positionen eines Angebots, das kein Entwurf mehr ist, sind gesperrt.');
END;

CREATE TRIGGER angebot_position_sperre_update BEFORE UPDATE ON angebot_position
WHEN (SELECT status FROM angebot WHERE id = OLD.angebot_id) <> 'entwurf'
BEGIN
  SELECT RAISE(ABORT, 'Positionen eines Angebots, das kein Entwurf mehr ist, sind gesperrt.');
END;

CREATE TRIGGER angebot_position_sperre_delete BEFORE DELETE ON angebot_position
WHEN (SELECT status FROM angebot WHERE id = OLD.angebot_id) <> 'entwurf'
BEGIN
  SELECT RAISE(ABORT, 'Positionen eines Angebots, das kein Entwurf mehr ist, sind gesperrt.');
END;

CREATE TRIGGER angebot_summen_sperre BEFORE UPDATE OF anfrage_id, nummer, preislisten_version, netto_cent,
  mwst_prozent, mwst_cent, brutto_cent, freigegeben_von, freigegeben_am ON angebot
WHEN OLD.status <> 'entwurf'
BEGIN
  SELECT RAISE(ABORT, 'Summen und Freigabe eines Angebots, das kein Entwurf mehr ist, sind gesperrt.');
END;

CREATE TRIGGER angebot_loeschen_sperre BEFORE DELETE ON angebot
WHEN OLD.status <> 'entwurf'
BEGIN
  SELECT RAISE(ABORT, 'Ein Angebot, das kein Entwurf mehr ist, kann nicht gelöscht werden.');
END;

CREATE TABLE auftrag (
  id INTEGER PRIMARY KEY,
  angebot_id INTEGER NOT NULL UNIQUE REFERENCES angebot(id),
  titel TEXT NOT NULL CHECK (titel <> ''),
  status TEXT NOT NULL DEFAULT 'angelegt'
    CHECK (status IN ('angelegt', 'geplant', 'in_arbeit', 'abgeschlossen', 'storniert')),
  einsatz_plz TEXT,
  einsatz_ort TEXT,
  start_datum TEXT,
  ende_datum TEXT,
  fortschritt_prozent INTEGER NOT NULL DEFAULT 0 CHECK (fortschritt_prozent BETWEEN 0 AND 100),
  erstellt_am TEXT NOT NULL,
  CHECK (start_datum IS NULL OR ende_datum IS NULL OR ende_datum >= start_datum)
);

-- Ein Auftrag entsteht nur aus einem angenommenen Angebot.
CREATE TRIGGER auftrag_nur_aus_angenommenem_angebot BEFORE INSERT ON auftrag
WHEN (SELECT status FROM angebot WHERE id = NEW.angebot_id) IS NOT 'angenommen'
BEGIN
  SELECT RAISE(ABORT, 'Ein Auftrag entsteht nur aus einem angenommenen Angebot.');
END;

CREATE TABLE person (
  id INTEGER PRIMARY KEY,
  name TEXT NOT NULL CHECK (name <> ''),
  rolle TEXT,
  aktiv INTEGER NOT NULL DEFAULT 1 CHECK (aktiv IN (0, 1))
);

CREATE TABLE termin (
  id INTEGER PRIMARY KEY,
  auftrag_id INTEGER NOT NULL REFERENCES auftrag(id),
  titel TEXT NOT NULL CHECK (titel <> ''),
  beginn TEXT NOT NULL,
  ende TEXT NOT NULL,
  CHECK (ende > beginn)
);

CREATE TABLE zuweisung (
  id INTEGER PRIMARY KEY,
  termin_id INTEGER NOT NULL REFERENCES termin(id),
  person_id INTEGER NOT NULL REFERENCES person(id),
  UNIQUE (termin_id, person_id)
);

CREATE TABLE buchung (
  id INTEGER PRIMARY KEY,
  auftrag_id INTEGER NOT NULL REFERENCES auftrag(id),
  art TEXT NOT NULL CHECK (art IN ('einnahme', 'ausgabe')),
  kategorie TEXT NOT NULL CHECK (kategorie <> ''),
  betrag_cent INTEGER NOT NULL CHECK (betrag_cent > 0),
  datum TEXT NOT NULL,
  beschreibung TEXT,
  quelle TEXT NOT NULL DEFAULT 'manuell' CHECK (quelle IN ('manuell', 'csv')),
  erstellt_am TEXT NOT NULL
);

-- Buchungen werden nie geändert oder gelöscht. Fehler korrigiert man mit einer Gegenbuchung.
CREATE TRIGGER buchung_sperre_update BEFORE UPDATE ON buchung
BEGIN
  SELECT RAISE(ABORT, 'Buchungen werden nicht geändert. Bitte eine Gegenbuchung anlegen.');
END;

CREATE TRIGGER buchung_sperre_delete BEFORE DELETE ON buchung
BEGIN
  SELECT RAISE(ABORT, 'Buchungen werden nicht gelöscht. Bitte eine Gegenbuchung anlegen.');
END;

CREATE TABLE nachtrag (
  id INTEGER PRIMARY KEY,
  auftrag_id INTEGER NOT NULL REFERENCES auftrag(id),
  titel TEXT NOT NULL CHECK (titel <> ''),
  betrag_cent INTEGER NOT NULL,
  status TEXT NOT NULL DEFAULT 'offen' CHECK (status IN ('offen', 'freigegeben', 'abgelehnt')),
  erstellt_am TEXT NOT NULL
);

CREATE TABLE aufgabe (
  id INTEGER PRIMARY KEY,
  auftrag_id INTEGER REFERENCES auftrag(id),
  person_id INTEGER REFERENCES person(id),
  titel TEXT NOT NULL CHECK (titel <> ''),
  status TEXT NOT NULL DEFAULT 'offen' CHECK (status IN ('offen', 'in_arbeit', 'erledigt')),
  faellig_am TEXT
);

CREATE INDEX idx_anfrage_status ON anfrage(status);
CREATE INDEX idx_angebot_anfrage ON angebot(anfrage_id);
CREATE INDEX idx_position_angebot ON angebot_position(angebot_id);
CREATE INDEX idx_termin_auftrag ON termin(auftrag_id);
CREATE INDEX idx_termin_beginn ON termin(beginn);
CREATE INDEX idx_zuweisung_person ON zuweisung(person_id);
CREATE INDEX idx_buchung_auftrag ON buchung(auftrag_id);
CREATE INDEX idx_nachtrag_auftrag ON nachtrag(auftrag_id);
CREATE INDEX idx_aufgabe_auftrag ON aufgabe(auftrag_id);
