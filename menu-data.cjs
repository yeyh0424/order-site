/* 老葉牛肉麵 点餐系统 — 菜单资料（第1部分）
 * 来源：小菜区菜单-结账说明.pdf + 修改1.pdf（第二页视为新版，重复项以其价格为准）
 * mode: size=大/小碗  each=按份计价  weight=过磅（每两）
 * daily: true 表示价格每日可调（燙青菜）
 * weekend: true 表示仅周六/周日供应
 */
'use strict';

const SHOP = '老葉牛肉麵';
const MENU_VERSION = 1;

const CATEGORIES = [
  { id: 'noodle',  name: '麵食' },
  { id: 'rice',    name: '米粉・河粉' },
  { id: 'soup',    name: '湯類' },
  { id: 'dumpling',name: '湯餃' },
  { id: 'veg',     name: '青菜' },
  { id: 'weekend', name: '六日限定', weekendOnly: true },
  { id: 'side',    name: '小菜區', note: '請自行切小菜，端麵時一起結帳' },
];

/* 价格单位：新台币元。unit 为计价单位显示文字。 */
const ITEMS = [
  // ── 麵食（12）──
  { id: 'n01', cat: 'noodle', name: '牛綜合麵',     mode: 'size', large: 170, small: 150 },
  { id: 'n02', cat: 'noodle', name: '牛肉麵',       mode: 'size', large: 150, small: 130 },
  { id: 'n03', cat: 'noodle', name: '牛雜麵',       mode: 'size', large: 150, small: 130 },
  { id: 'n04', cat: 'noodle', name: '牛丸湯麵',     mode: 'size', large: 130, small: 110 }, // 第二页新版
  { id: 'n05', cat: 'noodle', name: '牛肉丸麵',     mode: 'size', large: 170, small: 150 }, // 第二页新增
  { id: 'n06', cat: 'noodle', name: '牛雜丸麵',     mode: 'size', large: 160, small: 140 }, // 第二页新增
  { id: 'n07', cat: 'noodle', name: '牛湯餛飩麵',   mode: 'size', large: 140, small: 110 }, // 第二页新增
  { id: 'n08', cat: 'noodle', name: '麻醬麵',       mode: 'size', large: 90,  small: 80 },
  { id: 'n09', cat: 'noodle', name: '榨菜肉絲麵',   mode: 'size', large: 90,  small: 80 },
  { id: 'n10', cat: 'noodle', name: '餛飩麵',       mode: 'size', large: 90,  small: 80 },
  { id: 'n11', cat: 'noodle', name: '肉燥麵',       mode: 'size', large: 90,  small: 80 },
  { id: 'n12', cat: 'noodle', name: '陽春麵',       mode: 'size', large: 55,  small: 45 },
  // ── 米粉・河粉（5）──
  { id: 'r01', cat: 'rice', name: '牛肉米粉',       mode: 'size', large: 150, small: 130 },
  { id: 'r02', cat: 'rice', name: '牛肉湯米粉',     mode: 'size', large: 90,  small: 70 },
  { id: 'r03', cat: 'rice', name: '辣牛肉細河粉',   mode: 'size', large: 150, small: 130 }, // 第二页新版
  { id: 'r04', cat: 'rice', name: '辣牛雜細河粉',   mode: 'size', large: 140, small: 120 }, // 第二页新版
  { id: 'r05', cat: 'rice', name: '辣牛湯細河粉',   mode: 'size', large: 100, small: 80 },  // 第二页新版
  // ── 湯類（4）──
  { id: 's01', cat: 'soup', name: '牛肉湯',         mode: 'size', large: 300, small: 150 },
  { id: 's02', cat: 'soup', name: '牛雜湯',         mode: 'size', large: 300, small: 150 },
  { id: 's03', cat: 'soup', name: '牛丸湯',         mode: 'each', price: 120, unit: '碗' }, // 第二页新版，单一价
  { id: 's04', cat: 'soup', name: '餛飩湯',         mode: 'size', large: 160, small: 80 },
  // ── 湯餃（7）──
  { id: 'd01', cat: 'dumpling', name: '牛綜合湯餃',   mode: 'each', price: 240, unit: '碗' }, // 第二页新增
  { id: 'd02', cat: 'dumpling', name: '牛肉丸湯餃',   mode: 'each', price: 230, unit: '碗' }, // 第二页新增
  { id: 'd03', cat: 'dumpling', name: '牛雜丸湯餃',   mode: 'each', price: 230, unit: '碗' }, // 第二页新增
  { id: 'd04', cat: 'dumpling', name: '牛肉湯餃',     mode: 'each', price: 190, unit: '碗' }, // 第二页新版
  { id: 'd05', cat: 'dumpling', name: '牛肉清湯餃',   mode: 'each', price: 140, unit: '碗' },
  { id: 'd06', cat: 'dumpling', name: '牛丸湯餃',     mode: 'each', price: 170, unit: '碗' }, // 第二页新增
  { id: 'd07', cat: 'dumpling', name: '榨菜肉絲湯餃', mode: 'each', price: 140, unit: '碗' },
  // ── 青菜（1，每日调价）──
  { id: 'v01', cat: 'veg', name: '燙青菜', mode: 'each', price: 60, unit: '份', daily: true },
  // ── 六日限定（2）──
  { id: 'w01', cat: 'weekend', name: '清燉牛肉麵',   mode: 'size', large: 230, small: 200, weekend: true },
  { id: 'w02', cat: 'weekend', name: '清燉牛肉丸麵', mode: 'size', large: 200, small: 170, weekend: true },
  // ── 小菜區（11）──
  { id: 'c01', cat: 'side', name: '牛筋',   mode: 'weight', price: 50, unit: '兩' }, // 过磅
  { id: 'c02', cat: 'side', name: '牛肚',   mode: 'weight', price: 50, unit: '兩' }, // 过磅
  { id: 'c03', cat: 'side', name: '花干',   mode: 'each', price: 15, unit: '個' },
  { id: 'c04', cat: 'side', name: '豆皮',   mode: 'each', price: 20, unit: '片' },
  { id: 'c05', cat: 'side', name: '百頁',   mode: 'each', price: 10, unit: '半份' },
  { id: 'c06', cat: 'side', name: '黑輪',   mode: 'each', price: 15, unit: '條' },
  { id: 'c07', cat: 'side', name: '甜不辣', mode: 'each', price: 15, unit: '兩片' },
  { id: 'c08', cat: 'side', name: '海帶',   mode: 'each', price: 15, unit: '條' },
  { id: 'c09', cat: 'side', name: '滷蛋',   mode: 'each', price: 15, unit: '個' },
  { id: 'c10', cat: 'side', name: '豆干',   mode: 'each', price: 15, unit: '個' },
  { id: 'c11', cat: 'side', name: '小豆乾', mode: 'each', price: 15, unit: '三個' },
];

/* 语音辨识别名（第4部分使用）：常见口语说法 → 品项 id */
const ALIASES = {
  '牛肉面': 'n02', '牛杂面': 'n03', '牛丸汤面': 'n04', '牛肉丸面': 'n05',
  '牛杂丸面': 'n06', '牛汤馄饨面': 'n07', '麻酱面': 'n08', '榨菜肉丝面': 'n09',
  '馄饨面': 'n10', '肉燥面': 'n11', '阳春面': 'n12', '牛综合面': 'n01',
  '牛肉米粉': 'r01', '牛肉汤米粉': 'r02', '辣牛肉细河粉': 'r03',
  '辣牛杂细河粉': 'r04', '辣牛汤细河粉': 'r05', '河粉': 'r03',
  '牛肉汤': 's01', '牛杂汤': 's02', '牛丸汤': 's03', '馄饨汤': 's04',
  '牛综合汤饺': 'd01', '牛肉丸汤饺': 'd02', '牛杂丸汤饺': 'd03',
  '牛肉汤饺': 'd04', '牛肉清汤饺': 'd05', '牛丸汤饺': 'd06', '榨菜肉丝汤饺': 'd07',
  '烫青菜': 'v01', '青菜': 'v01', '清炖牛肉面': 'w01', '清炖牛肉丸面': 'w02',
  '牛筋': 'c01', '牛肚': 'c02', '花干': 'c03', '豆皮': 'c04', '百页': 'c05',
  '黑轮': 'c06', '甜不辣': 'c07', '海带': 'c08', '卤蛋': 'c09', '豆干': 'c10', '小豆干': 'c11',
  /* v1.3.0 短語簡稱（與 HTML VOICE_SHORT 同步）：單字兜底+口語短稱，最長匹配保護全名 */
  '牛': 'n02', '雜': 'n03', '筋': 'c01', '肚': 'c02',
  '牛綜': 'n01', '綜合': 'n01',
  '牛丸': 'n04', '牛肉丸': 'n05', '雜丸': 'n06',
  '牛湯': 's01', '雜湯': 's02', '丸湯': 's03',
  '麻醬': 'n08', '榨菜': 'n09', '肉絲': 'n09', '肉燥': 'n11', '陽春': 'n12',
  '清燉': 'w01', '清燉丸': 'w02',
  '米粉': 'r01', '湯米粉': 'r02', '雜河粉': 'r04', '湯河粉': 'r05',
  '湯餃': 'd04', '綜合餃': 'd01', '綜合湯餃': 'd01', '牛肉丸餃': 'd02', '肉丸餃': 'd02', '肉丸湯餃': 'd02',
  '雜丸餃': 'd03', '雜丸湯餃': 'd03', '清湯餃': 'd05', '丸餃': 'd06', '丸湯餃': 'd06', '榨菜餃': 'd07',
  '花乾': 'c03',
};

/* 依星期过滤菜单：weekday 0=周日 … 6=周六 */
function menuForDay(weekday) {
  const isWeekend = weekday === 0 || weekday === 6;
  return ITEMS.filter(it => !it.weekend || isWeekend);
}

/* 单项金额：size 需 spec('large'|'small')；weight 需 weightLiang（两） */
function lineTotal(item, qty, spec, weightLiang, dailyPrice) {
  if (item.mode === 'size') {
    const p = spec === 'small' ? item.small : item.large;
    return p * qty;
  }
  if (item.mode === 'weight') {
    return Math.round(item.price * weightLiang * qty);
  }
  const p = (item.daily && typeof dailyPrice === 'number') ? dailyPrice : item.price;
  return p * qty;
}

module.exports = { SHOP, MENU_VERSION, CATEGORIES, ITEMS, ALIASES, menuForDay, lineTotal };