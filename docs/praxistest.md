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

## Handrechnung und Auftragswerk im direkten Vergleich

Ich habe die drei fiktiven Varianten aus derselben Preisliste und denselben Aufmaßen Schritt für Schritt berechnet. Der Vergleich beginnt beim vollständigen Aufmaß und endet beim Bruttobetrag des Angebotsentwurfs. Die erfassten Rechenschritte messen den Aufwand für die Kalkulation. Die Eingabe, fachliche Kontrolle und Freigabe bleiben eigene Arbeitsschritte.

| Variante | Von Hand netto | Von Hand brutto | Auftragswerk brutto | Abweichung | Zwischenergebnisse von Hand |
| --- | ---: | ---: | ---: | ---: | ---: |
| Wohnzimmer, nur Wände | 480,75 € | 572,09 € | 572,09 € | 0,00 € | 7 |
| Wohnzimmer, Wände und Decke | 710,75 € | 845,79 € | 845,79 € | 0,00 € | 11 |
| Wohnzimmer und Flur, Wände und Decken | 1.096,96 € | 1.305,38 € | 1.305,38 € | 0,00 € | 19 |

Pro bearbeiteter Fläche zählen vier Ergebnisse: Fläche, Arbeitskosten, Materialmenge und Materialkosten. Pro Angebot zählen außerdem Netto, Umsatzsteuer und Brutto. Die Anfahrt wird einmal in die Nettosumme eingetragen. Auftragswerk erzeugt diese Ergebnisse mit **einer Angebotsberechnung je vollständig erfasstem Vorgang** und weist die Positionen zum Prüfen aus.

### Variante mit nur einer Fläche

Bei 41,50 m² Wandfläche ergeben sich 311,25 € Arbeit, 10,375 l Materialverbrauch und 124,50 € Materialkosten. Mit 45,00 € Anfahrt sind das 480,75 € netto. Nach Rundung der Umsatzsteuer auf 91,34 € ergibt sich **572,09 € brutto**.

### Variante mit Rundung im zweiten Raum

Für den Flur ergeben sich 27,46 m² Wandfläche nach Abzug und 8,51 m² Deckenfläche. Die exakte Deckenfläche von 8,505 m² wird vor der Preisberechnung auf 8,51 m² gerundet.

| Zusätzliche Flurposition | Rechenweg | Betrag |
| --- | --- | ---: |
| Wände streichen | 27,46 m² × 7,50 €/m² | 205,95 € |
| Material Wände | 6,865 l × 12,00 €/l | 82,38 € |
| Decke streichen | 8,51 m² × 8,50 €/m², auf Cent gerundet | 72,34 € |
| Material Decke | 8,51 m² × 2 × 0,125 l/m² ergibt gerundet 2,128 l. Das ergibt bei 12,00 €/l gerundet 25,54 €. | 25,54 € |
| **Flur gesamt** | Summe der vier zusätzlichen Positionen | **386,21 €** |

Damit ergeben sich 710,75 € + 386,21 € = **1.096,96 € netto**. Die Anfahrt bleibt einmalig. Hinzu kommen **208,42 € Umsatzsteuer**, insgesamt **1.305,38 € brutto**.

Die Rundung hat eine prüfbare Auswirkung. Würde man die ungerundete Flur-Deckenfläche von 8,505 m² in die Arbeits- und Materialkosten übernehmen, ergäbe sich bei sonst gleichem Vorgehen ein Bruttobetrag von 1.305,29 €. Die Abweichung von 0,09 € zeigt, warum die festgelegte Rundungsreihenfolge wichtig ist.

## Geschätzte Zeitersparnis bei der Kalkulation

Für das fiktive Standardangebot mit Wänden und Decke ergibt das mittlere Szenario **3 Minuten 20 Sekunden Ersparnis je Angebot**. Die Spanne reicht von **2 Minuten 15 Sekunden bis 4 Minuten 25 Sekunden**. Das ist eine Szenariorechnung für den Vergleich mit einer manuellen Taschenrechner-Kalkulation.

| Annahme | Angesetzter Wert |
| --- | --- |
| Ein manuelles Zwischenergebnis berechnen und übertragen | 15 bis 25 Sekunden, mittlerer Ansatz 20 Sekunden |
| In Auftragswerk die Berechnung nach vollständiger Eingabe auslösen und den Entwurf aufrufen | 10 bis 30 Sekunden, mittlerer Ansatz 20 Sekunden |
| Aufmaß eingeben und fertigen Entwurf fachlich kontrollieren | In beiden Abläufen gleich angesetzt |

| Variante | Zwischenergebnisse | Ersparnis im mittleren Ansatz | Geschätzte Spanne |
| --- | ---: | ---: | ---: |
| Wohnzimmer, nur Wände | 7 | 2:00 min | 1:15 bis 2:45 min |
| Wohnzimmer, Wände und Decke | 11 | 3:20 min | 2:15 bis 4:25 min |
| Wohnzimmer und Flur | 19 | 6:00 min | 4:15 bis 7:45 min |

Für den Standardfall ergibt der mittlere Ansatz 11 × 20 − 20 = 200 Sekunden. Die Grenzen ergeben sich aus 11 × 15 − 30 und 11 × 25 − 10. Setzt man in beiden Abläufen zusätzlich eine Minute für die Eingabe und anderthalb Minuten für die Kontrolle an, dauert der fiktive Ablauf im mittleren Szenario **6:10 Minuten manuell und 2:50 Minuten mit Auftragswerk**.

Die Annahmen beruhen auf der Zahl der Rechenschritte. Gemessene Bürozeiten stehen noch aus. Ändert sich der Eingabeaufwand oder nutzt der Betrieb bereits eine automatisierte Kalkulationstabelle, muss der Vergleich am tatsächlichen Ablauf ansetzen.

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
