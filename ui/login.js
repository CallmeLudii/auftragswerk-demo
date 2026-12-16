import { api } from '/api.js';

const formular = document.getElementById('formular');
const feld = document.getElementById('token');
const fehler = document.getElementById('fehler');
const senden = document.getElementById('senden');

formular.addEventListener('submit', async e => {
  e.preventDefault();
  fehler.hidden = true;
  senden.disabled = true;
  try {
    const r = await api('POST', '/sitzung', { token: feld.value.trim() });
    feld.value = ''; /* Das Token bleibt nicht im Feld stehen. */
    if (r.ok) { location.replace('/'); return; }
    fehler.textContent = r.status === 429
      ? 'Zu viele Fehlversuche. Bitte in einer Minute noch einmal versuchen.'
      : r.status === 401 ? 'Das Token ist nicht gültig.' : 'Anmeldung nicht möglich. Bitte später noch einmal versuchen.';
    fehler.hidden = false;
  } catch {
    fehler.textContent = 'Der Server ist nicht erreichbar.';
    fehler.hidden = false;
  } finally {
    senden.disabled = false;
  }
});
