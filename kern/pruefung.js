'use strict';
/*
  Prüfung einer Kundenanfrage.
  Fehlende Angaben werden nie ergänzt oder geschätzt, sie führen zu einer Rückfrage.
  Aus der Prüfung entsteht ein Rückfrage-ENTWURF. Verschickt wird nichts, das entscheidet ein Mensch.
*/
const { zahlSkaliert, teileGerundet } = require('./geld');

const GRENZEN = {
  laengeM: { min: 50, max: 5000, label: 'Länge', frage: 'Wie lang ist der Raum (in Metern)?' },
  breiteM: { min: 50, max: 5000, label: 'Breite', frage: 'Wie breit ist der Raum (in Metern)?' },
  hoeheM: { min: 180, max: 600, label: 'Höhe', frage: 'Wie hoch ist der Raum (in Metern)?' }
};

const leer = v => v === undefined || v === null || String(v).trim() === '';

/*
  anfrage: { kunde:{name,email,telefon}, einsatzort:{plz,ort}, aufmass:{raeume:[...]} }
  preisliste (optional): dann werden die gewählten Leistungen gegen sie geprüft.
*/
function pruefeAnfrage(anfrage, preisliste) {
  const fehlend = [];
  const unplausibel = [];
  const hinweise = [];
  const a = anfrage && typeof anfrage === 'object' ? anfrage : {};
  const k = a.kunde || {};
  const o = a.einsatzort || {};

  if (leer(k.name)) fehlend.push({ feld: 'kunde.name', frage: 'Wie ist Ihr Name?' });
  if (leer(k.email) && leer(k.telefon)) {
    fehlend.push({ feld: 'kunde.kontakt', frage: 'Wie können wir Sie erreichen (E-Mail oder Telefon)?' });
  } else if (!leer(k.email) && !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(String(k.email).trim())) {
    unplausibel.push({ feld: 'kunde.email', hinweis: 'Die E-Mail-Adresse sieht ungültig aus.' });
  }
  if (leer(o.plz)) fehlend.push({ feld: 'einsatzort.plz', frage: 'Wie lautet die Postleitzahl des Einsatzorts?' });
  else if (!/^\d{5}$/.test(String(o.plz).trim())) unplausibel.push({ feld: 'einsatzort.plz', hinweis: 'Die Postleitzahl hat nicht fünf Ziffern.' });
  if (leer(o.ort)) fehlend.push({ feld: 'einsatzort.ort', frage: 'In welchem Ort sollen die Arbeiten stattfinden?' });

  const raeume = a.aufmass && Array.isArray(a.aufmass.raeume) ? a.aufmass.raeume : [];
  if (raeume.length === 0) {
    fehlend.push({
      feld: 'aufmass.raeume',
      frage: 'Welche Räume sollen bearbeitet werden? Bitte Länge, Breite und Höhe in Metern angeben.'
    });
  }
  raeume.forEach((raum, i) => {
    const r = raum && typeof raum === 'object' ? raum : {};
    const name = !leer(r.name) ? String(r.name).trim() : `Raum ${i + 1}`;
    const pfad = `aufmass.raeume[${i}]`;
    const cm = {};
    for (const feld of ['laengeM', 'breiteM', 'hoeheM']) {
      const g = GRENZEN[feld];
      if (leer(r[feld])) { fehlend.push({ feld: `${pfad}.${feld}`, frage: `${name}: ${g.frage}` }); continue; }
      const z = zahlSkaliert(r[feld], 2);
      if (z.fehler || z.wert <= 0) {
        unplausibel.push({ feld: `${pfad}.${feld}`, hinweis: `${name}: ${g.label} ${z.fehler || 'muss größer als 0 sein'}.` });
      } else if (z.wert < g.min || z.wert > g.max) {
        unplausibel.push({
          feld: `${pfad}.${feld}`,
          hinweis: `${name}: ${g.label} von ${String(r[feld]).trim()} m ist ungewöhnlich (üblich: ${g.min / 100} bis ${g.max / 100} m). Bitte prüfen.`
        });
      } else cm[feld] = z.wert;
    }
    if (!Array.isArray(r.leistungen) || r.leistungen.length === 0) {
      fehlend.push({ feld: `${pfad}.leistungen`, frage: `${name}: Was soll gemacht werden (zum Beispiel Wände oder Decke streichen)?` });
    } else if (preisliste && preisliste.leistungen) {
      for (const key of r.leistungen) {
        if (typeof key !== 'string' || !Object.hasOwn(preisliste.leistungen, key)) {
          unplausibel.push({ feld: `${pfad}.leistungen`, hinweis: `${name}: Die Leistung "${key}" bieten wir laut Preisliste nicht an.` });
        }
      }
    }
    if (leer(r.abzugM2)) {
      hinweise.push(`${name}: Keine Fenster und Türen angegeben. Das Angebot würde ohne Abzug gerechnet.`);
    } else {
      const z = zahlSkaliert(r.abzugM2, 2);
      if (z.fehler) unplausibel.push({ feld: `${pfad}.abzugM2`, hinweis: `${name}: Abzug ${z.fehler}.` });
      else if (cm.laengeM && cm.breiteM && cm.hoeheM) {
        const wand100 = teileGerundet(2 * (cm.laengeM + cm.breiteM) * cm.hoeheM, 100);
        if (z.wert >= wand100) unplausibel.push({ feld: `${pfad}.abzugM2`, hinweis: `${name}: Der Abzug ist so groß wie die ganze Wandfläche. Bitte prüfen.` });
      }
    }
  });

  return { vollstaendig: fehlend.length === 0 && unplausibel.length === 0, fehlend, unplausibel, hinweise };
}

/* Baut aus dem Prüfergebnis einen Rückfrage-Entwurf. Ohne offene Punkte: null. Es wird nichts versendet. */
function rueckfrageEntwurf(pruefung, anfrage) {
  if (!pruefung || pruefung.vollstaendig) return null;
  const k = (anfrage && anfrage.kunde) || {};
  const fragen = [
    ...pruefung.fehlend.map(f => f.frage),
    ...pruefung.unplausibel.map(u => 'Bitte prüfen: ' + u.hinweis)
  ];
  const gruss = leer(k.name) ? 'Guten Tag,' : `Guten Tag ${String(k.name).trim()},`;
  const text = [
    gruss,
    '',
    'vielen Dank für Ihre Anfrage. Damit wir Ihnen ein Angebot erstellen können, brauchen wir noch einige Angaben:',
    '',
    ...fragen.map(f => '- ' + f),
    '',
    'Bitte antworten Sie einfach auf diese Nachricht.',
    '',
    'Freundliche Grüße'
  ].join('\n');
  return {
    status: 'entwurf',
    versendet: false,
    an: leer(k.email) ? null : String(k.email).trim(),
    betreff: 'Rückfrage zu Ihrer Anfrage',
    text
  };
}

module.exports = { pruefeAnfrage, rueckfrageEntwurf };
