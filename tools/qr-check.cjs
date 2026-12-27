/* v1.8.0 QR 编码器验证：提取 HTML 内 qrMatrix，渲染 RGBA 后用 jsQR 解码回读 */
'use strict';
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const html = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
const script = html.match(/<script>\n([\s\S]*?)<\/script>/)[1];

/* 语法检查整段 */
new vm.Script(script);
console.log('script syntax OK');

/* 只取 QR 段（utf8Bytes..qrMatrix..qrSvg..orderUrl），避免整页 DOM 依赖 */
const start = script.indexOf('const QR_EXP');
const end = script.indexOf('function orderUrl');
const qrBlock = script.slice(start, script.indexOf('}', script.indexOf('return origin', end)) + 1);
const ctx = { location: { protocol: 'https:', origin: 'https://order.zzurvanaes.info' } };
vm.createContext(ctx);
vm.runInContext(qrBlock, ctx);

/* jsQR（UMD，浏览器/Node 皆可） */
const jsqrSrc = fs.readFileSync(path.join(__dirname, 'jsqr.js'), 'utf8');
const jctx = { self: {}, window: {} };
vm.createContext(jctx);
vm.runInContext(jsqrSrc, jctx);
const jsQR = jctx.self.jsQR || jctx.window.jsQR || jctx.jsQR;
if (typeof jsQR !== 'function') throw new Error('jsQR not loaded');

function decodeMatrix(m) {
  const n = m.length, q = 4, s = n + q * 2, scale = 4;
  const W = s * scale;
  const data = new Uint8ClampedArray(W * W * 4).fill(255);
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
    if (!m[y][x]) continue;
    for (let dy = 0; dy < scale; dy++) for (let dx = 0; dx < scale; dx++) {
      const px = ((y + q) * scale + dy) * W + (x + q) * scale + dx;
      data[px * 4] = data[px * 4 + 1] = data[px * 4 + 2] = 0;
    }
  }
  return jsQR(data, W, W);
}

let pass = 0, fail = 0;
function check(name, text, expectSize) {
  const m = ctx.qrMatrix(text);
  if (!m) { console.log('FAIL', name, 'matrix null'); fail++; return; }
  if (expectSize && m.length !== expectSize) { console.log('FAIL', name, 'size', m.length, 'expect', expectSize); fail++; return; }
  const r = decodeMatrix(m);
  if (r && r.data === text) { console.log('PASS', name, 'v' + ((m.length - 17) / 4), JSON.stringify(text.slice(0, 40))); pass++; }
  else { console.log('FAIL', name, 'decode', r ? JSON.stringify(r.data.slice(0, 40)) : 'null'); fail++; }
}

check('order url', 'https://order.zzurvanaes.info/?no=20261227-001', 29);
check('short', 'HELLO', 21);
check('v2 boundary 32', 'A'.repeat(32), 25);
check('v3 boundary 53', 'B'.repeat(53), 29);
check('v4 boundary 78', 'C'.repeat(78), 33);
check('v5 boundary 106', 'D'.repeat(106), 37);
check('utf8 cjk', 'https://order.zzurvanaes.info/?no=20261227-002&桌=A3');
check('localhost url', 'http://127.0.0.1:8810/?no=20261227-003');
const tooLong = ctx.qrMatrix('E'.repeat(107));
if (tooLong === null) { console.log('PASS over-capacity null'); pass++; } else { console.log('FAIL over-capacity'); fail++; }
const svg = ctx.qrSvg('https://order.zzurvanaes.info/?no=20261227-001', 96);
if (svg.includes('<svg') && svg.includes('viewBox="0 0 37 37"') && svg.includes('width="96"')) { console.log('PASS qrSvg shape'); pass++; } else { console.log('FAIL qrSvg shape'); fail++; }
if (ctx.orderUrl('20261227-001') === 'https://order.zzurvanaes.info/?no=20261227-001') { console.log('PASS orderUrl'); pass++; } else { console.log('FAIL orderUrl'); fail++; }

console.log(`\nQR check: ${pass} pass / ${fail} fail`);
process.exit(fail ? 1 : 0);