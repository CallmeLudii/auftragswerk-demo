[Repository](../README.md) · [Fallstudie](fallstudie.md) · [Wohnzimmer-Angebot live durchspielen](https://callmeludii.github.io/auftragswerk-demo/#demo)

# Praxistest · Ein Malerangebot vom Aufmaß bis zur Freigabe

Auftragswerk hat die drei fiktiven Angebotsvarianten centgenau berechnet. In beiden Fehlerfällen blieb das Angebot gesperrt, bis das Aufmaß korrigiert war. Die Freigabe erforderte die Bürorolle, und die Anlage eines Auftrags war erst nach Annahme möglich.

Der Test wurde am **16. Dezember 2026** mit der öffentlichen Beispielpreisliste und den vorhandenen Demo-Daten durchgeführt. Die Preise und Vorgänge sind fiktiv.

## Das Musterangebot von Hand prüfen

Ein Wohnzimmer ist 5,00 m lang, 4,00 m breit und 2,50 m hoch. Fenster und Türen ziehen 3,50 m² von der Wandfläche ab. Wände und Decke erhalten je zwei Anstriche.

- Die Wandfläche ergibt sich aus 2 × (5,00 + 4,00) × 2,50 − 3,50 = **41,50 m²**.
- Die Deckenfläche ergibt sich aus 5,00 × 4,00 = **20,00 m²**.
- Für das Material gilt je Anstrich ein fiktiver Satz von 125 ml/m² bei 12,00 €/l. Arbeitspreise und Pauschale stammen aus der [Beispielpreisliste](../kern/preisliste.js).

| Position | Rechenweg | Betrag |
| --- | --- | ---: |
| Wände streichen | 41,50 m² × 7,50 €/m² | 311,25 € |
| Material Wände | 41,50 m² × 2 × 0,125 l/m² × 12,00 €/l | 124,50 € |
| Decke streichen | 20,00 m² × 8,50 €/m² | 170,00 € |
| Material Decke | 20,00 m² × 2 × 0,125 l/m² × 12,00 €/l | 60,00 € |
| Anfahrt | Eine Pauschale je Angebot | 45,00 € |
| **Netto** | Summe der fünf Positionen | **710,75 €** |
| Umsatzsteuer | 710,75 € × 19 %, auf Cent gerundet | 135,04 € |
| **Brutto** | 710,75 € + 135,04 € | **845,79 €** |

## Ergebnis je Fall

Die drei gültigen Varianten wurden im Node.js-Kern, mit der ausgelieferten Browser-Kalkulation und über die lokale API geprüft. Jede Position, Menge und Summe wurde mit der unabhängigen [Python-Gegenrechnung](../tests/python/gegenrechnung.py) verglichen. Den Standardfall und beide Fehlerfälle habe ich zusätzlich in der öffentlichen Browser-Demo durchgespielt.

| Fall | Geprüftes Ergebnis |
| --- | --- |
| Wohnzimmer, Wände und Decke | Fünf Positionen, **845,79 € brutto** |
| Wohnzimmer, nur Wände | Drei Positionen, **572,09 € brutto** |
| Wohnzimmer und Flur mit Rundungsfall | Neun Positionen, einmal Anfahrt, **1.305,38 € brutto**. Der zusätzliche Flur misst 3,15 × 2,70 × 2,45 m bei 1,21 m² Abzug. |
| Raumhöhe fehlt | Die Demo meldet die fehlende Höhe. Die API markiert die Anfrage als Rückfrage und lehnt die Angebotserstellung ab. Nach Korrektur entstehen **845,79 € brutto**. |
| Abzug entspricht der gesamten Wandfläche | Die Wandposition kann nicht berechnet werden. Über die API bleibt der Vorgang ein Klärfall. Nach Korrektur entstehen **845,79 € brutto**. |
| Freigabe und Auftrag | Die Erfassungsrolle kann das Angebot nicht freigeben. Die Bürorolle kann freigeben und die Annahme dokumentieren. Eine Auftragsanlage vor Annahme wird abgewiesen. |

## Technische Laufzeit der Angebotserstellung

Drei lokale Durchläufe mit je sechs Aufwärmaufrufen und anschließend 30 sequenziellen Messungen. Jede Variante wurde pro Lauf zehnmal gemessen. Die Messung beginnt am HTTP-Aufruf für den bereits geprüften Vorgang und endet nach dem Einlesen der Antwort. Sie umfasst HTTP auf localhost, Berechnung, Schreiben in eine SQLite-Datenbank im Arbeitsspeicher und das Lesen der Antwort. Umgebung: Windows x64, Node.js 26.13.1, Python 3.12.10 für die Gegenrechnung.

| Durchlauf | Messungen | Median | 95. Perzentil |
| --- | ---: | ---: | ---: |
| 1 | 30 | 2,34 ms | 4,32 ms |
| 2 | 30 | 2,40 ms | 5,00 ms |
| 3 | 30 | 2,64 ms | 4,04 ms |

Die Werte beschreiben den technischen Schritt in der Testumgebung. Bürozeit für Aufmaß, Eingabe, fachliche Prüfung, Rückfragen und Freigabe wurde in diesem Lauf nicht gemessen. Für diese Zeit gibt es daher noch keinen Vorher-nachher-Wert.

## Test reproduzieren

Im Repo-Stamm mit Node.js ab 24 und Python 3 ausführen:

```sh
node scripts/praxis-test.js
```

Der Test nutzt einen lokalen HTTP-Server mit temporärer In-Memory-Datenbank. Er gibt die geprüften Fälle und die neu gemessenen Zeiten als JSON im Terminal aus. Bei einer Abweichung endet der Lauf mit einem Fehler.

## Messvorlage für einen Büro-Pilot

Nutze dieselbe Preisliste und vergleichbare freigegebene Beispiele. Beginne die Messung mit vollständigem Aufmaß und beende sie beim geprüften Angebotsentwurf. Bearbeite die Fallpaare abwechselnd zuerst manuell und zuerst mit Auftragswerk. Erfasse Rückfragen und Wartezeiten separat.

| Fall | Reihenfolge | Aktiv manuell | Aktiv mit Tool | Korrekturen und Rückfragen | Positionen und Summe richtig? |
| --- | --- | --- | --- | --- | --- |
| Angebot 1 | | | | | |
| Angebot 2 | | | | | |
| Angebot 3 | | | | | |

Als fachliche Voraussetzung sollten Positionen, Mengen und Summen stimmen und unvollständige Aufmaße erkennbar bleiben. Danach lässt sich die aktive Bürozeit paarweise vergleichen. Die Ergebnisse können begründen, ob ein größerer Pilot zur Terminplanung oder zu einer Buchhaltungsschnittstelle sinnvoll ist.
