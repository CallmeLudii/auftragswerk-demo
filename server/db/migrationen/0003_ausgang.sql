-- Phase 9: Ausgang (Ereignisse an Ziele senden). Wird in derselben Transaktion wie die Änderung geschrieben (Postausgang),
-- damit nie ein Ereignis ohne Änderung und nie eine Änderung ohne Ereignis entsteht.
CREATE TABLE ausgang (
  id INTEGER PRIMARY KEY,
  ereignis TEXT NOT NULL,
  ereignis_id TEXT NOT NULL CHECK (length(ereignis_id) = 36),
  ziel TEXT NOT NULL,
  erzeugt_am TEXT NOT NULL,
  nutzlast_json TEXT NOT NULL CHECK (json_valid(nutzlast_json)),
  status TEXT NOT NULL DEFAULT 'offen' CHECK (status IN ('offen', 'gesendet', 'aufgegeben')),
  versuche INTEGER NOT NULL DEFAULT 0 CHECK (versuche >= 0),
  faellig_ms INTEGER NOT NULL,
  abgeschlossen_ms INTEGER,
  letzter_fehler TEXT,
  letzter_status INTEGER,
  CHECK ((status = 'offen') = (abgeschlossen_ms IS NULL))
);
CREATE INDEX ausgang_faellig ON ausgang (status, faellig_ms);
CREATE UNIQUE INDEX ausgang_einmal ON ausgang (ereignis_id, ziel);
