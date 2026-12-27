/* 第2/3/5部分 API 契约测试：临时 8821 独立实例 + 临时 runtime，自清理 */
'use strict';
const { spawn } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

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
  const child = spawn(process.execPath, [path.join(DIR, 'server.cjs')], {
    env: { ...process.env, ORDER_PORT: String(PORT), ORDER_RUNTIME: RT, ORDER_PUBLIC_ORIGIN: '', ORDER_SOURCE: path.join(DIR, 'index.html') },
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
    await new Promise(r => setTimeout(r, 400));
    try { fs.rmSync(RT, { recursive: true, force: true, maxRetries: 8, retryDelay: 250 }); } catch {}
  }
  console.log(`\n点餐系统 API 测试：${pass} 通过 / ${fail} 失败`);
  if (fail) console.log('--- server log ---\n' + srvLog.slice(-2000));
  process.exit(fail ? 1 : 0);
})();