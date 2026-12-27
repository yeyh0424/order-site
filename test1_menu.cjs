/* 第1部分验证：菜单资料建档 */
'use strict';
const { SHOP, CATEGORIES, ITEMS, ALIASES, menuForDay, lineTotal, T2S, toSimp, CAT_I18N, UNIT_I18N } = require('./menu-data.cjs');

let pass = 0, fail = 0;
function ok(cond, msg) {
  if (cond) { pass++; }
  else { fail++; console.error('FAIL:', msg); }
}

// 总量与分类
ok(ITEMS.length === 42, '总品项 42');
const byCat = {};
for (const it of ITEMS) byCat[it.cat] = (byCat[it.cat] || 0) + 1;
ok(byCat.noodle === 12, '麵食 12');
ok(byCat.rice === 5, '米粉河粉 5');
ok(byCat.soup === 4, '湯類 4');
ok(byCat.dumpling === 7, '湯餃 7');
ok(byCat.veg === 1, '青菜 1');
ok(byCat.weekend === 2, '六日限定 2');
ok(byCat.side === 11, '小菜區 11');

// id / 名称唯一
ok(new Set(ITEMS.map(i => i.id)).size === 42, 'id 唯一');
ok(new Set(ITEMS.map(i => i.name)).size === 42, '名称唯一');

// 每日/周末过滤
ok(menuForDay(3).length === 40, '平日可见 40（含小菜）');
ok(menuForDay(6).length === 42, '周六可见 42');
ok(menuForDay(0).length === 42, '周日可见 42');
ok(menuForDay(3).every(i => !i.weekend), '平日不含限定');

// 第二页新版价格覆盖
const get = id => ITEMS.find(i => i.id === id);
ok(get('n04').large === 130 && get('n04').small === 110, '牛丸湯麵 130/110');
ok(get('r03').large === 150 && get('r03').small === 130, '辣牛肉細河粉 150/130');
ok(get('r04').large === 140 && get('r04').small === 120, '辣牛雜細河粉 140/120');
ok(get('r05').large === 100 && get('r05').small === 80, '辣牛湯細河粉 100/80');
ok(get('s03').price === 120 && get('s03').mode === 'each', '牛丸湯 120 单一价');
ok(get('d04').price === 190, '牛肉湯餃 190');
// 第二页新增
for (const [id, p] of [['d01',240],['d02',230],['d03',230],['d06',170]]) {
  ok(get(id).price === p, `${get(id).name} ${p}`);
}
ok(get('n05').large === 170 && get('n05').small === 150, '牛肉丸麵 170/150');
ok(get('n06').large === 160 && get('n06').small === 140, '牛雜丸麵 160/140');
ok(get('n07').large === 140 && get('n07').small === 110, '牛湯餛飩麵 140/110');
// 主菜单保留项抽查
ok(get('n01').large === 170 && get('n01').small === 150, '牛綜合麵 170/150');
ok(get('s01').large === 300 && get('s01').small === 150, '牛肉湯 300/150');
ok(get('s02').large === 300 && get('s02').small === 150, '牛雜湯 300/150');
ok(get('n12').large === 55 && get('n12').small === 45, '陽春麵 55/45');
ok(get('s04').large === 160 && get('s04').small === 80, '餛飩湯 160/80');
// 六日限定
ok(get('w01').large === 230 && get('w01').small === 200 && get('w01').weekend, '清燉牛肉麵 230/200');
ok(get('w02').large === 200 && get('w02').small === 170 && get('w02').weekend, '清燉牛肉丸麵 200/170');
// 小菜区：牛筋/牛肚过磅，旧「牛筋肚」「牛肚30/个」已不存在
ok(get('c01').mode === 'weight' && get('c01').price === 50 && get('c01').name === '牛筋', '牛筋 每两50');
ok(get('c02').mode === 'weight' && get('c02').price === 50 && get('c02').name === '牛肚', '牛肚 每两50');
ok(!ITEMS.some(i => i.name === '牛筋肚'), '牛筋肚已移除');
ok(get('c05').price === 10 && get('c05').unit === '半份', '百頁 10/半份');
ok(get('c07').price === 15 && get('c07').unit === '兩片', '甜不辣 15/兩片');
ok(get('c11').price === 15 && get('c11').unit === '三個', '小豆乾 15/三個');
ok(get('c04').price === 20, '豆皮 20/片');
// 燙青菜每日调价标记
ok(get('v01').daily === true && get('v01').price === 60, '燙青菜 默认60 每日可调');

// 计价函数
ok(lineTotal(get('n02'), 2, 'large') === 300, '牛肉麵大×2=300');
ok(lineTotal(get('n02'), 3, 'small') === 390, '牛肉麵小×3=390');
ok(lineTotal(get('c01'), 1, null, 3.5) === 175, '牛筋 3.5两=175');
ok(lineTotal(get('c02'), 2, null, 2) === 200, '牛肚 2两×2份=200');
ok(lineTotal(get('v01'), 2) === 120, '燙青菜默认 60×2');
ok(lineTotal(get('v01'), 2, null, null, 75) === 150, '燙青菜当日价 75×2');
ok(lineTotal(get('s03'), 1) === 120, '牛丸湯 120');

// 语音别名全部可解析、无悬空
const ids = new Set(ITEMS.map(i => i.id));
ok(Object.values(ALIASES).every(id => ids.has(id)), '别名无悬空');
ok(ALIASES['烫青菜'] === 'v01' && ALIASES['青菜'] === 'v01', '青菜别名');
ok(ALIASES['卤蛋'] === 'c09', '简体别名 卤蛋');
/* v1.3.0 短語簡稱 */
ok(ALIASES['牛'] === 'n02' && ALIASES['雜'] === 'n03', '单字兜底简称');
ok(ALIASES['筋'] === 'c01' && ALIASES['肚'] === 'c02' && ALIASES['花乾'] === 'c03', '过磅/花乾简称');
ok(ALIASES['牛綜'] === 'n01' && ALIASES['湯餃'] === 'd04' && ALIASES['丸湯餃'] === 'd06' && ALIASES['清燉丸'] === 'w02', '短语简称');

/* v2.0.0 多语菜单资料 */
ok(ITEMS.every(i => typeof i.en === 'string' && i.en.trim().length > 0), '42 品项均有英文名');
ok(ITEMS.every(i => typeof i.ja === 'string' && i.ja.trim().length > 0), '42 品项均有日文名');
ok(get('n02').en === 'Beef Noodles' && get('n02').ja === '牛肉麺', '牛肉麵 en/ja');
ok(get('n10').en === 'Wonton Noodles' && get('n10').ja === 'ワンタン麺', '餛飩麵 en/ja');
ok(get('c01').en && get('c01').ja && get('w01').en && get('w01').ja, '过磅/限定项也有 en/ja');
ok(typeof toSimp === 'function' && toSimp('牛肉麵') === '牛肉面', 'toSimp 牛肉麵→牛肉面');
ok(toSimp('燙青菜') === '烫青菜' && toSimp('牛雜湯') === '牛杂汤', 'toSimp 青菜/牛雜湯');
ok(toSimp('餛飩湯餃') === '馄饨汤饺' && toSimp('滷蛋') === '卤蛋', 'toSimp 餛飩/滷蛋');
ok(toSimp('ABC123') === 'ABC123', 'toSimp 非中文原样');
ok(Object.keys(T2S).length === 27, 'T2S 27 字映射');
ok(Object.values(T2S).every(v => typeof v === 'string' && v.length === 1), 'T2S 值均单字');
ok(CATEGORIES.every(c => CAT_I18N[c.id] && CAT_I18N[c.id].en && CAT_I18N[c.id].ja), '7 分类均有 en/ja');
ok(CAT_I18N.weekend.en === 'Weekend Specials' && CAT_I18N.side.ja === '小皿料理', '分类多语抽查');
const usedUnits = new Set(ITEMS.map(i => i.unit).filter(Boolean));
ok([...usedUnits].every(u => UNIT_I18N[u] && UNIT_I18N[u].en && UNIT_I18N[u].ja), '所有使用中的单位均有 en/ja');
ok(UNIT_I18N['兩'].en === 'liang' && UNIT_I18N['半份'].ja === '半人前', '单位多语抽查');

console.log(`\n${SHOP} 菜单建档验证：${pass} 通过 / ${fail} 失败`);
process.exit(fail ? 1 : 0);