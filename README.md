![Auftragswerk – Projektbanner](docs/assets/banner.jpg)

# Auftragswerk

<p><img src="docs/assets/node.png" alt="Node.js" height="26"> <img src="docs/assets/sqlite.png" alt="SQLite" height="26"> <img src="docs/assets/javascript.png" alt="JavaScript" height="26"> <img src="docs/assets/openapi.png" alt="OpenAPI" height="26"></p>

Auftragswerk ist ein Prototyp für das Malerhandwerk. Er verbindet Anfrage, Aufmaß, Angebotsentwurf, Freigabe und Einsatzplanung in einem Vorgang. Nachträge und Buchungen bleiben dem Auftrag zugeordnet.

[Live-Demo starten](https://callmeludii.github.io/auftragswerk-demo/#demo) · [Fallstudie lesen](docs/fallstudie.md) · [Lokal starten](docs/lokal-starten.md) · [API-Dokumentation](docs/api.md)

## Einblick in die Live-Demo

| Angebotskalkulation | Einsatzplanung |
| --- | --- |
| ![Angebotsentwurf mit Arbeit, Material, Anfahrt und ausgewiesener Summe](docs/assets/auftragswerk-angebot.jpg) | ![Angelegter Demo-Auftrag mit Einsatzdatum und zugewiesener Person](docs/assets/auftragswerk-termin.jpg) |

Die Aufnahmen zeigen denselben fiktiven Malerauftrag. In der [Live-Demo](https://callmeludii.github.io/auftragswerk-demo/#demo) kannst du beide Schritte selbst ausführen.

## Mein Beitrag

Ich habe den Ablauf für ein Malergewerk von Anfrage und Aufmaß bis zur Auftrags- und Terminplanung ausgearbeitet und als Prototyp umgesetzt. Dazu gehören die nachvollziehbare Angebotskalkulation, Freigabeschritte, auftragsbezogene Buchungen und die dokumentierte API. Der veröffentlichte Stand wurde mit 91 automatisierten Tests und einem lokalen Erststart geprüft.

## In drei Minuten durchspielen

1. Übernimm die fiktive Anfrage für ein Wohnzimmer und trage die Maße ein. Lass für einen Fehlerfall zuerst die Höhe leer.
2. Berechne den Angebotsentwurf, prüfe die Positionen und gib ihn frei. Bestätige anschließend die fiktive Annahme.
3. Lege den Auftrag an, plane den Einsatz und erfasse eine Beispielbuchung. Der Vorgang lässt sich als JSON herunterladen.

Die Live-Demo nutzt **dieselbe Angebotsberechnung wie der lokale Server**. Sie führt die nachfolgenden Statuswechsel im Browser vor. Die vollständige lokale Demo enthält außerdem Dashboard, Posteingang, Terminlisten und weitere fiktive Aufträge.

## Lokale Anwendung

Node.js ab Version 24. Die Anwendung verwendet die mit Node.js ausgelieferte SQLite-Schnittstelle. Für den Start sind keine npm-Abhängigkeiten zu installieren.

```sh
npm run demo
```

Beim ersten Start erscheinen die URL **http://127.0.0.1:8091/** und das erzeugte Anmeldetoken im Terminal. Die Demo erzeugt ihre Datenbank aus fiktiven Fällen. Die Daten bleiben lokal erhalten, bis du sie zurücksetzt. Anleitung zu Anmeldung, Fehlersuche und Zurücksetzen unter [Lokal starten](docs/lokal-starten.md).

## Technischer Aufbau

| Bereich | Inhalt |
| --- | --- |
| [Oberfläche](ui/) | Dashboard, Posteingang, Termine und Import/Export |
| [Fachlogik](kern/) | Aufmaß, Angebot, Statuswechsel, Termine, Buchungen und CSV |
| [Server](server/) | Node.js, lokale API, Rollen, Sitzungen und SQLite-Migrationen |
| [Datenmodell](docs/datenmodell.md) | Entitäten und Beziehungen |
| [OpenAPI](openapi/openapi.json) | Endpunkte, Eingaben, Rollen und Antworten |
| [Tests](tests/) | Fachlogik, SQLite, API, Beispieldaten und unabhängige Python-Gegenrechnungen |

```sh
npm test
npm run build:demo
```

Für Teile der Tests wird Python 3 benötigt. Der zweite Befehl erzeugt das Browser-Modul neu, wenn sich die Angebotsberechnung ändert.

**Projektstand:** Vorführbarer Prototyp für ein Gewerk. Die Demo verwendet erfundene Preise und Vorgänge. Ein Produktivbetrieb, die Anbindung an Buchhaltungssoftware und eine rechtsverbindliche Rechnungsstellung sind außerhalb des gezeigten Umfangs.
