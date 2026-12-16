[Repository](../README.md) · [Browser-Demo](https://callmeludii.github.io/auftragswerk-demo/#demo)

# Lokale Demo starten

1. Klone das Repository oder entpacke den GitHub-Download.
2. Installiere Node.js ab Version 24. Öffne ein Terminal im Projektordner und führe `npm run demo` aus.
3. Öffne **http://127.0.0.1:8091/**. Melde dich mit dem beim ersten Start im Terminal gezeigten Zugangstoken an.
4. Öffne im Dashboard den Auftrag **Wohnung Beispielstadt**. Vergleiche Fortschritt, Termine, Personen, Nachträge und Buchungen.
5. Wechsle in den Posteingang. Öffne die fiktive Anfrage **Anfrage: Kinderzimmer und Flur streichen** und prüfe, welche Angaben noch ergänzt werden müssen.

Der Start erzeugt `config/config.demo.json` und `daten-demo/`. Die Konfiguration enthält die lokale Zugangskonfiguration. Die Datenbank enthält erst die Beispielvorgänge und später deine lokalen Änderungen. Die Dateien werden von Git ignoriert.

## Neu beginnen

Beende die Anwendung mit **Strg+C**. Verschiebe `daten-demo/` für eine frische Beispieldatenbank. Wenn du zusätzlich ein neues Token brauchst, verschiebe auch `config/config.demo.json`. Der nächste Start erzeugt die fehlenden Dateien neu. Ein bloßer Neustart behält deine Daten und den bestehenden Zugang.

## Wenn der Start hakt

- **Node-Version:** `node --version` muss mindestens Version 24 zeigen.
- **Port belegt:** Stoppe den früheren Demo-Prozess. Alternativ ändere nach dem ersten Startversuch den Port in der lokalen Demo-Konfiguration und öffne die entsprechend angezeigte Adresse.
- **Token vergessen:** Erzeuge wie oben eine neue Demo-Konfiguration. Damit verliert der alte Zugang seine Gültigkeit.
- **Tests:** Python 3 muss zusätzlich im Suchpfad liegen. Die Anwendung selbst braucht Python nicht.

Der Demostart bindet den Server an die lokale Adresse. Der E-Mail-Posteingang enthält vorbereitete Beispielmails. Für die Vorführung ist kein Gmail-, n8n- oder Wetterdienst-Konto nötig.
