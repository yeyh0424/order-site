/* 老葉牛肉麵 点餐系统 — 零依赖 Node 服务器
 * 直读开发原件 HTML（ORDER_SOURCE 可覆写），原件缺失/半截回退站内 index.html 快照。
 * 环境变量：ORDER_PORT(8810) ORDER_PUBLIC_ORIGIN ORDER_SOURCE ORDER_RUNTIME
 */
'use strict';
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const zlib = require('node:zlib');
const crypto = require('node:crypto');
const { SHOP, MENU_VERSION, CATEGORIES, ITEMS, menuForDay } = require('./menu-data.cjs');
const dbm = require('./lib/db.cjs');

const PORT = Number(process.env.ORDER_PORT || 8810);
const PUBLIC_ORIGIN = process.env.ORDER_PUBLIC_ORIGIN || 'https://order.zzurvanaes.info';
const SOURCE = process.env.ORDER_SOURCE || path.join(__dirname, 'index.html');
const RUNTIME = process.env.ORDER_RUNTIME || path.join(__dirname, 'runtime');
const SNAPSHOT = path.join(__dirname, 'index.html');
const VERSION = '2.0.0';
const VEG_ID = 'v01';
const VEG_DEFAULT = ITEMS.find(i => i.id === VEG_ID).price;

const db = dbm.openDb(RUNTIME);

/* ── 管理员：首启生成随机密码写 runtime/initial-admin.txt，scrypt 存库 ── */
function scryptHash(pw, salt) {
  return crypto.scryptSync(pw, salt, 32).toString('hex');
}
if (!dbm.getSetting(db, 'admin_hash')) {
  const pw = crypto.randomBytes(9).toString('base64url');
  const salt = crypto.randomBytes(16).toString('hex');
  dbm.setSetting(db, 'admin_salt', salt);
  dbm.setSetting(db, 'admin_hash', scryptHash(pw, salt));
  fs.writeFileSync(path.join(RUNTIME, 'initial-admin.txt'),
    `点餐系统管理员初始密码\n帐号: admin\n密码: ${pw}\n生成时间: ${new Date().toISOString()}\n`, 'utf8');
  console.log('[order] 初始管理员密码已写入 runtime/initial-admin.txt');
}
if (!dbm.getSetting(db, 'secret')) dbm.setSetting(db, 'secret', crypto.randomBytes(32).toString('hex'));
const SECRET = dbm.getSetting(db, 'secret');

function now() {
  const d = new Date();
  const pad = n => String(n).padStart(2, '0');
  return {
    iso: d.toISOString(),
    date: `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`,
    weekday: d.getDay(),
  };
}
function sign(payload) {
  return crypto.createHmac('sha256', SECRET).update(payload).digest('base64url');
}
function makeToken(hours = 12) {
  const payload = Buffer.from(JSON.stringify({ exp: Date.now() + hours * 3600e3 })).toString('base64url');
  return `${payload}.${sign(payload)}`;
}
function checkToken(tok) {
  if (!tok || typeof tok !== 'string') return false;
  const [payload, sig] = tok.split('.');
  if (!payload || !sig) return false;
  const expect = sign(payload);
  if (sig.length !== expect.length || !crypto.timingSafeEqual(Buffer.from(sig), Buffer.from(expect))) return false;
  try { return JSON.parse(Buffer.from(payload, 'base64url').toString()).exp > Date.now(); } catch { return false; }
}
function cookieTok(req) {
  const m = (req.headers.cookie || '').match(/(?:^|;\s*)order_sid=([^;]+)/);
  return m ? decodeURIComponent(m[1]) : null;
}
function isAdmin(req) { return checkToken(cookieTok(req)); }

/* IP 锁定：10 次失败锁 15 分钟；订单限流 30/分钟 */
const fails = new Map();
const orderHits = new Map();
function ipOf(req) {
  return (req.headers['cf-connecting-ip'] || req.headers['x-forwarded-for'] || req.socket.remoteAddress || '').split(',')[0].trim();
}
function locked(ip) {
  const f = fails.get(ip);
  if (f && f.until > Date.now()) return true;
  if (f && f.until > 0 && f.until <= Date.now()) fails.delete(ip);
  return false;
}
function noteFail(ip) {
  const f = fails.get(ip) || { n: 0, until: 0 };
  f.n++;
  if (f.n >= 10) { f.until = Date.now() + 15 * 60e3; f.n = 0; }
  fails.set(ip, f);
}
function rateLimited(ip) {
  const t = Date.now();
  const arr = (orderHits.get(ip) || []).filter(x => t - x < 60e3);
  arr.push(t); orderHits.set(ip, arr);
  return arr.length > 30;
}

/* ── 工具 ── */
function send(res, code, body, headers = {}) {
  const h = { 'Cache-Control': 'no-store', ...headers };
  res.writeHead(code, h);
  res.end(body);
}
function json(res, code, obj, headers = {}) {
  send(res, code, JSON.stringify(obj), { 'Content-Type': 'application/json; charset=utf-8', ...headers });
}
function readBody(req, limit = 64 * 1024) {
  return new Promise((resolve, reject) => {
    let size = 0, over = false; const chunks = [];
    req.on('data', c => {
      if (over) return;
      size += c.length;
      if (size > limit) { over = true; reject(new Error('body too large')); return; }
      chunks.push(c);
    });
    req.on('end', () => {
      if (over) return;
      try { resolve(chunks.length ? JSON.parse(Buffer.concat(chunks).toString('utf8')) : {}); }
      catch { reject(new Error('bad json')); }
    });
    req.on('error', reject);
  });
}
const ITEM_MAP = new Map(ITEMS.map(i => [i.id, i]));
/* v1.4.0 有效菜单（基础+自訂-隐藏，套用改价）：每次请求重建，管理台改动即时生效；
 * v1.8.0 给 date 时标记今日售罄（soldOut），计价层据此拒单 */
function effectiveMap(date = null) { return new Map(dbm.effectiveItems(db, ITEMS, date).map(i => [i.id, i])); }

/* 权威计价：绝不信任客户端价格 */
function priceLines(rawItems, date, weekday, itemMap) {
  if (!Array.isArray(rawItems) || rawItems.length < 1 || rawItems.length > 50) throw new Error('items 1..50');
  const weekend = weekday === 0 || weekday === 6;
  const lines = [];
  let total = 0;
  for (const r of rawItems) {
    const it = itemMap.get(String(r.id || ''));
    if (!it) throw new Error('未知品项');
    if (it.weekend && !weekend) throw new Error('六日限定品项今日不供应');
    if (it.soldOut) throw new Error(it.name + ' 今日已售完');
    let qty = Number(r.qty), weight = 0, spec = '', unitPrice = 0, lineTotal = 0;
    if (it.mode === 'size') {
      spec = r.spec === 'small' ? 'small' : r.spec === 'large' ? 'large' : null;
      if (!spec) throw new Error('需指定大/小');
      if (!Number.isInteger(qty) || qty < 1 || qty > 99) throw new Error('数量 1..99');
      unitPrice = spec === 'small' ? it.small : it.large;
      lineTotal = unitPrice * qty;
    } else if (it.mode === 'weight') {
      weight = Number(r.weight);
      if (!Number.isFinite(weight) || weight < 0.1 || weight > 100) throw new Error('重量 0.1..100 两');
      weight = Math.round(weight * 10) / 10;
      if (!Number.isInteger(qty) || qty < 1 || qty > 10) throw new Error('份数 1..10');
      spec = 'weight';
      unitPrice = it.price;
      lineTotal = Math.round(it.price * weight * qty);
    } else {
      if (!Number.isInteger(qty) || qty < 1 || qty > 99) throw new Error('数量 1..99');
      unitPrice = it.daily ? dbm.priceFor(db, it.id, date, it.price) : it.price;
      lineTotal = unitPrice * qty;
    }
    total += lineTotal;
    /* v2.0.0 单品项备注（每碗独立，≤20 字） */
    const lnote = String(r.note || '').trim().slice(0, 20);
    lines.push({ itemId: it.id, name: it.name, spec, qty, weight, unitPrice, lineTotal, note: lnote });
  }
  return { lines, total };
}

function htmlBody() {
  try {
    const t = fs.readFileSync(SOURCE, 'utf8');
    if (t.includes('</html>')) return { text: t, mtime: fs.statSync(SOURCE).mtime };
  } catch {}
  const t = fs.readFileSync(SNAPSHOT, 'utf8');
  return { text: t, mtime: fs.statSync(SNAPSHOT).mtime };
}

const CSP = "default-src 'self'; script-src 'self' 'unsafe-inline' https://feedback.zzurvanaes.info; " +
  "style-src 'self' 'unsafe-inline' https://feedback.zzurvanaes.info; " +
  "connect-src 'self' https://feedback.zzurvanaes.info; img-src 'self' data:; " +
  "media-src 'self' blob:; " +
  "frame-src https://feedback.zzurvanaes.info; base-uri 'self'; form-action 'self'";
const SEC_HEADERS = {
  'X-Content-Type-Options': 'nosniff',
  'X-Frame-Options': 'SAMEORIGIN',
  'Referrer-Policy': 'strict-origin-when-cross-origin',
  'Content-Security-Policy': CSP,
};
const FAVICON = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><text y="52" font-size="52">🍜</text></svg>`;

function serveHtml(req, res) {
  const { text, mtime } = htmlBody();
  const lm = mtime.toUTCString();
  const etag = '"' + crypto.createHash('sha256').update(text).digest('hex').slice(0, 16) + '"';
  if (req.headers['if-modified-since'] && new Date(req.headers['if-modified-since']) >= new Date(lm)) {
    res.writeHead(304, { 'Last-Modified': lm, ...SEC_HEADERS }); res.end(); return;
  }
  if (req.headers['if-none-match'] === etag) {
    res.writeHead(304, { ETag: etag, 'Last-Modified': lm, ...SEC_HEADERS }); res.end(); return;
  }
  let buf = Buffer.from(text, 'utf8');
  const headers = {
    'Content-Type': 'text/html; charset=utf-8',
    'Last-Modified': lm, ETag: etag,
    'Cache-Control': 'no-cache', ...SEC_HEADERS,
  };
  if ((req.headers['accept-encoding'] || '').includes('gzip') && buf.length > 1024) {
    buf = zlib.gzipSync(buf); headers['Content-Encoding'] = 'gzip';
  }
  headers['Content-Length'] = buf.length;
  res.writeHead(200, headers);
  res.end(buf);
}

function csvEscape(s) { s = String(s ?? ''); return /[",\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s; }

/* ── v1.6.0 看板 SSE：订单/出餐/作废即时推送，心跳 25s，上限 100 连接 ── */
const sseClients = new Set();
function boardPayload() {
  const n = now();
  return JSON.stringify({ date: n.date, ...dbm.boardOn(db, n.date) });
}
function broadcastBoard() {
  if (!sseClients.size) return;
  const data = 'data: ' + boardPayload() + '\n\n';
  for (const res of sseClients) { try { res.write(data); } catch {} }
}

/* ── v1.7.0 操作审计（仅管理台可读，保留 500 条）＋初始密碼提醒 ── */
function audit(action, detail, ip) {
  try { dbm.addAudit(db, action, detail, ip, new Date().toISOString()); } catch {}
}
function mustChange() { return dbm.getSetting(db, 'pw_changed') !== '1'; }

/* ── v1.8.0 厨房语音播报：MOSS 代理（tarot 同款），文本永远服务端派生，绝不收客户端文本 ── */
const MOSS_URL = process.env.ORDER_MOSS_URL || 'http://127.0.0.1:8801';
const VOICE_MAX_CHARS = 500;
const TTS_TIMEOUT_MS = 180000;
const VOICE_COOLDOWN_MS = 5000;
const TTS_CACHE_MAX = 60, TTS_CACHE_BYTES = 64 * 1024 * 1024;
const ttsCooldown = new Map();
const ttsCache = new Map(); /* sha1(text) -> wav Buffer，FIFO 60 条 / 64MiB */
let ttsCacheBytes = 0, ttsBusy = false;
function orderVoiceText(st, call = false) {
  /* v2.0.0 叫号：取餐码逐位朗读；无取餐码（旧单）回退单号末三码 */
  if (call) {
    const who = st.pick ? '取餐碼 ' + st.pick.split('').join(' ') + ' 號' : st.no.slice(-3) + ' 號';
    return who + '的顧客，您的餐點好了，請至櫃檯取餐。';
  }
  const parts = st.items.map(i => i.name +
    (i.spec === 'large' ? '大碗' : i.spec === 'small' ? '小碗' : '') +
    (i.spec === 'weight' ? i.weight + '兩' : '') + ' ' + i.qty + '份' + (i.note ? '（' + i.note + '）' : ''));
  return '新訂單 ' + st.no.slice(-3) + ' 號' + (st.table ? '，桌號 ' + st.table : '') +
    (st.pickup ? '，預約 ' + st.pickup + ' 取餐' : '') + '：' + parts.join('，') + '。';
}
function ttsRequest(text) {
  return new Promise((resolve, reject) => {
    const data = JSON.stringify({ text });
    const r2 = http.request(new URL('/tts', MOSS_URL), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(data) },
    }, r => {
      if (r.statusCode !== 200) { r.resume(); reject(new Error('tts status ' + r.statusCode)); return; }
      const chunks = []; let size = 0;
      r.on('data', c => {
        size += c.length;
        if (size > 16 * 1024 * 1024) { r2.destroy(); reject(new Error('tts too large')); return; }
        chunks.push(c);
      });
      r.on('end', () => resolve(Buffer.concat(chunks)));
      r.on('error', reject);
    });
    r2.setTimeout(TTS_TIMEOUT_MS, () => { r2.destroy(); reject(new Error('tts timeout')); });
    r2.on('error', reject);
    r2.end(data);
  });
}

/* ── v1.6.0 PWA 静态白名单（绝不路径拼接，防穿越） ── */
const PWA_DIR = path.join(__dirname, 'pwa');
const PWA_FILES = {
  '/manifest.webmanifest': { file: 'manifest.webmanifest', type: 'application/manifest+json; charset=utf-8', cache: 'public, max-age=3600' },
  '/sw.js': { file: 'sw.js', type: 'application/javascript; charset=utf-8', cache: 'no-cache' },
  '/icons/icon-192.png': { file: 'icons/icon-192.png', type: 'image/png', cache: 'public, max-age=86400' },
  '/icons/icon-512.png': { file: 'icons/icon-512.png', type: 'image/png', cache: 'public, max-age=86400' },
  '/icons/maskable-512.png': { file: 'icons/maskable-512.png', type: 'image/png', cache: 'public, max-age=86400' },
};

const server = http.createServer(async (req, res) => {
  const ip = ipOf(req);
  const u = new URL(req.url, 'http://x');
  const p = u.pathname;
  try {
    /* 公网 http → 308 https（本机/内网直连不转） */
    if (PUBLIC_ORIGIN && req.headers['x-forwarded-proto'] === 'http' &&
        !/^(127\.|localhost|\[::1\])/.test(req.headers.host || '')) {
      send(res, 308, '', { Location: PUBLIC_ORIGIN + req.url }); return;
    }

    if (p === '/api/health') {
      const n = now();
      json(res, 200, { ok: true, service: 'order', version: VERSION, date: n.date, weekend: n.weekday === 0 || n.weekday === 6 });
      return;
    }
    if (p === '/api/menu' && req.method === 'GET') {
      const n = now();
      const biz = dbm.bizConfig(db);
      json(res, 200, {
        shop: SHOP, version: MENU_VERSION, categories: CATEGORIES, items: dbm.effectiveItems(db, ITEMS, n.date),
        today: n.date, weekday: n.weekday, weekend: n.weekday === 0 || n.weekday === 6,
        vegPrice: dbm.priceFor(db, VEG_ID, n.date, VEG_DEFAULT),
        biz: { ...biz, openNow: dbm.bizOpenNow(biz) },
        shopInfo: dbm.shopInfo(db),
      });
      return;
    }
    if (p === '/api/board' && req.method === 'GET') {
      const n = now();
      json(res, 200, { date: n.date, ...dbm.boardOn(db, n.date) });
      return;
    }
    /* v1.6.0 看板 SSE 即时推送（公开，与 /api/board 同脱敏口径） */
    if (p === '/api/board/stream' && req.method === 'GET') {
      if (sseClients.size >= 100) { json(res, 503, { error: '看板连接数已满，请用轮询' }); return; }
      res.writeHead(200, {
        'Content-Type': 'text/event-stream; charset=utf-8',
        'Cache-Control': 'no-store', 'Connection': 'keep-alive',
        'X-Accel-Buffering': 'no', ...SEC_HEADERS,
      });
      res.write('retry: 5000\n\n');
      res.write('data: ' + boardPayload() + '\n\n');
      sseClients.add(res);
      const hb = setInterval(() => { try { res.write(': hb\n\n'); } catch {} }, 25000);
      req.on('close', () => { clearInterval(hb); sseClients.delete(res); });
      return;
    }
    /* v1.6.0 单号进度查询（公开脱敏：待处理/已出餐/前面几单） */
    if (p === '/api/order-status' && req.method === 'GET') {
      const no = u.searchParams.get('no') || '';
      if (!/^\d{8}-\d{3}$/.test(no)) { json(res, 400, { error: '单号格式错误' }); return; }
      const st = dbm.orderStatus(db, no);
      if (!st) { json(res, 404, { error: '查无此单（或已作废）' }); return; }
      json(res, 200, st); return;
    }
    /* v1.8.0 厨房语音播报（公开）：文本由订单服务端派生，MOSS 缓存/冷却/忙碌锁 */
    if (p === '/api/order-voice' && req.method === 'GET') {
      const no = u.searchParams.get('no') || '';
      if (!/^\d{8}-\d{3}$/.test(no)) { json(res, 400, { error: '单号格式错误' }); return; }
      const st = dbm.orderStatus(db, no);
      if (!st) { json(res, 404, { error: '查无此单（或已作废）' }); return; }
      const text = orderVoiceText(st, u.searchParams.get('call') === '1').slice(0, VOICE_MAX_CHARS);
      const key = crypto.createHash('sha1').update(text).digest('hex');
      const hit = ttsCache.get(key);
      if (hit) { send(res, 200, hit, { 'Content-Type': 'audio/wav' }); return; }
      const last = ttsCooldown.get(ip) || 0;
      if (Date.now() - last < VOICE_COOLDOWN_MS) { json(res, 429, { error: '语音请求过于频繁，请稍候' }); return; }
      if (ttsBusy) { json(res, 429, { error: '语音忙碌中，请稍候' }); return; }
      ttsCooldown.set(ip, Date.now()); ttsBusy = true;
      try {
        const wav = await ttsRequest(text);
        ttsCache.set(key, wav); ttsCacheBytes += wav.length;
        while (ttsCache.size > TTS_CACHE_MAX || ttsCacheBytes > TTS_CACHE_BYTES) {
          const k0 = ttsCache.keys().next().value;
          ttsCacheBytes -= ttsCache.get(k0).length; ttsCache.delete(k0);
        }
        send(res, 200, wav, { 'Content-Type': 'audio/wav' });
      } catch { json(res, 503, { error: 'tts_unavailable' }); }
      finally { ttsBusy = false; }
      return;
    }
    if (p === '/api/order' && req.method === 'POST') {
      if (rateLimited(ip)) { json(res, 429, { error: '点单过于频繁，请稍候' }); return; }
      /* v1.9.0 营业时间：休息中暂停下单（到点自动开放，无需重启） */
      const biz = dbm.bizConfig(db);
      if (!dbm.bizOpenNow(biz)) { json(res, 400, { error: `目前休息中（營業時間 ${biz.open}–${biz.close}），暫停下單` }); return; }
      const body = await readBody(req);
      const n = now();
      let priced;
      try { priced = priceLines(body.items, n.date, n.weekday, effectiveMap(n.date)); }
      catch (e) { json(res, 400, { error: e.message }); return; }
      const note = String(body.note || '').slice(0, 200);
      /* v1.8.0 内用桌号（选填，≤8 字） */
      const table = String(body.table || '').trim().slice(0, 8);
      /* v2.0.0 预约取餐：今日 HH:MM 须晚于现在；营业时间启用时须落在窗口内 */
      const pickup = String(body.pickup || '').trim();
      if (pickup) {
        if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(pickup)) { json(res, 400, { error: '预约取餐时间须为 HH:MM' }); return; }
        const d = new Date();
        const hmNow = String(d.getHours()).padStart(2, '0') + ':' + String(d.getMinutes()).padStart(2, '0');
        if (pickup <= hmNow) { json(res, 400, { error: '预约取餐时间须晚于现在' }); return; }
        if (biz.enabled && (pickup < biz.open || pickup >= biz.close)) {
          json(res, 400, { error: `預約取餐須落在營業時段 ${biz.open}–${biz.close}` }); return;
        }
      }
      /* v2.0.0 取餐验证码（4 位）+ 60 秒自取消钥匙（仅下单响应返回，绝不进公开 API） */
      const pickCode = String(crypto.randomInt(1000, 10000));
      const cancelKey = crypto.randomBytes(8).toString('base64url');
      const { id, no } = dbm.createOrder(db, { date: n.date, nowIso: n.iso, lines: priced.lines, total: priced.total, note, ip, tableNo: table, pickCode, pickupAt: pickup, cancelKey });
      broadcastBoard();
      const st = dbm.orderStatus(db, no);
      json(res, 200, { ok: true, id, no, total: priced.total, lines: priced.lines, date: n.date, table, ahead: st ? st.ahead : 0, etaMin: st ? st.etaMin : null, pick: pickCode, pickup, cancelKey, cancelSec: 60 });
      return;
    }
    /* v2.0.0 顾客 60 秒犹豫期自取消（钥匙验证；厨房开始制作后不可取消） */
    if (p === '/api/order-cancel' && req.method === 'POST') {
      if (rateLimited(ip)) { json(res, 429, { error: '请求过于频繁，请稍候' }); return; }
      const body = await readBody(req);
      const no = String(body.no || '');
      if (!/^\d{8}-\d{3}$/.test(no)) { json(res, 400, { error: '单号格式错误' }); return; }
      const r = dbm.cancelOrder(db, no, String(body.key || ''));
      if (r.ok) { audit('顧客自取消', no, ip); broadcastBoard(); json(res, 200, { ok: true, no }); return; }
      json(res, r.code, { error: r.error }); return;
    }

    /* ── 管理员 ── */
    if (p === '/api/admin/login' && req.method === 'POST') {
      if (locked(ip)) { json(res, 423, { error: '失败次数过多，锁定 15 分钟' }); return; }
      const body = await readBody(req);
      const salt = dbm.getSetting(db, 'admin_salt');
      const ok = typeof body.password === 'string' &&
        scryptHash(body.password, salt) === dbm.getSetting(db, 'admin_hash');
      if (!ok) { noteFail(ip); json(res, 401, { error: '密码错误' }); return; }
      fails.delete(ip);
      audit('登入', 'admin', ip);
      const tok = makeToken();
      json(res, 200, { ok: true, mustChange: mustChange() }, {
        'Set-Cookie': `order_sid=${encodeURIComponent(tok)}; Path=/; HttpOnly; SameSite=Lax; Max-Age=43200${PUBLIC_ORIGIN.startsWith('https') ? '; Secure' : ''}`,
      });
      return;
    }
    if (p.startsWith('/api/admin/')) {
      if (!isAdmin(req)) { json(res, 401, { error: '未登入' }); return; }
      const n = now();
      const date = /^\d{4}-\d{2}-\d{2}$/.test(u.searchParams.get('date') || '') ? u.searchParams.get('date') : n.date;

      if (p === '/api/admin/logout' && req.method === 'POST') {
        json(res, 200, { ok: true }, { 'Set-Cookie': 'order_sid=; Path=/; HttpOnly; Max-Age=0' }); return;
      }
      if (p === '/api/admin/veg-price' && req.method === 'POST') {
        const body = await readBody(req);
        const price = Number(body.price);
        if (!Number.isInteger(price) || price < 0 || price > 9999) { json(res, 400, { error: '价格须为 0..9999 整数' }); return; }
        const d = /^\d{4}-\d{2}-\d{2}$/.test(body.date || '') ? body.date : n.date;
        dbm.setDailyPrice(db, VEG_ID, d, price, n.iso);
        audit('每日調價', `燙青菜 ${d} → $${price}`, ip);
        json(res, 200, { ok: true, date: d, price }); return;
      }
      if (p === '/api/admin/veg-history' && req.method === 'GET') {
        json(res, 200, { items: dbm.priceHistory(db, VEG_ID) }); return;
      }
      /* ── v1.4.0 菜单管理：改价 / 隐藏 / 新增 / 软删 / 恢复 ── */
      if (p === '/api/admin/menu' && req.method === 'GET') {
        json(res, 200, { categories: CATEGORIES, items: dbm.adminMenu(db, ITEMS, n.date) }); return;
      }
      /* v1.8.0 今日售罄：按日期键，跨日自动恢复；区别于永久隐藏 */
      if (p === '/api/admin/soldout' && req.method === 'POST') {
        const body = await readBody(req);
        const it = dbm.adminMenu(db, ITEMS, n.date).find(i => i.id === String(body.id || '') && !i.deleted);
        if (!it) { json(res, 404, { error: '品项不存在' }); return; }
        const on = body.soldout !== false;
        dbm.setSoldout(db, it.id, n.date, on, n.iso);
        audit(on ? '今日售罄' : '恢復供應', it.name, ip);
        json(res, 200, { ok: true, id: it.id, soldout: on, date: n.date }); return;
      }
      if (p === '/api/admin/menu/price' && req.method === 'POST') {
        const body = await readBody(req);
        const it = dbm.adminMenu(db, ITEMS).find(i => i.id === String(body.id || '') && !i.deleted);
        if (!it) { json(res, 404, { error: '品项不存在' }); return; }
        const field = it.mode === 'size'
          ? (body.field === 'large' || body.field === 'small' ? body.field : null)
          : (body.field === 'price' || body.field == null ? 'price' : null);
        if (!field) { json(res, 400, { error: '价格栏位错误' }); return; }
        const price = Number(body.price);
        if (!Number.isInteger(price) || price < 0 || price > 9999) { json(res, 400, { error: '价格须为 0..9999 整数' }); return; }
        dbm.setMenuPrice(db, it.id, field, price, n.iso);
        audit('改價', `${it.name} ${field} → $${price}`, ip);
        json(res, 200, { ok: true, id: it.id, field, price }); return;
      }
      if (p === '/api/admin/menu/hide' && req.method === 'POST') {
        const body = await readBody(req);
        const it = dbm.adminMenu(db, ITEMS).find(i => i.id === String(body.id || '') && !i.deleted);
        if (!it) { json(res, 404, { error: '品项不存在' }); return; }
        const hidden = body.hidden !== false;
        dbm.setMenuHidden(db, it.id, hidden, n.iso);
        audit(hidden ? '隱藏品項' : '顯示品項', it.name, ip);
        json(res, 200, { ok: true, id: it.id, hidden }); return;
      }
      if (p === '/api/admin/menu/add' && req.method === 'POST') {
        const body = await readBody(req);
        const name = String(body.name || '').trim();
        if (!name || name.length > 20) { json(res, 400, { error: '名称须 1..20 字' }); return; }
        if (!CATEGORIES.some(c => c.id === body.cat)) { json(res, 400, { error: '分类不存在' }); return; }
        if (!['size', 'each', 'weight'].includes(body.mode)) { json(res, 400, { error: '计价模式错误' }); return; }
        if (dbm.adminMenu(db, ITEMS).some(i => !i.deleted && i.name === name)) { json(res, 400, { error: '名称已存在' }); return; }
        const intP = v => Number.isInteger(Number(v)) && Number(v) >= 0 && Number(v) <= 9999;
        const it = { cat: body.cat, name, mode: body.mode, unit: String(body.unit || '').slice(0, 4), weekend: !!body.weekend };
        if (body.mode === 'size') {
          if (!intP(body.large) || !intP(body.small)) { json(res, 400, { error: '大/小价格须 0..9999 整数' }); return; }
          it.large = Number(body.large); it.small = Number(body.small);
        } else {
          if (!intP(body.price)) { json(res, 400, { error: '价格须为 0..9999 整数' }); return; }
          it.price = Number(body.price);
        }
        const id = dbm.addCustomItem(db, it, n.iso);
        audit('新增品項', `${id} ${name}`, ip);
        json(res, 200, { ok: true, id }); return;
      }
      if (p === '/api/admin/menu/delete' && req.method === 'POST') {
        const body = await readBody(req);
        const id = String(body.id || '');
        if (!dbm.isCustomItem(db, id)) { json(res, 400, { error: '基础品项仅可隐藏，不可删除' }); return; }
        const ok = dbm.deleteCustomItem(db, id);
        if (ok) audit('刪除品項', id, ip);
        json(res, ok ? 200 : 404, ok ? { ok: true } : { error: '品项不存在或已删除' }); return;
      }
      if (p === '/api/admin/menu/restore' && req.method === 'POST') {
        const body = await readBody(req);
        const ok = dbm.restoreCustomItem(db, String(body.id || ''));
        if (ok) audit('恢復品項', String(body.id || ''), ip);
        json(res, ok ? 200 : 404, ok ? { ok: true } : { error: '品项不存在或未删除' }); return;
      }
      /* v1.7.0 操作審計：僅管理台，最近 100 條 */
      if (p === '/api/admin/audit' && req.method === 'GET') {
        json(res, 200, { items: dbm.auditOn(db, 100) }); return;
      }
      if (p === '/api/admin/orders' && req.method === 'GET') {
        json(res, 200, { date, orders: dbm.ordersOn(db, date) }); return;
      }
      if (p === '/api/admin/stats' && req.method === 'GET') {
        json(res, 200, { ...dbm.statsOn(db, date), mustChange: mustChange() }); return;
      }
      if (p === '/api/admin/trend' && req.method === 'GET') {
        json(res, 200, { date, days: dbm.trendOn(db, date) }); return;
      }
      /* ── v1.9.0 月报 / 品项趋势 / 订单搜索 / 营业时间 ── */
      if (p === '/api/admin/monthly' && req.method === 'GET') {
        const month = /^\d{4}-\d{2}$/.test(u.searchParams.get('month') || '') ? u.searchParams.get('month') : n.date.slice(0, 7);
        json(res, 200, dbm.monthlyOn(db, month)); return;
      }
      if (p === '/api/admin/item-trend' && req.method === 'GET') {
        const id = String(u.searchParams.get('id') || '');
        const it = dbm.adminMenu(db, ITEMS).find(i => i.id === id && !i.deleted);
        if (!it) { json(res, 404, { error: '品项不存在' }); return; }
        json(res, 200, { id, name: it.name, date, days: dbm.itemTrendOn(db, id, date, 30) }); return;
      }
      if (p === '/api/admin/search' && req.method === 'GET') {
        const q = String(u.searchParams.get('q') || '').trim();
        if (!q || q.length > 40) { json(res, 400, { error: '搜索词须 1..40 字' }); return; }
        json(res, 200, { q, items: dbm.searchOrders(db, q, 50) }); return;
      }
      if (p === '/api/admin/biz' && req.method === 'POST') {
        const body = await readBody(req);
        const enabled = !!body.enabled;
        const hm = /^([01]\d|2[0-3]):[0-5]\d$/;
        const open = String(body.open || ''), close = String(body.close || '');
        if (enabled && (!hm.test(open) || !hm.test(close) || open >= close)) {
          json(res, 400, { error: '營業時間須為 HH:MM 且開始早於結束（不跨夜）' }); return;
        }
        dbm.setSetting(db, 'biz_enabled', enabled ? '1' : '0');
        if (hm.test(open)) dbm.setSetting(db, 'biz_open', open);
        if (hm.test(close)) dbm.setSetting(db, 'biz_close', close);
        const cfg = dbm.bizConfig(db);
        audit('營業時間', enabled ? `啟用 ${cfg.open}–${cfg.close}` : '停用（全天可點）', ip);
        json(res, 200, { ok: true, ...cfg, openNow: dbm.bizOpenNow(cfg) }); return;
      }
      /* ── v2.0.0 制作中 / 备料建议 / 店家资讯 ── */
      if (p === '/api/admin/prepare' && req.method === 'POST') {
        const body = await readBody(req);
        if (!/^\d{8}-\d{3}$/.test(String(body.no || ''))) { json(res, 400, { error: '单号格式错误' }); return; }
        const on = body.preparing !== false;
        const ok = dbm.prepareOrder(db, body.no, on, n.iso);
        if (ok) { audit(on ? '開始製作' : '取消製作', body.no, ip); broadcastBoard(); }
        json(res, ok ? 200 : 404, ok ? { ok: true } : { error: '订单不存在、已出餐或已作废' }); return;
      }
      if (p === '/api/admin/prep-advice' && req.method === 'GET') {
        json(res, 200, dbm.prepAdvice(db, date)); return;
      }
      if (p === '/api/admin/shop' && req.method === 'POST') {
        const body = await readBody(req);
        const phone = String(body.phone || '').trim().slice(0, 20);
        const address = String(body.address || '').trim().slice(0, 80);
        const mapUrl = String(body.mapUrl || '').trim();
        const notice = String(body.notice || '').trim().slice(0, 200);
        if (mapUrl.length > 200) { json(res, 400, { error: '地图链接过长（≤200 字）' }); return; }
        if (mapUrl && !/^https?:\/\//.test(mapUrl)) { json(res, 400, { error: '地图链接须为 http(s) 网址' }); return; }
        dbm.setSetting(db, 'shop_phone', phone);
        dbm.setSetting(db, 'shop_addr', address);
        dbm.setSetting(db, 'shop_map', mapUrl);
        dbm.setSetting(db, 'shop_notice', notice);
        audit('店家資訊', '更新', ip);
        json(res, 200, { ok: true, ...dbm.shopInfo(db) }); return;
      }
      if (p === '/api/admin/export-orders' && req.method === 'GET') {
        const orders = dbm.ordersOn(db, date);
        const rows = [['单号', '建立时间', '品项明细', '桌号', '取餐码', '预约取餐', '备注', '金额', '状态', '出餐时间'],
          ...orders.map(o => [o.no, o.created_at,
            o.items.map(i => i.name + (i.spec === 'large' ? '(大)' : i.spec === 'small' ? '(小)' : i.spec === 'weight' ? '(' + i.weight + '兩)' : '') + '×' + i.qty + (i.note ? '〔' + i.note + '〕' : '')).join('、'),
            o.table_no || '', o.pick_code || '', o.pickup_at || '', o.note || '', o.total,
            o.status === 'void' ? '已作废' : o.status === 'cancelled' ? '已取消' : o.served_at ? '已出餐' : o.preparing_at ? '制作中' : '待处理',
            o.served_at || ''])];
        const csv = '﻿' + rows.map(r => r.map(csvEscape).join(',')).join('\r\n');
        send(res, 200, csv, {
          'Content-Type': 'text/csv; charset=utf-8',
          'Content-Disposition': `attachment; filename="order-list-${date}.csv"`,
        }); return;
      }
      if (p === '/api/admin/export' && req.method === 'GET') {
        const s = dbm.statsOn(db, date);
        const rows = [['品项', '份数', '两数', '金额', '笔数'],
          ...s.items.map(r => [r.name, r.units, r.liang, r.amount, r.lines]),
          ['合计', '', '', s.revenue, s.orders]];
        const csv = '﻿' + rows.map(r => r.map(csvEscape).join(',')).join('\r\n');
        send(res, 200, csv, {
          'Content-Type': 'text/csv; charset=utf-8',
          'Content-Disposition': `attachment; filename="order-stats-${date}.csv"`,
        }); return;
      }
      if (p === '/api/admin/void' && req.method === 'POST') {
        const body = await readBody(req);
        const ok = dbm.voidOrder(db, Number(body.id));
        if (ok) { audit('作廢訂單', `#${Number(body.id)}`, ip); broadcastBoard(); }
        json(res, ok ? 200 : 404, ok ? { ok: true } : { error: '订单不存在或已作废' }); return;
      }
      if (p === '/api/admin/serve' && req.method === 'POST') {
        const body = await readBody(req);
        if (!/^\d{8}-\d{3}$/.test(String(body.no || ''))) { json(res, 400, { error: '单号格式错误' }); return; }
        const ok = dbm.serveOrder(db, body.no, body.served !== false, n.iso);
        if (ok) { audit(body.served !== false ? '出餐' : '撤銷出餐', body.no, ip); broadcastBoard(); }
        json(res, ok ? 200 : 404, ok ? { ok: true } : { error: '订单不存在或已作废' }); return;
      }
      /* v1.6.0 批量出餐/撤销：nos 1..60，逐单校验，作废/不存在跳过不计 */
      if (p === '/api/admin/serve-batch' && req.method === 'POST') {
        const body = await readBody(req);
        const nos = Array.isArray(body.nos) ? [...new Set(body.nos.map(x => String(x)))] : null;
        if (!nos || nos.length < 1 || nos.length > 60) { json(res, 400, { error: 'nos 须 1..60 笔' }); return; }
        if (!nos.every(x => /^\d{8}-\d{3}$/.test(x))) { json(res, 400, { error: '单号格式错误' }); return; }
        const served = body.served !== false;
        let changed = 0;
        for (const no of nos) if (dbm.serveOrder(db, no, served, n.iso)) changed++;
        if (changed) { audit(served ? '批量出餐' : '批量撤銷', `${changed}/${nos.length} 筆`, ip); broadcastBoard(); }
        json(res, 200, { ok: true, changed, requested: nos.length }); return;
      }
      if (p === '/api/admin/password' && req.method === 'POST') {
        const body = await readBody(req);
        if (typeof body.password !== 'string' || body.password.length < 8 || body.password.length > 128) {
          json(res, 400, { error: '新密码须 8..128 字' }); return;
        }
        const salt = crypto.randomBytes(16).toString('hex');
        dbm.setSetting(db, 'admin_salt', salt);
        dbm.setSetting(db, 'admin_hash', scryptHash(body.password, salt));
        fs.writeFileSync(path.join(RUNTIME, 'initial-admin.txt'),
          `点餐系统管理员密码（已修改）\n帐号: admin\n密码: ${body.password}\n修改时间: ${n.iso}\n`, 'utf8');
        dbm.setSetting(db, 'pw_changed', '1');
        audit('修改密碼', '', ip);
        json(res, 200, { ok: true }); return;
      }
      json(res, 404, { error: 'not found' }); return;
    }

    if (p === '/favicon.svg') {
      send(res, 200, FAVICON, { 'Content-Type': 'image/svg+xml', 'Cache-Control': 'public, max-age=86400' }); return;
    }
    /* v1.6.0 PWA：manifest / sw.js / 图标（白名单映射，无路径拼接） */
    if (PWA_FILES[p] && (req.method === 'GET' || req.method === 'HEAD')) {
      const f = PWA_FILES[p];
      try {
        const buf = fs.readFileSync(path.join(PWA_DIR, f.file));
        res.writeHead(200, { 'Content-Type': f.type, 'Cache-Control': f.cache, 'Content-Length': buf.length, ...SEC_HEADERS });
        res.end(req.method === 'HEAD' ? undefined : buf);
      } catch { json(res, 404, { error: 'not found' }); }
      return;
    }
    if ((p === '/' || p === '/index.html') && (req.method === 'GET' || req.method === 'HEAD')) {
      serveHtml(req, res); return;
    }
    json(res, 404, { error: 'not found' });
  } catch (e) {
    if (!res.headersSent) json(res, e.message === 'bad json' || e.message === 'body too large' ? 400 : 500, { error: e.message });
    else try { res.end(); } catch {}
  }
});

process.on('uncaughtException', e => {
  try { fs.appendFileSync(path.join(RUNTIME, 'crash.log'), `${new Date().toISOString()} ${e.stack}\n`); } catch {}
  console.error('[order] uncaught', e);
});

server.listen(PORT, '0.0.0.0', () => console.log(`[order] ${SHOP} 点餐系统 :${PORT} (${PUBLIC_ORIGIN})`));