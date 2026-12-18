"""
Gegenrechnung fuer Phase 9 (Ausgang). Rechnet unabhaengig von Node: HMAC-SHA256 mit hmac/hashlib, Wiederholungsplan, CSV mit dem csv-Modul.
Aufruf: python -I ausgang_gegen.py signatur|empfang|plan|csv
Eingabe und Ausgabe sind reines ASCII-JSON (Windows liest stdin nicht als UTF-8).
"""
import csv
import hashlib
import hmac
import json
import re
import sys


def signatur(geheimnis, zeitstempel, roh):
    # Wie im Vertrag beschrieben: HMAC-SHA256(Geheimnis, Zeitstempel + "." + Rohinhalt), Rohinhalt als UTF-8-Bytes
    nachricht = zeitstempel.encode("ascii") + b"." + roh.encode("utf-8")
    return hmac.new(geheimnis.encode("utf-8"), nachricht, hashlib.sha256).hexdigest()


def pruefe_empfang(fall):
    """Was ein fremder Empfaenger in Python tun wuerde: Kopfzeilen lesen, Alter pruefen, Signatur vergleichen."""
    k = fall["headers"]
    ts = k.get("x-auftragswerk-zeitstempel", "")
    kopf = k.get("x-auftragswerk-signatur", "")
    m = re.fullmatch(r"sha256=([0-9a-f]{64})", kopf)
    if not re.fullmatch(r"\d{9,12}", ts) or not m:
        return False
    if abs(fall["jetzt"] - int(ts)) > 300:
        return False
    soll = signatur(fall["geheimnis"], ts, fall["body"])
    return hmac.compare_digest(soll, m.group(1))


def main():
    modus = sys.argv[1]
    if modus == "signatur":
        faelle = json.load(sys.stdin)
        out = [signatur(f["geheimnis"], f["zeitstempel"], f["roh"]) for f in faelle]
    elif modus == "empfang":
        faelle = json.load(sys.stdin)
        out = [pruefe_empfang(f) for f in faelle]
    elif modus == "plan":
        # 1 Minute, 5 Minuten, 30 Minuten, 2 Stunden, 12 Stunden; nach dem 6. Fehlschlag wird aufgegeben
        pausen = [1 * 60, 5 * 60, 30 * 60, 2 * 3600, 12 * 3600]
        out = {"pausenMs": [p * 1000 for p in pausen], "summeSekunden": sum(pausen), "maxVersuche": len(pausen) + 1}
    elif modus == "csv":
        pfad = sys.argv[2]
        with open(pfad, "rb") as f:
            roh = f.read()
        hat_bom = roh[:3] == b"\xef\xbb\xbf"
        text = roh.decode("utf-8-sig")
        zeilen = list(csv.reader(text.split("\r\n")[:-1] if text.endswith("\r\n") else text.split("\r\n"), delimiter=";"))
        out = {"bom": hat_bom, "zeilen": zeilen}
    else:
        raise SystemExit("unbekannter Modus")
    sys.stdout.write(json.dumps(out, ensure_ascii=True))


main()
