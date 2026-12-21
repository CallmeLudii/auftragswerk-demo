![Auftragswerk – Projektbanner](docs/assets/banner.jpg)

# Auftragswerk

<p><img src="docs/assets/node.png" alt="Node.js" height="26"> <img src="docs/assets/sqlite.png" alt="SQLite" height="26"> <img src="docs/assets/javascript.png" alt="JavaScript" height="26"> <img src="docs/assets/openapi.png" alt="OpenAPI" height="26"></p>

Auftragswerk ist ein Prototyp für das Malerhandwerk. Er verbindet Anfrage, Aufmaß, Angebotsentwurf, Freigabe und Einsatzplanung in einem Vorgang. Nachträge und Buchungen bleiben dem Auftrag zugeordnet.

[Live-Demo starten](https://callmeludii.github.io/auftragswerk-demo/#demo) · [Fallstudie lesen](docs/fallstudie.md) · [Praxistest und Messprotokoll](docs/praxistest.md) · [Lokal starten](docs/lokal-starten.md) · [API-Dokumentation](docs/api.md)

[![Tests](https://github.com/CallmeLudii/auftragswerk-demo/actions/workflows/tests.yml/badge.svg)](https://github.com/CallmeLudii/auftragswerk-demo/actions/workflows/tests.yml)

## Einblick in die Live-Demo

| Angebotskalkulation | Einsatzplanung |
| --- | --- |
| ![Angebotsentwurf mit Arbeit, Material, Anfahrt und ausgewiesener Summe](docs/assets/auftragswerk-angebot.jpg) | ![Angelegter Demo-Auftrag mit Einsatzdatum und zugewiesener Person](docs/assets/auftragswerk-termin.jpg) |

Die Aufnahmen zeigen denselben fiktiven Malerauftrag. In der [Live-Demo](https://callmeludii.github.io/auftragswerk-demo/#demo) kannst du beide Schritte selbst ausführen.

## Mein Beitrag

Ich habe den Ablauf für ein Malergewerk von Anfrage und Aufmaß bis zur Auftrags- und Terminplanung ausgearbeitet und als Prototyp umgesetzt. Dazu gehören die nachvollziehbare Angebotskalkulation, Freigabeschritte, auftragsbezogene Buchungen und die dokumentierte API. Der veröffentlichte Stand wurde mit 117 automatisierten Tests und einem lokalen Erststart geprüft.

## Einen Beispielauftrag prüfen

1. Öffne die [Browser-Demo](https://callmeludii.github.io/auftragswerk-demo/#demo). Lass die Höhe im vorbelegten Aufmaß leer und berechne das Angebot. Der Vorgang bleibt wegen der fehlenden Angabe im Aufmaß.
2. Trage wieder **2,5 m** Höhe ein und lass Wände und Decke ausgewählt. Der fiktive Standardfall ergibt **845,79 € brutto**. Die Positionen für Arbeit, Material und Anfahrt sind einzeln sichtbar.
3. Gib den Entwurf frei und bestätige anschließend die fiktive Annahme. Lege den Auftrag an, trage einen Einsatztermin ein und buche die Materialausgabe. Der JSON-Export enthält den entstandenen Demo-Vorgang.

Die Preise dienen ausschließlich der Vorführung. Die Browser-Demo nutzt **dieselbe Angebotsberechnung wie der lokale Server**. Sie führt die nachfolgenden Statuswechsel im aktuellen Tab vor.

| Zugang | Dafür ist er gedacht |
| --- | --- |
| [Browser-Demo](https://callmeludii.github.io/auftragswerk-demo/#demo) | Ein geführter Beispielvorgang mit Fehlerprobe, Kalkulation und JSON-Export |
| [Lokale App](docs/lokal-starten.md) | Mehrere fiktive Auftragsstände in SQLite, Dashboard, Termine und Posteingang |
| [Lokale API](docs/api.md) | Dokumentierte Endpunkte, Rollen und lesende Beispielaufrufe für Integrationen |

## Geprüfter Praxisfall

Für das fiktive Wohnzimmer-Angebot stimmen Handrechnung, Browser-Kalkulation und lokale API bei **845,79 € brutto** überein. Auch bei den zwei weiteren Varianten stimmen Handrechnung, Anwendung und unabhängige Python-Gegenrechnung überein. Je nach Variante entstehen von Hand 7, 11 oder 19 berechnete Zwischenergebnisse. Fehlende Höhe und ein zu großer Flächenabzug wurden vor der Angebotserstellung abgefangen. [Praxistest mit Handrechnung, technischen Messwerten und Anleitung zur Wiederholung](docs/praxistest.md).

Für das Standardangebot ergibt das **Schätzszenario 3 Minuten 20 Sekunden Ersparnis** gegenüber einer Taschenrechner-Kalkulation. [Annahmen und Spanne](docs/praxistest.md#geschätzte-zeitersparnis-bei-der-kalkulation).

## Lokale Anwendung

Node.js ab Version 24. Die Anwendung verwendet die mit Node.js ausgelieferte SQLite-Schnittstelle. Für den Start sind keine npm-Abhängigkeiten zu installieren.

```sh
npm run demo
```

Beim ersten Start erscheinen die URL **http://127.0.0.1:8091/** und das erzeugte Anmeldetoken im Terminal. Die Demo erzeugt ihre Datenbank aus fiktiven Fällen. Die Daten bleiben lokal erhalten, bis du sie zurücksetzt. Anleitung zu Anmeldung, Fehlersuche und Zurücksetzen unter [Lokal starten](docs/lokal-starten.md).

## Technischer Aufbau

| Bereich | Inhalt |
| --- | --- |
| [Oberfläche](ui/) | Dashboard, Posteingang, Termine, Import/Export und Ausgang |
| [Fachlogik](kern/) | Aufmaß, Angebot, Statuswechsel, Termine, Buchungen und CSV |
| [Server](server/) | Node.js, lokale API, Rollen, Sitzungen, signierter Eingang, ausgehende Ereignisse (Webhook, CSV-Datei) und SQLite-Migrationen |
| [n8n-Workflows](n8n/) | E-Mail-Eingang und Ereignis-Empfang mit Signaturprüfung (nur im Layout geprüft, nicht in einem laufenden n8n) |
| [Datenmodell](docs/datenmodell.md) | Entitäten und Beziehungen |
| [OpenAPI](openapi/openapi.json) | Endpunkte, Eingaben, Rollen und Antworten |
| [Tests](tests/) | Fachlogik, SQLite, API, Beispieldaten und unabhängige Python-Gegenrechnungen |

```sh
npm test
npm run build:demo
```

Für Teile der Tests wird Python 3 benötigt. Der zweite Befehl erzeugt das Browser-Modul neu, wenn sich die Angebotsberechnung ändert.

**Projektstand:** Vorführbarer Prototyp für ein Gewerk. Die Demo verwendet erfundene Preise und Vorgänge. Ein Produktivbetrieb, die Anbindung an Buchhaltungssoftware und eine rechtsverbindliche Rechnungsstellung sind außerhalb des gezeigten Umfangs.

## Nutzung

Dieses Repository ist ein öffentliches Portfolio-Showcase. Für eigene Projektinhalte wird in diesem Stand keine Open-Source-Lizenz angeboten. Für Drittmaterial gelten dessen jeweilige Lizenz- und Nutzungshinweise.
