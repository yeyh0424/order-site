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

/* 价格单位：新台币元。unit 为计价单位显示文字。
 * v2.0.0 多语：en/ja 品项名（简中由 toSimp 转换繁中基名；自訂品项无 en/ja 时前端回退基名） */
const ITEMS = [
  // ── 麵食（12）──
  { id: 'n01', cat: 'noodle', name: '牛綜合麵',     en: 'Beef Combo Noodles',              ja: '牛ミックス麺',             mode: 'size', large: 170, small: 150 },
  { id: 'n02', cat: 'noodle', name: '牛肉麵',       en: 'Beef Noodles',                    ja: '牛肉麺',                   mode: 'size', large: 150, small: 130 },
  { id: 'n03', cat: 'noodle', name: '牛雜麵',       en: 'Beef Offal Noodles',              ja: '牛モツ麺',                 mode: 'size', large: 150, small: 130 },
  { id: 'n04', cat: 'noodle', name: '牛丸湯麵',     en: 'Beef Ball Noodle Soup',           ja: '牛つみれ汁麺',             mode: 'size', large: 130, small: 110 }, // 第二页新版
  { id: 'n05', cat: 'noodle', name: '牛肉丸麵',     en: 'Beef & Meatball Noodles',         ja: '牛肉・つみれ麺',           mode: 'size', large: 170, small: 150 }, // 第二页新增
  { id: 'n06', cat: 'noodle', name: '牛雜丸麵',     en: 'Offal & Meatball Noodles',        ja: 'モツ・つみれ麺',           mode: 'size', large: 160, small: 140 }, // 第二页新增
  { id: 'n07', cat: 'noodle', name: '牛湯餛飩麵',   en: 'Beef Broth Wonton Noodles',       ja: '牛スープワンタン麺',       mode: 'size', large: 140, small: 110 }, // 第二页新增
  { id: 'n08', cat: 'noodle', name: '麻醬麵',       en: 'Sesame Paste Noodles',            ja: 'ごまだれ麺',               mode: 'size', large: 90,  small: 80 },
  { id: 'n09', cat: 'noodle', name: '榨菜肉絲麵',   en: 'Pickled Mustard & Pork Noodles',  ja: 'ザーサイ肉絲麺',           mode: 'size', large: 90,  small: 80 },
  { id: 'n10', cat: 'noodle', name: '餛飩麵',       en: 'Wonton Noodles',                  ja: 'ワンタン麺',               mode: 'size', large: 90,  small: 80 },
  { id: 'n11', cat: 'noodle', name: '肉燥麵',       en: 'Minced Pork Noodles',             ja: '肉そぼろ麺',               mode: 'size', large: 90,  small: 80 },
  { id: 'n12', cat: 'noodle', name: '陽春麵',       en: 'Plain Noodles',                   ja: '陽春麺',                   mode: 'size', large: 55,  small: 45 },
  // ── 米粉・河粉（5）──
  { id: 'r01', cat: 'rice', name: '牛肉米粉',       en: 'Beef Rice Vermicelli',            ja: '牛肉ビーフン',             mode: 'size', large: 150, small: 130 },
  { id: 'r02', cat: 'rice', name: '牛肉湯米粉',     en: 'Beef Broth Rice Vermicelli',      ja: '牛肉スープビーフン',       mode: 'size', large: 90,  small: 70 },
  { id: 'r03', cat: 'rice', name: '辣牛肉細河粉',   en: 'Spicy Beef Thin Ho Fun',          ja: '辛口牛肉細河粉',           mode: 'size', large: 150, small: 130 }, // 第二页新版
  { id: 'r04', cat: 'rice', name: '辣牛雜細河粉',   en: 'Spicy Offal Thin Ho Fun',         ja: '辛口モツ細河粉',           mode: 'size', large: 140, small: 120 }, // 第二页新版
  { id: 'r05', cat: 'rice', name: '辣牛湯細河粉',   en: 'Spicy Beef Broth Ho Fun',         ja: '辛口牛スープ河粉',         mode: 'size', large: 100, small: 80 },  // 第二页新版
  // ── 湯類（4）──
  { id: 's01', cat: 'soup', name: '牛肉湯',         en: 'Beef Soup',                       ja: '牛肉スープ',               mode: 'size', large: 300, small: 150 },
  { id: 's02', cat: 'soup', name: '牛雜湯',         en: 'Beef Offal Soup',                 ja: 'モツスープ',               mode: 'size', large: 300, small: 150 },
  { id: 's03', cat: 'soup', name: '牛丸湯',         en: 'Beef Ball Soup',                  ja: '牛つみれスープ',           mode: 'each', price: 120, unit: '碗' }, // 第二页新版，单一价
  { id: 's04', cat: 'soup', name: '餛飩湯',         en: 'Wonton Soup',                     ja: 'ワンタンスープ',           mode: 'size', large: 160, small: 80 },
  // ── 湯餃（7）──
  { id: 'd01', cat: 'dumpling', name: '牛綜合湯餃',   en: 'Beef Combo Dumpling Soup',          ja: '牛ミックス水餃子スープ',     mode: 'each', price: 240, unit: '碗' }, // 第二页新增
  { id: 'd02', cat: 'dumpling', name: '牛肉丸湯餃',   en: 'Beef & Meatball Dumpling Soup',     ja: '牛肉つみれ水餃子スープ',     mode: 'each', price: 230, unit: '碗' }, // 第二页新增
  { id: 'd03', cat: 'dumpling', name: '牛雜丸湯餃',   en: 'Offal & Meatball Dumpling Soup',    ja: 'モツつみれ水餃子スープ',     mode: 'each', price: 230, unit: '碗' }, // 第二页新增
  { id: 'd04', cat: 'dumpling', name: '牛肉湯餃',     en: 'Beef Dumpling Soup',                ja: '牛肉水餃子スープ',           mode: 'each', price: 190, unit: '碗' }, // 第二页新版
  { id: 'd05', cat: 'dumpling', name: '牛肉清湯餃',   en: 'Beef Clear Dumpling Soup',          ja: '牛肉あっさり水餃子スープ',   mode: 'each', price: 140, unit: '碗' },
  { id: 'd06', cat: 'dumpling', name: '牛丸湯餃',     en: 'Beef Ball Dumpling Soup',           ja: '牛つみれ水餃子スープ',       mode: 'each', price: 170, unit: '碗' }, // 第二页新增
  { id: 'd07', cat: 'dumpling', name: '榨菜肉絲湯餃', en: 'Pickled Mustard Pork Dumpling Soup', ja: 'ザーサイ肉絲水餃子スープ',  mode: 'each', price: 140, unit: '碗' },
  // ── 青菜（1，每日调价）──
  { id: 'v01', cat: 'veg', name: '燙青菜', en: 'Blanched Greens', ja: '茹で青菜', mode: 'each', price: 60, unit: '份', daily: true },
  // ── 六日限定（2）──
  { id: 'w01', cat: 'weekend', name: '清燉牛肉麵',   en: 'Clear-Stewed Beef Noodles',        ja: '清炖牛肉麺',             mode: 'size', large: 230, small: 200, weekend: true },
  { id: 'w02', cat: 'weekend', name: '清燉牛肉丸麵', en: 'Clear-Stewed Beef & Ball Noodles', ja: '清炖牛肉つみれ麺',       mode: 'size', large: 200, small: 170, weekend: true },
  // ── 小菜區（11）──
  { id: 'c01', cat: 'side', name: '牛筋',   en: 'Beef Tendon',        ja: '牛すじ',           mode: 'weight', price: 50, unit: '兩' }, // 过磅
  { id: 'c02', cat: 'side', name: '牛肚',   en: 'Beef Tripe',         ja: '牛ミノ',           mode: 'weight', price: 50, unit: '兩' }, // 过磅
  { id: 'c03', cat: 'side', name: '花干',   en: 'Braised Flower Tofu', ja: '花干（揚げ豆腐）', mode: 'each', price: 15, unit: '個' },
  { id: 'c04', cat: 'side', name: '豆皮',   en: 'Tofu Skin',          ja: '湯葉',             mode: 'each', price: 20, unit: '片' },
  { id: 'c05', cat: 'side', name: '百頁',   en: 'Layered Tofu',       ja: '百頁豆腐',         mode: 'each', price: 10, unit: '半份' },
  { id: 'c06', cat: 'side', name: '黑輪',   en: 'Oden Fish Cake',     ja: 'おでん',           mode: 'each', price: 15, unit: '條' },
  { id: 'c07', cat: 'side', name: '甜不辣', en: 'Tempura Fish Cake',  ja: '甜不辣（魚揚げ）', mode: 'each', price: 15, unit: '兩片' },
  { id: 'c08', cat: 'side', name: '海帶',   en: 'Kelp',               ja: '昆布',             mode: 'each', price: 15, unit: '條' },
  { id: 'c09', cat: 'side', name: '滷蛋',   en: 'Braised Egg',        ja: '煮卵',             mode: 'each', price: 15, unit: '個' },
  { id: 'c10', cat: 'side', name: '豆干',   en: 'Dried Tofu',         ja: '豆干（乾燥豆腐）', mode: 'each', price: 15, unit: '個' },
  { id: 'c11', cat: 'side', name: '小豆乾', en: 'Mini Dried Tofu',    ja: '小豆干',           mode: 'each', price: 15, unit: '三個' },
];

/* v2.0.0 繁→简显示转换（仅菜单/分类/单位用字；语音辨识另有 S2T 表） */
const T2S = {
  '綜': '综', '麵': '面', '雜': '杂', '湯': '汤', '餛': '馄', '飩': '饨', '醬': '酱', '絲': '丝',
  '陽': '阳', '細': '细', '餃': '饺', '燙': '烫', '燉': '炖', '頁': '页', '輪': '轮', '帶': '带',
  '滷': '卤', '乾': '干', '兩': '两', '個': '个', '條': '条', '區': '区', '請': '请', '結': '结',
  '帳': '帐', '時': '时', '類': '类',
};
function toSimp(s) { return String(s).replace(/[綜麵雜湯餛飩醬絲陽細餃燙燉頁輪帶滷乾兩個條區請結時類]/g, c => T2S[c] || c); }

/* v2.0.0 分类/单位多语（id/繁中基词 → en/ja；简中走 toSimp） */
const CAT_I18N = {
  noodle:   { en: 'Noodles',          ja: '麺類' },
  rice:     { en: 'Rice Noodles',     ja: 'ビーフン・河粉' },
  soup:     { en: 'Soups',            ja: 'スープ' },
  dumpling: { en: 'Dumpling Soups',   ja: '水餃子スープ' },
  veg:      { en: 'Greens',           ja: '青菜' },
  weekend:  { en: 'Weekend Specials', ja: '土日限定' },
  side:     { en: 'Side Dishes',      ja: '小皿料理' },
};
const UNIT_I18N = {
  '碗':   { en: 'bowl',     ja: '杯' },
  '份':   { en: 'serving',  ja: '人前' },
  '兩':   { en: 'liang',    ja: '両' },
  '個':   { en: 'pc',       ja: '個' },
  '片':   { en: 'slice',    ja: '枚' },
  '半份': { en: 'half',     ja: '半人前' },
  '條':   { en: 'stick',    ja: '本' },
  '兩片': { en: '2 slices', ja: '2枚' },
  '三個': { en: '3 pcs',    ja: '3個' },
};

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

module.exports = { SHOP, MENU_VERSION, CATEGORIES, ITEMS, ALIASES, menuForDay, lineTotal, T2S, toSimp, CAT_I18N, UNIT_I18N };