// アイコンの画像を src/iconPixels.ts から作り直す。node scripts/icons.ts で実行する。
import { writeFileSync } from 'node:fs';
import { deflateSync } from 'node:zlib';
import { pixelBackground, pixelHeight, pixelWidth, pixels } from '../src/iconPixels.ts';

const publicDir = new URL('../public/', import.meta.url);

const rgb = (hex: string) => [1, 3, 5].map(index => parseInt(hex.slice(index, index + 2), 16));
const crcTable = Array.from({length: 256}, (_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});
function crc32(bytes: Uint8Array) {
  let c = 0xffffffff;
  for (const byte of bytes) c = crcTable[(c ^ byte) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}
function chunk(type: string, data: Uint8Array) {
  const out = Buffer.alloc(12 + data.length);
  out.writeUInt32BE(data.length, 0);
  out.write(type, 4, 'ascii');
  out.set(data, 8);
  out.writeUInt32BE(crc32(out.subarray(4, 8 + data.length)), 8 + data.length);
  return out;
}
function png(size: number, scale: number) {
  const rows = Buffer.alloc(size * (size * 3 + 1));
  const left = Math.floor((size - pixelWidth * scale) / 2);
  const top = Math.floor((size - pixelHeight * scale) / 2);
  const stride = size * 3 + 1;
  const [br, bg, bb] = rgb(pixelBackground);
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) rows.set([br, bg, bb], y * stride + 1 + x * 3);
  for (const pixel of pixels) {
    const color = rgb(pixel.color);
    for (let dy = 0; dy < scale; dy++) for (let dx = 0; dx < scale; dx++) {
      rows.set(color, (top + pixel.y * scale + dy) * stride + 1 + (left + pixel.x * scale + dx) * 3);
    }
  }
  const header = Buffer.alloc(13);
  header.writeUInt32BE(size, 0);
  header.writeUInt32BE(size, 4);
  header.set([8, 2, 0, 0, 0], 8);
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', header), chunk('IDAT', deflateSync(rows, {level: 9})), chunk('IEND', new Uint8Array())]);
}

// 通常のアイコンは幅の約8割、マスカブルは端を切り取られても残る中央の安全領域（約6割）に収める。
const fit = (size: number, ratio: number) => Math.floor(size * ratio / pixelWidth);
const outputs: [string, number, number][] = [
  ['icon-192.png', 192, fit(192, 0.8)],
  ['icon-512.png', 512, fit(512, 0.8)],
  ['icon-maskable-512.png', 512, fit(512, 0.6)],
  ['apple-touch-icon.png', 180, fit(180, 0.8)],
];
for (const [name, size, scale] of outputs) writeFileSync(new URL(name, publicDir), png(size, scale));

const margin = 1;
const side = Math.max(pixelWidth, pixelHeight) + margin * 2;
const left = (side - pixelWidth) / 2;
const top = (side - pixelHeight) / 2;
const rects = pixels.map(pixel => `<rect x="${pixel.x + left}" y="${pixel.y + top}" width="1" height="1" fill="${pixel.color}"/>`).join('');
writeFileSync(new URL('favicon.svg', publicDir),
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${side} ${side}" shape-rendering="crispEdges"><rect width="${side}" height="${side}" fill="${pixelBackground}"/>${rects}</svg>\n`);
