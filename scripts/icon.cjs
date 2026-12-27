const { Resvg } = require('@resvg/resvg-js');
const fs = require('node:fs');
const svg = fs.readFileSync('public/vault.svg');
if (process.argv.includes('--desktop')) {
  const render = (source, size) =>
    new Resvg(source, { fitTo: { mode: 'width', value: size } }).render().asPng();
  fs.writeFileSync('dist/vault.png', render(svg, 1024));
  fs.writeFileSync('dist/tray.png', render(svg, 32));
  // macOS uses the alpha channel to tint menu bar templates in light and dark mode.
  const mask = svg
    .toString()
    .replace(/<rect[^>]+\/>/, '')
    .replaceAll('#b4ff00', '#000000');
  fs.writeFileSync('dist/vaultTemplate.png', render(mask, 18));
  fs.writeFileSync('dist/vaultTemplate@2x.png', render(mask, 36));
  return;
}
const sizes = [16, 24, 32, 48, 64, 128, 256];
const header = Buffer.alloc(6 + 16 * sizes.length);
header.writeUInt16LE(1, 2);
header.writeUInt16LE(sizes.length, 4);
let pos = header.length;
const images = sizes.map((size, i) => {
  const png = new Resvg(svg, { fitTo: { mode: 'width', value: size } }).render().asPng();
  const start = 6 + 16 * i;
  header[start] = header[start + 1] = size % 256;
  header.writeUInt16LE(1, start + 4);
  header.writeUInt16LE(32, start + 6);
  header.writeUInt32LE(png.length, start + 8);
  header.writeUInt32LE(pos, start + 12);
  pos += png.length;
  return png;
});
fs.writeFileSync('public/vault.ico', Buffer.concat([header, ...images]));
