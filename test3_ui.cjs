/* 第2/3/4部分 无头 UI 测试（vm + DOM 桩，仿 snake/mbti 模板）
 * 覆盖：菜单一致性 / 语音解析引擎 / 购物车计数计价 / 过磅 / 离线结帐 / 在线结帐 / 管理台调价
 */
'use strict';
const fs = require('node:fs');
const vm = require('node:vm');
const path = require('node:path');
const MENU = require('./menu-data.cjs');

const html = fs.readFileSync(path.join(__dirname, 'index.html'), 'utf8');
const script = html.match(/<script>([\s\S]*?)<\/script>/)[1];

let pass = 0, fail = 0;
function ok(cond, msg) { if (cond) pass++; else { fail++; console.error('FAIL:', msg); } }

function makeEnv(fetchImpl, opts = {}) {
  const handlers = {};
  const els = {};
  const appEl = { innerHTML: '', addEventListener(ev, fn) { handlers[ev] = fn; } };
  const toastEl = { textContent: '', classList: { add() {}, remove() {} } };
  const state = { printed: 0, opened: [], chimes: 0, fullscreen: 0, es: [], confirms: 0, spoken: [], notifs: [], audio: 0, wake: 0, recs: [] };
  const store = opts.store || {};
  const localStorage = {
    getItem(k) { return k in store ? store[k] : null; },
    setItem(k, v) { store[k] = String(v); },
    removeItem(k) { delete store[k]; },
  };
  const docEl = {
    attrs: {},
    setAttribute(k, v) { this.attrs[k] = v; },
    getAttribute(k) { return this.attrs[k] != null ? this.attrs[k] : null; },
    requestFullscreen() { state.fullscreen++; return Promise.resolve(); },
  };
  const document = {
    documentElement: docEl,
    fullscreenElement: null,
    exitFullscreen() { state.fullscreen--; },
    /* v2.0.0：小票列印容器 / 字号套用 / 全域键盘快捷键 */
    body: { style: {}, appendChild(el) { els[el.id] = el; } },
    createElement(tag) { return { tagName: tag.toUpperCase(), id: '', innerHTML: '', style: {} }; },
    addEventListener(ev, fn) { handlers['doc:' + ev] = fn; },
    getElementById(id) {
      if (id === 'app') return appEl;
      if (id === 'toast') return toastEl;
      return els[id] || null;
    },
  };
  const window = { print() { state.printed++; }, open(u) { state.opened.push(u); }, matchMedia: () => ({ matches: !!opts.dark }) };
  class AudioContextStub {
    constructor() { this.currentTime = 0; this.destination = {}; }
    createOscillator() { state.chimes++; return { frequency: {}, type: '', connect() {}, start() {}, stop() {} }; }
    createGain() { return { gain: { setValueAtTime() {}, exponentialRampToValueAtTime() {} }, connect() {} }; }
  }
  class EventSourceStub {
    constructor(url) { this.url = url; this.closed = false; state.es.push(this); }
    close() { this.closed = true; }
    open() { if (this.onopen) this.onopen(); }
    emit(data) { if (this.onmessage) this.onmessage({ data: JSON.stringify(data) }); }
  }
  const sandbox = {
    document, window, console, localStorage,
    location: { search: opts.search || '', protocol: 'https:', origin: 'https://order.zzurvanaes.info' },
    AudioContext: AudioContextStub,
    EventSource: EventSourceStub,
    confirm: () => { state.confirms++; return opts.confirm !== false; },
    fetch: fetchImpl || (async () => { throw new Error('offline'); }),
    setTimeout, clearTimeout, setInterval, clearInterval,
  };
  /* v1.8.0 可选浏览器 API 桩 */
  if (opts.speech) {
    sandbox.SpeechSynthesisUtterance = class { constructor(t) { this.text = t; this.lang = ''; } };
    sandbox.speechSynthesis = { speak(u) { state.spoken.push(u.text); } };
  }
  if (opts.notify) {
    sandbox.Notification = class { constructor(t, o) { state.notifs.push({ t, o }); } };
    sandbox.Notification.permission = 'granted';
    sandbox.Notification.requestPermission = async () => 'granted';
  }
  if (opts.wake) {
    sandbox.navigator = { wakeLock: { request: async () => { state.wake++; return { addEventListener() {}, release: async () => { state.wake--; } }; } } };
  }
  if (opts.audio) {
    sandbox.Blob = class { constructor(parts, o) { this.parts = parts; this.type = o && o.type; } };
    sandbox.URL = { createObjectURL: () => 'blob:stub', revokeObjectURL() {} };
    sandbox.Audio = class { constructor(u) { this.url = u; state.audio++; } play() { setTimeout(() => this.onended && this.onended(), 0); return Promise.resolve(); } };
  }
  /* v1.9.0 语音识别桩：start 计数 / stop 触发 onend（与浏览器一致） */
  if (opts.rec) {
    window.SpeechRecognition = class {
      constructor() { this.continuous = false; this.interimResults = false; this.lang = ''; this.started = 0; state.recs.push(this); }
      start() { this.started++; }
      stop() { if (this.onend) this.onend(); }
    };
  }
  vm.createContext(sandbox);
  vm.runInContext(script + `
;globalThis.__x = { S, MENU_DATA, parseVoice, cnNum, toTrad, addToCart, lineTotal, cartTotal, cartCount,
  render, onAct, applyVoice, checkout, loadMenu, itemById, visibleItems, specLabel, init,
  openBoard, boardRefresh, stopBoard, toggleTheme, restoreCart, trendSvg, adminRefresh, toggleBoardSound, toggleFullscreen, toggleBoardSort, setBoardFilter,
  toggleBoardFont, toggleBoardSel, serveBatch, openLookup, lookupRefresh, applyBoard, startBoardStream, stopBoardStream, toggleNoteChip, NOTE_CHIPS, hourlySvg,
  qrMatrix, qrSvg, orderUrl, loadHistory, saveHistoryEntry, reorder, myPendingNos, checkPickup, startMyWatch, stopMyWatch, togglePickupNotify,
  toggleBoardVoice, toggleWakeLock, toggleBoardTV, announceOrder,
  toggleReadback, toggleMicCont, bizOpenClient, itemTrendSvg,
  t, itemName, dispName, shopName, favItems, searchItems, setLang, setFont, applyFont,
  startCancelWatch, stopCancelWatch, cancelMyOrder, callNumber, printTicket, prepareAct, loadPrepAdvice, saveShopInfo, boardKeyNav,
  I18N, LANGS, toSimp, CAT_I18N, UNIT_I18N, SHOP_I18N };`, sandbox);
  return { x: sandbox.__x, appEl, toastEl, els, handlers, state, store, docEl };
}
const tick = () => new Promise(r => setTimeout(r, 10));

function menuResponse() {
  return {
    ok: true, status: 200,
    json: async () => ({
      shop: MENU.SHOP, version: 1, categories: MENU.CATEGORIES, items: MENU.ITEMS,
      today: '2026-12-27', weekday: 0, weekend: true, vegPrice: 60,
    }),
  };
}

(async () => {
  /* ── 菜单一致性：HTML 内嵌 == menu-data.cjs ── */
  {
    const { x } = makeEnv();
    const norm = o => JSON.stringify(Object.keys(o).sort().map(k => [k, o[k]]));
    ok(x.MENU_DATA.items.length === MENU.ITEMS.length, 'HTML/后端品项数一致');
    const a = new Map(x.MENU_DATA.items.map(i => [i.id, norm(i)]));
    ok(MENU.ITEMS.every(i => a.get(i.id) === norm(i)), '42 项逐字段一致');
    ok(norm(x.MENU_DATA.categories) === norm(MENU.CATEGORIES) ||
       x.MENU_DATA.categories.length === MENU.CATEGORIES.length, '分类一致');
  }

  /* ── 中文数字 ── */
  {
    const { x } = makeEnv();
    ok(x.cnNum('兩') === 2 && x.cnNum('两') === 2, '兩/两=2');
    ok(x.cnNum('十') === 10 && x.cnNum('十五') === 15 && x.cnNum('二十') === 20, '十/十五/二十');
    ok(x.cnNum('3.5') === 3.5, '小数');
    ok(x.toTrad('牛肉面') === '牛肉麵', '简转繁');
  }

  /* ── 语音解析引擎 ── */
  {
    const { x } = makeEnv();
    const P = t => x.parseVoice(t, MENU.ITEMS);
    let r = P('牛肉麵大碗兩碗');
    ok(r.ops.length === 1 && r.ops[0].id === 'n02' && r.ops[0].spec === 'large' && r.ops[0].qty === 2, '牛肉麵大碗兩碗');
    r = P('两碗牛肉面');
    ok(r.ops[0].id === 'n02' && r.ops[0].qty === 2 && r.ops[0].spec === null, '两碗牛肉面（简体前置数量）');
    r = P('牛肉麵小三份');
    ok(r.ops[0].spec === 'small' && r.ops[0].qty === 3, '牛肉麵小三份');
    r = P('燙青菜兩份、滷蛋三個');
    ok(r.ops.length === 2 && r.ops[0].id === 'v01' && r.ops[0].qty === 2 && r.ops[1].id === 'c09' && r.ops[1].qty === 3, '多品项顿号');
    r = P('牛筋三兩');
    ok(r.ops[0].id === 'c01' && r.ops[0].weight === 3, '牛筋三兩');
    r = P('牛肚2.5两');
    ok(r.ops[0].id === 'c02' && r.ops[0].weight === 2.5, '牛肚2.5两');
    r = P('麻酱面大碗一碗 榨菜肉丝面小碗两碗');
    ok(r.ops.length === 2 && r.ops[0].id === 'n08' && r.ops[0].spec === 'large' && r.ops[1].id === 'n09' && r.ops[1].spec === 'small' && r.ops[1].qty === 2, '简体多品项');
    r = P('清炖牛肉面大碗两碗');
    ok(r.ops[0].id === 'w01' && r.ops[0].spec === 'large' && r.ops[0].qty === 2, '清炖（最长匹配不被牛肉麵截胡）');
    r = P('牛丸汤一碗');
    ok(r.ops[0].id === 's03' && r.ops[0].qty === 1, '牛丸汤（each）');
    r = P('牛肉汤饺两份');
    ok(r.ops[0].id === 'd04' && r.ops[0].qty === 2, '牛肉汤饺不被牛肉湯截胡');
    r = P('牛肉汤米粉大碗一碗');
    ok(r.ops[0].id === 'r02', '牛肉汤米粉最长匹配');
    r = P('辣牛肉细河粉大碗两碗 辣牛杂细河粉小碗一碗');
    ok(r.ops.length === 2 && r.ops[0].id === 'r03' && r.ops[0].qty === 2 && r.ops[1].id === 'r04' && r.ops[1].spec === 'small', '辣河粉系列');
    r = P('牛肉麵大碗兩碗牛肉麵小碗一碗');
    ok(r.ops.length === 2 && r.ops[0].spec === 'large' && r.ops[1].spec === 'small', '同品项两规格');
    r = P('青菜一份');
    ok(r.ops[0].id === 'v01', '青菜别名');
    r = P('牛綜合麵大碗十碗');
    ok(r.ops[0].qty === 10, '十碗');
    r = P('陽春麵十五碗');
    ok(r.ops[0].qty === 15, '十五碗');
    r = P('小豆乾三份');
    ok(r.ops[0].id === 'c11' && r.ops[0].qty === 3, '小豆乾不被豆乾截胡');
    r = P('豆干兩個');
    ok(r.ops[0].id === 'c10' && r.ops[0].qty === 2, '豆干兩個');
    r = P('随便来点什么');
    ok(r.matched === false && r.ops.length === 0, '无法辨识');
    r = P('牛丸湯麵大碗一碗');
    ok(r.ops[0].id === 'n04', '牛丸湯麵不被牛丸湯截胡');
    r = P('餛飩湯小碗兩碗');
    ok(r.ops[0].id === 's04' && r.ops[0].spec === 'small' && r.ops[0].qty === 2, '餛飩湯小碗兩碗');
    r = P('牛肉麵兩碗榨菜肉絲麵');
    ok(r.ops.length === 2 && r.ops[0].qty === 2 && r.ops[1].qty === 1, '前品项数量不 bleeding');
    r = P('牛筋三兩牛肚二兩');
    ok(r.ops[0].weight === 3 && r.ops[1].weight === 2, '过磅重量不 bleeding');
  }

  /* ── v1.3.0 短語簡稱 ── */
  {
    const { x } = makeEnv();
    const P = t => x.parseVoice(t, MENU.ITEMS);
    let r = P('牛大');
    ok(r.ops.length === 1 && r.ops[0].id === 'n02' && r.ops[0].spec === 'large' && r.ops[0].qty === 1, '牛大');
    r = P('牛小兩碗');
    ok(r.ops[0].id === 'n02' && r.ops[0].spec === 'small' && r.ops[0].qty === 2, '牛小兩碗');
    r = P('大牛');
    ok(r.ops[0].id === 'n02' && r.ops[0].spec === 'large', '大牛（前置大小）');
    r = P('牛大2');
    ok(r.ops[0].spec === 'large' && r.ops[0].qty === 2, '牛大2（裸数字）');
    r = P('牛二');
    ok(r.ops[0].id === 'n02' && r.ops[0].qty === 2, '牛二（中文裸数字）');
    r = P('雜大一碗');
    ok(r.ops[0].id === 'n03' && r.ops[0].spec === 'large', '雜大一碗');
    r = P('小雜');
    ok(r.ops[0].id === 'n03' && r.ops[0].spec === 'small', '小雜');
    r = P('牛大兩碗雜小一碗');
    ok(r.ops.length === 2 && r.ops[0].id === 'n02' && r.ops[0].spec === 'large' && r.ops[0].qty === 2 && r.ops[1].id === 'n03' && r.ops[1].spec === 'small' && r.ops[1].qty === 1, '简称连点 牛大兩碗雜小一碗');
    r = P('牛綜大');
    ok(r.ops[0].id === 'n01' && r.ops[0].spec === 'large', '牛綜大');
    r = P('綜合大碗兩碗');
    ok(r.ops[0].id === 'n01' && r.ops[0].qty === 2, '綜合大碗兩碗');
    r = P('牛丸大');
    ok(r.ops[0].id === 'n04' && r.ops[0].spec === 'large', '牛丸大');
    r = P('牛肉丸小');
    ok(r.ops[0].id === 'n05' && r.ops[0].spec === 'small', '牛肉丸小');
    r = P('雜丸大');
    ok(r.ops[0].id === 'n06', '雜丸大');
    r = P('麻醬大');
    ok(r.ops[0].id === 'n08' && r.ops[0].spec === 'large', '麻醬大');
    r = P('榨菜小兩碗');
    ok(r.ops[0].id === 'n09' && r.ops[0].spec === 'small' && r.ops[0].qty === 2, '榨菜小兩碗');
    r = P('肉燥大');
    ok(r.ops[0].id === 'n11', '肉燥大');
    r = P('陽春小');
    ok(r.ops[0].id === 'n12' && r.ops[0].spec === 'small', '陽春小');
    r = P('清燉大');
    ok(r.ops[0].id === 'w01' && r.ops[0].spec === 'large', '清燉大');
    r = P('清燉丸大');
    ok(r.ops[0].id === 'w02', '清燉丸大（不被清燉截胡）');
    r = P('米粉大');
    ok(r.ops[0].id === 'r01' && r.ops[0].spec === 'large', '米粉大');
    r = P('湯米粉小');
    ok(r.ops[0].id === 'r02' && r.ops[0].spec === 'small', '湯米粉小');
    r = P('雜河粉大');
    ok(r.ops[0].id === 'r04', '雜河粉大');
    r = P('湯河粉小');
    ok(r.ops[0].id === 'r05', '湯河粉小');
    r = P('牛湯大');
    ok(r.ops[0].id === 's01' && r.ops[0].spec === 'large', '牛湯大');
    r = P('雜湯小');
    ok(r.ops[0].id === 's02' && r.ops[0].spec === 'small', '雜湯小');
    r = P('丸湯');
    ok(r.ops[0].id === 's03' && r.ops[0].qty === 1, '丸湯');
    r = P('湯餃兩份');
    ok(r.ops[0].id === 'd04' && r.ops[0].qty === 2, '湯餃兩份');
    r = P('綜合餃');
    ok(r.ops[0].id === 'd01', '綜合餃');
    r = P('肉丸餃');
    ok(r.ops[0].id === 'd02', '肉丸餃');
    r = P('雜丸餃');
    ok(r.ops[0].id === 'd03', '雜丸餃');
    r = P('清湯餃');
    ok(r.ops[0].id === 'd05', '清湯餃');
    r = P('丸餃');
    ok(r.ops[0].id === 'd06', '丸餃');
    r = P('丸汤饺');
    ok(r.ops[0].id === 'd06', '丸汤饺（简体）');
    r = P('榨菜餃');
    ok(r.ops[0].id === 'd07', '榨菜餃');
    r = P('筋三兩');
    ok(r.ops[0].id === 'c01' && r.ops[0].weight === 3, '筋三兩');
    r = P('肚2.5两');
    ok(r.ops[0].id === 'c02' && r.ops[0].weight === 2.5, '肚2.5两');
    r = P('卤蛋三個');
    ok(r.ops[0].id === 'c09' && r.ops[0].qty === 3, '卤蛋三個（S2T 卤→滷 修复）');
    r = P('花干兩個');
    ok(r.ops[0].id === 'c03' && r.ops[0].qty === 2, '花干兩個');
    r = P('花乾');
    ok(r.ops[0].id === 'c03', '花乾');
    /* 全名仍优先于简称（最长匹配回归） */
    r = P('牛肉丸汤饺两份');
    ok(r.ops.length === 1 && r.ops[0].id === 'd02' && r.ops[0].qty === 2, '牛肉丸汤饺不被牛肉丸截胡');
    r = P('牛杂丸汤饺');
    ok(r.ops.length === 1 && r.ops[0].id === 'd03', '牛杂丸汤饺不被雜丸截胡');
    r = P('综合汤饺');
    ok(r.ops.length === 1 && r.ops[0].id === 'd01', '综合汤饺不被綜合截胡');
    r = P('肉丸汤饺');
    ok(r.ops.length === 1 && r.ops[0].id === 'd02', '肉丸汤饺不被丸湯餃截胡');
    r = P('清炖牛肉丸面大');
    ok(r.ops[0].id === 'w02' && r.ops[0].spec === 'large', '清炖牛肉丸面全名优先');
    r = P('牛筋三兩牛肚二兩');
    ok(r.ops[0].id === 'c01' && r.ops[1].id === 'c02', '单字简称不截胡牛筋/牛肚');
    r = P('随便来点什么');
    ok(r.matched === false, '无简称误命中');
  }

  /* ── 购物车（离线环境）── */
  {
    const { x, appEl, els, handlers, toastEl } = makeEnv();
    await tick(); await tick();
    ok(x.S.offline === true, '离线降级');
    ok(appEl.innerHTML.includes('离线模式'), '离线横幅');
    ok(appEl.innerHTML.includes('六日限定') || !appEl.innerHTML.includes('清燉'), '平日隐藏限定（离线按本机星期）');
    x.addToCart('n02', 'large', 2);
    x.addToCart('n02', 'small', 1);
    ok(x.cartTotal() === 430 && x.cartCount() === 3, '大小碗合并计数 430/3件');
    x.addToCart('n02', 'large', 1);
    ok(x.S.cart.length === 2 && x.S.cart[0].qty === 3, '同规格合并');
    x.addToCart('v01', null, 2);
    ok(x.cartTotal() === 700, '总计 700（450+130+120）');
    /* 过磅弹窗 */
    x.onAct('add', { id: 'c01' });
    ok(x.S.modal && x.S.modal.type === 'weight', '牛筋弹重量窗');
    els['weight-in'] = { value: '3.5' };
    x.onAct('weight-ok', { id: 'c01' });
    ok(x.S.cart.some(l => l.id === 'c01' && l.weight === 3.5), '重量 3.5 入车');
    ok(x.cartTotal() === 875, '加牛筋 175 → 875');
    /* 数量步进 */
    const i = x.S.cart.findIndex(l => l.id === 'v01');
    x.onAct('inc', { i: String(i) });
    ok(x.S.cart[i].qty === 3, 'inc');
    x.onAct('dec', { i: String(i) });
    x.onAct('dec', { i: String(i) });
    x.onAct('dec', { i: String(i) });
    ok(!x.S.cart.some(l => l.id === 'v01'), 'dec 到 0 移除');
    /* 渲染 */
    x.render();
    ok(appEl.innerHTML.includes('购物车') && appEl.innerHTML.includes('$'), '渲染购物车');
    /* 离线结帐 */
    els['note'] = { value: 'A3桌' };
    await x.checkout();
    ok(x.S.modal && x.S.modal.type === 'receipt' && x.S.modal.data.offline === true, '离线结帐本地收据');
    ok(x.S.cart.length === 0, '结帐后清空');
    x.render();
    ok(appEl.innerHTML.includes('離線單'), '收据标注离线');
    /* 列印 */
    x.onAct('print', {});
    /* 语音文字输入 */
    els['voice-text'] = { value: '牛肉麵大碗兩碗、燙青菜一份' };
    x.onAct('voice-send', {});
    ok(x.S.cart.length === 2 && x.cartTotal() === 360, '语音文字下单 360');
    /* 无法辨识提示 */
    x.applyVoice('随便来点什么');
    ok(toastEl.textContent.includes('听不懂'), '听不懂提示');
    /* 过磅语音缺重量 → 弹窗 */
    x.applyVoice('牛筋');
    ok(x.S.modal && x.S.modal.type === 'weight', '语音牛筋缺重量弹窗');
    x.onAct('modal-close', {});
    /* v1.3.0 简称直点 + 简称表 */
    x.applyVoice('牛大兩碗滷蛋三個');
    ok(x.S.cart.length === 3 && x.cartTotal() === 705, '简称下单合并 705');
    x.onAct('voice-help', {});
    ok(x.S.modal && x.S.modal.type === 'voicehelp', '简称表弹窗');
    ok(appEl.innerHTML.includes('语音简称表') && appEl.innerHTML.includes('陽春'), '简称表渲染');
    x.onAct('modal-close', {});
    /* 点击委托 */
    handlers.click({ target: { closest: () => ({ dataset: { act: 'clear' } }) } });
    ok(x.S.cart.length === 0, '委托清空');
  }

  /* ── 在线结帐 + 管理台（fetch 桩）── */
  {
    const calls = [];
    const fetchImpl = async (url, opts) => {
      calls.push({ url, opts });
      const j = o => ({ ok: true, status: 200, json: async () => o });
      if (url === '/api/menu') return menuResponse();
      if (url === '/api/order') {
        const body = JSON.parse(opts.body);
        const total = body.items.reduce((s, r) => {
          const it = MENU.ITEMS.find(i => i.id === r.id);
          if (it.mode === 'weight') return s + Math.round(it.price * r.weight * r.qty);
          if (it.mode === 'size') return s + (r.spec === 'small' ? it.small : it.large) * r.qty;
          return s + (it.daily ? 60 : it.price) * r.qty;
        }, 0);
        return j({ ok: true, id: 1, no: '20261227-001', total, date: '2026-12-27',
          lines: body.items.map(r => ({ name: MENU.ITEMS.find(i => i.id === r.id).name, spec: r.spec || '', qty: r.qty, weight: r.weight || 0, lineTotal: 0 })) });
      }
      if (url === '/api/admin/login') return j({ ok: true });
      if (url.startsWith('/api/admin/stats')) return j({ date: '2026-12-27', orders: 1, revenue: 430, servedCount: 0, avgServeMin: null, items: [{ item_id: 'n02', name: '牛肉麵', units: 3, liang: 0, amount: 430, lines: 1 }] });
      if (url.startsWith('/api/admin/orders')) return j({ date: '2026-12-27', orders: [] });
      if (url.startsWith('/api/admin/veg-history')) return j({ items: [{ date: '2026-12-27', price: 75 }] });
      if (url.startsWith('/api/admin/trend')) return j({ date: '2026-12-27', days: [{ date: '2026-12-27', orders: 1, revenue: 430 }] });
      if (url.startsWith('/api/admin/monthly')) return j({ month: '2026-12', days: [], orders: 1, revenue: 430, avgServeMin: null, prev: { month: '2026-11', orders: 0, revenue: 0 }, mom: { orders: null, revenue: null } });
      if (url === '/api/admin/menu') return j({ categories: MENU.CATEGORIES, items: MENU.ITEMS.map(i => ({ ...i, custom: false, hidden: false, deleted: false, overridden: false })) });
      if (url.startsWith('/api/admin/menu/')) return j({ ok: true, id: 'x01' });
      if (url === '/api/admin/audit') return j({ items: [] });
      if (url.startsWith('/api/admin/veg-price')) return j({ ok: true, date: '2026-12-27', price: JSON.parse(opts.body).price });
      if (url === '/api/admin/logout') return j({ ok: true });
      return { ok: false, status: 404, json: async () => ({ error: 'not found' }) };
    };
    const { x, appEl, els } = makeEnv(fetchImpl);
    await tick(); await tick();
    ok(x.S.offline === false && x.S.weekend === true, '在线菜单载入（周日）');
    ok(x.visibleItems().length === 42, '周末 42 项可见');
    x.render();
    ok(appEl.innerHTML.includes('六日限定供应中'), '周末徽章');
    ok(appEl.innerHTML.includes('清燉') || appEl.innerHTML.includes('六日限定'), '限定分类可见');
    /* 在线结帐 */
    x.addToCart('n02', 'large', 2);
    x.addToCart('n02', 'small', 1);
    els['note'] = { value: '' };
    await x.checkout();
    ok(x.S.modal.type === 'receipt' && x.S.modal.data.no === '20261227-001' && x.S.modal.data.total === 430, '在线结帐收据');
    const orderCall = calls.find(c => c.url === '/api/order');
    ok(orderCall && !JSON.stringify(orderCall.opts.body).includes('price'), '客户端不传价格（权威计价）');
    /* 管理台 */
    els['admin-pw'] = { value: 'pw12345678' };
    await x.onAct('login-ok', {});
    await tick(); await tick();
    ok(x.S.admin === true && x.S.modal.type === 'admin', '登入管理台');
    ok(x.S.adminData && x.S.adminData.stats.revenue === 430, '统计载入');
    x.render();
    ok(appEl.innerHTML.includes('营业统计') && appEl.innerHTML.includes('牛肉麵'), '统计渲染');
    ok(appEl.innerHTML.includes('燙青菜每日调价'), '调价区渲染');
    /* 调价 */
    els['veg-in'] = { value: '75' };
    await x.onAct('veg-save', {});
    await tick(); await tick();
    ok(x.S.vegPrice === 75, '调价生效 75');
    x.addToCart('v01', null, 2);
    ok(x.cartTotal() === 150, '调价后购物车 150');
    x.render();
    ok(appEl.innerHTML.includes('今日 $75'), '头部今日价徽章');
    /* 登出 */
    await x.onAct('logout', {});
    ok(x.S.admin === false, '登出');
  }

  /* ── 订单看板（多单同时显示）── */
  {
    const boardData = {
      date: '2026-12-27', count: 3, pending: 2, served: 1,
      orders: [
        { no: '20261227-001', at: '2026-12-27T02:00:00.000Z', total: 430, note: 'A3桌', served: false, servedAt: '', items: [{ name: '牛肉麵', spec: 'large', qty: 2 }, { name: '牛肉麵', spec: 'small', qty: 1 }] },
        { no: '20261227-002', at: '2026-12-27T02:05:00.000Z', total: 175, note: '', served: false, servedAt: '', items: [{ name: '牛筋', spec: 'weight', qty: 1, weight: 3.5 }] },
        { no: '20261227-003', at: '2026-12-27T02:01:00.000Z', total: 120, note: '', served: true, servedAt: '2026-12-27T02:10:00.000Z', items: [{ name: '燙青菜', spec: '', qty: 2 }] },
      ],
    };
    const calls = [];
    const fetchImpl = async (url, opts) => {
      calls.push({ url, opts });
      const j = o => ({ ok: true, status: 200, json: async () => o });
      if (url === '/api/menu') return menuResponse();
      if (url === '/api/board') return j(JSON.parse(JSON.stringify(boardData)));
      if (url === '/api/admin/serve') {
        const b = JSON.parse(opts.body);
        const o = boardData.orders.find(v => v.no === b.no);
        o.served = b.served; o.servedAt = b.served ? '2026-12-27T03:00:00.000Z' : '';
        boardData.pending = boardData.orders.filter(v => !v.served).length;
        boardData.served = boardData.orders.filter(v => v.served).length;
        return j({ ok: true });
      }
      return { ok: false, status: 404, json: async () => ({ error: 'not found' }) };
    };
    const { x, appEl } = makeEnv(fetchImpl);
    await tick(); await tick();
    x.openBoard();
    await tick(); await tick();
    ok(x.S.modal.type === 'board' && x.S.board, '看板开启载入');
    ok(x.S.boardTimer != null, '自动更新计时器启动');
    const h = appEl.innerHTML;
    ok(h.includes('20261227-001') && h.includes('20261227-002') && h.includes('20261227-003'), '三张订单同时显示');
    ok(h.includes('待处理') && h.includes('已出餐'), '状态徽章');
    ok(h.includes('A3桌') && h.includes('3.5兩'), '备注与过磅明细');
    ok(!h.includes('data-act="serve"'), '未登入无出餐按钮');
    ok(!h.includes(' fresh"'), '首次开启不全量高亮');
    /* 新单高亮 */
    boardData.orders.push({ no: '20261227-004', at: '2026-12-27T02:20:00.000Z', total: 60, note: '', served: false, servedAt: '', items: [{ name: '燙青菜', spec: '', qty: 1 }] });
    boardData.count = 4; boardData.pending = 3;
    await x.boardRefresh();
    ok(appEl.innerHTML.includes(' fresh"') && appEl.innerHTML.includes('20261227-004'), '新单高亮');
    /* 管理员出餐 */
    x.S.admin = true;
    await x.onAct('serve', { no: '20261227-001', served: '1' });
    await tick();
    const serveCall = calls.find(c => c.url === '/api/admin/serve');
    ok(serveCall && JSON.parse(serveCall.opts.body).served === true, '出餐 API 调用');
    ok(appEl.innerHTML.includes('撤销出餐'), '登入后出餐按钮');
    /* 关闭清理 */
    x.onAct('modal-close', {});
    ok(x.S.boardTimer === null && x.S.modal === null, '关闭停计时器');
  }

  /* ── v1.2.0：深浅色主题 ── */
  {
    const env1 = makeEnv();
    await tick(); await tick();
    ok(env1.x.S.theme === 'light', '默认浅色');
    env1.x.toggleTheme();
    ok(env1.x.S.theme === 'dark' && env1.docEl.attrs['data-theme'] === 'dark', '切换深色');
    ok(env1.store.order_theme === 'dark', '主题持久化');
    const env2 = makeEnv(undefined, { store: env1.store });
    await tick(); await tick();
    ok(env2.x.S.theme === 'dark', '新会话恢复深色');
    const env3 = makeEnv(undefined, { dark: true });
    await tick(); await tick();
    ok(env3.x.S.theme === 'dark', '跟随系统深色偏好');
  }

  /* ── v1.2.0：购物车持久化 ── */
  {
    const env1 = makeEnv();
    await tick(); await tick();
    env1.x.addToCart('n02', 'large', 2);
    env1.x.addToCart('c01', null, 1, 3.5);
    env1.x.render();
    ok(env1.store.order_cart && JSON.parse(env1.store.order_cart).lines.length === 2, '购物车写入 localStorage');
    const env2 = makeEnv(undefined, { store: env1.store });
    await tick(); await tick();
    ok(env2.x.S.cart.length === 2 && env2.x.cartTotal() === 475, '跨会话恢复购物车 475');
    env1.store.order_cart = JSON.stringify({ date: 'x', lines: [{ id: 'c01', spec: '', qty: 1, weight: 0 }, { id: 'zzz', qty: 1 }, { id: 'v01', qty: 2 }] });
    const env3 = makeEnv(undefined, { store: env1.store });
    await tick(); await tick();
    ok(env3.x.S.cart.length === 1 && env3.x.S.cart[0].id === 'v01', '恢复时过滤无效行');
  }

  /* ── v1.2.0：防重复结帐 ── */
  {
    let orderCalls = 0, release;
    const gate = new Promise(r => { release = r; });
    const fetchImpl = async url => {
      const j = o => ({ ok: true, status: 200, json: async () => o });
      if (url === '/api/menu') return menuResponse();
      if (url === '/api/order') { orderCalls++; await gate; return j({ ok: true, id: 1, no: '20261227-001', total: 150, date: '2026-12-27', lines: [] }); }
      return { ok: false, status: 404, json: async () => ({ error: 'nf' }) };
    };
    const { x } = makeEnv(fetchImpl);
    await tick(); await tick();
    x.addToCart('n02', 'large', 1);
    const p1 = x.checkout();
    const p2 = x.checkout();
    ok(x.S.checking === true, '结帐中锁定');
    release();
    await p1; await p2;
    ok(orderCalls === 1, '并发结帐只发一次');
    ok(x.S.checking === false, '结帐锁释放');
  }

  /* ── v1.2.0：看板提示音/超时警示/全屏/深链 ── */
  {
    const old = new Date(Date.now() - 12 * 60000).toISOString();
    const boardData = {
      date: '2026-12-27', count: 1, pending: 1, served: 0,
      orders: [{ no: '20261227-001', at: old, total: 150, note: '', served: false, servedAt: '', items: [{ name: '牛肉麵', spec: 'large', qty: 1 }] }],
    };
    const fetchImpl = async url => {
      const j = o => ({ ok: true, status: 200, json: async () => o });
      if (url === '/api/menu') return menuResponse();
      if (url === '/api/board') return j(JSON.parse(JSON.stringify(boardData)));
      return { ok: false, status: 404, json: async () => ({ error: 'nf' }) };
    };
    const env = makeEnv(fetchImpl);
    await tick(); await tick();
    env.x.openBoard();
    await tick(); await tick();
    ok(env.appEl.innerHTML.includes(' late"') && env.appEl.innerHTML.includes('⚠️'), '超 10 分钟超时警示');
    ok(env.state.chimes === 0, '首次开启不响铃');
    boardData.orders.push({ no: '20261227-002', at: new Date().toISOString(), total: 60, note: '', served: false, servedAt: '', items: [{ name: '燙青菜', spec: '', qty: 1 }] });
    boardData.count = 2; boardData.pending = 2;
    await env.x.boardRefresh();
    ok(env.state.chimes >= 2, '新单提示音');
    env.x.toggleBoardSound();
    ok(env.store.order_board_sound === '0', '提示音开关持久化');
    const before = env.state.chimes;
    boardData.orders.push({ no: '20261227-003', at: new Date().toISOString(), total: 60, note: '', served: false, servedAt: '', items: [{ name: '燙青菜', spec: '', qty: 1 }] });
    boardData.count = 3; boardData.pending = 3;
    await env.x.boardRefresh();
    ok(env.state.chimes === before, '关闭提示音后不响');
    env.x.onAct('board-fullscreen', {});
    ok(env.state.fullscreen === 1, '全屏调用');
    env.x.onAct('modal-close', {});
    const env2 = makeEnv(fetchImpl, { search: '?board=1' });
    await tick(); await tick(); await tick();
    ok(env2.x.S.modal && env2.x.S.modal.type === 'board', '?board=1 深链自动开看板');
    env2.x.onAct('modal-close', {});
  }

  /* ── v1.2.0：管理台日期查询/趋势/出餐效率/订单导出 ── */
  {
    const calls = [];
    const fetchImpl = async url => {
      calls.push(url);
      const j = o => ({ ok: true, status: 200, json: async () => o });
      if (url === '/api/menu') return menuResponse();
      if (url.startsWith('/api/admin/login')) return j({ ok: true });
      if (url.startsWith('/api/admin/stats')) return j({ date: '2026-12-26', orders: 2, revenue: 300, servedCount: 2, avgServeMin: 6.5, items: [] });
      if (url.startsWith('/api/admin/orders')) return j({ orders: [] });
      if (url.startsWith('/api/admin/veg-history')) return j({ items: [] });
      if (url.startsWith('/api/admin/trend')) return j({ days: [{ date: '2026-12-26', orders: 2, revenue: 300 }] });
      if (url.startsWith('/api/admin/monthly')) return j({ month: '2026-12', days: [], orders: 2, revenue: 300, avgServeMin: 6.5, prev: { month: '2026-11', orders: 0, revenue: 0 }, mom: { orders: null, revenue: null } });
      if (url.startsWith('/api/admin/menu')) return j({ categories: MENU.CATEGORIES, items: MENU.ITEMS.map(i => ({ ...i, custom: false, hidden: false, deleted: false, overridden: false })) });
      if (url === '/api/admin/audit') return j({ items: [] });
      return { ok: false, status: 404, json: async () => ({ error: 'nf' }) };
    };
    const env = makeEnv(fetchImpl);
    await tick(); await tick();
    env.els['admin-pw'] = { value: 'pw12345678' };
    await env.x.onAct('login-ok', {});
    await tick(); await tick();
    ok(env.x.S.adminData && env.x.S.adminData.trend.length === 1, '趋势载入');
    ok(env.appEl.innerHTML.includes('<svg') && env.appEl.innerHTML.includes('平均出餐'), '趋势 SVG+出餐效率渲染');
    env.els['admin-date'] = { value: '2026-12-26' };
    await env.x.onAct('admin-date-ok', {});
    await tick(); await tick();
    ok(calls.some(u => u.includes('/api/admin/stats?date=2026-12-26')), '日期查询参数');
    ok(env.x.S.adminDate === '2026-12-26', '日期状态');
    env.x.onAct('export-orders', {});
    ok(env.state.opened.some(u => u.includes('/api/admin/export-orders?date=2026-12-26')), '订单明细导出链接');
    ok(env.x.trendSvg([{ date: '2026-12-27', orders: 0, revenue: 0 }]).includes('<svg'), '零营收趋势可渲染');
  }

  /* ── v1.4.0：店名/多彩排版/彩色列印收據/菜單管理 ── */
  {
    ok(html.includes('老葉牛肉麵') && !html.includes('老饕'), '店名改版 老葉牛肉麵');
    ok(html.includes('--c-noodle') && html.includes('--c-dumpling') && html.includes('--c-side'), '七分类色彩变量');
    ok(html.includes('print-color-adjust:exact') && html.includes('@page'), '列印彩色保留+页边距');
    /* 离线彩色收据 */
    const off = makeEnv();
    await tick(); await tick();
    off.x.addToCart('n02', 'large', 2);
    off.x.addToCart('v01', null, 1);
    await off.x.checkout();
    off.x.render();
    ok(off.appEl.innerHTML.includes('老葉牛肉麵') && off.appEl.innerHTML.includes('BEEF NOODLES'), '收据品牌抬头');
    ok(off.appEl.innerHTML.includes('謝謝光臨'), '收据谢词');
    ok(off.appEl.innerHTML.includes('var(--c-noodle)') && off.appEl.innerHTML.includes('var(--c-veg)'), '收据品项分类着色');
    /* 在线管理台 + 菜单管理 */
    let menuItems = MENU.ITEMS.map(i => ({ ...i, custom: false, hidden: false, deleted: false, overridden: false }));
    let frontItems = MENU.ITEMS;
    const calls = [];
    const fetchImpl = async (url, opts) => {
      calls.push({ url, body: opts && opts.body ? JSON.parse(opts.body) : null });
      const j = o => ({ ok: true, status: 200, json: async () => o });
      if (url === '/api/menu') return { ok: true, status: 200, json: async () => ({ shop: MENU.SHOP, version: 1, categories: MENU.CATEGORIES, items: frontItems, today: '2026-12-27', weekday: 0, weekend: true, vegPrice: 60 }) };
      if (url === '/api/admin/login') return j({ ok: true });
      if (url.startsWith('/api/admin/stats')) return j({ date: '2026-12-27', orders: 0, revenue: 0, servedCount: 0, avgServeMin: null, items: [] });
      if (url.startsWith('/api/admin/orders')) return j({ orders: [] });
      if (url.startsWith('/api/admin/veg-history')) return j({ items: [] });
      if (url.startsWith('/api/admin/trend')) return j({ days: [] });
      if (url.startsWith('/api/admin/monthly')) return j({ month: '2026-12', days: [], orders: 0, revenue: 0, avgServeMin: null, prev: { month: '2026-11', orders: 0, revenue: 0 }, mom: { orders: null, revenue: null } });
      if (url === '/api/admin/menu') return j({ categories: MENU.CATEGORIES, items: menuItems.map(i => ({ ...i })) });
      if (url.startsWith('/api/admin/menu/')) return j({ ok: true, id: 'x01' });
      if (url === '/api/admin/audit') return j({ items: [] });
      return { ok: false, status: 404, json: async () => ({ error: 'nf' }) };
    };
    const env = makeEnv(fetchImpl);
    await tick(); await tick();
    env.x.render();
    ok(env.appEl.innerHTML.includes('var(--c-noodle)') && env.appEl.innerHTML.includes('var(--c-weekend)'), '页签/卡片分类着色');
    env.x.addToCart('n02', 'large', 1);
    env.x.render();
    ok(env.appEl.innerHTML.includes('class="dot"'), '购物车分类色点');
    env.els['admin-pw'] = { value: 'pw12345678' };
    await env.x.onAct('login-ok', {});
    await tick(); await tick();
    env.x.render();
    ok(env.appEl.innerHTML.includes('菜單管理') && env.appEl.innerHTML.includes('新增品項'), '菜单管理区渲染');
    ok(env.appEl.innerHTML.includes('mp-n02-large') && env.appEl.innerHTML.includes('mp-n02-small') && env.appEl.innerHTML.includes('mp-c01-price'), '改价输入框（size 双栏/each 单栏）');
    ok(env.appEl.innerHTML.includes('每日調價優先'), '燙青菜每日调价优先提示');
    /* 存價：size 双栏一次提交 */
    env.els['mp-n02-large'] = { value: '160' };
    env.els['mp-n02-small'] = { value: '140' };
    await env.x.onAct('menu-price', { id: 'n02' });
    await tick(); await tick();
    const priceCalls = calls.filter(c => c.url === '/api/admin/menu/price');
    ok(priceCalls.length === 2 && priceCalls[0].body.field === 'large' && priceCalls[0].body.price === 160 && priceCalls[1].body.field === 'small' && priceCalls[1].body.price === 140, '存價 large+small 两笔');
    ok(env.toastEl.textContent.includes('已更新'), '存價成功提示');
    /* 非法价格拦截（客户端先行） */
    const before = calls.length;
    env.els['mp-n02-large'] = { value: '75.5' };
    await env.x.onAct('menu-price', { id: 'n02' });
    ok(calls.length === before && env.toastEl.textContent.includes('0~9999'), '非法价格不发请求');
    /* 隱藏/顯示 */
    await env.x.onAct('menu-hide', { id: 'c03', hidden: '1' });
    await tick(); await tick();
    const hideCall = calls.find(c => c.url === '/api/admin/menu/hide');
    ok(hideCall && hideCall.body.id === 'c03' && hideCall.body.hidden === true, '隱藏请求');
    /* 新增：单价模式 */
    env.els['mi-name'] = { value: '測試紅油抄手' };
    env.els['mi-cat'] = { value: 'side' };
    env.els['mi-mode'] = { value: 'each' };
    env.els['mi-weekend'] = { checked: false };
    env.els['mi-price'] = { value: '80' };
    env.els['mi-unit'] = { value: '碗' };
    await env.x.onAct('menu-add', {});
    await tick(); await tick();
    const addCall = calls.find(c => c.url === '/api/admin/menu/add');
    ok(addCall && addCall.body.name === '測試紅油抄手' && addCall.body.mode === 'each' && addCall.body.price === 80 && addCall.body.unit === '碗', '新增单价品项请求');
    /* 新增：大小碗模式 */
    env.els['mi-name'] = { value: '測試拌麵' };
    env.els['mi-mode'] = { value: 'size' };
    env.els['mi-large'] = { value: '90' };
    env.els['mi-small'] = { value: '70' };
    await env.x.onAct('menu-add', {});
    await tick(); await tick();
    const addCalls = calls.filter(c => c.url === '/api/admin/menu/add');
    ok(addCalls.length === 2 && addCalls[1].body.large === 90 && addCalls[1].body.small === 70 && addCalls[1].body.price === undefined, '新增大小碗品项请求');
    /* 自訂品项上前台：徽章 + 语音全名可点 */
    frontItems = [...MENU.ITEMS, { id: 'x01', cat: 'side', name: '測試紅油抄手', mode: 'each', price: 80, unit: '碗', custom: true }];
    await env.x.loadMenu();
    env.x.S.tab = 'side';
    env.x.render();
    ok(env.x.visibleItems().length === 43 && env.appEl.innerHTML.includes('tagnew'), '自訂品项上新+「新」徽章');
    env.x.applyVoice('測試紅油抄手兩份');
    ok(env.x.S.cart.some(l => l.id === 'x01' && l.qty === 2), '自訂品项语音全名可点');
    /* 隱藏/已刪渲染 + 恢復 */
    menuItems = menuItems.map(i => i.id === 'c03' ? { ...i, hidden: true } : i)
      .concat([{ id: 'x01', cat: 'side', name: '測試紅油抄手', mode: 'each', price: 80, unit: '碗', custom: true, deleted: true, hidden: false, overridden: false }]);
    await env.x.adminRefresh();
    env.x.render();
    ok(env.appEl.innerHTML.includes('已隱藏') && env.appEl.innerHTML.includes('mhid'), '隱藏行标记');
    ok(env.appEl.innerHTML.includes('已刪除的自訂品項') && env.appEl.innerHTML.includes('↩ 恢復'), '已删自訂项恢复区');
    await env.x.onAct('menu-del', { id: 'x01' });
    await tick(); await tick();
    ok(calls.some(c => c.url === '/api/admin/menu/delete' && c.body.id === 'x01'), '刪除请求');
    await env.x.onAct('menu-restore', { id: 'x01' });
    await tick(); await tick();
    ok(calls.some(c => c.url === '/api/admin/menu/restore' && c.body.id === 'x01'), '恢復请求');
  }

  /* ── v1.5.0：看板出餐筛选/时间顺序排序/时间显示 ── */
  {
    const boardData = {
      date: '2026-12-27', count: 3, pending: 2, served: 1,
      orders: [
        { no: '20261227-001', at: '2026-12-27T02:00:00.000Z', total: 150, note: '', served: false, servedAt: '', items: [{ name: '牛肉麵', spec: 'large', qty: 1 }] },
        { no: '20261227-002', at: '2026-12-27T02:10:00.000Z', total: 60, note: '', served: false, servedAt: '', items: [{ name: '燙青菜', spec: '', qty: 1 }] },
        { no: '20261227-003', at: '2026-12-27T02:05:00.000Z', total: 120, note: '', served: true, servedAt: '2026-12-27T02:20:00.000Z', items: [{ name: '牛筋', spec: 'weight', qty: 1, weight: 2 }] },
      ],
    };
    const fetchImpl = async url => {
      const j = o => ({ ok: true, status: 200, json: async () => o });
      if (url === '/api/menu') return menuResponse();
      if (url === '/api/board') return j(JSON.parse(JSON.stringify(boardData)));
      return { ok: false, status: 404, json: async () => ({ error: 'nf' }) };
    };
    const env = makeEnv(fetchImpl);
    await tick(); await tick();
    env.x.openBoard();
    await tick(); await tick();
    ok(env.appEl.innerHTML.includes('bfilter') && env.appEl.innerHTML.includes('data-act="board-sort"'), '筛选 tabs+排序按钮渲染');
    ok(env.appEl.innerHTML.includes('data-filter="pending"') && env.appEl.innerHTML.includes('data-filter="served"'), '出餐筛选选项（待处理/已出餐）');
    ok(env.x.S.boardSort === 'status' && env.x.S.boardFilter === 'all', '默认待处理优先+全部');
    let html = env.appEl.innerHTML;
    ok(html.indexOf('20261227-001') < html.indexOf('20261227-003'), '待处理优先：待处理在前');
    ok(html.includes('✅ 02:20'), '已出餐卡显示出餐时间');
    ok(html.includes('🕐 02:00'), '建立时间显示');
    env.x.onAct('board-sort', {});
    ok(env.x.S.boardSort === 'time' && env.store.order_board_sort === 'time', '时间顺序切换+持久化');
    html = env.appEl.innerHTML;
    ok(html.indexOf('20261227-001') < html.indexOf('20261227-003') && html.indexOf('20261227-003') < html.indexOf('20261227-002'), '时间顺序按建立时间升序');
    ok(html.includes('bseq') && html.includes('#1') && html.includes('#3'), '时间顺序序号徽章');
    ok(html.includes('按建立时间排序'), '时间排序提示');
    env.x.onAct('board-filter', { filter: 'pending' });
    html = env.appEl.innerHTML;
    ok(html.includes('20261227-001') && html.includes('20261227-002') && !html.includes('20261227-003'), '待处理筛选排除已出餐');
    ok(env.x.S.boardFilter === 'pending', '待处理筛选状态');
    env.x.onAct('board-filter', { filter: 'served' });
    html = env.appEl.innerHTML;
    ok(html.includes('20261227-003') && !html.includes('20261227-001'), '已出餐筛选');
    env.x.onAct('board-filter', { filter: 'all' });
    ok(env.x.S.boardFilter === 'all' && env.appEl.innerHTML.includes('20261227-001'), '全部筛选恢复');
    const env2 = makeEnv(fetchImpl, { store: env.store });
    await tick(); await tick();
    env2.x.openBoard();
    await tick(); await tick();
    ok(env2.x.S.boardSort === 'time', '排序偏好跨会话继承');
    ok(env2.x.S.boardFilter === 'all', '开看板重置筛选为全部');
    env2.x.onAct('board-sort', {});
    ok(env2.x.S.boardSort === 'status' && env2.store.order_board_sort === 'status', '切回待处理优先持久化');
    env.x.onAct('modal-close', {});
    env2.x.onAct('modal-close', {});
  }

  /* ── v1.6.0：备注快选 chips + 备注持久 ── */
  {
    const env = makeEnv();
    await tick(); await tick();
    env.x.render();
    ok(env.appEl.innerHTML.includes('nchips') && env.appEl.innerHTML.includes('不加蔥') && env.appEl.innerHTML.includes('外帶'), '备注 chips 渲染');
    env.x.onAct('note-chip', { chip: '外帶' });
    ok(env.x.S.noteVal === '外帶', 'chip 点选带入备注');
    env.x.onAct('note-chip', { chip: '小辣' });
    ok(env.x.S.noteVal === '外帶 小辣', '多 chip 空格串联');
    ok(env.appEl.innerHTML.includes('data-chip="外帶"') && /class="on" data-act="note-chip" data-chip="外帶"/.test(env.appEl.innerHTML), '选中 chip 高亮');
    env.x.onAct('note-chip', { chip: '外帶' });
    ok(env.x.S.noteVal === '小辣', '再点取消 chip');
    env.handlers.input({ target: { id: 'note', value: 'A3桌 小辣' } });
    ok(env.x.S.noteVal === 'A3桌 小辣', '手输备注同步状态');
    env.x.render();
    ok(env.appEl.innerHTML.includes('value="A3桌 小辣"'), '重渲染保留备注（修复原 value="" 丢失）');
    env.x.addToCart('n02', 'large', 1);
    await env.x.checkout();
    ok(env.x.S.noteVal === '' && env.x.S.cart.length === 0, '结帐后备注清空');
  }

  /* ── v1.6.0：单号进度查询 + 收据追踪 + ?no= 深链 ── */
  {
    const statusData = {
      '20261227-001': { no: '20261227-001', date: '2026-12-27', at: '2026-12-27T02:00:00.000Z', total: 150, note: 'A3桌', served: false, servedAt: '', ahead: 2, items: [{ name: '牛肉麵', spec: 'large', qty: 1 }] },
      '20261227-003': { no: '20261227-003', date: '2026-12-27', at: '2026-12-27T02:05:00.000Z', total: 120, note: '', served: true, servedAt: '2026-12-27T02:20:00.000Z', ahead: 0, items: [{ name: '牛丸湯', spec: '', qty: 1 }] },
    };
    const fetchImpl = async url => {
      const j = o => ({ ok: true, status: 200, json: async () => o });
      if (url === '/api/menu') return menuResponse();
      if (url.startsWith('/api/order-status')) {
        const no = decodeURIComponent(url.split('no=')[1] || '');
        if (statusData[no]) return j(statusData[no]);
        return { ok: false, status: 404, json: async () => ({ error: '查无此单（或已作废）' }) };
      }
      return { ok: false, status: 404, json: async () => ({ error: 'nf' }) };
    };
    const env = makeEnv(fetchImpl);
    await tick(); await tick();
    env.x.openLookup('');
    ok(env.x.S.modal.type === 'lookup' && env.appEl.innerHTML.includes('查单'), '查单弹窗');
    env.els['lookup-no'] = { value: 'bad-no' };
    await env.x.onAct('lookup-ok', {});
    ok(env.toastEl.textContent.includes('YYYYMMDD-NNN') && env.x.S.lookup === null, '非法单号客户端拦截');
    env.els['lookup-no'] = { value: '20261227-001' };
    await env.x.onAct('lookup-ok', {});
    ok(env.x.S.lookup && env.x.S.lookup.data.ahead === 2, '查单载入 ahead');
    ok(env.appEl.innerHTML.includes('前面 2 单') && env.appEl.innerHTML.includes('A3桌'), '待处理进度+排队显示');
    await env.x.onAct('lookup-refresh', { no: '20261227-003' });
    ok(env.appEl.innerHTML.includes('✅ 02:20') && env.appEl.innerHTML.includes('✅ 已出餐'), '已出餐查单显示出餐时间');
    await env.x.onAct('lookup-refresh', { no: '20261227-999' });
    ok(env.x.S.lookup.err && env.appEl.innerHTML.includes('查无此单'), '查无此单提示');
    env.x.onAct('modal-close', {});
    /* 收据追踪按钮+链接 */
    env.x.S.modal = { type: 'receipt', data: { no: '20261227-001', date: '2026-12-27', total: 150, lines: [{ name: '牛肉麵', spec: 'large', qty: 1, lineTotal: 150 }] } };
    env.x.render();
    ok(env.appEl.innerHTML.includes('追踪进度') && env.appEl.innerHTML.includes('/?no=20261227-001'), '收据追踪按钮+查询链接');
    env.x.S.modal = { type: 'receipt', data: { offline: true, date: '2026-12-27', total: 150, lines: [{ name: '牛肉麵', spec: 'large', qty: 1, lineTotal: 150 }] } };
    env.x.render();
    ok(!env.appEl.innerHTML.includes('追踪进度'), '离线单无追踪（未入库）');
    env.x.onAct('modal-close', {});
    /* ?no= 深链 */
    const env2 = makeEnv(fetchImpl, { search: '?no=20261227-001' });
    await tick(); await tick(); await tick();
    ok(env2.x.S.modal && env2.x.S.modal.type === 'lookup' && env2.x.S.lookup && env2.x.S.lookup.data.no === '20261227-001', '?no= 深链自动查单');
    env2.x.onAct('modal-close', {});
    const env3 = makeEnv(fetchImpl, { search: '?lookup=1' });
    await tick(); await tick();
    ok(env3.x.S.modal && env3.x.S.modal.type === 'lookup' && env3.x.S.lookup === null, '?lookup=1 开空白查单');
    env3.x.onAct('modal-close', {});
  }

  /* ── v1.6.0：批量出餐 + 厨房大字 + SSE 即时推送 ── */
  {
    const boardData = {
      date: '2026-12-27', count: 3, pending: 2, served: 1,
      orders: [
        { no: '20261227-001', at: '2026-12-27T02:00:00.000Z', total: 150, note: '', served: false, servedAt: '', items: [{ name: '牛肉麵', spec: 'large', qty: 1 }] },
        { no: '20261227-002', at: '2026-12-27T02:10:00.000Z', total: 60, note: '', served: false, servedAt: '', items: [{ name: '燙青菜', spec: '', qty: 1 }] },
        { no: '20261227-003', at: '2026-12-27T02:05:00.000Z', total: 120, note: '', served: true, servedAt: '2026-12-27T02:20:00.000Z', items: [{ name: '牛丸湯', spec: '', qty: 1 }] },
      ],
    };
    const sync = () => {
      boardData.count = boardData.orders.length;
      boardData.pending = boardData.orders.filter(o => !o.served).length;
      boardData.served = boardData.orders.filter(o => o.served).length;
    };
    const calls = [];
    const fetchImpl = async (url, opts) => {
      calls.push({ url, body: opts && opts.body ? JSON.parse(opts.body) : null });
      const j = o => ({ ok: true, status: 200, json: async () => o });
      if (url === '/api/menu') return menuResponse();
      if (url === '/api/board') return j(JSON.parse(JSON.stringify(boardData)));
      if (url === '/api/admin/serve-batch') {
        const b = JSON.parse(opts.body);
        let changed = 0;
        for (const no of b.nos) {
          const o = boardData.orders.find(v => v.no === no);
          if (o) { o.served = b.served !== false; o.servedAt = o.served ? '2026-12-27T03:00:00.000Z' : ''; changed++; }
        }
        sync();
        return j({ ok: true, changed, requested: b.nos.length });
      }
      return { ok: false, status: 404, json: async () => ({ error: 'nf' }) };
    };
    const env = makeEnv(fetchImpl);
    await tick(); await tick();
    env.x.openBoard();
    await tick(); await tick();
    ok(env.state.es.length === 1 && env.state.es[0].url === '/api/board/stream', '开看板建立 SSE 连线');
    const es = env.state.es[0];
    es.open();
    ok(env.x.S.boardLive === true && env.appEl.innerHTML.includes('📡 即时推送'), 'SSE 连线徽章');
    /* SSE 推送新单：即时渲染+高亮+响铃（同步更新 fetch 桩状态，模拟服务端） */
    boardData.orders.push({ no: '20261227-004', at: '2026-12-27T02:30:00.000Z', total: 15, note: '', served: false, servedAt: '', items: [{ name: '滷蛋', spec: '', qty: 1 }] });
    sync();
    es.emit(JSON.parse(JSON.stringify(boardData)));
    ok(env.x.S.board.count === 4 && env.appEl.innerHTML.includes('20261227-004') && env.appEl.innerHTML.includes(' fresh"'), 'SSE 新单即时渲染+高亮');
    ok(env.state.chimes >= 2, 'SSE 新单响铃');
    /* 未登入无选取/批量 */
    ok(!env.appEl.innerHTML.includes('bchk') && !env.appEl.innerHTML.includes('serve-all'), '未登入无批量出餐 UI');
    /* 管理员：勾选+批量 */
    env.x.S.admin = true;
    env.x.render();
    ok((env.appEl.innerHTML.match(/class="bchk"/g) || []).length === 3, '待处理卡勾选框（已出餐无）');
    ok(env.appEl.innerHTML.includes('serve-all') && env.appEl.innerHTML.includes('全部出餐 (3)'), '全部出餐按钮含待处理数');
    ok(/data-act="serve-sel" disabled/.test(env.appEl.innerHTML), '未选取时出餐选取禁用');
    env.x.onAct('board-sel', { no: '20261227-001' });
    env.x.onAct('board-sel', { no: '20261227-002' });
    ok(env.x.S.boardSel.length === 2 && env.appEl.innerHTML.includes('出餐选取 (2)'), '勾选计数');
    env.x.onAct('board-sel', { no: '20261227-001' });
    ok(env.x.S.boardSel.length === 1 && env.x.S.boardSel[0] === '20261227-002', '再点取消勾选');
    await env.x.onAct('serve-sel', {});
    await tick();
    const batchCall = calls.find(c => c.url === '/api/admin/serve-batch');
    ok(batchCall && batchCall.body.nos.length === 1 && batchCall.body.nos[0] === '20261227-002' && batchCall.body.served === true, '出餐选取 API');
    ok(env.x.S.boardSel.length === 0 && env.x.S.board.pending === 2, '批量后清空选取+计数更新');
    /* 全部出餐（confirm 闸门） */
    await env.x.onAct('serve-all', {});
    await tick();
    ok(env.state.confirms === 1, '全部出餐确认门');
    ok(env.x.S.board.pending === 0 && env.x.S.board.served === 4, '全部出餐生效');
    ok(/data-act="serve-all" disabled/.test(env.appEl.innerHTML), '无待处理时全部出餐禁用');
    /* 厨房大字循环+持久化 */
    env.x.onAct('board-font', {});
    ok(env.x.S.boardFont === 1 && env.store.order_board_font === '1' && env.appEl.innerHTML.includes('bfont-1') && env.appEl.innerHTML.includes('字级 130%'), '大字 130%');
    env.x.onAct('board-font', {});
    ok(env.x.S.boardFont === 2 && env.appEl.innerHTML.includes('bfont-2'), '大字 160%');
    env.x.onAct('board-font', {});
    ok(env.x.S.boardFont === 0 && !env.appEl.innerHTML.includes('bfont-'), '字级循环回 100%');
    env.x.onAct('board-font', {});
    const env2 = makeEnv(fetchImpl, { store: env.store });
    await tick(); await tick();
    env2.x.openBoard();
    await tick(); await tick();
    ok(env2.x.S.boardFont === 1, '字级偏好跨会话继承');
    /* 关闭清理 SSE */
    env.x.onAct('modal-close', {});
    ok(es.closed === true && env.x.S.boardES === null && env.x.S.boardLive === false, '关闭断开 SSE');
    env2.x.onAct('modal-close', {});
    ok(env2.state.es[0].closed === true, '第二会话关闭同样断线');
  }

  /* ── v1.6.0：PWA 静态标记 ── */
  {
    ok(html.includes('rel="manifest"') && html.includes('/manifest.webmanifest'), 'HTML manifest 链接');
    ok(html.includes("navigator.serviceWorker.register('/sw.js')"), 'SW 注册（http(s) 守卫）');
    ok(html.includes('theme-color') && html.includes('apple-touch-icon'), 'theme-color+apple 图标');
    const sw = fs.readFileSync(path.join(__dirname, 'pwa', 'sw.js'), 'utf8');
    ok(sw.includes("startsWith('/api/')") && sw.includes('order-shell-'), 'sw API 直通+版本缓存');
    const mf = JSON.parse(fs.readFileSync(path.join(__dirname, 'pwa', 'manifest.webmanifest'), 'utf8'));
    ok(mf.icons.length === 3 && mf.shortcuts.some(s => s.url === '/?board=1') && mf.shortcuts.some(s => s.url === '/?lookup=1'), 'manifest 图标+快捷方式');
    const png = fs.readFileSync(path.join(__dirname, 'pwa', 'icons', 'icon-192.png'));
    ok(png[0] === 0x89 && png[1] === 0x50, '图标 PNG 魔数');
  }

  /* ── v1.7.0：熱銷榜/時段分布/操作審計/初始密碼提醒 ── */
  {
    ok(html.includes('熱銷排行 TOP 10') && html.includes('時段分布') && html.includes('操作審計'), '管理台三新区块标记');
    ok(html.includes('仍在使用初始密碼'), '初始密码横幅标记');
    const hourly = Array.from({ length: 24 }, (_, h) => ({ h, orders: h === 12 ? 3 : h === 18 ? 5 : 0, revenue: h === 12 ? 300 : h === 18 ? 620 : 0 }));
    const stats17 = {
      date: '2026-12-27', orders: 8, revenue: 920, servedCount: 6, avgServeMin: 4.2, mustChange: true, hourly,
      items: [
        { item_id: 'n02', name: '牛肉麵', units: 5, liang: 0, amount: 700, lines: 3 },
        { item_id: 'c01', name: '牛筋', units: 0, liang: 4.4, amount: 220, lines: 2 },
      ],
    };
    const auditItems = [
      { at: '2026-12-27T04:30:00.000Z', action: '批量出餐', detail: '3/3 筆', ip: '127.0.0.1' },
      { at: '2026-12-27T04:20:00.000Z', action: '改價', detail: '牛肉麵 large → $150', ip: '127.0.0.1' },
    ];
    const calls = [];
    const fetchImpl = async (url, opts) => {
      calls.push({ url, body: opts && opts.body ? JSON.parse(opts.body) : null });
      const j = o => ({ ok: true, status: 200, json: async () => o });
      if (url === '/api/menu') return menuResponse();
      if (url === '/api/admin/login') return j({ ok: true, mustChange: true });
      if (url.startsWith('/api/admin/stats')) return j(stats17);
      if (url.startsWith('/api/admin/orders')) return j({ orders: [] });
      if (url.startsWith('/api/admin/veg-history')) return j({ items: [] });
      if (url.startsWith('/api/admin/trend')) return j({ days: [] });
      if (url.startsWith('/api/admin/monthly')) return j({ month: '2026-12', days: [], orders: 0, revenue: 0, avgServeMin: null, prev: { month: '2026-11', orders: 0, revenue: 0 }, mom: { orders: null, revenue: null } });
      if (url === '/api/admin/menu') return j({ categories: MENU.CATEGORIES, items: MENU.ITEMS.map(i => ({ ...i, custom: false, hidden: false, deleted: false, overridden: false })) });
      if (url === '/api/admin/audit') return j({ items: auditItems });
      if (url === '/api/admin/password') return j({ ok: true });
      return { ok: false, status: 404, json: async () => ({ error: 'nf' }) };
    };
    const env = makeEnv(fetchImpl);
    await tick(); await tick();
    env.els['admin-pw'] = { value: 'pw12345678' };
    await env.x.onAct('login-ok', {});
    await tick(); await tick();
    ok(env.x.S.mustChange === true, '登入带初始密码旗标');
    ok(env.appEl.innerHTML.includes('仍在使用初始密碼'), '初始密码横幅渲染');
    ok(env.toastEl.textContent.includes('初始密碼'), '登入提醒 toast');
    ok(env.x.S.adminData.audit.length === 2, '审计载入');
    ok(env.appEl.innerHTML.includes('操作審計') && env.appEl.innerHTML.includes('批量出餐') && env.appEl.innerHTML.includes('127.0.0.1'), '审计表渲染');
    ok(env.appEl.innerHTML.includes('熱銷排行 TOP 10') && env.appEl.innerHTML.includes('🥇') && env.appEl.innerHTML.includes('🥈'), '熱銷榜奖牌');
    ok(env.appEl.innerHTML.includes('4.4 兩'), '过磅品项两数入榜');
    ok(env.appEl.innerHTML.includes('時段分布') && env.appEl.innerHTML.includes('每小時時段訂單分布'), '時段分布 SVG');
    const svg = env.x.hourlySvg(hourly);
    ok(svg.includes('<svg') && (svg.match(/<rect/g) || []).length === 24, '24 柱时段图');
    ok(env.x.hourlySvg(Array.from({ length: 24 }, (_, h) => ({ h, orders: 0, revenue: 0 }))).includes('<svg'), '零资料时段图可渲染');
    /* 改密解除提醒 */
    env.els['new-pw'] = { value: 'brand-new-pw-9' };
    await env.x.onAct('pw-save', {});
    await tick();
    ok(env.x.S.mustChange === false && !env.appEl.innerHTML.includes('仍在使用初始密碼'), '改密后横幅解除');
    ok(calls.some(c => c.url === '/api/admin/password' && c.body.password === 'brand-new-pw-9'), '改密请求');
    /* adminRefresh 同步 mustChange（服务端已改密场景） */
    stats17.mustChange = false;
    env.x.S.mustChange = true;
    await env.x.adminRefresh();
    ok(env.x.S.mustChange === false, 'adminRefresh 同步 mustChange');
    ok(calls.some(c => c.url === '/api/admin/audit'), '审计纳入管理台并行刷新');
  }

  /* ── v1.8.0：收据 QR 码（零依赖编码 + jsQR 解码回读）── */
  {
    const { x } = makeEnv();
    await tick();
    const jctx = { self: {}, window: {} };
    vm.createContext(jctx);
    vm.runInContext(fs.readFileSync(path.join(__dirname, 'tools', 'jsqr.js'), 'utf8'), jctx);
    const jsQR = jctx.self.jsQR;
    const decode = m => {
      const n = m.length, q = 4, scale = 4, W = (n + q * 2) * scale;
      const data = new Uint8ClampedArray(W * W * 4).fill(255);
      for (let y = 0; y < n; y++) for (let xx = 0; xx < n; xx++) {
        if (!m[y][xx]) continue;
        for (let dy = 0; dy < scale; dy++) for (let dx = 0; dx < scale; dx++) {
          const px = ((y + q) * scale + dy) * W + (xx + q) * scale + dx;
          data[px * 4] = data[px * 4 + 1] = data[px * 4 + 2] = 0;
        }
      }
      return jsQR(data, W, W);
    };
    const url = x.orderUrl('20261227-001');
    ok(url === 'https://order.zzurvanaes.info/?no=20261227-001', 'orderUrl 公网 origin');
    const m = x.qrMatrix(url);
    ok(m && m.length === 29, '订单 URL v3 矩阵');
    const d = decode(m);
    ok(d && d.data === url, 'jsQR 解码回读一致');
    ok(x.qrMatrix('E'.repeat(107)) === null, '超容量回传 null');
    const cjkUrl = url + '&桌=A3';
    const dc = decode(x.qrMatrix(cjkUrl));
    ok(dc && dc.data === cjkUrl, 'UTF-8 CJK 解码');
    const svg = x.qrSvg(url, 96);
    ok(svg.includes('<svg') && svg.includes('width="96"') && svg.includes('viewBox="0 0 37 37"'), 'qrSvg 形状');
  }

  /* ── v1.8.0：桌号 / 再来一单 / 取餐通知 / 售罄 UI / 收据 ETA+QR ── */
  {
    let frontItems = MENU.ITEMS.map(i => ({ ...i }));
    const boardData = { date: '2026-12-27', count: 1, pending: 1, served: 0, orders: [
      { no: '20261227-001', at: '2026-12-27T02:00:00.000Z', total: 300, note: '', table: 'A3', served: false, servedAt: '', items: [{ name: '牛肉麵', spec: 'large', qty: 2 }] },
    ] };
    const calls = [];
    const fetchImpl = async (url, opts) => {
      calls.push({ url, body: opts && opts.body ? JSON.parse(opts.body) : null });
      const j = o => ({ ok: true, status: 200, json: async () => o });
      if (url === '/api/menu') return { ok: true, status: 200, json: async () => ({ shop: MENU.SHOP, version: 1, categories: MENU.CATEGORIES, items: frontItems, today: '2026-12-27', weekday: 0, weekend: true, vegPrice: 60 }) };
      if (url === '/api/order') {
        const b = JSON.parse(opts.body);
        return j({ ok: true, id: 1, no: '20261227-001', total: 300, date: '2026-12-27', table: b.table || '', ahead: 1, etaMin: 8, lines: [{ name: '牛肉麵', spec: 'large', qty: 2, lineTotal: 300 }] });
      }
      if (url === '/api/board') return j(JSON.parse(JSON.stringify(boardData)));
      return { ok: false, status: 404, json: async () => ({ error: 'nf' }) };
    };
    const env = makeEnv(fetchImpl, { notify: true });
    await tick(); await tick();
    /* 桌号输入 + 持久化 */
    env.x.render();
    ok(env.appEl.innerHTML.includes('id="table-no"'), '桌号输入框渲染');
    env.handlers.input({ target: { id: 'table-no', value: 'A3' } });
    ok(env.x.S.tableVal === 'A3' && env.store.order_table === 'A3', '桌号同步+持久化');
    /* 结帐：桌号送出 + 收据 QR/ETA */
    env.x.addToCart('n02', 'large', 2);
    env.els['note'] = { value: '' };
    env.els['table-no'] = { value: 'A3' };
    await env.x.checkout();
    const oc = calls.find(c => c.url === '/api/order');
    ok(oc && oc.body.table === 'A3', '结帐送出桌号');
    ok(env.x.S.modal.type === 'receipt' && env.x.S.modal.data.table === 'A3', '收据含桌号');
    env.x.render();
    let h = env.appEl.innerHTML;
    ok(h.includes('桌號 A3') && h.includes('预计等待约 8 分钟') && h.includes('前面 1 单'), '收据桌号+ETA');
    ok(h.includes('rqrwrap') && h.includes('掃碼查訂單進度') && h.includes('<svg'), '收据 QR 渲染');
    ok(h.includes('data-act="pickup-notify"'), '取餐通知按钮');
    /* 历史自动记录 + 自动订阅 */
    const hist = env.x.loadHistory();
    ok(hist.length === 1 && hist[0].no === '20261227-001' && hist[0].table === 'A3' && hist[0].lines[0].id === 'n02', '历史纪录写入');
    ok(env.state.es.length === 1 && env.x.S.myES, '自动订阅自己的单 SSE');
    /* 取餐通知：出餐推送 → 横幅+响铃+浏览器通知 */
    env.store.order_pickup_notify = '1';
    boardData.orders[0].served = true; boardData.orders[0].servedAt = '2026-12-27T02:10:00.000Z';
    boardData.pending = 0; boardData.served = 1;
    env.state.es[0].emit(JSON.parse(JSON.stringify(boardData)));
    ok(env.x.S.pickup === '20261227-001' && env.appEl.innerHTML.includes('已出餐，请至柜台取餐'), '取餐横幅');
    ok(env.state.chimes >= 1 && env.state.notifs.length === 1, '取餐响铃+浏览器通知');
    env.state.es[0].emit(JSON.parse(JSON.stringify(boardData)));
    ok(env.state.notifs.length === 1, '同单不重复通知');
    env.x.onAct('pickup-close', {});
    ok(env.x.S.pickup === null && !env.appEl.innerHTML.includes('已出餐，请至柜台取餐'), '横幅可关闭');
    /* 通知开关 */
    await env.x.onAct('pickup-notify', {});
    ok(env.store.order_pickup_notify === '0', '通知开关关');
    await env.x.onAct('pickup-notify', {});
    ok(env.store.order_pickup_notify === '1', '通知开关开（granted）');
    /* 再来一单 */
    env.x.onAct('history-open', {});
    ok(env.x.S.modal.type === 'history' && env.appEl.innerHTML.includes('20261227-001') && env.appEl.innerHTML.includes('data-act="reorder"'), '历史弹窗');
    env.x.onAct('reorder', { no: '20261227-001' });
    ok(env.x.S.cart.length === 1 && env.x.cartTotal() === 300 && env.x.S.modal === null, '再来一单重加购物车');
    env.x.onAct('reorder', { no: '20990101-001' });
    ok(env.toastEl.textContent.includes('找不到'), '未知单再来一单提示');
    /* 售罄：前台灰显+拒点+再来一单跳过 */
    frontItems = frontItems.map(i => i.id === 'c03' ? { ...i, soldOut: true } : i);
    await env.x.loadMenu();
    env.x.S.tab = 'side';
    env.x.render();
    ok(env.appEl.innerHTML.includes(' soldout"') && env.appEl.innerHTML.includes('今日售完'), '售罄卡灰显+徽章');
    ok(env.x.addToCart('c03', null, 1) === false && env.toastEl.textContent.includes('售完'), '售罄品项拒点');
    env.x.saveHistoryEntry({ no: '20261227-002', date: '2026-12-27', total: 100 }, [{ id: 'c03', spec: '', qty: 1, weight: 0 }, { id: 'n02', spec: 'large', qty: 1, weight: 0 }], '');
    env.x.S.cart = [];
    env.x.reorder('20261227-002');
    ok(env.x.S.cart.length === 1 && env.x.S.cart[0].id === 'n02' && env.toastEl.textContent.includes('已跳过'), '再来一单跳过售罄');
    /* 离线收据无 QR */
    env.x.S.modal = { type: 'receipt', data: { offline: true, date: '2026-12-27', total: 150, lines: [{ name: '牛肉麵', spec: 'large', qty: 1, lineTotal: 150 }] } };
    env.x.render();
    ok(!env.appEl.innerHTML.includes('rqrwrap'), '离线收据无 QR');
    /* 桌号跨会话 */
    const env2 = makeEnv(fetchImpl, { store: env.store });
    await tick(); await tick();
    ok(env2.x.S.tableVal === 'A3', '桌号跨会话恢复');
    env2.x.stopMyWatch();
    env.x.stopMyWatch();
    env.x.onAct('modal-close', {});
  }

  /* ── v1.8.0：厨房语音播报 / 屏幕常亮 / TV 轮播 ── */
  {
    const boardData = { date: '2026-12-27', count: 2, pending: 2, served: 0, orders: [
      { no: '20261227-001', at: '2026-12-27T02:00:00.000Z', total: 150, note: '', table: 'A3', served: false, servedAt: '', items: [{ name: '牛肉麵', spec: 'large', qty: 1 }] },
      { no: '20261227-002', at: '2026-12-27T02:05:00.000Z', total: 60, note: '', table: '', served: false, servedAt: '', items: [{ name: '燙青菜', spec: '', qty: 1 }] },
    ] };
    let voiceMode = 'wav';
    const calls = [];
    const fetchImpl = async url => {
      calls.push(url);
      const j = o => ({ ok: true, status: 200, json: async () => o });
      if (url === '/api/menu') return menuResponse();
      if (url === '/api/board') return j(JSON.parse(JSON.stringify(boardData)));
      if (url.startsWith('/api/order-voice')) {
        if (voiceMode === 'wav') return { ok: true, status: 200, headers: { get: () => 'audio/wav' }, arrayBuffer: async () => new ArrayBuffer(8) };
        return { ok: false, status: 503, headers: { get: () => 'application/json' }, json: async () => ({ error: 'tts_unavailable' }) };
      }
      return { ok: false, status: 404, json: async () => ({ error: 'nf' }) };
    };
    const env = makeEnv(fetchImpl, { speech: true, audio: true, wake: true });
    await tick(); await tick();
    env.x.openBoard();
    await tick(); await tick();
    let h = env.appEl.innerHTML;
    ok(h.includes('data-act="board-voice"') && h.includes('data-act="board-wake"') && h.includes('data-act="board-tv"'), '播报/常亮/TV 按钮');
    ok(h.includes('🔊 播报开'), '播报默认开');
    ok(h.includes('🪑 A3'), '看板桌号显示');
    ok(env.state.audio === 0 && env.state.spoken.length === 0, '首次开启不播报');
    /* 新单 → MOSS wav 播报 */
    boardData.orders.push({ no: '20261227-003', at: '2026-12-27T02:10:00.000Z', total: 15, note: '', table: '', served: false, servedAt: '', items: [{ name: '滷蛋', spec: '', qty: 1 }] });
    boardData.count = 3; boardData.pending = 3;
    await env.x.boardRefresh();
    await tick(); await tick();
    ok(calls.some(u => u.startsWith('/api/order-voice?no=20261227-003')), '新单触发语音请求');
    ok(env.state.audio === 1 && env.state.spoken.length === 0, 'MOSS wav 播放（不走兜底）');
    /* MOSS 故障 → speechSynthesis 兜底 */
    voiceMode = 'fail';
    boardData.orders.push({ no: '20261227-004', at: '2026-12-27T02:12:00.000Z', total: 60, note: '', table: 'B2', served: false, servedAt: '', items: [{ name: '燙青菜', spec: '', qty: 1 }] });
    boardData.count = 4; boardData.pending = 4;
    await env.x.boardRefresh();
    await tick(); await tick();
    ok(env.state.spoken.length === 1 && env.state.spoken[0].includes('新訂單 004 號') && env.state.spoken[0].includes('桌號 B2'), '兜底语音读回含桌号');
    /* 静音 */
    env.x.onAct('board-voice', {});
    ok(env.x.S.boardVoice === false && env.store.order_board_voice === '0' && env.appEl.innerHTML.includes('🔇 播报关'), '播报开关关持久化');
    boardData.orders.push({ no: '20261227-005', at: '2026-12-27T02:15:00.000Z', total: 15, note: '', table: '', served: false, servedAt: '', items: [{ name: '滷蛋', spec: '', qty: 1 }] });
    boardData.count = 5; boardData.pending = 5;
    await env.x.boardRefresh();
    await tick();
    ok(env.state.spoken.length === 1 && env.state.audio === 1, '静音后不播报');
    /* 屏幕常亮 */
    await env.x.onAct('board-wake', {});
    ok(env.x.S.wakeOn === true && env.state.wake === 1, '常亮请求');
    await env.x.onAct('board-wake', {});
    ok(env.x.S.wakeOn === false && env.state.wake === 0, '常亮释放');
    /* TV 模式 */
    env.x.S.admin = true;
    env.x.onAct('board-tv', {});
    ok(env.x.S.boardTV === true && env.x.S.boardFilter === 'pending' && env.x.S.boardFont === 2 && env.x.S.tvTimer != null, 'TV 模式状态');
    ok(env.state.fullscreen === 1, 'TV 自动全屏');
    h = env.appEl.innerHTML;
    ok(h.includes(' btv"') && h.includes('tvfocus') && !h.includes('data-act="serve"') && !h.includes('bchk'), 'TV 大字聚焦+隐藏出餐控制');
    env.x.S.tvIdx = 1; env.x.render();
    const cards = env.appEl.innerHTML.split('bcard ');
    ok(cards[2] && cards[2].includes('tvfocus') && !cards[1].includes('tvfocus'), '轮播聚焦下一单');
    env.x.onAct('board-tv', {});
    ok(env.x.S.boardTV === false && env.x.S.tvTimer === null, '退出 TV 停轮播');
    env.x.onAct('modal-close', {});
    ok(env.x.S.tvTimer === null && env.x.S.boardTimer === null, '关闭清理');
  }

  /* ── v1.9.0：语音回读确认 / 连续聆听 ── */
  {
    const menuFetch = async url => url === '/api/menu' ? menuResponse() : { ok: false, status: 404, json: async () => ({ error: 'nf' }) };
    const env = makeEnv(menuFetch, { speech: true, rec: true });
    await tick(); await tick();
    ok(env.x.S.readback === true && env.x.S.micCont === false, '回读默认开/连续默认关');
    env.x.render();
    ok(env.appEl.innerHTML.includes('data-act="readback-toggle"') && env.appEl.innerHTML.includes('🔊 回读开'), '回读按钮渲染');
    ok(env.appEl.innerHTML.includes('data-act="mic-cont"') && env.appEl.innerHTML.includes('🎤 单句模式'), '连续聆听按钮渲染');
    env.x.applyVoice('牛大兩碗');
    ok(env.state.spoken.length === 1 && env.state.spoken[0].includes('已加入 1 項'), '语音回读加入结果');
    env.x.onAct('readback-toggle', {});
    ok(env.x.S.readback === false && env.store.order_readback === '0' && env.appEl.innerHTML.includes('🔇 回读关'), '回读关持久化');
    env.x.applyVoice('牛小一碗');
    ok(env.state.spoken.length === 1, '关闭后不回读');
    env.x.onAct('readback-toggle', {});
    ok(env.x.S.readback === true && env.store.order_readback === '1', '回读重开');
    /* 连续聆听模式 */
    env.x.onAct('mic-cont', {});
    ok(env.x.S.micCont === true && env.store.order_mic_cont === '1' && env.appEl.innerHTML.includes('🎙 连续聆听'), '连续模式开关持久化');
    env.x.onAct('mic', {});
    const rec = env.state.recs[0];
    ok(rec && rec.continuous === true && rec.started === 1 && env.x.S.recOn === true, '连续模式启动 recognition.continuous');
    /* results 累积只读新增（resultIndex），不重复入 cart */
    const r0 = { isFinal: true, 0: { transcript: '牛大一碗' } };
    rec.onresult({ resultIndex: 0, results: [r0] });
    ok(env.x.cartCount() === 4, '第一句入 cart（3+1）');
    const r1 = { isFinal: true, 0: { transcript: '花干一個' } };
    rec.onresult({ resultIndex: 1, results: [r0, r1] });
    ok(env.x.cartCount() === 5 && env.x.S.cart.length === 3, '累积 results 只计新增不重复');
    ok(env.x.S.voiceHint.includes('连续聆听'), '连续模式提示持续聆听');
    /* 浏览器自动断句 → 自动重开 */
    rec.onend();
    ok(rec.started === 2 && env.x.S.recOn === true, '连续模式 onend 自动重开');
    env.x.onAct('mic', {});
    ok(env.x.S.recOn === false && rec.started === 2, '按 ⏹ 停止不再重开');
    /* 单句模式：onend 即停 */
    env.x.onAct('mic-cont', {});
    env.x.onAct('mic', {});
    const rec2 = env.state.recs[1];
    ok(rec2.continuous === false, '单句模式 continuous=false');
    rec2.onend();
    ok(env.x.S.recOn === false && rec2.started === 1, '单句 onend 不重开');
    /* 跨会话持久化 */
    const env2 = makeEnv(menuFetch, { speech: true, store: { order_readback: '0', order_mic_cont: '1' } });
    await tick(); await tick();
    ok(env2.x.S.readback === false && env2.x.S.micCont === true, '回读/连续偏好跨会话恢复');
  }

  /* ── v1.9.0：营业时间横幅 / 客户端拦截 / biz-save ── */
  {
    const biz = { enabled: true, open: '11:00', close: '20:00', openNow: false };
    const calls = [];
    const fetchImpl = async (url, opts) => {
      calls.push({ url, body: opts && opts.body ? JSON.parse(opts.body) : null });
      const j = o => ({ ok: true, status: 200, json: async () => o });
      if (url === '/api/menu') return { ok: true, status: 200, json: async () => ({ shop: MENU.SHOP, version: 1, categories: MENU.CATEGORIES, items: MENU.ITEMS, today: '2026-12-27', weekday: 0, weekend: true, vegPrice: 60, biz: { ...biz } }) };
      if (url === '/api/order') return j({ ok: true, id: 1, no: '20261227-001', total: 15, date: '2026-12-27', lines: [] });
      if (url === '/api/admin/biz') return j({ ok: true, enabled: true, open: '09:00', close: '21:00', openNow: true });
      return { ok: false, status: 404, json: async () => ({ error: 'nf' }) };
    };
    const env = makeEnv(fetchImpl);
    await tick(); await tick();
    ok(env.x.S.biz && env.x.S.biz.openNow === false, 'menu biz 载入');
    ok(env.appEl.innerHTML.includes('closedbanner') && env.appEl.innerHTML.includes('目前休息中') && env.appEl.innerHTML.includes('11:00–20:00'), '休息中横幅');
    env.x.addToCart('c03', null, 1);
    env.x.render();
    ok(env.appEl.innerHTML.includes('🕒 休息中') && /data-act="checkout"[^>]*disabled/.test(env.appEl.innerHTML), '休息中结帐钮禁用');
    await env.x.checkout();
    ok(!calls.some(c => c.url === '/api/order') && env.toastEl.textContent.includes('休息中') && env.x.S.cart.length === 1, '客户端拦截不出网购物车保留');
    /* 到点开放（模拟 bizTick 翻转；窗口按当前时刻构造保证客户端预判一致） */
    const dn = new Date();
    const pad2 = n => String(n).padStart(2, '0');
    const hmNow = pad2(dn.getHours()) + ':' + pad2(dn.getMinutes());
    const dn2 = new Date(dn.getTime() + 60000);
    const hmNext = pad2(dn2.getHours()) + ':' + pad2(dn2.getMinutes());
    env.x.S.biz = { enabled: true, open: hmNow, close: hmNext, openNow: true };
    env.x.render();
    ok(!env.appEl.innerHTML.includes('closedbanner') && !/data-act="checkout"[^>]*disabled/.test(env.appEl.innerHTML), '开放后横幅消失可结帐');
    await env.x.checkout();
    ok(calls.some(c => c.url === '/api/order'), '开放后正常下单');
    /* bizOpenClient 纯函数（窗口按当前时刻构造） */
    ok(env.x.bizOpenClient() === true, '开放状态预判 true');
    env.x.S.biz = { enabled: false, open: '11:00', close: '20:00', openNow: true };
    ok(env.x.bizOpenClient() === true, '未启用恒 true');
    const closedWin = hmNow < '12:00' ? ['23:00', '23:30'] : ['00:00', '00:30'];
    env.x.S.biz = { enabled: true, open: closedWin[0], close: closedWin[1], openNow: false };
    ok(env.x.bizOpenClient() === false, '窗口外预判 false');
    env.x.S.biz = null;
    ok(env.x.bizOpenClient() === true, '离线无 biz 不拦截');
    /* biz-save */
    env.x.S.admin = true; env.x.S.modal = { type: 'admin' }; env.x.render();
    ok(env.appEl.innerHTML.includes('營業時間') && env.appEl.innerHTML.includes('data-act="biz-save"'), '营业时间设置区渲染');
    env.els['biz-on'] = { checked: true };
    env.els['biz-open'] = { value: '09:00' };
    env.els['biz-close'] = { value: '21:00' };
    await env.x.onAct('biz-save', {});
    const bc = calls.find(c => c.url === '/api/admin/biz');
    ok(bc && bc.body.enabled === true && bc.body.open === '09:00' && bc.body.close === '21:00', 'biz-save 请求体');
    ok(env.x.S.biz.open === '09:00' && env.x.S.biz.openNow === true && env.toastEl.textContent.includes('09:00–21:00'), 'biz-save 状态+toast');
  }

  /* ── v1.9.0：管理台月报 / 品项趋势 / 订单搜索 ── */
  {
    const trendDays = Array.from({ length: 30 }, (_, i) => ({ date: '2026-12-' + String(i + 1).padStart(2, '0'), units: i === 29 ? 5 : 1, liang: 0, amount: (i === 29 ? 5 : 1) * 150 }));
    const searchItems = [
      { id: 9, no: '20261227-009', date: '2026-12-27', total: 300, status: 'done', note: '搜索乙', items: [{ name: '牛肉麵', spec: 'large', qty: 2 }] },
      { id: 8, no: '20261227-008', date: '2026-12-27', total: 15, status: 'void', note: '', items: [{ name: '花干', spec: '', qty: 1 }] },
    ];
    const calls = [];
    const fetchImpl = async (url, opts) => {
      calls.push(url);
      const j = o => ({ ok: true, status: 200, json: async () => o });
      if (url === '/api/menu') return menuResponse();
      if (url === '/api/admin/login') return j({ ok: true });
      if (url.startsWith('/api/admin/stats')) return j({ date: '2026-12-27', orders: 3, revenue: 600, servedCount: 0, avgServeMin: null, items: [] });
      if (url.startsWith('/api/admin/orders')) return j({ orders: [] });
      if (url.startsWith('/api/admin/veg-history')) return j({ items: [] });
      if (url.startsWith('/api/admin/trend')) return j({ days: [] });
      if (url.startsWith('/api/admin/monthly')) {
        const m = (url.match(/month=(\d{4}-\d{2})/) || [])[1] || '2026-12';
        return j({ month: m, days: [{ date: m + '-27', orders: 3, revenue: 600 }], orders: 3, revenue: 600, avgServeMin: 4.2, prev: { month: '2026-11', orders: 2, revenue: 400 }, mom: { orders: 50, revenue: 50 } });
      }
      if (url.startsWith('/api/admin/item-trend')) return j({ id: 'n02', name: '牛肉麵', date: '2026-12-27', days: trendDays });
      if (url.startsWith('/api/admin/search')) return j({ q: 'x', items: searchItems });
      if (url === '/api/admin/menu') return j({ categories: MENU.CATEGORIES, items: MENU.ITEMS.map(i => ({ ...i, custom: false, hidden: false, deleted: false, overridden: false })) });
      if (url === '/api/admin/audit') return j({ items: [] });
      return { ok: false, status: 404, json: async () => ({ error: 'nf' }) };
    };
    const env = makeEnv(fetchImpl);
    await tick(); await tick();
    env.els['admin-pw'] = { value: 'pw12345678' };
    await env.x.onAct('login-ok', {});
    await tick(); await tick();
    ok(calls.some(u => u.includes('/api/admin/monthly?month=2026-12')), '月报纳入管理台并行刷新');
    let h = env.appEl.innerHTML;
    ok(h.includes('月報（2026-12）') && h.includes('上月（2026-11）'), '月报标题+上月');
    ok(h.includes('环比订单 +50%') && h.includes('环比营收 +50%'), '环比百分比');
    ok(h.includes('平均出餐 <b>4.2</b>'), '月平均出餐');
    ok(h.includes('2026-12-27') && h.includes('$600'), '月报日明细行');
    /* 月份查询 */
    env.els['admin-month'] = { value: '2026-11' };
    await env.x.onAct('monthly-ok', {});
    await tick(); await tick();
    ok(calls.some(u => u.includes('/api/admin/monthly?month=2026-11')) && env.appEl.innerHTML.includes('月報（2026-11）'), '月份查询');
    env.els['admin-month'] = { value: 'bad' };
    const nCalls = calls.length;
    env.x.onAct('monthly-ok', {});
    ok(calls.length === nCalls && env.toastEl.textContent.includes('请选择月份'), '非法月份拦截');
    /* 品项趋势 */
    ok(env.appEl.innerHTML.includes('品項 30 天趨勢') && env.appEl.innerHTML.includes('data-act="item-trend-load"'), '趋势区渲染');
    env.els['trend-item'] = { value: 'n02' };
    await env.x.onAct('item-trend-load', {});
    ok(calls.some(u => u.includes('/api/admin/item-trend?id=n02&date=')), '趋势请求带品项+日期');
    h = env.appEl.innerHTML;
    ok(h.includes('品項近30天銷售趨勢') && h.includes('近 30 天 34 份'), '趋势 SVG+合计');
    ok((env.x.itemTrendSvg(trendDays).match(/<rect/g) || []).length === 30, '趋势 30 柱');
    ok(env.x.itemTrendSvg(trendDays.map(d => ({ ...d, units: 0, amount: 0 }))).includes('<svg'), '零销量趋势可渲染');
    /* 订单搜索 */
    ok(env.appEl.innerHTML.includes('訂單全文搜索') && env.appEl.innerHTML.includes('data-act="search-ok"'), '搜索区渲染');
    env.els['search-q'] = { value: '搜索乙' };
    await env.x.onAct('search-ok', {});
    ok(calls.some(u => u.includes('/api/admin/search?q=' + encodeURIComponent('搜索乙'))), '搜索请求编码');
    h = env.appEl.innerHTML;
    ok(h.includes('20261227-009') && h.includes('📝搜索乙') && h.includes('20261227-008') && h.includes('已作废'), '搜索结果含备注+作废标记');
    ok(env.x.S.searchQ === '搜索乙', '搜索词状态保留');
    env.els['search-q'] = { value: '' };
    env.x.onAct('search-ok', {});
    ok(env.toastEl.textContent.includes('请输入搜索关键字'), '空搜索拦截');
    /* Enter 快捷搜索 */
    const before = calls.length;
    env.els['search-q'] = { id: 'search-q', value: '牛肉麵' };
    env.handlers.keydown({ key: 'Enter', target: env.els['search-q'] });
    await tick();
    ok(calls.length > before && calls[calls.length - 1].includes('/api/admin/search?q=' + encodeURIComponent('牛肉麵')), 'Enter 触发搜索');
    env.x.onAct('modal-close', {});
  }

  /* ── v2.0.0：i18n 词典形状 + 与后端多语资料一致 ── */
  {
    const { x } = makeEnv();
    const keys = Object.keys(x.I18N);
    ok(keys.length >= 110, 'i18n 词典 ≥110 键');
    ok(keys.every(k => Array.isArray(x.I18N[k]) && x.I18N[k].length === 4 && x.I18N[k].every(s => typeof s === 'string') && x.I18N[k][0].length > 0), '每键四语字串（tw 非空；词缀键允许空槽）');
    ok(x.LANGS.join(',') === 'tw,cn,en,ja', '四语顺序');
    ok(JSON.stringify(x.CAT_I18N) === JSON.stringify(MENU.CAT_I18N), '分类多语与后端一致');
    ok(JSON.stringify(x.UNIT_I18N) === JSON.stringify(MENU.UNIT_I18N), '单位多语与后端一致');
    ok(Object.keys(MENU.T2S).every(c => x.toSimp(c) === MENU.toSimp(c)), 'T2S 逐字与后端一致');
    ok(x.MENU_DATA.items.every(i => { const b = MENU.ITEMS.find(v => v.id === i.id); return b && i.en === b.en && i.ja === b.ja; }), '42 项 en/ja 与后端一致');
    const n02 = x.MENU_DATA.items.find(i => i.id === 'n02');
    x.S.lang = 'tw'; ok(x.itemName(n02) === '牛肉麵', 'tw 品名');
    x.S.lang = 'cn'; ok(x.itemName(n02) === '牛肉面', 'cn 品名简转');
    x.S.lang = 'en'; ok(x.itemName(n02) === 'Beef Noodles', 'en 品名');
    x.S.lang = 'ja'; ok(x.itemName(n02) === '牛肉麺', 'ja 品名');
    ok(x.itemName({ name: '自訂品項' }) === '自訂品項', '自订品项无 en/ja 回退基名');
    x.S.lang = 'cn'; ok(x.itemName({ name: '自訂牛肉麵' }) === '自訂牛肉面', '自订品项 cn 仍简转');
    x.S.lang = 'en'; ok(x.dispName('牛肉麵') === 'Beef Noodles', 'dispName 反查基名');
    ok(x.dispName('不存在的面') === '不存在的面', 'dispName 未知原样');
    ok(x.shopName() === 'Lao Ye Beef Noodles', 'en 店名');
    x.S.lang = 'ja'; ok(x.shopName() === '老葉牛肉麺', 'ja 店名');
    x.S.lang = 'tw'; ok(x.t('cart').includes('购物车') && x.t('不存在的键') === '不存在的键', 't 查询+未知键回退');
    x.S.lang = 'en'; ok(x.t('aheadPre') === '' && x.t('aheadSuf') === ' orders ahead', 'en 词缀空槽不回退繁中');
  }

  /* ── v2.0.0：四语切换渲染 + 持久化还原 ── */
  {
    const env = makeEnv();
    await tick(); await tick();
    const { x, appEl, store, docEl } = env;
    x.S.weekend = true;
    x.setLang('en');
    ok(appEl.innerHTML.includes('Cart') && appEl.innerHTML.includes('Beef Noodles') && appEl.innerHTML.includes('Weekend Specials'), 'en 介面+品名+分类');
    ok(docEl.lang === 'en' && store.order_lang === 'en', 'en lang 属性+持久化');
    x.setLang('cn');
    ok(appEl.innerHTML.includes('牛肉面') && appEl.innerHTML.includes('烫青菜'), 'cn 品名简转');
    ok(docEl.lang === 'zh-Hans', 'cn lang 属性');
    x.setLang('ja');
    ok(appEl.innerHTML.includes('カート') && appEl.innerHTML.includes('牛肉麺'), 'ja 介面+品名');
    ok(docEl.lang === 'ja', 'ja lang 属性');
    x.setLang('xx');
    ok(x.S.lang === 'tw' && docEl.lang === 'zh-Hant', '非法语言回退 tw');
    ok(appEl.innerHTML.includes('lang-sel') && appEl.innerHTML.includes('font-range') && appEl.innerHTML.includes('menu-q') && appEl.innerHTML.includes('pickup-at'), '语言/字号/搜索/预约控件');
    env.handlers.change({ target: { id: 'lang-sel', value: 'ja' } });
    ok(x.S.lang === 'ja', 'lang-sel change 切换');
    const env2 = makeEnv(undefined, { store: { order_lang: 'ja', order_font: '140' } });
    await tick(); await tick();
    ok(env2.x.S.lang === 'ja' && env2.x.S.font === 140 && env2.docEl.lang === 'ja', '跨会话还原语言+字号');
    const env3 = makeEnv(undefined, { store: { order_lang: 'xx', order_font: '999' } });
    await tick(); await tick();
    ok(env3.x.S.lang === 'tw' && env3.x.S.font === 100, '非法持久化值回退预设');
  }

  /* ── v2.0.0：菜单搜索 + 常点收藏 ── */
  {
    const env = makeEnv();
    await tick(); await tick();
    const { x, appEl } = env;
    x.S.weekend = true;
    ok(x.searchItems('') === null && x.searchItems('   ') === null, '空搜索回退分类模式');
    const beef = x.searchItems('beef');
    ok(beef.length >= 10 && beef.some(i => i.id === 'n02'), 'en 跨分类搜索 beef');
    ok(x.searchItems('BEEF').length === beef.length, '搜索大小写不敏感');
    ok(x.searchItems('牛肉面').some(i => i.id === 'n02'), '简中搜索');
    ok(x.searchItems('ワンタン').some(i => i.id === 'n10'), '日文搜索');
    ok(x.searchItems('zzzz').length === 0, '无结果空数组');
    x.S.menuQ = 'zzzz'; x.render();
    ok(appEl.innerHTML.includes(x.t('searchNone')), '无结果提示');
    x.S.menuQ = ''; x.S.tab = 'fav'; x.render();
    ok(appEl.innerHTML.includes(x.t('favEmpty')), '常点空提示');
    /* 历史统计常点：n02 共 3 份 > v01 2 份 */
    x.saveHistoryEntry({ no: '20261227-001', date: '2026-12-27', total: 450 }, [{ id: 'n02', spec: 'large', qty: 2 }, { id: 'v01', qty: 2 }], '');
    x.saveHistoryEntry({ no: '20261227-002', date: '2026-12-27', total: 150 }, [{ id: 'n02', spec: 'small', qty: 1 }], '');
    const fav = x.favItems();
    ok(fav.length === 2 && fav[0].id === 'n02' && fav[1].id === 'v01', '常点按累计份数排序');
    x.render();
    ok(appEl.innerHTML.includes('牛肉麵') && appEl.innerHTML.includes('燙青菜'), '常点页签渲染品项');
    x.S.tab = 'noodle'; x.S.menuQ = '';
    /* menu-q 输入：重绘后还原焦点 */
    let focused = 0;
    env.els['menu-q'] = { focus() { focused++; }, setSelectionRange() {} };
    env.handlers.input({ target: { id: 'menu-q', value: 'beef', selectionStart: 4 } });
    ok(x.S.menuQ === 'beef' && focused === 1, '搜索输入重绘+还原焦点');
    ok(appEl.innerHTML.includes('牛肉麵'), 'tw 搜索 en 词仍显示繁中品名');
  }

  /* ── v2.0.0：单品备注 + 预约取餐 + 取餐码收据 + 60 秒自取消 ── */
  {
    const calls = [];
    let cancelFail = false;
    const fetchImpl = async (url, opts) => {
      calls.push({ url, opts });
      const j = o => ({ ok: true, status: 200, json: async () => o });
      if (url === '/api/menu') return menuResponse();
      if (url === '/api/order') {
        const body = JSON.parse(opts.body);
        return j({ ok: true, id: 1, no: '20261227-001', total: 150, date: '2026-12-27', table: '', ahead: 0, etaMin: null,
          pick: '1234', pickup: body.pickup || '', cancelKey: 'secret-key-abc', cancelSec: 60,
          lines: body.items.map(r => ({ itemId: r.id, name: MENU.ITEMS.find(i => i.id === r.id).name, spec: r.spec || '', qty: r.qty, weight: r.weight || 0, lineTotal: 150, note: r.note || '' })) });
      }
      if (url === '/api/order-cancel') {
        if (cancelFail) return { ok: false, status: 400, json: async () => ({ error: '厨房已开始制作，无法自行取消，请洽店员' }) };
        return j({ ok: true, no: JSON.parse(opts.body).no });
      }
      if (url.startsWith('/api/order-status')) return { ok: false, status: 404, json: async () => ({ error: 'nf' }) };
      return { ok: false, status: 404, json: async () => ({ error: 'nf' }) };
    };
    const env = makeEnv(fetchImpl);
    await tick(); await tick();
    const { x, appEl, store, els } = env;
    x.addToCart('n02', 'large', 1);
    x.render();
    ok(appEl.innerHTML.includes('lnote-0') && appEl.innerHTML.includes('maxlength="20"'), '购物车单品备注输入框');
    env.handlers.input({ target: { id: 'lnote-0', value: '不加蔥' } });
    ok(x.S.cart[0].note === '不加蔥', '备注输入记状态');
    ok(JSON.parse(store.order_cart).lines[0].note === '不加蔥', '备注随购物车持久化');
    env.handlers.input({ target: { id: 'pickup-at', value: '18:30' } });
    ok(x.S.pickupVal === '18:30', '预约时间记状态');
    els['note'] = { value: '' };
    els['pickup-at'] = { value: '18:30' };
    await x.checkout();
    const oc = calls.find(c => c.url === '/api/order');
    const ob = JSON.parse(oc.opts.body);
    ok(ob.items[0].note === '不加蔥' && ob.pickup === '18:30', '结帐送出备注+预约');
    ok(x.S.modal.type === 'receipt' && x.S.modal.data.pick === '1234', '收据取餐码');
    ok(x.S.pickupVal === '', '结帐后预约清空');
    ok(appEl.innerHTML.includes('1234') && appEl.innerHTML.includes(x.t('pickLabel')), '收据取餐码大字');
    ok(appEl.innerHTML.includes('18:30'), '收据预约时间');
    ok(appEl.innerHTML.includes('〔不加蔥〕'), '收据单品备注');
    ok(appEl.innerHTML.includes('data-act="order-cancel"') && appEl.innerHTML.includes('secret-key-abc'), '60 秒取消按钮带钥匙');
    ok(appEl.innerHTML.includes('cancel-left'), '取消倒计时');
    ok(x.S.cancelInfo && x.S.cancelInfo.key === 'secret-key-abc' && x.S.cancelTimer != null, '取消钥匙仅存内存+计时器');
    ok(!JSON.stringify(store).includes('secret-key-abc'), '取消钥匙绝不写 localStorage');
    ok(env.toastEl.textContent.includes('🎫 1234'), '结帐 toast 含取餐码');
    /* 过期：收起按钮改提示 */
    x.S.cancelUntil = Date.now() - 1000; x.render();
    ok(!appEl.innerHTML.includes('data-act="order-cancel"') && appEl.innerHTML.includes(x.t('cancelGone')), '过期取消提示');
    /* 成功自取消 */
    x.S.cancelUntil = Date.now() + 30000;
    await x.onAct('order-cancel', { no: '20261227-001', key: 'secret-key-abc' });
    const cc = calls.find(c => c.url === '/api/order-cancel');
    ok(cc && JSON.parse(cc.opts.body).key === 'secret-key-abc', '取消 API 带钥匙');
    ok(x.S.modal.data.cancelled === true && x.S.cancelInfo === null && x.S.cancelTimer === null, '取消成功标记+清钥匙停表');
    ok(appEl.innerHTML.includes(x.t('cancelledTag')), '已取消标签');
    /* 厨房已开始：失败收起按钮 */
    cancelFail = true;
    x.S.modal.data.cancelled = false;
    x.startCancelWatch({ no: '20261227-002', cancelKey: 'k2', cancelSec: 60 });
    await x.cancelMyOrder('20261227-002', 'k2');
    ok(env.toastEl.textContent.includes('开始制作') && x.S.cancelUntil === 0 && x.S.cancelTimer === null, '取消失败收起按钮');
    x.onAct('modal-close', {});
    ok(x.S.cancelTimer === null, '关闭收据停取消计时');
    /* 备注跨会话恢复 */
    const env2 = makeEnv(undefined, { store: { order_cart: JSON.stringify({ date: 'x', lines: [{ id: 'n02', spec: 'large', qty: 1, weight: 0, note: '少辣'.repeat(15) }] }) } });
    await tick(); await tick();
    ok(env2.x.S.cart.length === 1 && env2.x.S.cart[0].note.length === 20, '恢复购物车备注截断 20');
  }

  /* ── v2.0.0：看板三态 + 叫号 + 小票 + 键盘快捷键 ── */
  {
    const boardData = {
      date: '2026-12-27', count: 3, pending: 2, served: 1,
      orders: [
        { no: '20261227-001', at: '2026-12-27T02:00:00.000Z', total: 300, table: 'A1', note: '', pick: '1234', pickup: '', preparing: false, served: false, servedAt: '', items: [{ name: '牛肉麵', spec: 'large', qty: 2, weight: 0, note: '不加蔥' }] },
        { no: '20261227-002', at: '2026-12-27T02:05:00.000Z', total: 150, table: '', note: '', pick: '5678', pickup: '18:30', preparing: true, served: false, servedAt: '', items: [{ name: '牛肉湯', spec: 'small', qty: 1, weight: 0, note: '' }] },
        { no: '20261227-003', at: '2026-12-27T01:00:00.000Z', total: 60, table: '', note: '', pick: '9012', pickup: '', preparing: false, served: true, servedAt: '2026-12-27T01:20:00.000Z', items: [{ name: '燙青菜', spec: '', qty: 1, weight: 0, note: '' }] },
      ],
    };
    const calls = [];
    let voiceOk = true;
    const fetchImpl = async (url, opts) => {
      calls.push({ url, opts });
      const j = o => ({ ok: true, status: 200, json: async () => o });
      if (url === '/api/menu') return menuResponse();
      if (url === '/api/board') return j(JSON.parse(JSON.stringify(boardData)));
      if (url === '/api/admin/prepare') {
        const b = JSON.parse(opts.body);
        boardData.orders.find(v => v.no === b.no).preparing = b.preparing;
        return j({ ok: true });
      }
      if (url === '/api/admin/serve') {
        const b = JSON.parse(opts.body);
        const o = boardData.orders.find(v => v.no === b.no);
        o.served = b.served; o.servedAt = b.served ? '2026-12-27T03:00:00.000Z' : '';
        return j({ ok: true });
      }
      if (url.startsWith('/api/order-voice')) {
        if (!voiceOk) return { ok: false, status: 503, headers: { get: () => 'application/json' }, json: async () => ({ error: 'tts_unavailable' }) };
        return { ok: true, status: 200, headers: { get: () => 'audio/wav' }, arrayBuffer: async () => new ArrayBuffer(8) };
      }
      return { ok: false, status: 404, json: async () => ({ error: 'nf' }) };
    };
    const env = makeEnv(fetchImpl, { audio: true, speech: true });
    await tick(); await tick();
    const { x, appEl, state } = env;
    x.S.admin = true;
    x.openBoard();
    await tick(); await tick();
    let h = appEl.innerHTML;
    ok(h.includes(x.t('startCook')) && h.includes(x.t('stopCook')), '三态按钮：开始/取消制作');
    ok(h.includes(x.t('making')) && h.includes('bcard making'), '制作中徽章+卡片样式');
    ok(h.includes('data-act="call-no"') && h.includes('data-act="ticket-print"'), '叫号+小票按钮');
    ok(h.includes('🎫 1234') && h.includes('🎫 5678'), '看板取餐码');
    ok(h.includes('預約 18:30'), '预约徽章');
    ok(h.includes('〔不加蔥〕'), '看板单品备注');
    ok(h.includes('↑↓'), '键盘快捷键提示');
    ok(x.S.boardList.length === 3 && x.S.boardKey === -1, 'boardList 捕获+初始未选');
    /* 三态操作 */
    await x.onAct('prepare', { no: '20261227-001', on: '1' });
    const pc = calls.find(c => c.url === '/api/admin/prepare');
    ok(pc && JSON.parse(pc.opts.body).preparing === true, '开始制作 API');
    ok(boardData.orders[0].preparing === true, '制作中状态更新');
    await x.onAct('prepare', { no: '20261227-001', on: '0' });
    ok(boardData.orders[0].preparing === false, '取消制作');
    /* 叫号：MOSS wav 优先 */
    const audio0 = state.audio;
    await x.onAct('call-no', { no: '20261227-001' });
    ok(calls.some(c => c.url === '/api/order-voice?no=20261227-001&call=1'), '叫号 call=1 请求');
    ok(state.audio === audio0 + 1, '叫号播放 wav');
    /* 叫号：故障 → speechSynthesis 兜底逐位读码 */
    voiceOk = false;
    await x.callNumber('20261227-001');
    ok(state.spoken.some(s => s.includes('取餐碼 1 2 3 4 號') && s.includes('請至櫃檯取餐')), '叫号兜底逐位朗读');
    /* 小票：品项恒中文（即使介面 en） */
    x.setLang('en');
    x.S.modal = { type: 'board' }; x.render();
    const printed0 = state.printed;
    x.printTicket('20261227-002');
    ok(state.printed === printed0 + 1, '小票触发列印');
    const tk = env.els['ticket-print'].innerHTML;
    ok(tk.includes('KITCHEN TICKET') && tk.includes('牛肉湯') && !tk.includes('Beef'), '小票品项恒中文');
    ok(tk.includes('🎫 5678') && tk.includes('預約 18:30') && tk.includes('TOTAL'), '小票取餐码+预约+合计');
    x.printTicket('20261227-001');
    ok(env.els['ticket-print'].innerHTML.includes('〔不加蔥〕'), '小票单品备注');
    x.setLang('tw');
    /* 键盘：↑↓ 循环选单 / Enter 出餐 / P 列印 */
    ok(x.boardKeyNav('ArrowDown') === true && x.S.boardKey === 0, '↓ 选第一单');
    ok(x.boardKeyNav('ArrowUp') === true && x.S.boardKey === 2, '↑ 环绕到末单');
    ok(x.boardKeyNav('ArrowDown') === true && x.S.boardKey === 0, '↓ 环绕回首单');
    ok(appEl.innerHTML.includes('bkeys'), '选中卡外框');
    const serveCalls0 = calls.filter(c => c.url === '/api/admin/serve').length;
    ok(x.boardKeyNav('Enter') === true, 'Enter 触发出餐');
    await tick();
    ok(calls.filter(c => c.url === '/api/admin/serve').length === serveCalls0 + 1, 'Enter 出餐 API');
    const printed1 = state.printed;
    ok(x.boardKeyNav('p') === true && state.printed === printed1 + 1, 'P 列印小票');
    ok(x.boardKeyNav('x') === false, '其他键不拦截');
    /* 全域 keydown：输入框聚焦不拦截 */
    let prevented = 0;
    env.handlers['doc:keydown']({ key: 'ArrowDown', target: { tagName: 'INPUT' }, preventDefault() { prevented++; } });
    ok(prevented === 0, '输入框聚焦不拦截');
    const key0 = x.S.boardKey;
    env.handlers['doc:keydown']({ key: 'ArrowDown', target: { tagName: 'DIV' }, preventDefault() { prevented++; } });
    ok(x.S.boardKey !== key0 && prevented === 1, '全域 ↓ 选单');
    x.S.boardTV = true;
    ok(x.boardKeyNav('ArrowDown') === false, 'TV 模式停用快捷键');
    x.S.boardTV = false; x.S.admin = false;
    ok(x.boardKeyNav('ArrowDown') === false, '未登入停用快捷键');
    x.onAct('modal-close', {});
  }

  /* ── v2.0.0：管理台备料建议 / 店家资讯 + footer/公告 ── */
  {
    const prepData = { date: '2026-12-27', basedOn: ['2026-12-20', '2026-12-13', '2026-12-06', '2026-11-29'], samples: 2,
      items: [{ id: 'n02', name: '牛肉麵', avgUnits: 4, avgLiang: 0, suggest: 5, suggestLiang: 0 }, { id: 'c01', name: '牛筋', avgUnits: 0, avgLiang: 2, suggest: 0, suggestLiang: 3 }] };
    const calls = [];
    const fetchImpl = async (url, opts) => {
      calls.push({ url, opts });
      const j = o => ({ ok: true, status: 200, json: async () => o });
      if (url === '/api/menu') {
        const m = menuResponse();
        const base = await m.json();
        return j({ ...base, shopInfo: { phone: '03-1234567', address: '某路1號', mapUrl: 'https://maps.example.com/x', notice: '今日公休' } });
      }
      if (url === '/api/admin/login') return j({ ok: true });
      if (url.startsWith('/api/admin/stats')) return j({ date: '2026-12-27', orders: 0, revenue: 0, servedCount: 0, avgServeMin: null, items: [] });
      if (url.startsWith('/api/admin/orders')) return j({ orders: [] });
      if (url.startsWith('/api/admin/veg-history')) return j({ items: [] });
      if (url.startsWith('/api/admin/trend')) return j({ days: [] });
      if (url.startsWith('/api/admin/monthly')) return j({ month: '2026-12', days: [], orders: 0, revenue: 0, avgServeMin: null, prev: { month: '2026-11', orders: 0, revenue: 0 }, mom: { orders: null, revenue: null } });
      if (url === '/api/admin/menu') return j({ categories: MENU.CATEGORIES, items: MENU.ITEMS.map(i => ({ ...i, custom: false, hidden: false, deleted: false, overridden: false })) });
      if (url === '/api/admin/audit') return j({ items: [] });
      if (url.startsWith('/api/admin/prep-advice')) return j(prepData);
      if (url === '/api/admin/shop') { const b = JSON.parse(opts.body); return j({ ok: true, phone: b.phone, address: b.address, mapUrl: b.mapUrl, notice: b.notice }); }
      return { ok: false, status: 404, json: async () => ({ error: 'nf' }) };
    };
    const env = makeEnv(fetchImpl);
    await tick(); await tick();
    const { x, appEl, els } = env;
    ok(x.S.shopInfo && x.S.shopInfo.phone === '03-1234567', 'loadMenu 载入店家资讯');
    let h = appEl.innerHTML;
    ok(h.includes('shopfoot') && h.includes('tel:03-1234567') && h.includes('某路1號') && h.includes('https://maps.example.com/x'), 'footer 电话/地址/地图');
    ok(h.includes('noticebar') && h.includes('今日公休'), '公告横幅');
    els['admin-pw'] = { value: 'pw12345678' };
    await x.onAct('login-ok', {});
    await tick(); await tick();
    h = appEl.innerHTML;
    ok(h.includes('data-act="prep-load"') && h.includes(x.t('prepT')), '备料建议区');
    ok(h.includes('shop-phone') && h.includes('shop-addr') && h.includes('shop-map') && h.includes('shop-notice') && h.includes('data-act="shop-save"'), '店家资讯表单');
    ok(h.includes('03-1234567'), '表单预填现值');
    await x.onAct('prep-load', {});
    ok(calls.some(c => c.url.includes('/api/admin/prep-advice?date=')), '备料请求带日期');
    ok(x.S.prepAdvice && x.S.prepAdvice.samples === 2, '备料结果载入');
    h = appEl.innerHTML;
    ok(h.includes('牛肉麵') && h.includes('5') && h.includes('3'), '备料表格品项+建议数');
    x.setLang('en');
    ok(appEl.innerHTML.includes('Beef Noodles'), '备料表品名随语系');
    x.setLang('tw');
    els['shop-phone'] = { value: '0900-000000' };
    els['shop-addr'] = { value: '新路2號' };
    els['shop-map'] = { value: 'https://maps.example.com/new' };
    els['shop-notice'] = { value: '春节休' };
    await x.onAct('shop-save', {});
    const sc = calls.find(c => c.url === '/api/admin/shop');
    ok(sc && JSON.parse(sc.opts.body).phone === '0900-000000', '店家资讯保存 API');
    ok(x.S.shopInfo.notice === '春节休' && x.S.shopInfo.address === '新路2號', '保存后状态更新');
    x.onAct('modal-close', {});
    ok(appEl.innerHTML.includes('春节休') && appEl.innerHTML.includes('新路2號'), 'footer/公告即时反映');
  }

  /* ── v2.0.0：无级字号 + OG/列印静态标记 ── */
  {
    const env = makeEnv();
    await tick(); await tick();
    const { x, store } = env;
    x.setFont(160);
    ok(x.S.font === 160 && store.order_font === '160', '字号 160 持久化');
    x.render();
    ok(env.appEl.innerHTML.includes('160%'), '字号徽章');
    x.setFont(50); ok(x.S.font === 80, '下限 80');
    x.setFont(999); ok(x.S.font === 160, '上限 160');
    x.setFont(115); ok(x.S.font === 120, '就近取 10 的倍数');
    env.handlers.input({ target: { id: 'font-range', value: '90' } });
    ok(x.S.font === 90, 'font-range 输入即时套用');
    x.setFont(100);
    ok(html.includes('og:title') && html.includes('og:description') && html.includes('og:site_name'), 'OG 元数据');
    ok(html.includes('#ticket-print') && html.includes('80mm'), '小票 80mm 列印样式');
    const sw = fs.readFileSync(path.join(__dirname, 'pwa', 'sw.js'), 'utf8');
    ok(sw.includes('order-shell-v2.0.0'), 'PWA 快取版本 v2.0.0');
  }

  console.log(`\n点餐系统无头 UI 测试：${pass} 通过 / ${fail} 失败`);
  process.exit(fail ? 1 : 0);
})().catch(e => { console.error('EXCEPTION', e); process.exit(1); });