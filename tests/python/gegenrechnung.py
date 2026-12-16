"""
Zweite, unabhängige Rechnung für Angebot und Einnahmen/Ausgaben.
Rechnet mit Decimal (exakte Dezimalzahlen) direkt aus den Eingaben in Euro-Logik,
nicht mit dem ganzzahligen Verfahren des Kerns. Gerundet wird kaufmännisch (ROUND_HALF_UP).

Aufruf: python -I gegenrechnung.py  (liest JSON von stdin, schreibt JSON nach stdout)
Eingabe: {"faelle":[{"aufmass":...,"preisliste":...}], "buchungen":[[...], ...]}
"""
import json
import sys
from decimal import Decimal, ROUND_HALF_UP


def hu(x, q="1"):
    return x.quantize(Decimal(q), rounding=ROUND_HALF_UP)


def dez(v):
    return Decimal(str(v).replace(",", "."))


def angebot(fall):
    pl = fall["preisliste"]
    pos = []
    for raum in fall["aufmass"]["raeume"]:
        l, b, h = dez(raum["laengeM"]), dez(raum["breiteM"]), dez(raum["hoeheM"])
        abz = dez(raum["abzugM2"]) if raum.get("abzugM2") not in (None, "") else Decimal(0)
        wand = hu(2 * (l + b) * h, "0.01") - abz
        decke = hu(l * b, "0.01")
        for key in raum["leistungen"]:
            L = pl["leistungen"][key]
            flaeche = wand if L["flaechenart"] == "wand" else decke
            arbeit = hu(flaeche * L["preisCent"])
            pos.append({"leistung": key, "typ": "arbeit", "menge": int(flaeche * 100), "betragCent": int(arbeit)})
            if L["materialMlProM2"] > 0:
                ml = hu(flaeche * L["anstriche"] * L["materialMlProM2"])
                mat = hu(ml * L["materialCentProLiter"] / Decimal(1000))
                pos.append({"leistung": key, "typ": "material", "menge": int(ml), "betragCent": int(mat)})
    if pos and pl["anfahrtCent"] > 0:
        pos.append({"leistung": "anfahrt", "typ": "pauschal", "menge": 1, "betragCent": int(pl["anfahrtCent"])})
    netto = sum(p["betragCent"] for p in pos)
    mwst = int(hu(Decimal(netto) * pl["mwstProzent"] / Decimal(100)))
    return {"positionen": pos, "nettoCent": netto, "mwstCent": mwst, "bruttoCent": netto + mwst}


def finanzen(buchungen):
    ein = sum(b["betragCent"] for b in buchungen if b["art"] == "einnahme")
    aus = sum(b["betragCent"] for b in buchungen if b["art"] == "ausgabe")
    saldo = ein - aus
    marge = None
    if ein > 0:
        marge = int(hu(Decimal(saldo) * 1000 / Decimal(ein)))  # ROUND_HALF_UP rundet weg von null, wie im Kern
    return {"einnahmenCent": ein, "ausgabenCent": aus, "saldoCent": saldo, "margePromille": marge}


def kennzahlen(e):
    """Dashboard-Kennzahlen, unabhängig vom Kern gerechnet."""
    anfragen = {s: 0 for s in ("erfasst", "rueckfrage", "geprueft", "angebot_erstellt", "abgelehnt")}
    for a in e["anfragen"]:
        anfragen[a["status"]] += 1
    angebotswert = sum(a["bruttoCent"] for a in e["angebote"] if a["status"] in ("entwurf", "freigegeben"))
    aktiv = [a for a in e["auftraege"] if a["status"] != "storniert"]
    wert = sum(a["wertCent"] for a in aktiv)
    fortschritt = None
    if wert > 0:
        gewichtet = sum(Decimal(100 if a["status"] == "abgeschlossen" else a["fortschrittProzent"]) * a["wertCent"] for a in aktiv)
        fortschritt = int(hu(gewichtet / Decimal(wert)))
    nachtraege = {}
    for s in ("offen", "freigegeben", "abgelehnt"):
        liste = [n["betragCent"] for n in e["nachtraege"] if n["status"] == s]
        nachtraege[s] = {"anzahl": len(liste), "summeCent": sum(liste)}
    return {
        "offeneAnfragen": anfragen["erfasst"] + anfragen["rueckfrage"] + anfragen["geprueft"],
        "angebotswertCent": angebotswert,
        "auftragswertCent": wert,
        "fortschrittProzent": fortschritt,
        "anfragenNachStatus": anfragen,
        "nachtraege": nachtraege,
        "finanzen": finanzen(e["buchungen"]),
    }


def minuten(s):
    """Zeitpunkt als Minuten seit 1970, oder None, wenn kein echter Zeitpunkt (Python-Kalender als zweite Rechnung)."""
    import re
    from datetime import datetime
    m = re.fullmatch(r"(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})", s)
    if not m:
        return None
    try:
        dt = datetime(*[int(x) for x in m.groups()])
    except ValueError:
        return None
    return int((dt - datetime(1970, 1, 1)).total_seconds() // 60)


def doppelbelegung(fall):
    """Welche (Person, Termin)-Paare kollidieren? Halboffene Intervalle [beginn, ende)."""
    neu = fall["neu"]
    nb, ne = minuten(neu["beginn"]), minuten(neu["ende"])
    treffer = []
    for v in fall["vorhandene"]:
        if neu.get("id") is not None and v["id"] == neu["id"]:
            continue
        vb, ve = minuten(v["beginn"]), minuten(v["ende"])
        if nb < ve and vb < ne:
            for p in neu["personIds"]:
                if p in v["personIds"]:
                    treffer.append([p, v["id"]])
    return sorted(treffer)


def wetter(f):
    """Bewertung je Tag, unabhängig vom Kern gerechnet (Decimal, Regeln aus der Beschreibung in kern/wetter.js)."""
    import re
    tage = {}
    for s in f["stunden"]:
        m = re.match(r"(\d{4}-\d{2}-\d{2})T(\d{2}):\d{2}", s["timestamp"])
        tag, h = m.group(1), int(m.group(2))
        if tag < f["abTag"] or h < 8 or h > 17:
            continue
        tage.setdefault(tag, []).append(s)
    out = []
    for tag in sorted(tage)[: f["maxTage"]]:
        z = tage[tag]
        def werte(k):
            return [Decimal(str(x[k])) if not isinstance(x[k], Decimal) else x[k] for x in z if x.get(k) is not None]
        temp, regen, boe, feu = werte("temperature"), werte("precipitation"), werte("wind_gust_speed"), werte("relative_humidity")
        zehntel = sum(int(hu(r * 10)) for r in regen)
        stufe = 0
        gruende = 0
        def setze(s):
            nonlocal stufe, gruende
            gruende += 1
            stufe = max(stufe, s)
        if regen and zehntel >= 10: setze(2)
        elif regen and zehntel >= 1: setze(1)
        if temp and min(temp) < 5: setze(2)
        elif temp and min(temp) < 8: setze(1)
        if boe and max(boe) >= 50: setze(2)
        elif boe and max(boe) >= 35: setze(1)
        if feu and max(feu) >= 85: setze(1)
        unbekannt = not temp and not regen and not boe
        out.append({
            "datum": tag,
            "tempMinC": float(min(temp)) if temp else None,
            "tempMaxC": float(max(temp)) if temp else None,
            "niederschlagZehntelMm": zehntel,
            "boeMaxKmh": float(max(boe)) if boe else None,
            "bewertung": "unbekannt" if unbekannt else ["gut", "eingeschraenkt", "ungeeignet"][stufe],
            "gruende": gruende + (1 if unbekannt else 0),
        })
    return out


def main():
    daten = json.loads(sys.stdin.read(), parse_float=Decimal)
    out = {
        "faelle": [angebot(f) for f in daten["faelle"]],
        "finanzen": [finanzen(b) for b in daten["buchungen"]],
        "kennzahlen": [kennzahlen(e) for e in daten.get("kennzahlen", [])],
        "wetter": [wetter(f) for f in daten.get("wetter", [])],
        "zeiten": [minuten(s) for s in daten.get("zeiten", [])],
        "doppelbelegung": [doppelbelegung(f) for f in daten.get("doppelbelegung", [])],
    }
    sys.stdout.write(json.dumps(out))


if __name__ == "__main__":
    main()
