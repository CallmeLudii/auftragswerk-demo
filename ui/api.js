/* Die Oberfläche spricht nur über die Schnittstelle /api/v1 mit dem Kern. Es gibt hier keine Rechenlogik und kein Token. */
export async function api(methode, pfad, body) {
  const kopf = { Accept: 'application/json' };
  if (methode !== 'GET') kopf['X-Auftragswerk'] = '1'; /* Schutz gegen fremde Seiten, siehe OpenAPI-Beschreibung */
  if (body !== undefined) kopf['Content-Type'] = 'application/json';
  const antwort = await fetch('/api/v1' + pfad, {
    method: methode, headers: kopf, credentials: 'same-origin', body: body !== undefined ? JSON.stringify(body) : undefined
  });
  let daten = null;
  try { daten = await antwort.json(); } catch { /* keine Antwortdaten */ }
  return { status: antwort.status, ok: antwort.ok, daten };
}

export const euro = cent => (cent / 100).toLocaleString('de-DE', { style: 'currency', currency: 'EUR' });
export const datum = iso => {
  const d = new Date(iso.length === 10 ? iso + 'T00:00:00' : iso);
  return Number.isNaN(d.getTime()) ? iso : d.toLocaleDateString('de-DE', { day: '2-digit', month: '2-digit', year: 'numeric' });
};
