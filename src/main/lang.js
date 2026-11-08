'use strict';
// Current UI language for messages produced in the main process.
const { translate, resolveLang } = require('../i18n');

let current = 'ru';

module.exports = {
  t: (key, params) => translate(current, key, params),
  setLang(setting, systemLocale) { current = resolveLang(setting, systemLocale); return current; },
  get lang() { return current; },
};
