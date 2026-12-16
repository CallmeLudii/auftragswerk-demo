'use strict';
/*
  Zustände und erlaubte Übergänge für Anfrage, Angebot und Auftrag.
  Der Kern entscheidet, ob ein Übergang erlaubt ist. Die Datenbank sichert nur die Werte ab.
*/

const UEBERGAENGE = {
  anfrage: {
    erfasst: ['rueckfrage', 'geprueft', 'abgelehnt'],
    rueckfrage: ['erfasst', 'abgelehnt'],
    geprueft: ['angebot_erstellt', 'abgelehnt'],
    angebot_erstellt: [],
    abgelehnt: []
  },
  angebot: {
    entwurf: ['freigegeben', 'verworfen'],
    freigegeben: ['angenommen', 'abgelehnt', 'abgelaufen'],
    angenommen: [],
    abgelehnt: [],
    abgelaufen: [],
    verworfen: []
  },
  auftrag: {
    angelegt: ['geplant', 'storniert'],
    geplant: ['in_arbeit', 'storniert'],
    in_arbeit: ['abgeschlossen', 'storniert'],
    abgeschlossen: [],
    storniert: []
  }
};

function statusListe(art) {
  return Object.hasOwn(UEBERGAENGE, art) ? Object.keys(UEBERGAENGE[art]) : [];
}

/*
  Prüft einen Übergang. Gibt { ok:true } oder { ok:false, grund } zurück.
  kontext: freigegebenVon (Name der Person, für Angebot -> freigegeben), vollstaendig (für Anfrage -> geprueft)
*/
function pruefeUebergang(art, von, nach, kontext = {}) {
  if (!Object.hasOwn(UEBERGAENGE, art)) return { ok: false, grund: `Unbekannte Art: ${art}.` };
  const t = UEBERGAENGE[art];
  if (!Object.hasOwn(t, von)) return { ok: false, grund: `Unbekannter Status "${von}" bei ${art}.` };
  if (!Object.hasOwn(t, nach)) return { ok: false, grund: `Unbekannter Status "${nach}" bei ${art}.` };
  if (!t[von].includes(nach)) return { ok: false, grund: `${art}: von "${von}" nach "${nach}" ist nicht erlaubt.` };
  if (art === 'angebot' && nach === 'freigegeben') {
    const p = kontext.freigegebenVon;
    if (typeof p !== 'string' || p.trim() === '') return { ok: false, grund: 'Die Freigabe braucht den Namen der Person, die freigibt.' };
  }
  if (art === 'anfrage' && nach === 'geprueft' && kontext.vollstaendig !== true) {
    return { ok: false, grund: 'Eine Anfrage gilt erst als geprüft, wenn alle Angaben vollständig und plausibel sind.' };
  }
  return { ok: true };
}

function auftragAnlegenErlaubt(angebotStatus) {
  return angebotStatus === 'angenommen'
    ? { ok: true }
    : { ok: false, grund: 'Ein Auftrag entsteht nur aus einem angenommenen Angebot.' };
}

module.exports = { UEBERGAENGE, statusListe, pruefeUebergang, auftragAnlegenErlaubt };
