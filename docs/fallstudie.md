[Repository](../README.md) · [Live-Demo](https://callmeludii.github.io/auftragswerk-demo/#demo)

![Projektbanner Auftragswerk](assets/banner.jpg)

# Auftragswerk · Vom Aufmaß zur Einsatzplanung

## Ausgangslage

Eine Maleranfrage kommt zunächst mit unterschiedlichen Angaben an. Für einen prüfbaren Angebotsentwurf braucht das Büro ein vollständiges Aufmaß und eine nachvollziehbare Preisgrundlage. Nach Annahme des Angebots benötigt die Einsatzplanung denselben Vorgang mit Terminen und zugewiesenen Personen. Auftragswerk bildet diese Übergaben in einem Prototyp ab.

## Mein Beitrag

Ich habe die fachlichen Übergaben zwischen Aufmaß, Angebot, Freigabe und Einsatzplanung in einem Prototyp abgebildet. Der lokale Stand enthält die Oberfläche, die dokumentierte API und fiktive Beispielvorgänge. In der Live-Demo steckt dieselbe Angebotsberechnung wie im lokalen Server.

## Der Ablauf

| Schritt | Entscheidung | Ergebnis |
| --- | --- | --- |
| Anfrage erfassen | Sind Maße und Leistungen vollständig? | Erfasste Anfrage oder Rückfrage |
| Angebot berechnen | Welche Arbeiten, Materialmengen und Pauschalen ergeben sich aus dem Aufmaß? | Nachvollziehbare Positionen und Summe |
| Redaktion der Angebote | Wer gibt den Entwurf frei und ist die Annahme dokumentiert? | Freigegebenes und anschließend angenommenes Angebot |
| Auftrag und Termin | Wer übernimmt den Einsatz und ist die Person verfügbar? | Geplanter Auftrag mit Termin und Zuweisung |
| Nachträge und Buchungen | Welche Änderungen und Einnahmen oder Ausgaben gehören zum Auftrag? | Auftragsbezogene Übersicht |

## Entscheidungen in der Umsetzung

- **Freigabe als eigener Schritt.** Der technische Entwurf und die Entscheidung des Büros haben eigene Zustände. Ein Auftrag entsteht aus einem angenommenen Angebot.
- **Kalkulation in Cent.** Arbeit, Material, Anfahrt und Steuer werden nachvollziehbar berechnet. Die Browser-Demo baut auf derselben Kalkulation auf.
- **Nachvollziehbare Terminplanung.** Die lokale App prüft Zuweisungen und Doppelbelegungen für Personen.
- **Fiktive Demo-Daten aus demselben Prozess.** Der lokale Start erzeugt Beispielvorgänge über die Fachlogik. So kann man mehrere Zustände direkt in der Anwendung untersuchen.

## Woran man den Stand prüfen kann

Die Tests decken die Angebotsregeln, Statuswechsel, Datenbankmigrationen, Rollen, Terminüberschneidungen, Import/Export und die dokumentierte API ab. Für ausgewählte Berechnungen und Datenformate gibt es Gegenrechnungen in Python. Diese Prüfungen beschreiben den Prototyp. Ein Einsatz bei Kunden und eingesparte Arbeitszeit sind in dieser Fallstudie nicht belegt.

## Nächster Pilot

Ein sinnvoller Pilot würde einen Angebotstyp im Malerhandwerk auswählen und die Rückfragen, aktive Bearbeitungszeit und Korrekturen am Angebotsentwurf erfassen. Anschließend ließe sich prüfen, wo die Übergabe an Terminplanung und Buchhaltung heute Nacharbeit verursacht und welche Schnittstelle gebraucht wird.
