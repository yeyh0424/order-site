/* v1.9.0 临时 8822 冒烟：月报/品项趋势/搜索/营业时间（自清理，绝不触生产） */
'use strict';
const { spawn } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const PORT = 8822, BASE = `http://127.0.0.1:${PORT}`;
const DIR = path.join(__dirname, '..');
const RT = fs.mkdtempSync(path.join(os.tmpdir(), 'order-smoke19-'));
let pass = 0, fail = 0, cookie = '';
const ok = (c, m) => { if (c) pass++; else { fail++; console.error('FAIL:', m); } };
async function req(method, p, body) {
  const h = {};
  if (body !== undefined) h['Content-Type'] = 'application/json';
  if (cookie) h['Cookie'] = cookie;
  const r = await fetch(BASE + p, { method, headers: h, body: body !== undefined ? JSON.stringify(body) : undefined });
  const sc = r.headers.get('set-cookie');
  if (sc) cookie = sc.split(';')[0];
  const ct = r.headers.get('content-type') || '';
  return { status: r.status, data: ct.includes('json') ? await r.json() : await r.text() };
}
(async () => {
  const child = spawn(process.execPath, [path.join(DIR, 'server.cjs')], {
    env: { ...process.env, ORDER_PORT: String(PORT), ORDER_RUNTIME: RT, ORDER_PUBLIC_ORIGIN: '', ORDER_SOURCE: path.join(DIR, 'index.html') },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  let log = '';
  child.stdout.on('data', d => log += d); child.stderr.on('data', d => log += d);
  try {
    let up = false;
    for (let i = 0; i < 60; i++) { try { if ((await fetch(BASE + '/api/health')).ok) { up = true; break; } } catch {} await new Promise(r => setTimeout(r, 250)); }
    ok(up, '启动');
    let r = await req('GET', '/api/health');
    ok(r.data.version === '2.0.0', 'health 2.0.0');
    r = await req('GET', '/api/menu');
    ok(r.data.biz && r.data.biz.enabled === false && r.data.biz.openNow === true, 'menu biz 默认全天');
    r = await req('POST', '/api/order', { items: [{ id: 'n02', spec: 'large', qty: 2 }], note: '搜尋測試甲', table: 'B2' });
    ok(r.status === 200, '下单');
    const no = r.data.no;
    r = await req('POST', '/api/order', { items: [{ id: 'c03', qty: 1 }], note: '百分百%讚' });
    const noPct = r.data.no;
    const pw = fs.readFileSync(path.join(RT, 'initial-admin.txt'), 'utf8').match(/密码: (\S+)/)[1];
    ok((await req('POST', '/api/admin/login', { password: pw })).status === 200, '登入');
    const month = new Date().toISOString().slice(0, 7);
    r = await req('GET', '/api/admin/monthly');
    ok(r.status === 200 && r.data.month === month && r.data.orders >= 1 && r.data.revenue >= 300, '月报本月');
    ok(Array.isArray(r.data.days) && r.data.days.some(d => d.orders >= 1), '月报日明细');
    ok(r.data.prev && typeof r.data.prev.orders === 'number' && 'orders' in r.data.mom, '月报环比契约');
    ok((await req('GET', '/api/admin/monthly?month=bad')).data.month === month, '非法月份回退本月');
    r = await req('GET', '/api/admin/item-trend?id=n02');
    ok(r.status === 200 && r.data.days.length === 30 && r.data.days[29].units >= 2 && r.data.name === '牛肉麵', '品项 30 天趋势');
    ok((await req('GET', '/api/admin/item-trend?id=zzz')).status === 404, '趋势未知品项 404');
    r = await req('GET', '/api/admin/search?q=' + encodeURIComponent('搜尋測試甲'));
    ok(r.status === 200 && r.data.items.some(o => o.no === no), '搜索备注');
    ok((await req('GET', '/api/admin/search?q=' + no)).data.items.some(o => o.no === no), '搜索单号');
    ok((await req('GET', '/api/admin/search?q=' + encodeURIComponent('牛肉麵'))).data.items.some(o => o.no === no), '搜索品项名');
    r = await req('GET', '/api/admin/search?q=%25');
    ok(r.status === 200 && r.data.items.some(o => o.no === noPct) && !r.data.items.some(o => o.no === no), 'LIKE % 转义只命中字面 %');
    ok((await req('GET', '/api/admin/search?q=')).status === 400, '空搜索 400');
    ok((await req('GET', '/api/admin/search?q=' + 'x'.repeat(41))).status === 400, '超长搜索 400');
    const saved = cookie; cookie = '';
    ok((await req('GET', '/api/admin/search?q=a')).status === 401, '未登入搜索 401');
    ok((await req('GET', '/api/admin/monthly')).status === 401, '未登入月报 401');
    cookie = saved;
    /* 营业时间 */
    ok((await req('POST', '/api/admin/biz', { enabled: true, open: '20:00', close: '11:00' })).status === 400, '开始晚于结束 400');
    ok((await req('POST', '/api/admin/biz', { enabled: true, open: '25:00', close: '26:00' })).status === 400, '非法时刻 400');
    r = await req('POST', '/api/admin/biz', { enabled: true, open: '00:00', close: '23:59' });
    ok(r.status === 200 && r.data.openNow === true, '启用全天窗口');
    ok((await req('POST', '/api/order', { items: [{ id: 'c03', qty: 1 }] })).status === 200, '窗口内可点');
    r = await req('POST', '/api/admin/biz', { enabled: true, open: '23:58', close: '23:59' });
    ok(r.status === 200 && r.data.openNow === false, '窄窗口休息中');
    r = await req('POST', '/api/order', { items: [{ id: 'c03', qty: 1 }] });
    ok(r.status === 400 && /休息中/.test(r.data.error), '休息中拒单');
    r = await req('GET', '/api/menu');
    ok(r.data.biz.openNow === false && r.data.biz.open === '23:58', 'menu 反映休息中');
    r = await req('POST', '/api/admin/biz', { enabled: false });
    ok(r.status === 200 && r.data.openNow === true, '停用恢复全天');
    ok((await req('POST', '/api/order', { items: [{ id: 'c03', qty: 1 }] })).status === 200, '停用后可点');
    r = await req('GET', '/api/admin/audit');
    ok(r.data.items.some(a => a.action === '營業時間'), '审计含營業時間');
  } catch (e) { fail++; console.error('EXCEPTION:', e); }
  finally {
    child.kill();
    await new Promise(r => setTimeout(r, 400));
    try { fs.rmSync(RT, { recursive: true, force: true, maxRetries: 8, retryDelay: 250 }); } catch {}
  }
  console.log(`\nv1.9.0 冒烟：${pass} pass / ${fail} fail`);
  if (fail) console.log(log.slice(-1500));
  process.exit(fail ? 1 : 0);
})();