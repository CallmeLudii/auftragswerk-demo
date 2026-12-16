# Datenmodell (Migration 0001)

Datei: `server/db/migrationen/0001_grundmodell.sql`. Geld in ganzen Cent, Zeiten als Text im Format ISO 8601. Bestehende Migrationen werden nie geändert, Neues kommt als nächste Nummer.

| Tabelle | Inhalt | Besonderheit |
|---|---|---|
| `preisliste` | Versionierte Preisliste als JSON | Ein Angebot merkt sich die Version, mit der es gerechnet wurde |
| `kunde` | Name, Kontakt, Adresse | Nur erfundene Beispieldaten |
| `anfrage` | Eingang, Quelle (`manuell`, `email`, `import`, `webhook`), Status, Angaben und Prüfergebnis als JSON | Status: `erfasst`, `rueckfrage`, `geprueft`, `angebot_erstellt`, `abgelehnt` |
| `angebot` | Nummer, Status, Summen netto/MwSt/brutto, Freigabe | Brutto muss Netto plus MwSt sein. Ab Freigabe braucht es eine benannte Person |
| `angebot_position` | Positionen mit Menge, Einzelpreis, Betrag | Ab Freigabe gesperrt (Trigger) |
| `auftrag` | Aus genau einem angenommenen Angebot, Status, Einsatzort, Zeitraum, Fortschritt 0 bis 100 | Nur aus angenommenem Angebot (Trigger), je Angebot höchstens ein Auftrag |
| `person` | Mitarbeitende | `aktiv` 0 oder 1 |
| `termin` | Termin je Auftrag | Ende muss nach Beginn liegen |
| `zuweisung` | Person zu Termin | Eine Person nur einmal je Termin. Doppelbelegung über Termine hinweg prüft Phase 5 |
| `buchung` | Einnahme oder Ausgabe je Auftrag | Betrag größer 0, nie ändern oder löschen, Korrektur per Gegenbuchung |
| `nachtrag` | Änderung am Auftrag mit Betrag | Betrag darf negativ sein |
| `aufgabe` | Aufgabenliste | Optional mit Auftrag und Person |

## Was die Datenbank sichert und was der Kern

- Datenbank: gültige Werte, Fremdschlüssel, Sperren nach Freigabe, Buchungen unveränderlich.
- Kern (`kern/`): welcher Statuswechsel erlaubt ist, Berechnung, Prüfung. Die Datenbank erzwingt die Reihenfolge der Statuswechsel nicht, das ist Aufgabe des Kerns und ab Phase 3 der Schnittstelle.

## Rechenregeln im Kern

Siehe Kopf von `kern/angebot.js`. Kurz: ganze Zahlen, kaufmännisch gerundet je Position, Netto = Summe der gerundeten Positionen. Die Beispielpreise in `kern/preisliste.js` sind erfunden.
