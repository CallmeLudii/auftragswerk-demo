'use strict';
/* Einstiegspunkt des Kerns. Alles hier ist frei von Dateizugriff, Netz und Uhr. */
module.exports = {
  ...require('./geld'),
  ...require('./preisliste'),
  ...require('./angebot'),
  ...require('./pruefung'),
  ...require('./status'),
  ...require('./finanzen'),
  ...require('./kennzahlen'),
  ...require('./termine'),
  ...require('./wetter'),
  ...require('./email'),
  ...require('./csv'),
  ...require('./import'),
  ...require('./ausgang')
};
