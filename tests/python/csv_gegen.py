"""
Gegenrechnung für CSV, Beträge und Datum (Phase 8). Rechnet unabhängig vom Node-Code:
CSV mit Pythons csv-Modul, Beträge mit Decimal, Datum mit datetime.
  python csv_gegen.py erzeuge N   -> JSON: Fälle mit erwarteten Werten
  python csv_gegen.py lies        -> liest JSON [{"csv": ...}] von stdin und gibt die mit csv.reader gelesenen Zeilen aus
"""
import csv
import io
import json
import random
import sys
from datetime import date
from decimal import Decimal, ROUND_HALF_UP

r = random.Random(11)
BAUSTEINE = ['Farbe', 'Wand', 'Müller', 'Größe', 'a;b', 'x,y', 'Zeile1\nZeile2', 'sagt "hallo"', ' führend', 'folgend ', '', '12,50', '=SUMME(A1)', '+49 921', '-5', '@name', 'tab\there', 'Ünï', "it's", 'ß']

def feld():
    return ''.join(r.choice(BAUSTEINE) for _ in range(r.randint(0, 3)))

def csv_faelle(n):
    faelle = []
    for _ in range(n):
        trenner = r.choice([';', ',', '\t'])
        spalten = r.randint(2, 5)
        kopf = [f'spalte{i}' for i in range(spalten)]
        zeilen = [kopf]
        for _ in range(r.randint(1, 6)):
            z = [feld() for _ in range(spalten)]
            # Zeilen, die nur aus einem leeren Feld bestünden, gibt es bei >= 2 Spalten nicht
            zeilen.append(z)
        out = io.StringIO(newline='')
        w = csv.writer(out, delimiter=trenner, quoting=r.choice([csv.QUOTE_MINIMAL, csv.QUOTE_ALL]), lineterminator=r.choice(['\r\n', '\n']))
        w.writerows(zeilen)
        text = ('\ufeff' if r.random() < 0.3 else '') + out.getvalue()
        # Sonderfall: Felder, die mit ' und einem Formelzeichen beginnen, kommen in den Bausteinen nicht vor
        faelle.append({'csv': text, 'zeilen': zeilen})
    return faelle

def betrag_faelle(n):
    faelle = []
    for _ in range(n):
        cent = r.choice([r.randint(1, 99), r.randint(100, 99999), r.randint(100000, 99999999), r.randint(100000000, 1000000000)])
        x = (Decimal(cent) / 100).quantize(Decimal('0.01'))
        form = r.randint(0, 5)
        euro, nach = str(x).split('.')
        if form == 0: text = f'{euro},{nach}'
        elif form == 1: text = f'{int(euro):,}'.replace(',', '.') + f',{nach}'
        elif form == 2: text = euro if nach == '00' else f'{euro},{nach}'
        elif form == 3: text = f'{euro}.{nach}' if len(euro) < 100 else f'{euro},{nach}'
        elif form == 4: text = f'{euro},{nach[0]}' if nach[1] == '0' else f'{euro},{nach}'
        else: text = f' {euro},{nach} '
        erw = cent
        if form == 1 and int(euro) < 1000 and '.' not in text.split(',')[0]: pass
        faelle.append({'text': text, 'erwartet': erw})
    ungueltig = ['', ' ', '0', '0,00', '0.00', '1.234', '12.345', '1,234.56', '-5', '-5,00', '5 €', '€5', 'abc', '1.2345', '10000000,01', '12,345', '1..234,00', '1.23.4', ',5', '5,', '5.', '.5', '1 234,00', '1e3', '+5']
    for t in ungueltig:
        faelle.append({'text': t, 'erwartet': None})
    # Grenzfälle, die laut Regeln gültig sind
    for t, c in [('10000000,00', 1000000000), ('1.000.000,00', 100000000), ('1.234.567,89', 123456789), ('0,01', 1), ('0.5', 50), ('7', 700), ('1.5', 150), ('999,99', 99999)]:
        faelle.append({'text': t, 'erwartet': c})
    return faelle

def datum_faelle(n):
    faelle = []
    for _ in range(n):
        j = r.choice([r.randint(1890, 1899), r.randint(1900, 2200), r.randint(2200, 2210), r.randint(2024, 2030)])
        m = r.randint(0, 13)
        t = r.randint(0, 32)
        try:
            gueltig = 1900 <= j <= 2200 and date(j, m, t) is not None
        except ValueError:
            gueltig = False
        form = r.randint(0, 2)
        if form == 0: text = f'{j:04d}-{m:02d}-{t:02d}'
        elif form == 1: text = f'{t:02d}.{m:02d}.{j:04d}'
        else: text = f'{t}.{m}.{j}'
        erw = f'{j:04d}-{m:02d}-{t:02d}' if gueltig else None
        if form == 0 and erw is None: pass
        faelle.append({'text': text, 'erwartet': erw})
    for t in ['', '2026-1-5', '26.12.26', '2026/12/31', '31-12-2026', '2026-12-31 ', 'morgen']:
        faelle.append({'text': t, 'erwartet': None if t != '2026-12-31 ' else '2026-12-31'})
    return faelle

if sys.argv[1] == 'erzeuge':
    n = int(sys.argv[2])
    json.dump({'csv': csv_faelle(n), 'betrag': betrag_faelle(n * 3), 'datum': datum_faelle(n * 3)}, sys.stdout)
else:
    eingabe = json.load(sys.stdin)
    ausgabe = []
    for f in eingabe:
        text = f['csv'].lstrip('\ufeff')
        ausgabe.append(list(csv.reader(io.StringIO(text, newline=''), delimiter=';')))
    json.dump(ausgabe, sys.stdout)
