/* 点餐系统 — SQLite 数据层（node:sqlite，零 npm 依赖） */
'use strict';
const { DatabaseSync } = require('node:sqlite');
const fs = require('node:fs');
const path = require('node:path');

function openDb(runtimeDir) {
  fs.mkdirSync(runtimeDir, { recursive: true });
  const db = new DatabaseSync(path.join(runtimeDir, 'order.db'));
  db.exec(`
    PRAGMA journal_mode = WAL;
    PRAGMA foreign_keys = ON;
    CREATE TABLE IF NOT EXISTS orders (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      no TEXT NOT NULL UNIQUE,
      date TEXT NOT NULL,
      created_at TEXT NOT NULL,
      total INTEGER NOT NULL,
      status TEXT NOT NULL DEFAULT 'done',
      note TEXT DEFAULT '',
      ip TEXT DEFAULT ''
    );
    CREATE TABLE IF NOT EXISTS order_items (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      order_id INTEGER NOT NULL REFERENCES orders(id),
      item_id TEXT NOT NULL,
      name TEXT NOT NULL,
      spec TEXT DEFAULT '',
      qty REAL NOT NULL,
      weight REAL DEFAULT 0,
      unit_price INTEGER NOT NULL,
      line_total INTEGER NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_orders_date ON orders(date);
    CREATE INDEX IF NOT EXISTS idx_items_order ON order_items(order_id);
    CREATE TABLE IF NOT EXISTS daily_prices (
      date TEXT NOT NULL,
      item_id TEXT NOT NULL,
      price INTEGER NOT NULL,
      updated_at TEXT NOT NULL,
      PRIMARY KEY (date, item_id)
    );
    CREATE TABLE IF NOT EXISTS settings (k TEXT PRIMARY KEY, v TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS menu_price (
      item_id TEXT NOT NULL,
      field TEXT NOT NULL,
      price INTEGER NOT NULL,
      updated_at TEXT NOT NULL,
      PRIMARY KEY (item_id, field)
    );
    CREATE TABLE IF NOT EXISTS menu_hidden (
      item_id TEXT PRIMARY KEY,
      hidden_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS menu_custom (
      id TEXT PRIMARY KEY,
      cat TEXT NOT NULL,
      name TEXT NOT NULL,
      mode TEXT NOT NULL,
      large INTEGER, small INTEGER, price INTEGER,
      unit TEXT DEFAULT '',
      weekend INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL,
      deleted INTEGER NOT NULL DEFAULT 0
    );
    CREATE TABLE IF NOT EXISTS audit (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      at TEXT NOT NULL,
      action TEXT NOT NULL,
      detail TEXT DEFAULT '',
      ip TEXT DEFAULT ''
    );
    CREATE TABLE IF NOT EXISTS soldout (
      date TEXT NOT NULL,
      item_id TEXT NOT NULL,
      sold_at TEXT NOT NULL,
      PRIMARY KEY (date, item_id)
    );
  `);
  /* 幂等迁移：出餐标记（订单看板用） */
  const cols = db.prepare('PRAGMA table_info(orders)').all();
  if (!cols.some(c => c.name === 'served_at')) {
    db.exec("ALTER TABLE orders ADD COLUMN served_at TEXT NOT NULL DEFAULT ''");
  }
  /* v1.8.0 幂等迁移：内用桌号 */
  if (!cols.some(c => c.name === 'table_no')) {
    db.exec("ALTER TABLE orders ADD COLUMN table_no TEXT NOT NULL DEFAULT ''");
  }
  /* v2.0.0 幂等迁移：取餐验证码 / 预约取餐 HH:MM / 制作中 / 自取消钥匙 */
  for (const col of ['pick_code', 'pickup_at', 'preparing_at', 'cancel_key']) {
    if (!cols.some(c => c.name === col)) db.exec(`ALTER TABLE orders ADD COLUMN ${col} TEXT NOT NULL DEFAULT ''`);
  }
  const icols = db.prepare('PRAGMA table_info(order_items)').all();
  if (!icols.some(c => c.name === 'note')) {
    db.exec("ALTER TABLE order_items ADD COLUMN note TEXT NOT NULL DEFAULT ''");
  }
  return db;
}

function getSetting(db, k) {
  const row = db.prepare('SELECT v FROM settings WHERE k=?').get(k);
  return row ? row.v : null;
}
function setSetting(db, k, v) {
  db.prepare('INSERT INTO settings(k,v) VALUES(?,?) ON CONFLICT(k) DO UPDATE SET v=excluded.v').run(k, v);
}

/* 当日价格（无记录回退 defaultPrice） */
function priceFor(db, itemId, date, defaultPrice) {
  const row = db.prepare('SELECT price FROM daily_prices WHERE date=? AND item_id=?').get(date, itemId);
  return row ? row.price : defaultPrice;
}
function setDailyPrice(db, itemId, date, price, nowIso) {
  db.prepare(`INSERT INTO daily_prices(date,item_id,price,updated_at) VALUES(?,?,?,?)
              ON CONFLICT(date,item_id) DO UPDATE SET price=excluded.price, updated_at=excluded.updated_at`)
    .run(date, itemId, price, nowIso);
}
function priceHistory(db, itemId, limit = 60) {
  return db.prepare('SELECT date, price, updated_at FROM daily_prices WHERE item_id=? ORDER BY date DESC LIMIT ?')
    .all(itemId, limit);
}

/* 建立订单：lines 已由 server 权威计价。单号 YYYYMMDD-NNN 当日流水。
 * v2.0.0：pickCode 取餐验证码 / pickupAt 预约取餐 HH:MM / cancelKey 60 秒自取消钥匙；lines[].note 单品备注 */
function createOrder(db, { date, nowIso, lines, total, note, ip, tableNo, pickCode, pickupAt, cancelKey }) {
  const cnt = db.prepare('SELECT COUNT(*) c FROM orders WHERE date=?').get(date).c;
  const no = `${date.replace(/-/g, '')}-${String(cnt + 1).padStart(3, '0')}`;
  const ins = db.prepare('INSERT INTO orders(no,date,created_at,total,status,note,ip,table_no,pick_code,pickup_at,cancel_key) VALUES(?,?,?,?,?,?,?,?,?,?,?)');
  const insItem = db.prepare(`INSERT INTO order_items(order_id,item_id,name,spec,qty,weight,unit_price,line_total,note)
                              VALUES(?,?,?,?,?,?,?,?,?)`);
  db.exec('BEGIN');
  try {
    const r = ins.run(no, date, nowIso, total, 'done', note || '', ip || '', tableNo || '', pickCode || '', pickupAt || '', cancelKey || '');
    const oid = Number(r.lastInsertRowid);
    for (const l of lines) insItem.run(oid, l.itemId, l.name, l.spec || '', l.qty, l.weight || 0, l.unitPrice, l.lineTotal, l.note || '');
    db.exec('COMMIT');
    return { id: oid, no };
  } catch (e) { db.exec('ROLLBACK'); throw e; }
}

function ordersOn(db, date) {
  const orders = db.prepare('SELECT * FROM orders WHERE date=? ORDER BY id').all(date);
  const itemStmt = db.prepare('SELECT * FROM order_items WHERE order_id=?');
  return orders.map(o => ({ ...o, items: itemStmt.all(o.id) }));
}
function voidOrder(db, id) {
  const r = db.prepare("UPDATE orders SET status='void' WHERE id=? AND status='done'").run(id);
  return r.changes > 0;
}

/* 订单看板：当日有效单多单同时返回（脱敏，不含 ip/id/单价/cancel_key）。
 * 排序：待处理在前（即时单旧单优先，预约单按取餐时段排在即时单后），已出餐在后（新出餐优先）。 */
function boardOn(db, date, limit = 60) {
  const rows = db.prepare("SELECT id,no,created_at,total,note,served_at,table_no,pick_code,pickup_at,preparing_at FROM orders WHERE date=? AND status='done' ORDER BY id").all(date);
  const itemStmt = db.prepare('SELECT name,spec,qty,weight,note FROM order_items WHERE order_id=?');
  const all = rows.map(o => ({
    no: o.no, at: o.created_at, total: o.total, note: o.note || '', table: o.table_no || '',
    served: !!o.served_at, servedAt: o.served_at || '',
    pick: o.pick_code || '', pickup: o.pickup_at || '', preparing: !!o.preparing_at, preparingAt: o.preparing_at || '',
    items: itemStmt.all(o.id),
  }));
  const pending = all.filter(o => !o.served);
  pending.sort((a, b) => (a.pickup ? 1 : 0) - (b.pickup ? 1 : 0) || (a.pickup && b.pickup ? a.pickup.localeCompare(b.pickup) : 0));
  const served = all.filter(o => o.served).reverse();
  return { orders: [...pending, ...served].slice(0, limit), pending: pending.length, served: served.length, count: all.length };
}
function serveOrder(db, no, served, nowIso) {
  const r = db.prepare("UPDATE orders SET served_at=? WHERE no=? AND status='done'").run(served ? nowIso : '', no);
  return r.changes > 0;
}
/* v2.0.0 制作中（已出餐的单不可再标记制作中；撤销出餐不影响 preparing_at） */
function prepareOrder(db, no, on, nowIso) {
  const r = db.prepare("UPDATE orders SET preparing_at=? WHERE no=? AND status='done' AND served_at=''").run(on ? nowIso : '', no);
  return r.changes > 0;
}
/* v2.0.0 顾客 60 秒犹豫期自取消：钥匙匹配 + 未开始制作 + 未出餐 + 建单 60 秒内 */
function cancelOrder(db, no, key, nowMs = Date.now()) {
  const o = db.prepare('SELECT id,created_at,served_at,preparing_at,cancel_key,status FROM orders WHERE no=?').get(no);
  if (!o || o.status !== 'done') return { ok: false, code: 404, error: '查无此单（或已作废/已取消）' };
  if (!key || key !== o.cancel_key) return { ok: false, code: 403, error: '取消验证失败' };
  if (o.served_at || o.preparing_at) return { ok: false, code: 400, error: '厨房已开始制作，无法自行取消，请洽店员' };
  if (nowMs - Date.parse(o.created_at) > 60000) return { ok: false, code: 400, error: '已超过 60 秒犹豫期，请洽店员作废' };
  db.prepare("UPDATE orders SET status='cancelled' WHERE id=?").run(o.id);
  return { ok: true };
}

/* v1.8.0 预计等待：当日平均出餐分钟（无出餐纪录回传 null） */
function avgServeMinOn(db, date) {
  const r = db.prepare("SELECT AVG((julianday(served_at)-julianday(created_at))*1440) m FROM orders WHERE date=? AND status='done' AND served_at<>''").get(date);
  return r.m != null ? Math.round(r.m * 10) / 10 : null;
}
function etaMinFor(db, date, ahead) {
  const avg = avgServeMinOn(db, date);
  if (avg == null) return null;
  return Math.max(1, Math.round((ahead + 1) * avg));
}

/* v1.6.0 单号进度查询（公开脱敏，与看板同口径）：ahead=同日前面的待处理单数 */
function orderStatus(db, no) {
  const o = db.prepare("SELECT id,no,date,created_at,total,note,served_at,table_no,pick_code,pickup_at,preparing_at FROM orders WHERE no=? AND status='done'").get(no);
  if (!o) return null;
  const items = db.prepare('SELECT name,spec,qty,weight,note FROM order_items WHERE order_id=?').all(o.id);
  const served = !!o.served_at;
  const ahead = served ? 0 : db.prepare(
    "SELECT COUNT(*) c FROM orders WHERE date=? AND status='done' AND served_at='' AND id<?"
  ).get(o.date, o.id).c;
  return {
    no: o.no, date: o.date, at: o.created_at, total: o.total, note: o.note || '', table: o.table_no || '',
    served, servedAt: o.served_at || '', ahead, etaMin: served ? 0 : etaMinFor(db, o.date, ahead), items,
    pick: o.pick_code || '', pickup: o.pickup_at || '', preparing: !!o.preparing_at, preparingAt: o.preparing_at || '',
  };
}

/* 统计：份数（size/each 按 qty，weight 按份数计并另累计两数）、金额，排除作废单 */
function statsOn(db, date) {
  const rows = db.prepare(`
    SELECT oi.item_id, oi.name,
           SUM(CASE WHEN oi.spec='weight' THEN 0 ELSE oi.qty END) units,
           SUM(CASE WHEN oi.spec='weight' THEN oi.weight*oi.qty ELSE 0 END) liang,
           SUM(oi.line_total) amount, COUNT(*) lines
    FROM order_items oi JOIN orders o ON o.id=oi.order_id
    WHERE o.date=? AND o.status='done'
    GROUP BY oi.item_id, oi.name ORDER BY amount DESC`).all(date);
  const tot = db.prepare("SELECT COUNT(*) orders, COALESCE(SUM(total),0) revenue FROM orders WHERE date=? AND status='done'").get(date);
  const sv = db.prepare("SELECT COUNT(*) c, AVG((julianday(served_at)-julianday(created_at))*1440) m FROM orders WHERE date=? AND status='done' AND served_at<>''").get(date);
  /* v1.7.0 时段分布：按本机时区小时分桶（created_at 为 UTC ISO） */
  const hourly = Array.from({ length: 24 }, (_, h) => ({ h, orders: 0, revenue: 0 }));
  for (const o of db.prepare("SELECT created_at,total FROM orders WHERE date=? AND status='done'").all(date)) {
    const h = new Date(o.created_at).getHours();
    hourly[h].orders++; hourly[h].revenue += o.total;
  }
  return {
    date, orders: tot.orders, revenue: tot.revenue, items: rows,
    servedCount: sv.c, avgServeMin: sv.m != null ? Math.round(sv.m * 10) / 10 : null,
    hourly,
  };
}

/* v1.7.0 操作审计：仅管理台可读，保留最近 500 条 */
function addAudit(db, action, detail, ip, nowIso) {
  db.prepare('INSERT INTO audit(at,action,detail,ip) VALUES(?,?,?,?)').run(nowIso, action, detail || '', ip || '');
  db.prepare('DELETE FROM audit WHERE id <= (SELECT MAX(id) FROM audit) - 500').run();
}
function auditOn(db, limit = 100) {
  return db.prepare('SELECT at,action,detail,ip FROM audit ORDER BY id DESC LIMIT ?').all(limit);
}

/* 近 N 天营收趋势（含 endDate 当日，升序） */
function trendOn(db, endDate, days = 7) {
  const end = new Date(endDate + 'T00:00:00Z');
  const stmt = db.prepare("SELECT COUNT(*) orders, COALESCE(SUM(total),0) revenue FROM orders WHERE date=? AND status='done'");
  const out = [];
  for (let i = days - 1; i >= 0; i--) {
    const ds = new Date(end.getTime() - i * 86400e3).toISOString().slice(0, 10);
    const r = stmt.get(ds);
    out.push({ date: ds, orders: r.orders, revenue: r.revenue });
  }
  return out;
}

/* ── v1.4.0 菜单管理：改价覆盖 / 隐藏 / 自訂品項（软删除） ── */
/* v1.8.0 今日售罄：按日期键，跨日自动恢复供应 */
function soldoutIds(db, date) {
  return new Set(db.prepare('SELECT item_id FROM soldout WHERE date=?').all(date).map(r => r.item_id));
}
function setSoldout(db, id, date, on, nowIso) {
  if (on) db.prepare('INSERT INTO soldout(date,item_id,sold_at) VALUES(?,?,?) ON CONFLICT(date,item_id) DO UPDATE SET sold_at=excluded.sold_at').run(date, id, nowIso);
  else db.prepare('DELETE FROM soldout WHERE date=? AND item_id=?').run(date, id);
}
function customItems(db, includeDeleted = false) {
  const rows = db.prepare('SELECT * FROM menu_custom' + (includeDeleted ? '' : ' WHERE deleted=0') + ' ORDER BY id').all();
  return rows.map(r => ({
    id: r.id, cat: r.cat, name: r.name, mode: r.mode,
    ...(r.mode === 'size' ? { large: r.large, small: r.small } : { price: r.price }),
    unit: r.unit || '', weekend: !!r.weekend, custom: true, deleted: !!r.deleted,
  }));
}
function priceOverrides(db) {
  const m = {};
  for (const r of db.prepare('SELECT item_id, field, price FROM menu_price').all()) {
    (m[r.item_id] = m[r.item_id] || {})[r.field] = r.price;
  }
  return m;
}
function hiddenIds(db) { return new Set(db.prepare('SELECT item_id FROM menu_hidden').all().map(r => r.item_id)); }
function applyOv(i, ov) {
  const o = ov[i.id];
  if (!o) return i;
  const c = { ...i };
  if (c.mode === 'size') { if (o.large != null) c.large = o.large; if (o.small != null) c.small = o.small; }
  else if (o.price != null) c.price = o.price;
  return c;
}
/* 前台有效菜单：基础+自訂，排除隐藏/已删，套用改价；给 date 时标记今日售罄（不过滤） */
function effectiveItems(db, baseItems, date = null) {
  const ov = priceOverrides(db), hid = hiddenIds(db);
  const sold = date ? soldoutIds(db, date) : null;
  return [...baseItems, ...customItems(db)].filter(i => !hid.has(i.id))
    .map(i => sold ? { ...applyOv(i, ov), soldOut: sold.has(i.id) } : applyOv(i, ov));
}
/* 管理台全量：含隐藏与已删自訂项（供恢复），标记 hidden/overridden/custom/deleted/soldOut */
function adminMenu(db, baseItems, date = null) {
  const ov = priceOverrides(db), hid = hiddenIds(db);
  const sold = date ? soldoutIds(db, date) : null;
  return [...baseItems.map(i => ({ ...i, custom: false })), ...customItems(db, true)]
    .map(i => ({ ...applyOv(i, ov), hidden: hid.has(i.id), overridden: !!ov[i.id], soldOut: sold ? sold.has(i.id) : false }));
}
function setMenuPrice(db, id, field, price, nowIso) {
  db.prepare(`INSERT INTO menu_price(item_id,field,price,updated_at) VALUES(?,?,?,?)
              ON CONFLICT(item_id,field) DO UPDATE SET price=excluded.price, updated_at=excluded.updated_at`)
    .run(id, field, price, nowIso);
}
function setMenuHidden(db, id, hidden, nowIso) {
  if (hidden) db.prepare('INSERT INTO menu_hidden(item_id,hidden_at) VALUES(?,?) ON CONFLICT(item_id) DO UPDATE SET hidden_at=excluded.hidden_at').run(id, nowIso);
  else db.prepare('DELETE FROM menu_hidden WHERE item_id=?').run(id);
}
function addCustomItem(db, it, nowIso) {
  const c = db.prepare('SELECT COUNT(*) c FROM menu_custom').get().c;
  const id = 'x' + String(c + 1).padStart(2, '0');
  db.prepare('INSERT INTO menu_custom(id,cat,name,mode,large,small,price,unit,weekend,created_at) VALUES(?,?,?,?,?,?,?,?,?,?)')
    .run(id, it.cat, it.name, it.mode, it.large ?? null, it.small ?? null, it.price ?? null, it.unit || '', it.weekend ? 1 : 0, nowIso);
  return id;
}
function deleteCustomItem(db, id) {
  return db.prepare('UPDATE menu_custom SET deleted=1 WHERE id=? AND deleted=0').run(id).changes > 0;
}
function restoreCustomItem(db, id) {
  return db.prepare('UPDATE menu_custom SET deleted=0 WHERE id=? AND deleted=1').run(id).changes > 0;
}
function isCustomItem(db, id) { return !!db.prepare('SELECT id FROM menu_custom WHERE id=?').get(id); }

/* ── v1.9.0 月报 / 品项 30 天趋势 / 订单全文搜索 / 营业时间 ── */
function monthlyOn(db, month) {
  const days = db.prepare("SELECT date, COUNT(*) orders, COALESCE(SUM(total),0) revenue FROM orders WHERE date LIKE ? AND status='done' GROUP BY date ORDER BY date").all(month + '-%');
  const tot = days.reduce((a, r) => ({ orders: a.orders + r.orders, revenue: a.revenue + r.revenue }), { orders: 0, revenue: 0 });
  const [y, m] = month.split('-').map(Number);
  const prevMonth = new Date(Date.UTC(y, m - 2, 1)).toISOString().slice(0, 7);
  const pr = db.prepare("SELECT COUNT(*) orders, COALESCE(SUM(total),0) revenue FROM orders WHERE date LIKE ? AND status='done'").get(prevMonth + '-%');
  const sv = db.prepare("SELECT AVG((julianday(served_at)-julianday(created_at))*1440) m FROM orders WHERE date LIKE ? AND status='done' AND served_at<>''").get(month + '-%');
  const pct = (cur, old) => old > 0 ? Math.round((cur - old) / old * 1000) / 10 : null;
  return {
    month, days, orders: tot.orders, revenue: tot.revenue,
    avgServeMin: sv.m != null ? Math.round(sv.m * 10) / 10 : null,
    prev: { month: prevMonth, orders: pr.orders, revenue: pr.revenue },
    mom: { orders: pct(tot.orders, pr.orders), revenue: pct(tot.revenue, pr.revenue) },
  };
}
function itemTrendOn(db, itemId, endDate, days = 30) {
  const end = new Date(endDate + 'T00:00:00Z');
  const stmt = db.prepare(`
    SELECT COALESCE(SUM(CASE WHEN oi.spec='weight' THEN 0 ELSE oi.qty END),0) units,
           COALESCE(SUM(CASE WHEN oi.spec='weight' THEN oi.weight*oi.qty ELSE 0 END),0) liang,
           COALESCE(SUM(oi.line_total),0) amount
    FROM order_items oi JOIN orders o ON o.id=oi.order_id
    WHERE o.date=? AND o.status='done' AND oi.item_id=?`);
  const out = [];
  for (let i = days - 1; i >= 0; i--) {
    const ds = new Date(end.getTime() - i * 86400e3).toISOString().slice(0, 10);
    const r = stmt.get(ds, itemId);
    out.push({ date: ds, units: r.units, liang: Math.round(r.liang * 10) / 10, amount: r.amount });
  }
  return out;
}
/* 订单搜索：单号/备注/品项名 LIKE（% _ \ 转义），含作废单，新到旧 */
function searchOrders(db, q, limit = 50) {
  const like = '%' + q.replace(/[\\%_]/g, c => '\\' + c) + '%';
  const rows = db.prepare(`SELECT DISTINCT o.* FROM orders o LEFT JOIN order_items oi ON oi.order_id=o.id
    WHERE o.no LIKE ? ESCAPE '\\' OR o.note LIKE ? ESCAPE '\\' OR oi.name LIKE ? ESCAPE '\\'
    ORDER BY o.id DESC LIMIT ?`).all(like, like, like, limit);
  const itemStmt = db.prepare('SELECT name,spec,qty,weight,line_total,note FROM order_items WHERE order_id=?');
  return rows.map(o => ({ ...o, items: itemStmt.all(o.id) }));
}
/* 营业时间：biz_enabled=1 时按本机时间 HH:MM 窗口拦截下单（open<close，不跨夜） */
function bizConfig(db) {
  return {
    enabled: getSetting(db, 'biz_enabled') === '1',
    open: getSetting(db, 'biz_open') || '11:00',
    close: getSetting(db, 'biz_close') || '20:00',
  };
}
function bizOpenNow(cfg, d = new Date()) {
  if (!cfg.enabled) return true;
  const hm = String(d.getHours()).padStart(2, '0') + ':' + String(d.getMinutes()).padStart(2, '0');
  return hm >= cfg.open && hm < cfg.close;
}

/* ── v2.0.0 店家资讯 / 备料建议 ── */
function shopInfo(db) {
  return {
    phone: getSetting(db, 'shop_phone') || '',
    address: getSetting(db, 'shop_addr') || '',
    mapUrl: getSetting(db, 'shop_map') || '',
    notice: getSetting(db, 'shop_notice') || '',
  };
}
/* 备料建议：近 4 周同星期几的平均销量 ×1.1 缓冲向上取整；samples=有订单的同星期日数 */
function prepAdvice(db, date) {
  const end = new Date(date + 'T00:00:00Z');
  const dates = [1, 2, 3, 4].map(w => new Date(end.getTime() - w * 7 * 86400e3).toISOString().slice(0, 10));
  const stmt = db.prepare(`
    SELECT oi.item_id, oi.name,
           SUM(CASE WHEN oi.spec='weight' THEN 0 ELSE oi.qty END) units,
           SUM(CASE WHEN oi.spec='weight' THEN oi.weight*oi.qty ELSE 0 END) liang
    FROM order_items oi JOIN orders o ON o.id=oi.order_id
    WHERE o.date=? AND o.status='done' GROUP BY oi.item_id, oi.name`);
  const agg = new Map();
  let samples = 0;
  for (const ds of dates) {
    const rows = stmt.all(ds);
    if (rows.length) samples++;
    for (const r of rows) {
      const a = agg.get(r.item_id) || { id: r.item_id, name: r.name, units: 0, liang: 0 };
      a.units += r.units; a.liang += r.liang;
      agg.set(r.item_id, a);
    }
  }
  const div = Math.max(1, samples);
  const items = [...agg.values()].map(a => {
    const avgUnits = Math.round(a.units / div * 10) / 10;
    const avgLiang = Math.round(a.liang / div * 10) / 10;
    return { id: a.id, name: a.name, avgUnits, avgLiang, suggest: Math.ceil(avgUnits * 1.1), suggestLiang: Math.ceil(avgLiang * 1.1) };
  }).sort((x, y) => y.avgUnits - x.avgUnits || y.avgLiang - x.avgLiang);
  return { date, basedOn: dates, samples, items };
}

module.exports = { openDb, getSetting, setSetting, priceFor, setDailyPrice, priceHistory, createOrder, ordersOn, voidOrder, boardOn, serveOrder, prepareOrder, cancelOrder, orderStatus, avgServeMinOn, etaMinFor, statsOn, trendOn, effectiveItems, adminMenu, soldoutIds, setSoldout, setMenuPrice, setMenuHidden, addCustomItem, deleteCustomItem, restoreCustomItem, isCustomItem, addAudit, auditOn, monthlyOn, itemTrendOn, searchOrders, bizConfig, bizOpenNow, shopInfo, prepAdvice };