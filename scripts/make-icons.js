// Generates the app and tray icons as PNG files (no external tools needed).
const fs = require('fs');
const zlib = require('zlib');
const path = require('path');

function crc32(buf) {
  let c, crc = 0xffffffff;
  for (let n = 0; n < buf.length; n++) {
    c = (crc ^ buf[n]) & 0xff;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    crc = (crc >>> 8) ^ c;
  }
  return (crc ^ 0xffffffff) >>> 0;
}
function chunk(type, data) {
  const len = Buffer.alloc(4); len.writeUInt32BE(data.length);
  const td = Buffer.concat([Buffer.from(type), data]);
  const crc = Buffer.alloc(4); crc.writeUInt32BE(crc32(td));
  return Buffer.concat([len, td, crc]);
}
function png(size, pixel) {
  const raw = Buffer.alloc((size * 4 + 1) * size);
  const S = 4; // supersampling
  for (let y = 0; y < size; y++) {
    raw[y * (size * 4 + 1)] = 0;
    for (let x = 0; x < size; x++) {
      let r = 0, g = 0, b = 0, a = 0;
      for (let sy = 0; sy < S; sy++) for (let sx = 0; sx < S; sx++) {
        const [pr, pg, pb, pa] = pixel((x + (sx + .5) / S) / size, (y + (sy + .5) / S) / size);
        r += pr * pa; g += pg * pa; b += pb * pa; a += pa;
      }
      const o = y * (size * 4 + 1) + 1 + x * 4;
      raw[o] = a ? r / a : 0; raw[o + 1] = a ? g / a : 0; raw[o + 2] = a ? b / a : 0; raw[o + 3] = (a / (S * S)) * 255;
    }
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0); ihdr.writeUInt32BE(size, 4); ihdr[8] = 8; ihdr[9] = 6;
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr), chunk('IDAT', zlib.deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]);
}
const mix = (a, b, t) => a.map((v, i) => v + (b[i] - v) * t);
// Rounded square background + power-symbol glyph.
function glyph(u, v, bg1, bg2, fg, square) {
  const x = u - .5, y = v - .5;
  let inside;
  if (square) {
    const r = .22, q = Math.max(Math.abs(x) - (.5 - r), 0), w = Math.max(Math.abs(y) - (.5 - r), 0);
    inside = Math.hypot(q, w) <= r && Math.abs(x) <= .5 && Math.abs(y) <= .5;
  } else inside = Math.hypot(x, y) <= .5;
  if (!inside) return [0, 0, 0, 0];
  const d = Math.hypot(x, y), ang = Math.atan2(x, -y);
  const ring = Math.abs(d - .23) < .045 && Math.abs(ang) > .62;
  const bar = Math.abs(x) < .045 && y > -.31 && y < -.02 || Math.hypot(x, y + .31) < .045 || Math.hypot(x, y + .02) < .045;
  if (ring || bar) return [...fg, 1];
  return [...mix(bg1, bg2, (u + v) / 2), 1];
}
const out = (n, b) => fs.writeFileSync(path.join(__dirname, '..', 'assets', n), b);
out('icon.png', png(256, (u, v) => glyph(u, v, [91, 140, 255], [124, 92, 255], [255, 255, 255], true)));
out('tray-on.png', png(32, (u, v) => glyph(u, v, [47, 208, 138], [30, 170, 110], [255, 255, 255], false)));
out('tray-off.png', png(32, (u, v) => glyph(u, v, [120, 128, 145], [95, 102, 120], [255, 255, 255], false)));
console.log('icons written');
