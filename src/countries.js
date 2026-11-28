(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.Countries = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';
  const codes = 'AE AL AM AR AT AU AZ BA BE BG BR BY CA CH CL CN CO CY CZ DE DK EE EG ES FI FR GB GE GR HK HR HU ID IE IL IN IS IT JP KR KZ LT LU LV MD ME MK MT MX MY NL NO NZ PH PL PT RO RS RU SA SE SG SI SK TH TR TW UA US UZ VN ZA'.split(' ');
  const names = { ru: new Intl.DisplayNames(['ru'], { type: 'region' }), en: new Intl.DisplayNames(['en'], { type: 'region' }) };
  function valid(code) { return /^[A-Z]{2}$/.test(code) && names.en.of(code) !== code; }
  function countryName(code, lang = 'ru') {
    if (code === 'MULTI') return lang === 'ru' ? 'Разные страны · Авто' : 'Multiple countries · Auto';
    if (!code || code === 'ZZ') return lang === 'ru' ? 'Страна не указана' : 'Country unspecified';
    return valid(code) ? names[lang === 'ru' ? 'ru' : 'en'].of(code) : code;
  }
  function detectCountry(text) {
    text = String(text || '');
    const flag = text.match(/[\u{1F1E6}-\u{1F1FF}]{2}/u);
    if (flag) {
      const code = [...flag[0]].map(c => String.fromCharCode(c.codePointAt(0) - 0x1F1E6 + 65)).join('');
      if (code === 'EU' || code === 'UN') return 'MULTI';
      if (valid(code)) return code;
    }
    const prefix = /^\s*(?:\[)?([A-Z]{2})(?:\]|\s|[-_|])/u.exec(text);
    if (prefix && valid(prefix[1])) return prefix[1] === 'EU' ? 'MULTI' : prefix[1];
    const lower = text.toLocaleLowerCase();
    for (const code of codes) for (const lang of ['ru', 'en']) {
      const name = countryName(code, lang).toLocaleLowerCase();
      const pos = lower.indexOf(name);
      if (pos >= 0 && !/[\p{L}]/u.test(lower[pos - 1] || '') && !/[\p{L}]/u.test(lower[pos + name.length] || '')) return code;
    }
    if (/нидерланд|holland/i.test(text)) return 'NL';
    if (/великобритани|united kingdom/i.test(text)) return 'GB';
    if (/\busa\b|сша|united states/i.test(text)) return 'US';
    if (/автовыбор|auto.?select|all countries/i.test(text)) return 'MULTI';
    return '';
  }
  return { detectCountry, countryName };
});
