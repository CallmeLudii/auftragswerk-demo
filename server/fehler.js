'use strict';

class ApiFehler extends Error {
  constructor(status, code, nachricht, details) {
    super(nachricht);
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

module.exports = { ApiFehler };
