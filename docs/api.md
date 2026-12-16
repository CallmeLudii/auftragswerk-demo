[Repository](../README.md) · [Lokal starten](lokal-starten.md) · [Datenmodell](datenmodell.md)

# API und Integrationen

Die [OpenAPI-Datei](../openapi/openapi.json) dokumentiert die Version unter `/api/v1`. Sie beschreibt je Operation Eingaben, Antworten und die erforderliche Rolle. Ein lokaler Systemcheck ist unter `http://127.0.0.1:8091/api/v1/health` erreichbar.

Zugriffe auf Fachdaten verwenden einen lokal erzeugten Bearer-Token oder eine Browsersitzung. Rollen reichen von Lesen und Erfassen bis Büro und Administration. Freigabe, Annahme und Auftragsanlage erfordern laut API-Vertrag mindestens die Bürorolle. Beträge werden in ganzen Cent verarbeitet.

## E-Mail-Eingang

Der Prototyp kann E-Mails über eine signierte Schnittstelle entgegennehmen. Eine separate Integration kann die E-Mail einliefern. Im Posteingang prüft ein Mensch, ob daraus eine Anfrage wird. Den Ablauf kannst du mit den bereits angelegten Beispielmails lokal nachvollziehen.

## Datenübergabe

Anfragen und Buchungen lassen sich über die dokumentierten Importpfade prüfen und übernehmen. Für Auswertungen stehen CSV- und JSON-Ausgaben bereit. Felddefinitionen und Statuswerte stehen in der OpenAPI-Datei und im Datenmodell.
