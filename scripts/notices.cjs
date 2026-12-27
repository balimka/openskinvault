const fs = require('node:fs');
const names = [
  'react',
  'react-dom',
  'scheduler',
  'lucide-react',
  'qrcode.react',
  '@fontsource-variable/dm-sans',
];
const notices = names.map(
  (name) => name + '\n\n' + fs.readFileSync('node_modules/' + name + '/LICENSE', 'utf8')
);
fs.writeFileSync('dist/THIRD_PARTY_NOTICES.txt', notices.join('\n\n---------------\n\n'));
