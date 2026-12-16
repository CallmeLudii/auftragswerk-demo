'use strict';
const fs = require('node:fs');
const path = require('node:path');

const root = path.join(__dirname, '..');
const names = ['geld', 'preisliste', 'angebot'];
const factories = names.map(name => {
  const source = fs.readFileSync(path.join(root, 'kern', name + '.js'), 'utf8').replace(/\r\n/g, '\n');
  return '  ' + JSON.stringify('./' + name) + ': (module, require) => {\n' + source + '\n  }';
}).join(',\n');

const js = `/* Erzeugt mit npm run build:demo aus kern/geld.js, kern/preisliste.js und kern/angebot.js. */
(() => {
  'use strict';
  const modules = {
${factories}
  };
  const cache = Object.create(null);
  function load(name) {
    if (!Object.hasOwn(modules, name)) throw new Error('Modul fehlt: ' + name);
    if (!cache[name]) {
      cache[name] = { exports: {} };
      modules[name](cache[name], load);
    }
    return cache[name].exports;
  }
  globalThis.Auftragswerk = { ...load('./angebot'), ...load('./preisliste') };
})();
`;
fs.writeFileSync(path.join(root, 'docs', 'angebot-kern.js'), js);
