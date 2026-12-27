/* 第2/3/5部分 API 契约测试：临时 8821 独立实例 + 临时 runtime，自清理 */
'use strict';
const { spawn } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const http = require('node:http');
const { DatabaseSync } = require('node:sqlite');

const PORT = 8821;
const BASE = `http://127.0.0.1:${PORT}`;
const DIR = __dirname;
const RT = fs.mkdtempSync(path.join(os.tmpdir(), 'order-test-'));
let pass = 0, fail = 0;
function ok(cond, msg) { if (cond) pass++; else { fail++; console.error('FAIL:', msg); } }

let cookie = '';
async function req(method, p, body, headers = {}) {
  const h = { ...headers };
  if (body !== undefined) h['Content-Type'] = 'application/json';
  if (cookie) h['Cookie'] = cookie;
  const r = await fetch(BASE + p, { method, headers: h, body: body !== undefined ? JSON.stringify(body) : undefined, redirect: 'manual' });
  const sc = r.headers.get('set-cookie');
  if (sc) cookie = sc.split(';')[0];
  let data = null;
  const ct = r.headers.get('content-type') || '';
  if (ct.includes('json')) data = await r.json();
  else data = await r.text();
  return { status: r.status, data, headers: r.headers };
}

async function waitUp() {
  for (let i = 0; i < 60; i++) {
    try { const r = await fetch(BASE + '/api/health'); if (r.ok) return true; } catch {}
    await new Promise(r => setTimeout(r, 250));
  }
  return false;
}

(async () => {
  /* v1.8.0  mock MOSS TTS（8823）：回声文本进 wav 体，可切换故障 */
  let ttsFail = false, ttsHits = 0, lastTtsText = '';
  const ttsSrv = http.createServer((rq, rs) => {
    ttsHits++;
    if (ttsFail) { rs.destroy(); return; }
    let b = '';
    rq.on('data', c => b += c);
    rq.on('end', () => {
      try { lastTtsText = JSON.parse(b).text || ''; } catch { lastTtsText = ''; }
      rs.writeHead(200, { 'Content-Type': 'audio/wav' });
      rs.end(Buffer.from('RIFFFAKEWAV' + lastTtsText));
    });
  });
  await new Promise(r => ttsSrv.listen(8823, '127.0.0.1', r));
  const child = spawn(process.execPath, [path.join(DIR, 'server.cjs')], {
    env: { ...process.env, ORDER_PORT: String(PORT), ORDER_RUNTIME: RT, ORDER_PUBLIC_ORIGIN: '', ORDER_SOURCE: path.join(DIR, 'index.html'), ORDER_MOSS_URL: 'http://127.0.0.1:8823' },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  let srvLog = '';
  child.stdout.on('data', d => srvLog += d);
  child.stderr.on('data', d => srvLog += d);
  try {
    ok(await waitUp(), '服务器启动');

    /* health / menu */
    let r = await req('GET', '/api/health');
    ok(r.status === 200 && r.data.ok && r.data.service === 'order', 'health');
    const weekend = r.data.weekend;
    r = await req('GET', '/api/menu');
    ok(r.status === 200 && r.data.items.length === 42, 'menu 42 项');
    ok(r.data.vegPrice === 60, '青菜默认 60');
    ok(r.data.categories.length === 7, '7 分类');
    ok(r.data.items.find(i => i.id === 'c01').mode === 'weight', '牛筋过磅');

    /* 点餐计价（权威） */
    r = await req('POST', '/api/order', { items: [{ id: 'n02', spec: 'large', qty: 2 }, { id: 'n02', spec: 'small', qty: 1 }] });
    ok(r.status === 200 && r.data.total === 430, '牛肉麵大2小1=430');
    ok(/^\d{8}-\d{3}$/.test(r.data.no), '单号格式');
    const no1 = r.data.no;
    r = await req('POST', '/api/order', { items: [{ id: 'c01', qty: 1, weight: 3.5 }, { id: 'c02', qty: 2, weight: 2 }] });
    ok(r.status === 200 && r.data.total === 375, '牛筋3.5两+牛肚2两×2=375');
    r = await req('POST', '/api/order', { items: [{ id: 'v01', qty: 2 }] });
    ok(r.status === 200 && r.data.total === 120, '青菜默认 60×2');
    r = await req('POST', '/api/order', { items: [{ id: 's03', qty: 1 }, { id: 'd04', qty: 1 }] });
    ok(r.status === 200 && r.data.total === 310, '牛丸湯120+牛肉湯餃190');

    /* 校验 */
    ok((await req('POST', '/api/order', { items: [{ id: 'zzz', qty: 1 }] })).status === 400, '未知品项 400');
    ok((await req('POST', '/api/order', { items: [{ id: 'n02', spec: 'large', qty: 0 }] })).status === 400, 'qty 0 400');
    ok((await req('POST', '/api/order', { items: [{ id: 'n02', spec: 'large', qty: 100 }] })).status === 400, 'qty 100 400');
    ok((await req('POST', '/api/order', { items: [{ id: 'n02', qty: 1 }] })).status === 400, '缺大小 400');
    ok((await req('POST', '/api/order', { items: [{ id: 'c01', qty: 1, weight: 0 }] })).status === 400, 'weight 0 400');
    ok((await req('POST', '/api/order', { items: [{ id: 'c01', qty: 1, weight: 101 }] })).status === 400, 'weight 101 400');
    ok((await req('POST', '/api/order', { items: [] })).status === 400, '空单 400');
    const wres = await req('POST', '/api/order', { items: [{ id: 'w01', spec: 'large', qty: 1 }] });
    ok(wres.status === (weekend ? 200 : 400), '六日限定按星期拦截');

    /* 管理员鉴权 */
    ok((await req('GET', '/api/admin/stats')).status === 401, '未登入 401');
    ok((await req('POST', '/api/admin/login', { password: 'wrong' })).status === 401, '错密 401');
    const pw = fs.readFileSync(path.join(RT, 'initial-admin.txt'), 'utf8').match(/密码: (\S+)/)[1];
    r = await req('POST', '/api/admin/login', { password: pw });
    ok(r.status === 200 && /order_sid=/.test(r.headers.get('set-cookie') || ''), '登入成功发 cookie');
    ok(r.data.mustChange === true, '登入回应含 mustChange 初始提醒');

    /* 每日调价 */
    ok((await req('POST', '/api/admin/veg-price', { price: -5 })).status === 400, '负价 400');
    ok((await req('POST', '/api/admin/veg-price', { price: 75.5 })).status === 400, '非整数 400');
    r = await req('POST', '/api/admin/veg-price', { price: 75 });
    ok(r.status === 200 && r.data.price === 75, '设定 75');
    r = await req('GET', '/api/menu');
    ok(r.data.vegPrice === 75, 'menu 反映 75');
    r = await req('POST', '/api/order', { items: [{ id: 'v01', qty: 2 }] });
    ok(r.data.total === 150, '新单按 75 计');
    r = await req('GET', '/api/admin/veg-history');
    ok(r.data.items.length === 1 && r.data.items[0].price === 75, '历史 1 笔');
    await req('POST', '/api/admin/veg-price', { price: 80 });
    r = await req('GET', '/api/admin/veg-history');
    ok(r.data.items[0].price === 80 && r.data.items.length === 1, '同日改价覆盖仍 1 笔');

    /* 统计与作废 */
    r = await req('GET', '/api/admin/stats');
    const vegRow = r.data.items.find(x => x.item_id === 'v01');
    ok(vegRow && vegRow.units === 4 && vegRow.amount === 270, '青菜累计 4 份 270 元');
    const c01row = r.data.items.find(x => x.item_id === 'c01');
    ok(c01row && c01row.liang === 3.5 && c01row.amount === 175, '牛筋 3.5 两 175');
    ok(r.data.orders >= 5, '订单数累计');
    const revenueBefore = r.data.revenue;
    r = await req('GET', '/api/admin/orders');
    const first = r.data.orders[0];
    ok(first.no === no1 && first.items.length === 2, '订单明细');
    ok((await req('POST', '/api/admin/void', { id: first.id })).status === 200, '作废成功');
    ok((await req('POST', '/api/admin/void', { id: first.id })).status === 404, '重复作废 404');
    r = await req('GET', '/api/admin/stats');
    ok(r.data.revenue === revenueBefore - 430, '作废后营收扣除');
    ok(!r.data.items.some(x => x.item_id === 'n02'), '作废单品项移除');

    /* 订单看板（多单同时显示） */
    r = await req('GET', '/api/board');
    ok(r.status === 200 && Array.isArray(r.data.orders), 'board 公开可读');
    ok(r.data.orders.length >= 4 && r.data.count >= 4, 'board 多单同时返回');
    ok(r.data.orders.every(o => o.ip === undefined && o.id === undefined && o.items.every(i => i.unit_price === undefined)), 'board 脱敏不含 ip/id/单价');
    ok(!r.data.orders.some(o => o.no === no1), '作废单不上看板');
    ok(r.data.pending === r.data.count && r.data.served === 0, '初始全部待处理');
    const bno = r.data.orders[0].no;
    const savedC2 = cookie; cookie = '';
    ok((await req('POST', '/api/admin/serve', { no: bno, served: true })).status === 401, '未登入出餐 401');
    cookie = savedC2;
    ok((await req('POST', '/api/admin/serve', { no: 'bad-no', served: true })).status === 400, '单号格式 400');
    ok((await req('POST', '/api/admin/serve', { no: no1, served: true })).status === 404, '作废单不可出餐');
    ok((await req('POST', '/api/admin/serve', { no: bno, served: true })).status === 200, '出餐标记成功');
    r = await req('GET', '/api/board');
    const bo = r.data.orders.find(o => o.no === bno);
    ok(bo && bo.served === true && bo.servedAt, 'board 反映已出餐');
    ok(r.data.pending === r.data.count - 1 && r.data.served === 1, '待处理计数减一');
    ok(r.data.orders[r.data.orders.length - 1].no === bno, '已出餐排最后');
    r = await req('GET', '/api/admin/stats');
    ok(r.data.revenue === revenueBefore - 430, '出餐不影响营收统计');
    await req('POST', '/api/admin/serve', { no: bno, served: false });
    r = await req('GET', '/api/board');
    ok(r.data.served === 0 && r.data.orders[0].no === bno, '撤销出餐回待处理首位');

    /* v1.5.0：看板时间字段契约（客户端时间顺序排序/出餐时间显示依赖） */
    r = await req('GET', '/api/board');
    ok(r.data.orders.every(o => typeof o.at === 'string' && !isNaN(Date.parse(o.at))), 'board 每单含可解析建立时间 at');
    ok(r.data.orders.every(o => 'servedAt' in o), 'board 每单含 servedAt 栏位');
    const tno = r.data.orders[0].no;
    await req('POST', '/api/admin/serve', { no: tno, served: true });
    r = await req('GET', '/api/board');
    const to = r.data.orders.find(o => o.no === tno);
    ok(to && to.served === true && typeof to.servedAt === 'string' && !isNaN(Date.parse(to.servedAt)), '出餐写入可解析 servedAt 时间戳');
    ok(Date.parse(to.servedAt) >= Date.parse(to.at), '出餐时间不早于建立时间');
    await req('POST', '/api/admin/serve', { no: tno, served: false });
    r = await req('GET', '/api/board');
    ok(r.data.orders.find(o => o.no === tno).servedAt === '', '撤销出餐清空 servedAt');

    /* v1.2.0：营收趋势 / 出餐效率 / 订单导出 / 日期查询 */
    r = await req('GET', '/api/admin/trend');
    ok(r.status === 200 && r.data.days.length === 7, '近 7 天趋势');
    ok(r.data.days[6].revenue === revenueBefore - 430, '趋势末日=当日营收');
    const savedC3 = cookie; cookie = '';
    ok((await req('GET', '/api/admin/trend')).status === 401, '未登入趋势 401');
    cookie = savedC3;
    await req('POST', '/api/admin/serve', { no: bno, served: true });
    r = await req('GET', '/api/admin/stats');
    ok(r.data.servedCount === 1 && r.data.avgServeMin != null && r.data.avgServeMin >= 0, '出餐计数与平均出餐分钟');
    r = await req('GET', '/api/admin/export-orders');
    ok(r.status === 200 && r.data.includes('单号') && r.data.includes(bno) && r.data.includes('已出餐') && r.data.includes('已作废'), '订单级 CSV 内容');
    const obBuf = Buffer.from(await (await fetch(BASE + '/api/admin/export-orders', { headers: { Cookie: cookie } })).arrayBuffer());
    ok(obBuf[0] === 0xEF && obBuf[1] === 0xBB && obBuf[2] === 0xBF, '订单 CSV BOM');
    r = await req('GET', '/api/admin/stats?date=2020-01-01');
    ok(r.data.orders === 0 && r.data.revenue === 0 && r.data.avgServeMin === null, '空日统计为零');
    r = await req('GET', '/api/admin/trend?date=2020-01-07');
    ok(r.data.days[6].date === '2020-01-07' && r.data.days[0].date === '2020-01-01', '趋势按指定日期回溯');
    await req('POST', '/api/admin/serve', { no: bno, served: false });

    /* v1.6.0：批量出餐/撤销 */
    const savedC5 = cookie; cookie = '';
    ok((await req('POST', '/api/admin/serve-batch', { nos: ['20261227-001'], served: true })).status === 401, '未登入批量 401');
    cookie = savedC5;
    ok((await req('POST', '/api/admin/serve-batch', { nos: [], served: true })).status === 400, '批量空数组 400');
    ok((await req('POST', '/api/admin/serve-batch', { nos: 'x' })).status === 400, '批量非数组 400');
    ok((await req('POST', '/api/admin/serve-batch', { nos: ['bad-no'] })).status === 400, '批量单号格式 400');
    ok((await req('POST', '/api/admin/serve-batch', { nos: Array.from({ length: 61 }, (_, i) => `20261227-${String(i + 1).padStart(3, '0')}`) })).status === 400, '批量超 60 笔 400');
    r = await req('GET', '/api/board');
    const pnos = r.data.orders.filter(o => !o.served).map(o => o.no);
    r = await req('POST', '/api/admin/serve-batch', { nos: [...pnos.slice(0, 2), '19990101-999'], served: true });
    ok(r.status === 200 && r.data.changed === 2 && r.data.requested === 3, '批量出餐 2 成功跳过不存在');
    r = await req('GET', '/api/board');
    ok(r.data.served === 2 && r.data.pending === pnos.length - 2, '批量后看板计数');
    r = await req('POST', '/api/admin/serve-batch', { nos: pnos.slice(0, 2), served: false });
    ok(r.data.changed === 2, '批量撤销 2 笔');
    r = await req('GET', '/api/board');
    ok(r.data.served === 0, '批量撤销后全待处理');

    /* v1.6.0：单号进度查询 */
    ok((await req('GET', '/api/order-status?no=bad')).status === 400, '查单格式 400');
    ok((await req('GET', '/api/order-status?no=19990101-999')).status === 404, '查无此单 404');
    ok((await req('GET', '/api/order-status?no=' + no1)).status === 404, '作废单查无');
    let bst = await req('GET', '/api/board');
    const qno = bst.data.orders[bst.data.orders.length - 1].no;
    r = await req('GET', '/api/order-status?no=' + qno);
    ok(r.status === 200 && r.data.no === qno && typeof r.data.at === 'string' && Array.isArray(r.data.items), '查单 200 契约字段');
    ok(r.data.items.every(i => i.unit_price === undefined) && r.data.ip === undefined && r.data.id === undefined, '查单脱敏不含 ip/id/单价');
    ok(r.data.ahead === bst.data.pending - 1, 'ahead=前面的待处理单数');
    await req('POST', '/api/admin/serve', { no: bst.data.orders[0].no, served: true });
    r = await req('GET', '/api/order-status?no=' + qno);
    ok(r.data.ahead === bst.data.pending - 2, '前面出餐后 ahead 减一');
    await req('POST', '/api/admin/serve', { no: qno, served: true });
    r = await req('GET', '/api/order-status?no=' + qno);
    ok(r.data.served === true && r.data.ahead === 0 && r.data.servedAt, '已出餐查单 ahead 0+servedAt');
    await req('POST', '/api/admin/serve', { no: qno, served: false });
    await req('POST', '/api/admin/serve', { no: bst.data.orders[0].no, served: false });

    /* v1.6.0：看板 SSE 即时推送 */
    const ac = new AbortController();
    const sres = await fetch(BASE + '/api/board/stream', { signal: ac.signal });
    ok(sres.status === 200 && (sres.headers.get('content-type') || '').includes('text/event-stream'), 'SSE 200 event-stream');
    const reader = sres.body.getReader();
    const dec = new TextDecoder();
    let sbuf = '';
    const readUntil = async (pred, ms) => {
      const t0 = Date.now();
      while (Date.now() - t0 < ms) {
        const { value, done } = await reader.read();
        if (done) break;
        sbuf += dec.decode(value, { stream: true });
        if (pred(sbuf)) return true;
      }
      return false;
    };
    ok(await readUntil(s => s.includes('data: '), 3000), 'SSE 首帧推送');
    const sseFirst = JSON.parse(sbuf.slice(sbuf.indexOf('data: ') + 6, sbuf.indexOf('\n\n', sbuf.indexOf('data: '))));
    ok(Array.isArray(sseFirst.orders) && typeof sseFirst.pending === 'number', 'SSE 首帧看板契约');
    const sseOrder = await req('POST', '/api/order', { items: [{ id: 'c09', qty: 1 }] });
    ok(await readUntil(s => s.includes(sseOrder.data.no), 3000), '新单即时推送到 SSE');
    ac.abort();
    try { await reader.cancel(); } catch {}

    /* v1.6.0：PWA manifest / sw.js / 图标白名单 */
    r = await req('GET', '/manifest.webmanifest');
    ok(r.status === 200 && r.data.name.includes('老葉') && r.data.start_url === '/', 'manifest 200 内容');
    ok(r.data.icons.length === 3 && r.data.shortcuts.length === 2, 'manifest 3 图标+2 快捷方式');
    r = await req('GET', '/sw.js');
    ok(r.status === 200 && r.data.includes('order-shell-') && r.data.includes('/api/'), 'sw.js 版本缓存+API 直通');
    const png192 = Buffer.from(await (await fetch(BASE + '/icons/icon-192.png')).arrayBuffer());
    ok(png192[0] === 0x89 && png192[1] === 0x50 && png192[2] === 0x4e && png192[3] === 0x47, 'icon-192 PNG 魔数');
    ok((await req('GET', '/icons/icon-512.png')).status === 200, 'icon-512 200');
    ok((await req('GET', '/icons/maskable-512.png')).status === 200, 'maskable-512 200');
    ok((await req('GET', '/icons/nope.png')).status === 404, '图标白名单外 404');
    r = await req('GET', '/');
    ok(r.data.includes('rel="manifest"') && r.data.includes('serviceWorker'), 'HTML manifest 链接+SW 注册');

    /* v1.4.0：菜单管理（改价/隐藏/新增/软删/恢复） */
    r = await req('GET', '/api/admin/menu');
    ok(r.status === 200 && r.data.items.length === 42 && r.data.categories.length === 7, '管理菜单全量 42 项');
    ok(r.data.items.every(i => i.custom === false && i.hidden === false), '基础项标记');
    const savedC4 = cookie; cookie = '';
    ok((await req('GET', '/api/admin/menu')).status === 401, '未登入菜单管理 401');
    ok((await req('POST', '/api/admin/menu/price', { id: 'n02', field: 'large', price: 160 })).status === 401, '未登入改价 401');
    cookie = savedC4;
    ok((await req('POST', '/api/admin/menu/price', { id: 'n02', field: 'large', price: -5 })).status === 400, '改价负数 400');
    ok((await req('POST', '/api/admin/menu/price', { id: 'n02', field: 'large', price: 75.5 })).status === 400, '改价非整数 400');
    ok((await req('POST', '/api/admin/menu/price', { id: 'n02', field: 'price', price: 160 })).status === 400, 'size 项 price 栏位 400');
    ok((await req('POST', '/api/admin/menu/price', { id: 'zzz', field: 'large', price: 160 })).status === 404, '改价未知品项 404');
    r = await req('POST', '/api/admin/menu/price', { id: 'n02', field: 'large', price: 160 });
    ok(r.status === 200 && r.data.price === 160, '牛肉麵大碗改 160');
    r = await req('GET', '/api/menu');
    ok(r.data.items.find(i => i.id === 'n02').large === 160, '前台菜单即时反映改价');
    r = await req('POST', '/api/order', { items: [{ id: 'n02', spec: 'large', qty: 1 }] });
    ok(r.status === 200 && r.data.total === 160, '新单按改价 160 计');
    r = await req('GET', '/api/admin/menu');
    ok(r.data.items.find(i => i.id === 'n02').overridden === true, '改价标记 overridden');
    ok((await req('POST', '/api/admin/menu/hide', { id: 'c03', hidden: true })).status === 200, '隐藏花干');
    r = await req('GET', '/api/menu');
    ok(!r.data.items.some(i => i.id === 'c03') && r.data.items.length === 41, '前台隐藏后 41 项');
    ok((await req('POST', '/api/order', { items: [{ id: 'c03', qty: 1 }] })).status === 400, '隐藏品项不可点');
    r = await req('GET', '/api/admin/menu');
    ok(r.data.items.find(i => i.id === 'c03').hidden === true, '管理台仍见隐藏项');
    ok((await req('POST', '/api/admin/menu/hide', { id: 'c03', hidden: false })).status === 200, '恢复显示');
    ok((await req('POST', '/api/admin/menu/add', { name: '', cat: 'side', mode: 'each', price: 80 })).status === 400, '空名 400');
    ok((await req('POST', '/api/admin/menu/add', { name: 'x'.repeat(21), cat: 'side', mode: 'each', price: 80 })).status === 400, '超长名 400');
    ok((await req('POST', '/api/admin/menu/add', { name: '測試品', cat: 'nope', mode: 'each', price: 80 })).status === 400, '未知分类 400');
    ok((await req('POST', '/api/admin/menu/add', { name: '測試品', cat: 'side', mode: 'nope', price: 80 })).status === 400, '未知模式 400');
    ok((await req('POST', '/api/admin/menu/add', { name: '測試品', cat: 'side', mode: 'size', large: 90 })).status === 400, 'size 缺小碗价 400');
    ok((await req('POST', '/api/admin/menu/add', { name: '測試品', cat: 'side', mode: 'each' })).status === 400, 'each 缺价 400');
    ok((await req('POST', '/api/admin/menu/add', { name: '牛肉麵', cat: 'noodle', mode: 'each', price: 80 })).status === 400, '重名 400');
    r = await req('POST', '/api/admin/menu/add', { name: '測試紅油抄手', cat: 'side', mode: 'each', price: 80, unit: '碗' });
    ok(r.status === 200 && r.data.id === 'x01', '新增单价品项 x01');
    r = await req('POST', '/api/order', { items: [{ id: 'x01', qty: 2 }] });
    ok(r.status === 200 && r.data.total === 160, '自訂品项可点 80×2');
    r = await req('POST', '/api/admin/menu/add', { name: '測試拌麵', cat: 'noodle', mode: 'size', large: 90, small: 70 });
    ok(r.status === 200 && r.data.id === 'x02', '新增大小碗 x02');
    r = await req('POST', '/api/order', { items: [{ id: 'x02', spec: 'small', qty: 1 }] });
    ok(r.status === 200 && r.data.total === 70, '自訂大小碗可点');
    r = await req('GET', '/api/menu');
    ok(r.data.items.length === 44 && r.data.items.find(i => i.id === 'x01').custom === true, '前台 44 项含自訂');
    ok((await req('POST', '/api/admin/menu/delete', { id: 'n02' })).status === 400, '基础项不可删 400');
    ok((await req('POST', '/api/admin/menu/delete', { id: 'x01' })).status === 200, '软删 x01');
    r = await req('GET', '/api/menu');
    ok(!r.data.items.some(i => i.id === 'x01'), '已删自訂项下前台');
    ok((await req('POST', '/api/order', { items: [{ id: 'x01', qty: 1 }] })).status === 400, '已删品项不可点');
    ok((await req('POST', '/api/admin/menu/delete', { id: 'x01' })).status === 404, '重复删 404');
    r = await req('GET', '/api/admin/menu');
    ok(r.data.items.find(i => i.id === 'x01').deleted === true, '管理台见已删项');
    ok((await req('POST', '/api/admin/menu/restore', { id: 'x01' })).status === 200, '恢复 x01');
    ok((await req('POST', '/api/admin/menu/restore', { id: 'x01' })).status === 404, '重复恢复 404');
    ok((await req('POST', '/api/admin/menu/restore', { id: 'n02' })).status === 404, '基础项无恢复 404');
    ok((await req('POST', '/api/admin/menu/price', { id: 'x01', price: 85 })).status === 200, '自訂项改价（省略 field）');
    r = await req('POST', '/api/order', { items: [{ id: 'x01', qty: 1 }] });
    ok(r.data.total === 85, '自訂项新价 85');
    ok((await req('POST', '/api/admin/menu/hide', { id: 'x02', hidden: true })).status === 200, '隐藏自訂项');
    r = await req('GET', '/api/admin/menu');
    ok(r.data.items.find(i => i.id === 'x02').hidden === true, '自訂项隐藏标记');
    /* 清场：还原菜单，后续断言不受影响 */
    await req('POST', '/api/admin/menu/delete', { id: 'x01' });
    await req('POST', '/api/admin/menu/delete', { id: 'x02' });
    await req('POST', '/api/admin/menu/price', { id: 'n02', field: 'large', price: 150 });
    await req('POST', '/api/admin/menu/price', { id: 'n02', field: 'small', price: 130 });
    r = await req('GET', '/api/menu');
    ok(r.data.items.length === 42 && r.data.items.find(i => i.id === 'n02').large === 150, '清场后菜单还原 42 项');

    /* v1.7.0：时段分析 / 熱銷榜数据源 / 操作審計 / 初始密碼提醒 */
    r = await req('GET', '/api/admin/stats');
    ok(Array.isArray(r.data.hourly) && r.data.hourly.length === 24, 'hourly 24 桶');
    ok(r.data.hourly.every((h, i) => h.h === i && typeof h.orders === 'number' && typeof h.revenue === 'number'), 'hourly 桶契约');
    ok(r.data.hourly.reduce((s, h) => s + h.orders, 0) === r.data.orders, 'hourly 订单数=统计');
    ok(r.data.hourly.reduce((s, h) => s + h.revenue, 0) === r.data.revenue, 'hourly 营收=统计');
    ok(r.data.hourly[new Date().getHours()].orders >= 1, '当前小时有单（本机时区分桶）');
    ok(r.data.mustChange === true, '初始密码 mustChange=true');
    ok(r.data.items.every((x, i, a) => i === 0 || a[i - 1].amount >= x.amount), '熱銷榜数据源金额降序');
    const savedAudCookie = cookie; cookie = '';
    ok((await req('GET', '/api/admin/audit')).status === 401, '未登入审计 401');
    cookie = savedAudCookie;
    r = await req('GET', '/api/admin/audit');
    ok(r.status === 200 && Array.isArray(r.data.items), '审计 200');
    ok(r.data.items.every(a => a.at && a.action && typeof a.detail === 'string' && typeof a.ip === 'string'), '审计契约字段');
    ok(r.data.items.length <= 100, '审计默认上限 100');
    for (const act of ['登入', '每日調價', '改價', '隱藏品項', '新增品項', '刪除品項', '恢復品項', '出餐', '批量出餐', '作廢訂單']) {
      ok(r.data.items.some(a => a.action === act), '审计含 ' + act);
    }
    ok(r.data.items[0].at >= r.data.items[r.data.items.length - 1].at, '审计最新在前');
    const bd17 = await req('GET', '/api/board');
    ok(!JSON.stringify(bd17.data).includes('"ip"') && !JSON.stringify(bd17.data).includes('audit'), '看板零审计/IP 泄漏');

    /* v1.8.0：今日售罄 / 内用桌号 / 预计等待 / 厨房语音播报（mock MOSS） */
    const savedSoCookie = cookie; cookie = '';
    ok((await req('POST', '/api/admin/soldout', { id: 'c03', soldout: true })).status === 401, '未登入售罄 401');
    cookie = savedSoCookie;
    ok((await req('POST', '/api/admin/soldout', { id: 'zzz', soldout: true })).status === 404, '售罄未知品项 404');
    r = await req('POST', '/api/admin/soldout', { id: 'c03', soldout: true });
    ok(r.status === 200 && r.data.soldout === true && r.data.id === 'c03', '标记 c03 今日售罄');
    r = await req('GET', '/api/menu');
    ok(r.data.items.find(i => i.id === 'c03').soldOut === true, '前台 c03 soldOut 标记');
    ok(r.data.items.length === 42 && r.data.items.every(i => typeof i.soldOut === 'boolean'), '售罄不过滤仍 42 项全带标记');
    r = await req('POST', '/api/order', { items: [{ id: 'c03', qty: 1 }] });
    ok(r.status === 400 && /售完/.test(r.data.error || ''), '售罄品项服务端拒单');
    r = await req('GET', '/api/admin/menu');
    ok(r.data.items.find(i => i.id === 'c03').soldOut === true, '管理台售罄标记');
    ok((await req('POST', '/api/admin/soldout', { id: 'c03', soldout: false })).status === 200, '恢复供应');
    r = await req('GET', '/api/menu');
    ok(r.data.items.find(i => i.id === 'c03').soldOut === false, '恢复后 soldOut=false');
    ok((await req('POST', '/api/order', { items: [{ id: 'c03', qty: 1 }] })).status === 200, '恢复后可点');
    /* 跨日自动恢复：昨日售罄纪录不影响今日 */
    {
      const dbx = new DatabaseSync(path.join(RT, 'order.db'));
      dbx.prepare("INSERT INTO soldout(date,item_id,sold_at) VALUES('2020-01-01','c03','2020-01-01T00:00:00Z')").run();
      dbx.close();
      r = await req('GET', '/api/menu');
      ok(r.data.items.find(i => i.id === 'c03').soldOut === false, '跨日售罄自动恢复');
    }
    /* 桌号 + ETA（先前流程出餐皆已撤销，先出一单建立平均出餐纪录） */
    r = await req('GET', '/api/board');
    const noH = r.data.orders.find(o => !o.served).no;
    ok((await req('POST', '/api/admin/serve', { no: noH, served: true })).status === 200, '建立出餐纪录');
    r = await req('POST', '/api/order', { items: [{ id: 'c03', qty: 1 }], table: 'A3', note: '桌号测试' });
    ok(r.status === 200 && r.data.table === 'A3', '桌号 A3 回显');
    const noT = r.data.no;
    ok(typeof r.data.ahead === 'number' && r.data.ahead >= 0, '下单回应 ahead');
    ok(typeof r.data.etaMin === 'number' && r.data.etaMin >= 1, '有出餐纪录 ETA≥1 分钟');
    r = await req('GET', '/api/order-status?no=' + noT);
    ok(r.data.table === 'A3' && r.data.etaMin >= 1, '查单桌号+ETA');
    r = await req('GET', '/api/board');
    ok(r.data.orders.find(o => o.no === noT).table === 'A3', '看板桌号');
    ok(!JSON.stringify(r.data).includes('"ip"'), '看板含桌号仍零 IP');
    r = await req('POST', '/api/order', { items: [{ id: 'c03', qty: 1 }], table: '123456789' });
    const noL = r.data.no;
    ok(r.data.table === '12345678', '桌号截断 8 字');
    ok((await req('POST', '/api/admin/serve', { no: noT, served: true })).status === 200, '出餐 noT');
    r = await req('GET', '/api/order-status?no=' + noT);
    ok(r.data.served === true && r.data.etaMin === 0 && r.data.ahead === 0, '已出餐 ETA=0');
    /* 订单级 CSV 桌号列 */
    r = await req('GET', '/api/admin/export-orders');
    ok(r.data.includes('桌号') && r.data.includes('A3'), '订单 CSV 桌号列');
    /* 语音播报：400/404/200 wav/服务端派生文本/缓存命中/冷却 429/故障 503 */
    ok((await fetch(BASE + '/api/order-voice?no=bad')).status === 400, '语音单号格式 400');
    ok((await fetch(BASE + '/api/order-voice?no=20990101-001')).status === 404, '语音未知单 404');
    const vip1 = { 'X-Forwarded-For': '203.0.113.21' };
    const hits0 = ttsHits;
    let vr = await fetch(BASE + '/api/order-voice?no=' + noT + '&text=evil', { headers: vip1 });
    ok(vr.status === 200 && (vr.headers.get('content-type') || '').includes('audio/wav'), '语音 200 audio/wav');
    const vtxt = Buffer.from(await vr.arrayBuffer()).toString('utf8');
    ok(vtxt.includes('新訂單') && vtxt.includes('桌號 A3'), '语音文本服务端派生含桌号');
    ok(!vtxt.includes('evil'), '语音忽略客户端 text 参数');
    ok(ttsHits === hits0 + 1, '语音上游恰请求一次');
    vr = await fetch(BASE + '/api/order-voice?no=' + noT, { headers: vip1 });
    ok(vr.status === 200 && ttsHits === hits0 + 1, '缓存命中不触上游不受冷却');
    await vr.arrayBuffer();
    ok((await fetch(BASE + '/api/order-voice?no=' + noL, { headers: vip1 })).status === 429, '同 IP 冷却 429');
    ttsFail = true;
    vr = await fetch(BASE + '/api/order-voice?no=' + noL, { headers: { 'X-Forwarded-For': '203.0.113.22' } });
    ok(vr.status === 503 && (await vr.json()).error === 'tts_unavailable', 'MOSS 故障 503');
    ttsFail = false;
    /* 审计 + CSP */
    r = await req('GET', '/api/admin/audit');
    ok(r.data.items.some(a => a.action === '今日售罄'), '审计含今日售罄');
    ok(r.data.items.some(a => a.action === '恢復供應'), '审计含恢復供應');
    r = await req('GET', '/');
    ok((r.headers.get('content-security-policy') || '').includes("media-src 'self' blob:"), 'CSP media-src blob');

    /* v1.9.0：月报 / 品项 30 天趋势 / 订单全文搜索 / 营业时间 */
    r = await req('GET', '/api/health');
    ok(r.data.version === '2.0.0', 'health 2.0.0');
    const sip = { 'X-Forwarded-For': '203.0.113.30' };
    r = await req('POST', '/api/order', { items: [{ id: 'c03', qty: 2 }], note: '全文搜尋甲' }, sip);
    ok(r.status === 200, '搜索测试单下单');
    const noS = r.data.no, idS = r.data.id;
    r = await req('POST', '/api/order', { items: [{ id: 'c03', qty: 1 }], note: '百分比%符' }, sip);
    const noPct = r.data.no;
    const month = new Date().toISOString().slice(0, 7);
    r = await req('GET', '/api/admin/monthly');
    ok(r.status === 200 && r.data.month === month && r.data.orders >= 1 && r.data.revenue > 0, '月报本月合计');
    ok(Array.isArray(r.data.days) && r.data.days.some(d => d.orders >= 1), '月报日明细');
    ok(r.data.prev && typeof r.data.prev.orders === 'number' && r.data.mom.orders === null, '上月无单环比 null');
    ok((await req('GET', '/api/admin/monthly?month=bad')).data.month === month, '非法月份回退本月');
    r = await req('GET', '/api/admin/item-trend?id=c03');
    ok(r.status === 200 && r.data.days.length === 30 && typeof r.data.name === 'string', '品项趋势 30 天');
    ok(r.data.days[29].units >= 3 && r.data.days[29].amount > 0, '趋势末日计入今日销量');
    ok(r.data.days.every(d => typeof d.units === 'number' && typeof d.liang === 'number' && typeof d.amount === 'number'), '趋势字段契约');
    ok((await req('GET', '/api/admin/item-trend?id=zzz')).status === 404, '趋势未知品项 404');
    r = await req('GET', '/api/admin/search?q=' + encodeURIComponent('全文搜尋甲'));
    ok(r.status === 200 && r.data.items.some(o => o.no === noS), '搜索备注');
    ok((await req('GET', '/api/admin/search?q=' + noS)).data.items.some(o => o.no === noS), '搜索单号');
    ok((await req('GET', '/api/admin/search?q=' + encodeURIComponent('花干'))).data.items.some(o => o.no === noS), '搜索品项名');
    r = await req('GET', '/api/admin/search?q=%25');
    ok(r.status === 200 && r.data.items.some(o => o.no === noPct) && !r.data.items.some(o => o.no === noS), 'LIKE % 转义只命中字面 %');
    ok((await req('GET', '/api/admin/search?q=')).status === 400, '空搜索 400');
    ok((await req('GET', '/api/admin/search?q=' + 'x'.repeat(41))).status === 400, '超长搜索 400');
    ok((await req('POST', '/api/admin/void', { id: idS })).status === 200, '作废搜索测试单');
    r = await req('GET', '/api/admin/search?q=' + encodeURIComponent('全文搜尋甲'));
    ok(r.data.items.some(o => o.no === noS && o.status === 'void'), '搜索含作废单');
    const savedV9Cookie = cookie; cookie = '';
    ok((await req('GET', '/api/admin/search?q=a')).status === 401, '未登入搜索 401');
    ok((await req('GET', '/api/admin/monthly')).status === 401, '未登入月报 401');
    ok((await req('GET', '/api/admin/item-trend?id=c03')).status === 401, '未登入趋势 401');
    ok((await req('POST', '/api/admin/biz', { enabled: false })).status === 401, '未登入营业时间 401');
    cookie = savedV9Cookie;
    /* 营业时间（窗口按当前时刻确定性构造：正午前后各取必开/必关窗口） */
    ok((await req('POST', '/api/admin/biz', { enabled: true, open: '20:00', close: '11:00' })).status === 400, '开始晚于结束 400');
    ok((await req('POST', '/api/admin/biz', { enabled: true, open: '25:00', close: '26:00' })).status === 400, '非法时刻 400');
    r = await req('POST', '/api/admin/biz', { enabled: true, open: '00:00', close: '23:59' });
    ok(r.status === 200 && r.data.openNow === true, '启用全天窗口');
    r = await req('GET', '/api/menu');
    ok(r.data.biz && r.data.biz.enabled === true && r.data.biz.openNow === true, 'menu biz 营业中');
    ok((await req('POST', '/api/order', { items: [{ id: 'c03', qty: 1 }] }, sip)).status === 200, '窗口内可点');
    const dNow = new Date();
    const nowHM = String(dNow.getHours()).padStart(2, '0') + ':' + String(dNow.getMinutes()).padStart(2, '0');
    const closedWin = nowHM < '12:00' ? ['23:00', '23:30'] : ['00:00', '00:30'];
    r = await req('POST', '/api/admin/biz', { enabled: true, open: closedWin[0], close: closedWin[1] });
    ok(r.status === 200 && r.data.openNow === false, '窗口外休息中');
    r = await req('POST', '/api/order', { items: [{ id: 'c03', qty: 1 }] }, sip);
    ok(r.status === 400 && /休息中/.test(r.data.error || ''), '休息中拒单');
    r = await req('GET', '/api/menu');
    ok(r.data.biz.openNow === false && r.data.biz.open === closedWin[0], 'menu 反映休息中');
    r = await req('POST', '/api/admin/biz', { enabled: false });
    ok(r.status === 200 && r.data.openNow === true, '停用恢复全天');
    ok((await req('POST', '/api/order', { items: [{ id: 'c03', qty: 1 }] }, sip)).status === 200, '停用后可点');
    ok((await req('GET', '/api/admin/audit')).data.items.some(a => a.action === '營業時間'), '审计含營業時間');

    /* v2.0.0：多语菜单 / 单品备注 / 取餐码 / 预约取餐 / 60 秒自取消 / 三态出餐 / 叫号 / 备料建议 / 店家资讯 */
    r = await req('GET', '/api/menu');
    ok(r.data.items.find(i => i.id === 'n02').en === 'Beef Noodles', 'menu 英文名');
    ok(r.data.items.find(i => i.id === 'n10').ja === 'ワンタン麺', 'menu 日文名');
    ok(r.data.items.length === 42 && r.data.items.every(i => i.en && i.ja), '42 项全带 en/ja');
    ok(r.data.shopInfo && ['phone', 'address', 'mapUrl', 'notice'].every(k => typeof r.data.shopInfo[k] === 'string'), 'menu shopInfo 四字段');
    const v2ip = { 'X-Forwarded-For': '203.0.113.40' };
    r = await req('POST', '/api/order', { items: [{ id: 'n02', spec: 'large', qty: 1, note: '  不加蔥  ' }, { id: 'c03', qty: 1, note: 'x'.repeat(30) }] }, v2ip);
    ok(r.status === 200, '带单品备注下单');
    const noV = r.data.no, keyV = r.data.cancelKey, pickV = r.data.pick;
    ok(r.data.lines[0].note === '不加蔥', '备注去头尾空白');
    ok(r.data.lines[1].note.length === 20, '备注截断 20 字');
    ok(/^\d{4}$/.test(pickV) && +pickV >= 1000, '4 位取餐码');
    ok(typeof keyV === 'string' && keyV.length >= 8 && r.data.cancelSec === 60, '取消钥匙 + 60 秒');
    ok(r.data.pickup === '', '未预约为空');
    r = await req('GET', '/api/board');
    const bV = r.data.orders.find(o => o.no === noV);
    ok(bV && bV.pick === pickV && bV.preparing === false && bV.pickup === '', '看板取餐码/三态/预约字段');
    ok(bV.items[0].note === '不加蔥', '看板单品备注');
    ok(!JSON.stringify(r.data).includes(keyV) && !JSON.stringify(r.data).includes('cancel_key'), '看板不泄漏取消钥匙');
    r = await req('GET', '/api/order-status?no=' + noV);
    ok(r.data.pick === pickV && r.data.items[0].note === '不加蔥', '查单取餐码+备注');
    ok(!JSON.stringify(r.data).includes(keyV), '查单不泄漏取消钥匙');
    /* 预约校验（时刻按当前时间确定性构造，同 v1.9.0 正午窗口手法） */
    ok((await req('POST', '/api/order', { items: [{ id: 'c03', qty: 1 }], pickup: '25:00' }, v2ip)).status === 400, '预约非法时刻 400');
    ok((await req('POST', '/api/order', { items: [{ id: 'c03', qty: 1 }], pickup: '00:00' }, v2ip)).status === 400, '预约不晚于现在 400');
    const dV = new Date();
    const hmV = String(dV.getHours()).padStart(2, '0') + ':' + String(dV.getMinutes()).padStart(2, '0');
    const canPick = hmV < '23:58';
    r = await req('POST', '/api/order', { items: [{ id: 'c03', qty: 1 }], pickup: '23:59' }, v2ip);
    ok(r.status === (canPick ? 200 : 400), '预约 23:59 按当前时刻');
    let noP1 = '';
    if (canPick) {
      const noP2 = r.data.no;
      ok(r.data.pickup === '23:59', '预约回显');
      r = await req('POST', '/api/order', { items: [{ id: 'c03', qty: 1 }], pickup: '23:58' }, v2ip);
      noP1 = r.data.no;
      r = await req('GET', '/api/board');
      const pend = r.data.orders.filter(o => !o.served);
      const iImm = pend.findIndex(o => o.no === noV), i1 = pend.findIndex(o => o.no === noP1), i2 = pend.findIndex(o => o.no === noP2);
      ok(iImm >= 0 && iImm < i1 && i1 < i2, '即时单在前 + 预约按时段升序');
      r = await req('GET', '/api/order-status?no=' + noP1);
      ok(r.data.pickup === '23:58' && /^\d{4}$/.test(r.data.pick), '查单预约+取餐码');
    }
    if (hmV < '23:58') {
      const winV = hmV < '12:00' ? ['00:00', '12:00', '13:00'] : ['12:00', '23:58', '23:59'];
      await req('POST', '/api/admin/biz', { enabled: true, open: winV[0], close: winV[1] });
      r = await req('POST', '/api/order', { items: [{ id: 'c03', qty: 1 }], pickup: winV[2] }, v2ip);
      ok(r.status === 400 && /營業時段/.test(r.data.error || ''), '预约落在营业窗口外 400');
      await req('POST', '/api/admin/biz', { enabled: false });
    }
    /* 60 秒自取消 */
    const cip = { 'X-Forwarded-For': '203.0.113.41' };
    ok((await req('POST', '/api/order-cancel', { no: 'bad', key: 'x' }, cip)).status === 400, '取消单号格式 400');
    ok((await req('POST', '/api/order-cancel', { no: '20990101-001', key: 'x' }, cip)).status === 404, '取消未知单 404');
    ok((await req('POST', '/api/order-cancel', { no: noV, key: 'wrong-key' }, cip)).status === 403, '取消错钥匙 403');
    r = await req('POST', '/api/order-cancel', { no: noV, key: keyV }, cip);
    ok(r.status === 200 && r.data.ok === true, '60 秒内自取消成功');
    ok((await req('GET', '/api/order-status?no=' + noV)).status === 404, '已取消查单 404');
    r = await req('GET', '/api/board');
    ok(!r.data.orders.some(o => o.no === noV), '看板移除已取消单');
    ok((await req('POST', '/api/order-cancel', { no: noV, key: keyV }, cip)).status === 404, '重复取消 404');
    ok((await req('GET', '/api/admin/audit')).data.items.some(a => a.action === '顧客自取消'), '审计含顧客自取消');
    r = await req('POST', '/api/order', { items: [{ id: 'c03', qty: 1 }] }, v2ip);
    const noC2 = r.data.no, keyC2 = r.data.cancelKey, pickC2 = r.data.pick;
    ok((await req('POST', '/api/admin/prepare', { no: noC2, preparing: true })).status === 200, '开始制作');
    r = await req('POST', '/api/order-cancel', { no: noC2, key: keyC2 }, cip);
    ok(r.status === 400 && /开始制作/.test(r.data.error || ''), '制作中不可自取消');
    r = await req('POST', '/api/order', { items: [{ id: 'c03', qty: 1 }] }, v2ip);
    const noC3 = r.data.no, keyC3 = r.data.cancelKey;
    {
      const dbx = new DatabaseSync(path.join(RT, 'order.db'));
      dbx.prepare('UPDATE orders SET created_at=? WHERE no=?').run(new Date(Date.now() - 61000).toISOString(), noC3);
      dbx.close();
    }
    r = await req('POST', '/api/order-cancel', { no: noC3, key: keyC3 }, cip);
    ok(r.status === 400 && /60 秒/.test(r.data.error || ''), '超过 60 秒不可自取消');
    ok((await req('POST', '/api/admin/serve', { no: noC2, served: true })).status === 200, '出餐 noC2');
    ok((await req('POST', '/api/order-cancel', { no: noC2, key: keyC2 }, cip)).status === 400, '已出餐不可自取消');
    /* 三态出餐 */
    ok((await req('POST', '/api/admin/prepare', { no: 'bad' })).status === 400, '制作单号格式 400');
    ok((await req('POST', '/api/admin/prepare', { no: '20990101-001' })).status === 404, '制作未知单 404');
    ok((await req('POST', '/api/admin/prepare', { no: noC2, preparing: true })).status === 404, '已出餐不可标制作');
    r = await req('GET', '/api/order-status?no=' + noC2);
    ok(r.data.preparing === true && r.data.preparingAt !== '' && r.data.served === true, '出餐不清制作旗标');
    ok((await req('POST', '/api/admin/prepare', { no: noC3, preparing: true })).status === 200, '开始制作 noC3');
    r = await req('GET', '/api/board');
    ok(r.data.orders.find(o => o.no === noC3).preparing === true, '看板制作中');
    ok((await req('POST', '/api/admin/prepare', { no: noC3, preparing: false })).status === 200, '撤销制作');
    r = await req('GET', '/api/order-status?no=' + noC3);
    ok(r.data.preparing === false && r.data.preparingAt === '', '制作旗标清空');
    r = await req('GET', '/api/admin/audit');
    ok(r.data.items.some(a => a.action === '開始製作'), '审计含開始製作');
    ok(r.data.items.some(a => a.action === '取消製作'), '审计含取消製作');
    const savedV2Cookie = cookie; cookie = '';
    ok((await req('POST', '/api/admin/prepare', { no: noC3 })).status === 401, '未登入制作 401');
    ok((await req('GET', '/api/admin/prep-advice')).status === 401, '未登入备料 401');
    ok((await req('POST', '/api/admin/shop', { phone: '1' })).status === 401, '未登入店家 401');
    cookie = savedV2Cookie;
    /* 备料建议：把一单回填到上周同星期几（4 碗牛肉麵 + 牛筋 2 两） */
    r = await req('POST', '/api/order', { items: [{ id: 'n02', spec: 'large', qty: 4 }, { id: 'c01', qty: 1, weight: 2 }] }, v2ip);
    const noPA = r.data.no;
    const localDate = d => d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
    {
      const ds = localDate(new Date(Date.now() - 7 * 86400e3));
      const dbx = new DatabaseSync(path.join(RT, 'order.db'));
      dbx.prepare('UPDATE orders SET date=? WHERE no=?').run(ds, noPA);
      dbx.close();
    }
    r = await req('GET', '/api/admin/prep-advice');
    ok(r.status === 200 && r.data.basedOn.length === 4 && r.data.samples >= 1, '备料近 4 周同星期几');
    const pa = r.data.items.find(i => i.id === 'n02');
    ok(pa && pa.avgUnits === 4 && pa.suggest === 5, '平均 4 碗 ×1.1 → 建议 5');
    const paW = r.data.items.find(i => i.id === 'c01');
    ok(paW && paW.avgLiang === 2 && paW.suggestLiang === 3, '过磅两数建议向上取整');
    ok((await req('GET', '/api/admin/prep-advice?date=bad')).data.date === localDate(new Date()), '非法日期回退今日');
    /* 店家资讯 */
    ok((await req('POST', '/api/admin/shop', { mapUrl: 'javascript:alert(1)' })).status === 400, '地图 javascript: 400');
    ok((await req('POST', '/api/admin/shop', { mapUrl: 'ftp://x' })).status === 400, '地图非 http(s) 400');
    ok((await req('POST', '/api/admin/shop', { mapUrl: 'https://x/' + 'y'.repeat(200) })).status === 400, '地图超长 400');
    r = await req('POST', '/api/admin/shop', { phone: '03-1234567', address: '某路1號', mapUrl: 'https://maps.example.com/x', notice: '今日公休' });
    ok(r.status === 200 && r.data.phone === '03-1234567' && r.data.notice === '今日公休', '店家资讯保存回显');
    r = await req('GET', '/api/menu');
    ok(r.data.shopInfo.address === '某路1號' && r.data.shopInfo.mapUrl === 'https://maps.example.com/x', 'menu 反映店家资讯');
    r = await req('POST', '/api/admin/shop', { phone: '1'.repeat(30), address: 'a'.repeat(100), mapUrl: '', notice: 'n'.repeat(250) });
    ok(r.data.phone.length === 20 && r.data.address.length === 80 && r.data.notice.length === 200 && r.data.mapUrl === '', '超长截断 + 清空地图');
    ok((await req('GET', '/api/admin/audit')).data.items.some(a => a.action === '店家資訊'), '审计含店家資訊');
    /* 叫号语音：取餐码逐位朗读（独立 IP 避冷却） */
    const cvip = { 'X-Forwarded-For': '203.0.113.42' };
    let cvr = await fetch(BASE + '/api/order-voice?no=' + noC2 + '&call=1', { headers: cvip });
    ok(cvr.status === 200 && (cvr.headers.get('content-type') || '').includes('audio/wav'), '叫号 200 wav');
    const cvtxt = Buffer.from(await cvr.arrayBuffer()).toString('utf8');
    ok(cvtxt.includes('取餐碼 ' + pickC2.split('').join(' ') + ' 號'), '叫号取餐码逐位朗读');
    ok(cvtxt.includes('請至櫃檯取餐') && !cvtxt.includes('新訂單'), '叫号文案不读订单内容');
    const hitsV = ttsHits;
    cvr = await fetch(BASE + '/api/order-voice?no=' + noC2 + '&call=1', { headers: cvip });
    ok(cvr.status === 200 && ttsHits === hitsV, '叫号缓存命中不触上游');
    await cvr.arrayBuffer();
    /* 订单 CSV 新列 + 状态 */
    ok((await req('POST', '/api/admin/prepare', { no: noC3, preparing: true })).status === 200, '恢复制作中供 CSV');
    r = await req('GET', '/api/admin/export-orders');
    ok(r.data.includes('取餐码') && r.data.includes('预约取餐'), '订单 CSV 新列头');
    ok(r.data.includes(pickV) && r.data.includes('〔不加蔥〕'), 'CSV 取餐码 + 单品备注');
    ok(r.data.includes('已取消') && r.data.includes('制作中'), 'CSV 取消/制作中状态');
    if (canPick) ok(r.data.includes('23:58'), 'CSV 预约取餐列');

    /* CSV 导出（text() 会剥 BOM，验字节） */
    r = await req('GET', '/api/admin/export');
    ok(r.status === 200 && r.data.includes('品项') && r.data.includes('合计'), 'CSV 内容');
    const csvBuf = Buffer.from(await (await fetch(BASE + '/api/admin/export', { headers: { Cookie: cookie } })).arrayBuffer());
    ok(csvBuf[0] === 0xEF && csvBuf[1] === 0xBB && csvBuf[2] === 0xBF, 'CSV BOM');

    /* 改密 */
    ok((await req('POST', '/api/admin/password', { password: 'short' })).status === 400, '短密 400');
    ok((await req('POST', '/api/admin/password', { password: 'new-pass-123' })).status === 200, '改密成功');
    r = await req('GET', '/api/admin/stats');
    ok(r.data.mustChange === false, '改密后 mustChange 解除');
    ok((await req('GET', '/api/admin/audit')).data.items.some(a => a.action === '修改密碼'), '审计含修改密碼');
    const savedCookie = cookie; cookie = '';
    ok((await req('POST', '/api/admin/login', { password: pw })).status === 401, '旧密失效');
    r = await req('POST', '/api/admin/login', { password: 'new-pass-123' });
    ok(r.status === 200, '新密可登入');
    ok(r.data.mustChange === false, '新密登入 mustChange=false');
    cookie = savedCookie;

    /* 锁定（独立 IP） */
    const lip = { 'X-Forwarded-For': '203.0.113.9' };
    for (let i = 0; i < 10; i++) await req('POST', '/api/admin/login', { password: 'x' }, lip);
    ok((await req('POST', '/api/admin/login', { password: 'x' }, lip)).status === 423, '10 次失败锁定 423');

    /* 限流（独立 IP） */
    const rip = { 'X-Forwarded-For': '203.0.113.10' };
    let limited = false;
    for (let i = 0; i < 32; i++) {
      const rr = await req('POST', '/api/order', { items: [{ id: 'c03', qty: 1 }] }, rip);
      if (rr.status === 429) { limited = true; break; }
    }
    ok(limited, '订单限流 429');

    /* 静态与安全头 */
    r = await req('GET', '/');
    ok(r.status === 200 && r.data.includes('</html>'), '首页 HTML');
    ok((r.headers.get('content-security-policy') || '').includes('feedback.zzurvanaes.info'), 'CSP 放行 feedback');
    ok(r.headers.get('x-content-type-options') === 'nosniff', 'nosniff');
    const lm = r.headers.get('last-modified');
    const r304 = await fetch(BASE + '/', { headers: { 'If-Modified-Since': lm } });
    ok(r304.status === 304, 'IMS 304');
    ok((await req('GET', '/favicon.svg')).status === 200, 'favicon');
    ok((await req('GET', '/nope')).status === 404, '404');
    ok((await req('GET', '/api/admin/nope')).status === 404, 'admin 404');

    /* 大 body */
    const big = await fetch(BASE + '/api/order', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ items: [{ id: 'c03', qty: 1 }], note: 'x'.repeat(70000) }) });
    ok(big.status === 400, '超大 body 400');
  } catch (e) {
    fail++; console.error('EXCEPTION:', e);
  } finally {
    child.kill();
    ttsSrv.close();
    await new Promise(r => setTimeout(r, 400));
    try { fs.rmSync(RT, { recursive: true, force: true, maxRetries: 8, retryDelay: 250 }); } catch {}
  }
  console.log(`\n点餐系统 API 测试：${pass} 通过 / ${fail} 失败`);
  if (fail) console.log('--- server log ---\n' + srvLog.slice(-2000));
  process.exit(fail ? 1 : 0);
})();