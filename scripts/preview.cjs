'use strict';

// Keep consecutive test builds separate while a previous build is running.
const flag = process.argv.find(arg => arg.startsWith('--preview'));
const parsed = /^--preview(?:-([1-9]\d{0,5}))?$/.exec(flag);
if (flag && !parsed) throw Error('Expected --preview or --preview-N');
const preview = parsed ? Number(parsed[1] || 1) : 0;
const folder = preview > 1 ? 'preview-' + preview : preview ? 'preview' : 'local-windows';
module.exports = { preview, folder };
