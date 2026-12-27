# 🍜 老葉牛肉麵 点餐系统（Lao Ye Beef Noodle Ordering）

> 一家牛肉麵店的完整點餐系統：顧客掃碼點餐、語音點餐，廚房看板即時出餐，站長後台統計管理。
> A complete ordering system for a beef-noodle shop: QR-code ordering, voice ordering, a live kitchen board, and an admin console.

[![Live Demo](https://img.shields.io/badge/Live%20Demo-order.zzurvanaes.info-b3402a)](https://order.zzurvanaes.info)
[![Version](https://img.shields.io/badge/Version-v2.0.0-b3402a)](https://order.zzurvanaes.info)
[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](LICENSE)
![Zero Dependency](https://img.shields.io/badge/Dependencies-Zero-brightgreen)
![Node](https://img.shields.io/badge/Node-%E2%89%A522%20(node%3Asqlite)-339933)

**中文** | [English](#english)

## 🌐 在线演示

**<https://order.zzurvanaes.info>** — 打开即可点餐，无需注册。管理台为站长专用。

## ✨ 功能

### 顾客端
- 🍜 **42 品项**：麵食 / 米粉・河粉 / 湯類 / 餃類 / 青菜 / 小菜 / 六日限定，七大分类色彩排版
- 💰 **服务端权威计价**：大/小碗、单价、过磅（每两）三种模式；客户端绝不传价格；燙青菜每日调价
- 🎤 **语音点餐**：Web Speech API（zh-TW）+ 40 个简称词典（牛大/牛小兩碗/雜大/筋三兩…）+ 中文数字解析 + 简繁别名 + 最长匹配保护全名 + 文字兜底 + 🗣 简称表弹窗
- 🛒 **购物车**：步进器、localStorage 持久化跨会话恢复、防重复结帐锁
- 📝 **备注快选**：內用/外帶/不加蔥/不加香菜/小辣/中辣/大辣 一键 chips
- 🧾 **收据**：彩色列印（print-color-adjust:exact + @page）、单号、进度查询链接
- 🔎 **进度查询**：单号查「前面还有几单」，`/?no=YYYYMMDD-NNN` 深链可收藏
- 📲 **PWA 可安装**：离线外壳 + 看板/查单快捷方式；`/api/` 一律直通不缓存
- 🌙 **深浅色主题**：跟随系统 + 手动切换持久化；离线模式优雅降级（本地计价不入统计）
- 🔔 **取餐通知**：收据 opt-in 浏览器通知，出餐即时横幅+提示音（SSE 订阅本人单号）
- 🧾 **再来一单**：本地历史 10 笔一键重入购物车（售罄品项自动跳过提示）
- 🪑 **内用桌号**：≤8 字持久化，收据/看板/CSV/语音播报全链路
- ⏱ **预计等待**：当日平均出餐分钟 × 前面单数，查单页同步显示
- 🧾 **收据 QR 码**：零依赖 QR 编码器（byte 模式 EC L v1–5），扫码直达 `/?no=` 查进度
- 🚫 **今日售完**：售罄品项徽章+禁点，跨日自动恢复供应
- 🗣 **语音回读确认**：加入结果 speechSynthesis 朗读（可关持久化）+ 🎙 **连续聆听模式**（讲完一句继续点餐，`resultIndex` 只计新增防重复，按 ⏹ 结束）
- 🕒 **营业时间**：休息中横幅+结帐暂停，到点自动开放（服务端每请求权威校验）
- 🌐 **四语介面**：繁中 / 简中 / English / 日本語（113 键 I18N + 42 品项英日名 + 分类/单位多语；简中自动简转；语音点餐仍走中文）
- 🔎 **菜单搜索**：跨分类即时过滤，繁/简/英/日名大小写不敏感 + ⭐ **常点收藏**（本地历史累计份数排序「常点」页签）
- 📝 **单品项备注**：每碗独立 ≤20 字（收据/看板/CSV/厨房小票全链路）
- 🎫 **取餐验证码**：4 位随机码，收据大字+看板+查单同步，凭码取餐
- 📅 **预约取餐**：指定未来 HH:MM（营业窗口内），看板预约徽章按时段排序
- ⏱ **60 秒犹豫期**：厨房开始制作前可一键自取消（取消密钥仅存记忆体，绝不进公开 API/localStorage）
- 🈶 **无级字号**：80–160% 滑杆调整，跨会话记忆

### 厨房看板（`/?board=1`）
- 📡 **SSE 即时推送**：新单/出餐/作废秒级到达；断线自动回退 8 秒轮询
- ⚡ **批量出餐**：勾选多单一键出餐 + 全部出餐（confirm 闸门）
- 🔠 **厨房大字**：100/130/160% 循环，跨会话记忆
- 🔔 新单 WebAudio 提示音（可关）/ ⚠️ 待处理 ≥10 分钟超时红标脉冲 / ⛶ 全屏
- 🍽 出餐筛选（全部/待处理/已出餐）+ 🕐 时间顺序排序 + 建立/出餐时间 + 已等分钟
- 🔊 **厨房语音播报**：新单 MOSS 音色朗读（`/api/order-voice` 服务端派生文本+缓存+冷却+忙碌锁；离线 speechSynthesis 兜底，可关）
- 📱 **屏幕常亮**（Wake Lock，切后台自动释放回前台重取）+ 📺 **TV 大字轮播**（6s 聚焦下一单+自动全屏+隐藏出餐控制）
- 🧑‍🍳 **三态出餐**：待处理 → 制作中 → 可取餐（制作中锁定顾客自取消）
- 📢 **一键叫号**：MOSS 朗读「取餐碼 X X X X 號的顧客，您的餐點好了」（speechSynthesis 兜底）
- 🖨 **厨房小票**：80mm 热感纸风格列印（品项恒中文，含取餐码/预约/备注）
- ⌨ **键盘快捷键**：↑↓ 选单 / Enter 出餐 / P 列印（输入框聚焦不拦截，TV 模式停用）

### 管理台（站长）
- 🔐 scrypt 密码 + HMAC 会话 cookie（12h）+ IP 锁定（10 次失败锁 15 分钟）；初始密码首启随机生成写入 `runtime/initial-admin.txt`
- 🔑 **初始密码提醒**：未改密前登入即横幅+toast 提醒，改密后自动解除
- 🍽 **菜单管理**：改价覆盖（即时生效）/ 隐藏（基础项仅可隐藏）/ 新增自訂品项（软删除+恢复，自訂名自动流入语音匹配）
- 🥬 燙青菜每日调价 + 历史
- 📊 营业统计（份数/两数/金额自动计数）+ 🏆 热销 TOP 10 + 🕐 24 小时时段分析 SVG + 📈 近 7 天营收趋势 + 平均出餐分钟
- 🧾 **操作审计**：登入/调价/改价/隐藏/新增/删除/恢复/出餐/批量/作废/改密全记录（保留 500 条，仅管理台可读，公开 API 零泄漏）
- 📅 日期查询 / 订单作废 / ⬇ 订单明细+品项统计 CSV（BOM）
- 🚫 **售罄管理**：一键今日售罄/恢复供应（按日期键跨日自动恢复，服务端拒单+审计）
- 📅 **月报**：日明细+上月环比 MoM%+月平均出餐分钟
- 🍜 **品项 30 天趋势**：份数/两数/金额 SVG 柱状图
- 🔎 **订单全文搜索**：单号/备注/品项名（LIKE 特殊字符转义，含作废单，≤50 笔）
- 🕒 **营业时间设置**：HH:MM 窗口（不跨夜），窗口外自动暂停接单、到点自动开放（审计）
- 📦 **备料建议**：近 4 周同星期几平均销量 ×1.1 向上取整（纯本地统计，份数/两数分列）
- 🏪 **店家资讯**：电话/地址/地图连结/公告（footer + 收据 + OG 同步，地图连结限 http(s)）

## 🚀 快速开始

需要 **Node.js ≥ 22**（内置 `node:sqlite`，零 npm 依赖，无需安装任何包）。

```bash
node server.cjs
# → http://127.0.0.1:8810
# 首次启动自动生成管理员初始密码：runtime/initial-admin.txt
```

环境变量：

| 变量 | 默认 | 说明 |
|---|---|---|
| `ORDER_PORT` | `8810` | 监听端口 |
| `ORDER_SOURCE` | `./index.html` | 页面原件路径（每请求直读，改动即时生效） |
| `ORDER_RUNTIME` | `./runtime` | 数据库/初始密码/崩溃日志目录 |
| `ORDER_PUBLIC_ORIGIN` | `https://order.zzurvanaes.info` | 公网源（http→308 https 跳转用；置空关闭） |
| `ORDER_MOSS_URL` | `http://127.0.0.1:8801` | MOSS TTS 代理源（厨房播报；离线自动 speechSynthesis 兜底） |

## 🧪 测试

```bash
node test1_menu.cjs      # 菜单建档一致性           70 断言
node test2_api.cjs       # API 契约（临时 8821 实例） 314 断言
node test3_ui.cjs        # 无头 UI（vm + DOM 桩）    458 断言
node tools/qr-check.cjs  # QR 编码器 jsQR 解码回环    11 断言
node tools/smoke-19.cjs  # v1.9.0 冒烟（临时 8822）   29 断言
```

共 **842 项断言**（+QR 11+冒烟 29）。test2 自起独立实例+临时 runtime+mock MOSS（8823），绝不触碰生产数据；test3 以 vm 沙箱执行页面脚本（含 EventSource/confirm/localStorage/speechSynthesis/Notification/WakeLock/SpeechRecognition 桩）。

## 🏗 架构

```
server.cjs            HTTP 服务：路由/权威计价/SSE/PWA 白名单/安全头/gzip/304
menu-data.cjs          42 品项菜单单一来源（前端内嵌副本由 test1 校验一致）
lib/db.cjs             node:sqlite WAL：订单/明细/每日价/菜单覆盖/审计
index.html             单文件前端（顾客端+看板+管理台，零框架零构建）
pwa/                   manifest + sw.js（外壳缓存版本键控）+ 零依赖生成 PNG 图标
tools/gen-icons.cjs    逐像素 RGBA → zlib → PNG（碗+蒸汽品牌图标）
tools/jsqr.js          jsQR 1.4.0（Apache-2.0，仅测试解码验证用，见 tools/LICENSE-jsQR.txt）
tools/qr-check.cjs     QR 编码 → jsQR 解码回环验证
tools/smoke-19.cjs     月报/趋势/搜索/营业时间冒烟（临时实例自清理）
```

- **安全**：CSP / nosniff / SAMEORIGIN / Referrer-Policy；订单限流 30/分；管理 API 全鉴权；PWA 静态白名单映射（无路径拼接，防穿越）；审计与 IP 绝不进公开 API
- **缓存**：页面 ETag/Last-Modified 协商 304 + gzip；`/api/` no-store；sw 仅缓存外壳
- **数据**：`runtime/order.db`（WAL），出餐标记幂等迁移；软删除默认

## 📜 版本

- **v2.0.0** 🌐 四语介面 + 🔎 菜单搜索/⭐ 常点收藏 + 📝 单品项备注 + 🎫 取餐验证码 + 📅 预约取餐 + ⏱ 60 秒自取消 + 🈶 无级字号 + 🧑‍🍳 三态出餐 + 📢 一键叫号 + 🖨 厨房小票 + ⌨ 看板快捷键 + 📦 备料建议 + 🏪 店家资讯
- **v1.9.0** 🗣 语音回读确认 + 🎙 连续聆听 + 📊 月报环比 + 🍜 品项 30 天趋势 + 🔎 订单全文搜索 + 🕒 营业时间设置
- **v1.8.0** 🔔 取餐通知 + 🧾 再来一单 + 🪑 内用桌号 + ⏱ 预计等待 + 🧾 收据 QR + 🚫 售罄管理 + 🔊 厨房语音播报 + 📱 常亮/📺 TV 轮播
- **v1.7.0** 管理深化：🏆 热销 TOP 10 + 🕐 时段分析 + 🧾 操作审计 + 🔐 初始密码提醒
- **v1.6.0** ⚡ 批量出餐 + 📡 看板 SSE + 🔠 厨房大字 + 🔎 进度查询 + 📝 备注 chips + 📲 PWA
- **v1.5.0** 看板出餐筛选 + 时间顺序排序 + 时间显示强化
- **v1.4.0** 改名老葉 + 多彩排版 + 彩色列印 + 🍽 菜单管理
- **v1.3.0** 语音简称词典 40 短称 + 裸数字 + 🗣 简称表
- **v1.2.0** 全屏看板 + 提示音 + 超时红标 + 购物车持久化 + 趋势 SVG + 主题 + CSV
- **v1.1.0** 📋 订单看板 + 出餐标记
- **v1.0.0** 42 品项点餐 + 权威计价 + 语音点餐 + 每日调价 + 营业统计

## English

A zero-dependency ordering system for a beef-noodle shop, built on native Node (`node:http` + `node:sqlite` WAL) and a single-file frontend.

- **Customer**: 42 items with server-authoritative pricing (size / per-item / by-weight), daily vegetable price, voice ordering (40 short aliases + Chinese numerals + spoken read-back confirmation + continuous-listening mode), persistent cart, reorder from local history, table numbers, ETA estimate, QR-coded receipts (zero-dependency encoder), sold-out badges with auto next-day recovery, business-hours banner with auto reopen, note quick-chips, color print receipts, order-progress lookup (`/?no=…`) with pickup notifications, installable PWA, dark/light themes, graceful offline mode. **v2.0.0**: four-language UI (zh-Hant / zh-Hans / English / Japanese, 113 i18n keys + per-item EN/JA names), cross-category menu search + favorites tab from local history, per-item notes (≤20 chars), 4-digit pickup code, scheduled pickup time, 60-second self-cancel window (cancel key never leaves memory), and a persistent 80–160% font-size slider.
- **Kitchen board** (`/?board=1`): SSE live push with 8s-polling fallback, batch serving, MOSS-voice new-order announcements (speechSynthesis fallback), Wake Lock screen-on, TV big-font rotation, overdue pulse, chime, fullscreen, filter & chronological sort. **v2.0.0**: three-state workflow (pending → preparing → ready), one-tap MOSS pickup-number call-out, 80mm kitchen ticket printing (item names always in Chinese), and keyboard shortcuts (↑↓ / Enter / P).
- **Admin**: scrypt + HMAC session + IP lockout, initial-password reminder, menu management (price override / hide / custom items with soft-delete), sold-out control, daily pricing, revenue stats + top-10 + hourly SVG + 7-day trend + monthly report with MoM + per-item 30-day trend + full-text order search, business-hours window, 500-entry audit log (admin-only), CSV exports. **v2.0.0**: prep advice (same-weekday 4-week average ×1.1, rounded up) and shop info settings (phone / address / map link / notice synced to footer, receipts and OG tags).

Run `node server.cjs` (Node ≥ 22, no npm install). Tests: `node test1_menu.cjs && node test2_api.cjs && node test3_ui.cjs` — 842 assertions (plus `tools/qr-check.cjs` 11 and `tools/smoke-19.cjs` 29).

## License

[MIT](LICENSE) © 2026 yeyh0424