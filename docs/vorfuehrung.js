(() => {
  'use strict';
  const { berechneAngebot, beispielPreisliste } = globalThis.Auftragswerk;
  const board = document.querySelector('#workbench');
  const record = document.querySelector('#record');
  const feedback = document.querySelector('#feedback');
  const steps = document.querySelectorAll('[data-stage]');
  const euro = new Intl.NumberFormat('de-DE', { style: 'currency', currency: 'EUR' });
  const money = cents => euro.format(cents / 100);
  const safe = value => String(value).replace(/[&<>"']/g, char => (
    { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[char]
  ));
  const today = new Date();
  const date = new Date(today.getTime() - today.getTimezoneOffset() * 60000).toISOString().slice(0, 10);
  const labels = ['Aufmaß offen', 'Angebotsentwurf', 'Bürofreigabe erteilt', 'Angebot angenommen', 'Auftrag angelegt', 'Einsatz geplant', 'Beispielbuchung erfasst'];
  const defaults = () => ({
    stage: 0,
    room: { name: 'Wohnzimmer', laengeM: '5', breiteM: '4', hoeheM: '2.5', abzugM2: '3.5', leistungen: ['wand_streichen', 'decke_streichen'] }
  });
  let state = defaults();

  const button = (action, label) => '<button type="button" data-action="' + action + '">' + label + '</button>';
  const actions = (...items) => '<div class="actions">' + items.join('') + '</div>';
  const field = (name, label) => '<label>' + label + '<input type="number" step=".01" name="' + name + '" value="' + safe(state.room[name]) + '"></label>';
  const submit = text => '<button type="submit">' + text + '</button>';
  const detail = (title, value) => '<dt>' + title + '</dt><dd>' + safe(value) + '</dd>';

  function offer() {
    const { positionen, nettoCent, mwstCent, bruttoCent } = state.offer;
    return '<div class="table-wrap"><table><thead><tr><th scope="col">Position</th><th scope="col">Menge</th><th scope="col">Betrag</th></tr></thead><tbody>'
      + positionen.map(p => '<tr><td>' + safe(p.bezeichnung) + '</td><td>' + (p.menge / p.mengeSkala).toLocaleString('de-DE') + ' ' + safe(p.einheit) + '</td><td>' + money(p.betragCent) + '</td></tr>').join('')
      + '</tbody><tfoot><tr><th scope="row">Netto</th><td></td><td>' + money(nettoCent) + '</td></tr><tr><th scope="row">Umsatzsteuer</th><td></td><td>' + money(mwstCent)
      + '</td></tr><tr><th scope="row">Brutto</th><td></td><td><strong>' + money(bruttoCent) + '</strong></td></tr></tfoot></table></div>';
  }

  function formRoom() {
    const prices = beispielPreisliste().leistungen;
    return '<h3>1. Aufmaß prüfen</h3><p>Die Beispielkundin möchte Wände und Decke streichen lassen. Lösche testweise die Höhe, um eine unvollständige Anfrage zu prüfen.</p>'
      + '<form data-form="room"><div class="fields">'
      + field('laengeM', 'Länge in m') + field('breiteM', 'Breite in m') + field('hoeheM', 'Höhe in m') + field('abzugM2', 'Fenster und Türen in m²')
      + '</div><fieldset class="choices"><legend>Leistungen</legend>'
      + Object.entries(prices).map(([key, p]) => '<label><input type="checkbox" name="leistung" value="' + key + '"'
        + (state.room.leistungen.includes(key) ? ' checked' : '') + '> ' + safe(p.bezeichnung) + '</label>').join('')
      + '</fieldset>' + submit('Angebot berechnen') + '</form>';
  }

  const views = [
    formRoom,
    () => '<h3>2. Angebotsentwurf prüfen</h3><p>Arbeit, Material und Anfahrt stammen aus der fiktiven Preisliste.</p>' + offer()
      + actions(button('approve', 'Angebot freigeben'), button('revise', 'Aufmaß korrigieren')),
    () => '<h3>3. Annahme dokumentieren</h3><p>Das Büro hat den Entwurf freigegeben. Bestätige jetzt die fiktive Annahme durch die Kundin.</p>'
      + actions(button('accept', 'Annahme bestätigen')),
    () => '<h3>4. Auftrag anlegen</h3><p>Das angenommene Angebot für das Wohnzimmer wird zur Arbeitsgrundlage für den Einsatz.</p>'
      + actions(button('order', 'Auftrag anlegen')),
    () => '<h3>5. Termin planen</h3><p>Weise dem Auftrag einen Arbeitstag und eine fiktive Person zu.</p><form data-form="schedule"><div class="fields">'
      + '<label>Einsatzdatum<input type="date" name="date" required value="' + date + '"></label><label>Person<select name="person"><option>Mira Muster</option><option>Jonas Beispiel</option></select></label>'
      + '</div>' + submit('Termin eintragen') + '</form>',
    () => '<h3>6. Beispielbuchung erfassen</h3><p>Die Farbe wurde gekauft. Ordne dem Auftrag eine fiktive Materialausgabe zu.</p><form data-form="cost"><div class="fields">'
      + '<label>Materialausgabe in €<input name="amount" type="number" min=".01" max="100000" step=".01" value="65.50" required></label></div>'
      + submit('Materialausgabe buchen') + '</form>',
    () => '<h3>Vorgang abgeschlossen</h3><p>Der Auftrag hat einen geplanten Einsatz und die Beispielbuchung ist erfasst. Du kannst den durchgespielten Stand exportieren.</p>'
      + actions(button('export', 'Vorgang als JSON herunterladen'))
  ];

  function render(message = '', focus = false) {
    for (const step of steps) {
      if (Number(step.dataset.stage) === Math.min(state.stage, 5)) step.setAttribute('aria-current', 'step');
      else step.removeAttribute('aria-current');
    }
    board.innerHTML = views[state.stage]();
    record.innerHTML = detail('Status', labels[state.stage])
      + (state.offer ? detail('Angebot brutto', money(state.offer.bruttoCent)) : '')
      + (state.stage >= 4 ? detail('Auftrag', 'DEMO-A-01') : '')
      + (state.schedule ? detail('Einsatz', state.schedule.date + ' · ' + state.schedule.person) : '')
      + (state.cost ? detail('Materialausgabe', money(state.cost)) : '');
    announce(message, focus);
  }

  function announce(message, focus) {
    feedback.textContent = message;
    if (focus) feedback.focus();
  }

  board.addEventListener('submit', event => {
    event.preventDefault();
    const fields = new FormData(event.target);
    switch (event.target.dataset.form) {
      case 'room': {
        state.room = {
          ...state.room, laengeM: fields.get('laengeM'), breiteM: fields.get('breiteM'),
          hoeheM: fields.get('hoeheM'), abzugM2: fields.get('abzugM2'), leistungen: fields.getAll('leistung')
        };
        const offerResult = berechneAngebot({ raeume: [state.room] }, beispielPreisliste());
        if (!offerResult.ok) {
          announce('Rückfrage erforderlich. ' + offerResult.fehler.join(' '), true);
          return;
        }
        state.offer = offerResult;
        state.stage = 1;
        render('Angebotsentwurf berechnet.', true);
        break;
      }
      case 'schedule':
        state.schedule = { date: fields.get('date'), person: fields.get('person') };
        state.stage = 5;
        render('Einsatz für den Auftrag geplant.', true);
        break;
      case 'cost':
        state.cost = Math.round(Number(fields.get('amount')) * 100);
        state.stage = 6;
        render('Materialausgabe erfasst.', true);
        break;
    }
  });

  const advances = { approve: [2, 'Freigabe erteilt.'], accept: [3, 'Annahme bestätigt.'], order: [4, 'Auftrag DEMO-A-01 angelegt.'] };
  board.addEventListener('click', event => {
    const action = event.target.closest('[data-action]')?.dataset.action;
    if (Object.hasOwn(advances, action)) {
      const [next, message] = advances[action];
      state.stage = next;
      render(message, true);
    } else if (action === 'revise') {
      state.stage = 0;
      delete state.offer;
      render('Aufmaß zur Korrektur geöffnet.', true);
    } else if (action === 'export') {
      const exportData = { demo: true, order: 'DEMO-A-01', ...state };
      const url = URL.createObjectURL(new Blob([JSON.stringify(exportData, null, 2)], { type: 'application/json' }));
      const anchor = document.createElement('a');
      anchor.href = url;
      anchor.download = 'auftragswerk-demo-vorgang.json';
      anchor.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    }
  });

  document.querySelector('#reset').addEventListener('click', () => {
    state = defaults();
    render('Demo-Vorgang zurückgesetzt.', true);
  });
  render();
})();
