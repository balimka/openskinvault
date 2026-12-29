'use strict';

// Print the reviewed entry only. This command never edits files or publishes.
const fs = require('node:fs');
const path = require('node:path');
const version = require('../package.json').version;
const log = fs.readFileSync(path.join(__dirname, '../CHANGELOG.md'), 'utf8').replace(/\r\n/g, '\n');
const sections = log.split(/^## /m).slice(1);
const [heading, ...lines] = (sections[1] || '').split('\n');
if (sections[0]?.trim() !== '[Unreleased]' || !heading.startsWith('[' + version + '] - ') ||
    !/ - \d{4}-\d\d-\d\d$/.test(heading)) {
  throw Error('Move Unreleased notes into a dated section matching package.json before release.');
}
const body = lines.join('\n').trim();
if (body.length > 3000 || !/^### (Added|Changed|Fixed|Removed|Security)\n/.test(body) ||
    !/^- .+/m.test(body) || body.split('\n').some(line => line && !/^(?:### (Added|Changed|Fixed|Removed|Security)|- .+)$/.test(line))) {
  throw Error('Use plain bullets under change headings, up to 3000 characters for the in-app reader.');
}
console.log(body);
