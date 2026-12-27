/* PWA 图标零依赖生成：品牌红底+白碗+蒸汽（逐像素 RGBA → zlib deflate → PNG）
 * 用法：node tools/gen-icons.cjs  （输出 pwa/icons/*.png） */
'use strict';
const fs = require('node:fs');
const path = require('node:path');
const zlib = require('node:zlib');

const CRC_TABLE = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c >>> 0;
  }
  return t;
})();
function crc32(buf) {
  let c = 0xffffffff;
  for (const b of buf) c = CRC_TABLE[(c ^ b) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}
function chunk(type, data) {
  const len = Buffer.alloc(4); len.writeUInt32BE(data.length);
  const td = Buffer.concat([Buffer.from(type, 'ascii'), data]);
  const crc = Buffer.alloc(4); crc.writeUInt32BE(crc32(td));
  return Buffer.concat([len, td, crc]);
}
function png(size, pixel) {
  const raw = Buffer.alloc(size * (size * 4 + 1));
  for (let y = 0; y < size; y++) {
    const row = y * (size * 4 + 1);
    raw[row] = 0; /* filter none */
    for (let x = 0; x < size; x++) {
      const [r, g, b, a] = pixel(x / size, y / size);
      const o = row + 1 + x * 4;
      raw[o] = r; raw[o + 1] = g; raw[o + 2] = b; raw[o + 3] = a;
    }
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0); ihdr.writeUInt32BE(size, 4);
  ihdr[8] = 8; ihdr[9] = 6; /* 8-bit RGBA */
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', ihdr),
    chunk('IDAT', zlib.deflateSync(raw, { level: 9 })),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}
/* 品牌红底 #b3402a；白碗（下半圆+碗口）+三缕蒸汽。maskable 图形缩进安全区。 */
function drawer(scale) {
  const cx = 0.5, cy = 0.60, R = 0.30 * scale;
  return (u, v) => {
    let white = false;
    /* 碗身：下半圆 */
    const dx = u - cx, dy = v - cy;
    if (v >= cy && dx * dx + dy * dy <= R * R) white = true;
    /* 碗口横带 */
    if (v >= cy - 0.035 * scale && v <= cy && Math.abs(u - cx) <= R * 1.08) white = true;
    /* 碗足 */
    if (v >= cy + R && v <= cy + R + 0.045 * scale && Math.abs(u - cx) <= R * 0.38) white = true;
    /* 蒸汽三缕（正弦摆动） */
    if (v >= 0.16 && v <= cy - 0.09 * scale) {
      for (const sx of [0.36, 0.5, 0.64]) {
        const w = sx + 0.025 * Math.sin(v * 22 + sx * 9);
        if (Math.abs(u - w) <= 0.016 * scale) white = true;
      }
    }
    return white ? [255, 250, 240, 255] : [179, 64, 42, 255];
  };
}
const out = path.join(__dirname, '..', 'pwa', 'icons');
fs.mkdirSync(out, { recursive: true });
fs.writeFileSync(path.join(out, 'icon-192.png'), png(192, drawer(1)));
fs.writeFileSync(path.join(out, 'icon-512.png'), png(512, drawer(1)));
fs.writeFileSync(path.join(out, 'maskable-512.png'), png(512, drawer(0.72)));
console.log('icons generated:', fs.readdirSync(out).join(', '));