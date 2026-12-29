'use strict';
const languages = require('./languages.json');

function isLanguage(code) {
  return typeof code === 'string' && Object.hasOwn(languages, code);
}

function translate(language, key, values) {
  const dictionary = isLanguage(language) && language !== 'en' ? require('./locales/' + language + '.json') : null;
  const text = dictionary && Object.hasOwn(dictionary, key) ? dictionary[key] : key;
  return values ? text.replace(/\{(\w+)\}/g, (token, k) => Object.hasOwn(values, k) ? values[k] : token) : text;
}

module.exports = { isLanguage, translate };
