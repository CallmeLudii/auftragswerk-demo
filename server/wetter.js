'use strict';
/*
  Wetterdaten holen und kurz zwischenspeichern.
  Quelle: Bright Sky (https://brightsky.dev), eine freie Schnittstelle auf den offenen Daten des Deutschen Wetterdienstes (DWD).
  Es gehen nur Koordinaten und Zeitraum hinaus, keine Kundendaten. Die Adresse der Quelle ist fest im Code und nicht einstellbar.
  Gespeichert wird nur im Arbeitsspeicher. Bei einem Ausfall der Quelle werden ältere Daten als "veraltet" geliefert.
*/
const BASIS = 'https://api.brightsky.dev/weather';
const ZEITZONE = 'Europe/Berlin';
const MAX_BYTES = 5 * 1024 * 1024;
const TIMEOUT_MS = 8000;

/* Holt Stundendaten. von/bis sind Tage "JJJJ-MM-TT" (Ortszeit). Gibt das JSON der Quelle zurück oder wirft einen Fehler. */
async function brightSky({ lat, lon, von, bis }, abrufen = fetch) {
  const url = new URL(BASIS);
  url.searchParams.set('date', von);
  url.searchParams.set('last_date', bis);
  url.searchParams.set('lat', String(lat));
  url.searchParams.set('lon', String(lon));
  url.searchParams.set('tz', ZEITZONE);
  url.searchParams.set('units', 'dwd');
  const antwort = await abrufen(url, { headers: { Accept: 'application/json', 'User-Agent': 'auftragswerk' }, signal: AbortSignal.timeout(TIMEOUT_MS), redirect: 'error' });
  if (antwort.status !== 200) throw new Error(`Die Wetterquelle antwortete mit Status ${antwort.status}.`);
  const text = await antwort.text();
  if (text.length > MAX_BYTES) throw new Error('Die Antwort der Wetterquelle ist zu groß.');
  let json;
  try { json = JSON.parse(text); } catch { throw new Error('Die Antwort der Wetterquelle ist kein JSON.'); }
  if (!json || !Array.isArray(json.weather)) throw new Error('Die Antwort der Wetterquelle hat nicht das erwartete Format.');
  return json;
}

/* quelle: async ({lat, lon, von, bis}) => JSON. uhr: () => Millisekunden. */
function erzeugeWetterDienst({ quelle = brightSky, uhr = Date.now, gueltigMs = 60 * 60 * 1000 } = {}) {
  const speicher = new Map();   // Schlüssel -> { daten, ms }
  const laufend = new Map();    // Schlüssel -> Promise (gleiche Anfragen nicht doppelt senden)
  return {
    /* Gibt { daten, ms, veraltet } oder wirft, wenn es weder frische noch alte Daten gibt. */
    async hole(parameter) {
      const schluessel = `${parameter.lat}|${parameter.lon}|${parameter.von}|${parameter.bis}`;
      const alt = speicher.get(schluessel);
      if (alt && uhr() - alt.ms < gueltigMs) return { daten: alt.daten, ms: alt.ms, veraltet: false };
      try {
        if (!laufend.has(schluessel)) laufend.set(schluessel, quelle(parameter).finally(() => laufend.delete(schluessel)));
        const daten = await laufend.get(schluessel);
        const eintrag = { daten, ms: uhr() };
        speicher.set(schluessel, eintrag);
        if (speicher.size > 20) speicher.delete(speicher.keys().next().value);
        return { daten, ms: eintrag.ms, veraltet: false };
      } catch (e) {
        if (alt) return { daten: alt.daten, ms: alt.ms, veraltet: true };
        throw e;
      }
    }
  };
}

module.exports = { brightSky, erzeugeWetterDienst, BASIS, ZEITZONE };
