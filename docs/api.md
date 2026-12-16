[Repository](../README.md) · [Lokal starten](lokal-starten.md) · [Datenmodell](datenmodell.md)

# API und Integrationen

Die [OpenAPI-Datei](../openapi/openapi.json) dokumentiert die Version unter `/api/v1`. Sie beschreibt je Operation Eingaben, Antworten und die erforderliche Rolle. Ein lokaler Systemcheck ist unter `http://127.0.0.1:8091/api/v1/health` erreichbar.

Zugriffe auf Fachdaten verwenden einen lokal erzeugten Bearer-Token oder eine Browsersitzung. Rollen reichen von Lesen und Erfassen bis Büro und Administration. Freigabe, Annahme und Auftragsanlage erfordern laut API-Vertrag mindestens die Bürorolle. Beträge werden in ganzen Cent verarbeitet.

## Lokale Demo lesend abfragen

Starte zuerst die [lokale Demo](lokal-starten.md). Dieses Beispiel verwendet PowerShell 7. Gib das beim Erststart angezeigte Token erst an der Eingabeaufforderung ein.

```powershell
$auftragswerkApi = 'http://127.0.0.1:8091/api/v1'
Invoke-RestMethod "$auftragswerkApi/health"

$auftragswerkToken = Read-Host 'Lokales Demo-Token' -MaskInput
$auftragswerkHeaders = @{ Authorization = "Bearer $auftragswerkToken" }

Invoke-RestMethod "$auftragswerkApi/auftraege" -Headers $auftragswerkHeaders
Invoke-RestMethod "$auftragswerkApi/dashboard" -Headers $auftragswerkHeaders
```

Der Health-Endpunkt ist ohne Token erreichbar. Die Auftragsliste und das Dashboard benötigen den Demo-Zugang. In einem frisch angelegten Demo-Datenbestand enthält die Liste unter anderem **Wohnung Beispielstadt**. Beide Abfragen lesen vorhandene Daten.

## E-Mail-Eingang

Der Prototyp kann E-Mails über eine signierte Schnittstelle entgegennehmen. Eine separate Integration kann die E-Mail einliefern. Im Posteingang prüft ein Mensch, ob daraus eine Anfrage wird. Den Ablauf kannst du mit den bereits angelegten Beispielmails lokal nachvollziehen.

## Datenübergabe

Anfragen und Buchungen lassen sich über die dokumentierten Importpfade prüfen und übernehmen. Für Auswertungen stehen CSV- und JSON-Ausgaben bereit. Felddefinitionen und Statuswerte stehen in der OpenAPI-Datei und im Datenmodell.
