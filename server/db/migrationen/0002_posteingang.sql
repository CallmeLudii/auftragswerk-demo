-- Phase 7: Posteingang (eingegangene E-Mails, vorsortiert) und Wiederholungsschutz für Webhooks.
CREATE TABLE posteingang (
  id INTEGER PRIMARY KEY,
  eingang_am TEXT NOT NULL,
  quelle TEXT NOT NULL CHECK (quelle IN ('webhook', 'einfuegen', 'eml')),
  nachrichten_id TEXT UNIQUE CHECK (nachrichten_id IS NULL OR nachrichten_id <> ''),
  von_name TEXT,
  von_email TEXT,
  betreff TEXT,
  text TEXT NOT NULL,
  klasse TEXT NOT NULL CHECK (klasse IN ('anfrage', 'unklar', 'sonstiges')),
  punkte INTEGER NOT NULL,
  gruende_json TEXT NOT NULL CHECK (json_valid(gruende_json)),
  status TEXT NOT NULL DEFAULT 'neu' CHECK (status IN ('neu', 'uebernommen', 'verworfen')),
  anfrage_id INTEGER REFERENCES anfrage(id),
  CHECK ((status = 'uebernommen') = (anfrage_id IS NOT NULL))
);
CREATE INDEX posteingang_status ON posteingang (status, klasse, id);

CREATE TABLE webhook_gesehen (
  signatur TEXT PRIMARY KEY CHECK (length(signatur) = 64),
  gesehen_am TEXT NOT NULL
);
