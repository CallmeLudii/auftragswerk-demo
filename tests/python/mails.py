"""
Gegenrechnung für das Lesen von E-Mails (Phase 7).
Python baut mit der Standardbibliothek (email) verschiedene Mails aus bekannten Werten und schreibt
Rohmail + erwartete Werte als JSON. Der Node-Test liest die Rohmails mit kern/email.js und vergleicht.
So stammen "erwartet" und "gelesen" aus zwei unabhängigen Programmen.
"""
import json
import random
import sys
from email.message import EmailMessage
from email.policy import SMTP, SMTPUTF8
from email import charset as cs

r = random.Random(7)
NAMEN = ['Hans Müller', 'Eva Beispiel', 'Jürgen Groß', 'Lisa Probe', 'Özlem Ärger', 'Max Mustermann', 'Anna-Lena Weiß']
BETREFFE = ['Anfrage Wohnzimmer streichen', 'Angebot für Fassade', 'Wände & Decken: Größe?', 'Frage zu Tapezieren', 'Renovierung Treppenhaus', 'Ünïcödé Täst']
SAETZE = ['Hallo zusammen,', 'wir möchten unser Wohnzimmer (25 m²) streichen lassen.', 'Die Wände sind weiß, die Decke ist hoch.',
          'Bitte schickt uns ein Angebot für die Fassade, ca. 120 qm.', 'Größe: 3 × 4 m, Höhe 2,5 m.', 'Viele Grüße', 'Straße: Hauptstraße 5, 95444 Bayreuth',
          'Preis € 1.000? Das ist ä ö ü ß Ä Ö Ü.']

def baue(i):
    name = r.choice(NAMEN)
    adresse = f'person{i}@example.test'
    betreff = r.choice(BETREFFE)
    absaetze = [' '.join(r.sample(SAETZE, r.randint(1, 3))) for _ in range(r.randint(1, 3))]
    text = '\n\n'.join(absaetze)
    art = i % 6
    m = EmailMessage(policy=SMTPUTF8 if art in (0, 3) else SMTP)
    m['From'] = f'"{name}" <{adresse}>' if art % 2 == 0 else f'{name} <{adresse}>'
    m['To'] = 'maler@example.test'
    m['Subject'] = betreff
    m['Message-ID'] = f'<test-{i}@example.test>'
    if art == 0:
        m.set_content(text, charset='utf-8', cte='8bit')
    elif art == 1:
        m.set_content(text, charset='utf-8', cte='base64')
    elif art == 2:
        m.set_content(text, charset='utf-8', cte='quoted-printable')
    elif art == 3:
        m.set_content(text)
        m.add_alternative('<html><body><p>HTML ' + text.replace('\n\n', '</p><p>') + '</p></body></html>', subtype='html')
    elif art == 4:
        m.set_content(text, charset='utf-8', cte='quoted-printable')
        m.add_attachment(b'ANHANG-INHALT', maintype='application', subtype='octet-stream', filename='x.bin')
    else:
        try:
            m.set_content(text, charset='iso-8859-1', cte='quoted-printable')
        except Exception:
            m.set_content(text, charset='utf-8', cte='base64')
    return {'eml': m.as_string(), 'name': name, 'email': adresse, 'betreff': betreff, 'text': text, 'id': f'test-{i}@example.test'}

json.dump([baue(i) for i in range(int(sys.argv[1]) if len(sys.argv) > 1 else 120)], sys.stdout)
