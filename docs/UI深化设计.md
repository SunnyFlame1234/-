# 舒城麻将训练版 · UI 深化设计说明（v2「徽韵」主题 · 第 4 轮）

> 基线：`SunnyFlame1234/-`（舒城麻将训练版 v2，纯 HTML + CSS + 原生 JS，无构建、无依赖）
> 只动界面/表现层（`index.html` / `css/style.css` / `src/ui.js` / `src/audio.js` / `src/main.js`），规则层与 `test/` 零改动。
> 已确认并落地：Q1 桌面优先 · Q2 图形化牌面 · Q3 徽韵墨绿 · **Q4 音效** · **Q5 训练曲线** · **Q7 上家/下家手牌一列竖排 + 中间牌墙放大**；Q6（大模型复盘）未确认，默认不做。
> 日期：2026-12-24

---

## S1 结论摘要

| # | 结论 | 可执行动作 |
|---|---|---|
| 1 | 开源基线是**纯前端网页游戏**（不是 Godot 工程），因此照搬规则层、重做表现层是成本最低、回归风险最小的路线。 | 保留 `src/tiles.js / wall.js / winCheck.js / scoring.js / fourJoker.js / game.js / ai.js / trainer.js` 与全部 `test/`，只替换 `index.html`、`css/style.css`、`src/ui.js`。 |
| 2 | 主题按 **Q3「徽韵墨绿」**：徽墨底、舒席（舒城竹编）绿呢桌面、木框鎏金线、墨玉牌背。所有视觉资产纯 CSS，**0 张图片、0 个外部字体、0 个音频文件**，保持「双击即开、体积小」。 | 直接打开 `index.html` 验收；`style.css` 顶部 `:root` 是全部设计 token。 |
| 3 | 牌面按 **Q2 全部图形化**：万子＝书法数字 +「萬」；筒子＝蓝/红圆点阵；条子＝竹节阵（1 条为幺鸡剪影）；红中＝朱印「中」。28 种牌面无一张位图。 | 打开 `tools/tiles-gallery.html`；几何/数量由 `node tools/verify-tiles.mjs` 校验（61 张牌面 0 问题）。 |
| 4 | 按 **Q1 桌面优先**：`1fr + 300px` 侧栏、`max-width 1640`；手牌牌宽按手牌区可用宽度反算，**1280×800 笔记本上 14 张恒排一行**。 | 见 4.7 断点表与 5.2 实测（`laptop1280.handRows: 1`、`rowCounts: [14]`）。 |
| 5 | **Q4 音效已落地**：新增 `src/audio.js`，用 Web Audio API 现场合成 7 种音效（按钮 / 摸牌 / 落牌 / 碰 / 杠 / 自摸 / 流局），**不引入任何音频文件**；顶栏新增「音效」开关（`sc.sound`，默认开）；首次点击页面后出声，遵守浏览器自动播放策略。 | 点任何按钮或打一张牌即可听到；自检见 `ui-report.json` 的 `audio`（`state: "running"` + 各音效计数）。 |
| 6 | **Q5 训练曲线已落地**：结算面板新增「训练曲线 · 近 N 局」（SVG 折线：出牌正确率鎏金实线 + 决策正确率米白虚线）、图例与均值、**常错牌型 Top 3** 表（牌型 / 你打过 / 打错 / 正确率 / 当时推荐）与「清空历史」。历史存本机 `sc.history`（最多 30 局，曲线取近 20 局），刷新或重新开始对局都不丢。 | 打完一局看结算面板；自检见 `ui-report.json` 的 `round1Trend / round2Trend / historyAfter1 / historyAfter2 / clearHistory`。 |
| 7 | **Q7 侧席单列 + 牌墙放大已落地（桌面 ≥1001px）**：上家 / 下家手牌改成**一列竖排**（13~14 张自上而下），席位收窄到 116px，让出的宽度全给中间；牌墩从 20×29 放大到 **30×44**（面积约 2.3 倍，14 墩一面墙），牌池中心加宽到 320–520px。碰 / 杠的牌放在手牌右侧第二列，没有碰杠时该列自动收成 0 宽。 | 桌面 1440 看牌桌；自检见 `ui-report.json` 的 `seatLayout`、`wallSize`、`sideMelds`。 |
| 8 | 规则与训练口径未被改动：`npm test` **64/64**；牌面自检 **61 牌面 0 问题**；无头浏览器自动打完**两局**、控制台 **0 报错**；桌面 / 笔记本 / 手机三视口与手机结算面板均无横向溢出。 | 见 5.2，可复跑三条命令。 |

---

## S2 适用口径声明

| 项 | 口径 |
|---|---|
| 依据版本 | 基线仓库 `SunnyFlame1234/-` main 分支（2026-12-24 拉取）；规则以仓库内 `需求文档.md` 为唯一权威来源，本版未改规则 |
| 技术栈 | HTML5 + CSS3（无预处理器）+ 原生 ES5 风格 JS（IIFE，普通 `<script>` 加载），无构建、无依赖、离线可用 |
| 运行方式 | `file://` 双击 `index.html`，或任意静态服务器；Node ≥ 21 可跑 `npm test` 与 `tools/*.mjs` |
| 验证环境 | Windows / Microsoft Edge（Chromium，无头模式 `--headless=new`）/ Node v22.23.4 |
| 未验证环境 | Firefox、Safari、真实手机触屏、无楷体字体的系统（回落到宋体/明体）、不支持 `cqw` 容器的旧浏览器、**没有 Web Audio 的旧浏览器（音效自动静默，不影响玩法）**、真实扬声器外放的主观音量 |
| 非 Godot 工程 | 本次任务目标为网页工程，不涉及 Godot 项目配置、`.tscn`、`check_godot_project.py`；对应结论以「不适用」记录，不伪造通过项 |
| 已确认决策 | Q1 桌面优先；Q2 图形化牌面；Q3 徽韵墨绿；**Q4 音效（需要）**；**Q5 训练曲线（需要）**；**Q7 上家/下家手牌一列竖排 + 尽量加大中间牌墙** —— 用户 2026-12-24 确认 |

**显式假设（已按 Q1–Q5 收敛）**

- **【假设 H1】** 主场景桌面 1280–1640 宽，手机 390 宽作为次场景可玩。
- **【假设 H2】** 视觉方向「徽韵·墨绿鎏金」——与舒城（六安、万佛湖、舒席、徽派）地域气质一致，且与原版「绿呢 + 象牙牌」语义延续。
- **【假设 H3】** 不引入图片/字体/音频文件等外部资源，守住需求文档第 11 节「纯前端、启动快、体积小」硬约束；音效因此改为**运行时合成**，产物仍是 0 个二进制资源。
- **【假设 H4】** 颜色语义隔离：品红只给「推荐打出」，鎏金只给癞子/刚打出/标题/庄家/主按钮/曲线主线，红绿蓝只给牌面花色。
- **【假设 H5】** 训练历史视为「本机训练记录」：`重新开始对局` 只清本场累计分，不清历史；要清历史用结算面板里的「清空历史」（带 `title` 说明）。

---

## S3 依据与推导（改前诊断 → 改后对策）

| # | 改前问题（基线事实） | 依据 | 改后对策 | 核验状态 |
|---|---|---|---|---|
| 1 | 顶栏 5 个裸控件平铺，无品牌锚点 | `index.html` L10-23、`style.css` L49-70 | 品牌印章「舒」+ 标题两行；开关改滑轨 Switch；下拉与按钮统一胶囊语言 | 已核验（`.topbar` 高 64px，1440 / 1280 不换行） |
| 2 | 牌面只有「汉字数字 + 花色」两行，字号写死 | `style.css` L153-191 | 第 1 轮：`--tw/--th` 驱动、字号等比；第 2 轮：牌面全面图形化（4.3） | 已核验（61 张牌面 0 问题） |
| 3 | 座位只有文字名 + 12px 徽章，行动方注意力弱 | `ui.js` L175-178 | 席位卡：头像字（我/下/对/上）+ 名字 + 庄家朱印 + 行动中徽章；`is-turn` 金边光晕 | 已核验（`seatTurn: ["seat0"]`） |
| 4 | 局面信息 6 行纯文字，骰子/癞子/余牌无层级 | `ui.js` L120-133 | 信息卡分区：局数/庄家 → 九宫格点位 CSS 骰子 → 翻开→癞子 → 杠后骰子 → 余牌进度条 → 四家累计分卡 | 已核验（`.info` 320×236 不溢出） |
| 5 | 行牌记录 12px 纯文本流，最新一条与历史无区分 | `style.css` L395-407 | 侧栏卡片化：标题鎏金竖条；行间虚线；`latest` 高亮；细滚动条 | 已核验（`logLines ≥ 1`） |
| 6 | 按钮与提示框样式朴素，提示框没有归属说明 | `style.css` L377-393 | 按钮胶囊（主操作鎏金、4 癞子杠橙色）；提示框加「AI 建议」标题条 + 品红呼吸点 | 已核验（`hintVisible: true`、`hintLines: 4`） |
| 7 | 结算面板是一串 `h2/h3/p/table`，正确率只有一行文字 | `ui.js` L209-263 | 结算卡三段式：英雄区 → 数据区（增减分卡 / 下一局庄家 / 双环形正确率卡 / 累计行）→ 复盘表 → 吸底「下一局」 | 已核验（两局自动打完 `shown: true`，卡片 861×990 适配 1440×1100） |
| 8 | 移动端单列堆叠，`.table` 被手牌撑到 698px（390 视口溢出） | 第 1 轮 `overflowX: true, table.w: 698` | 网格子项 `min-width: 0`；≤640px 左右两家并排；手牌 `nowrap` + 横滑 | 已核验（`overflowX: false`，`.table` 370 宽） |
| 9 | 固定 `clamp(4.2vw)` 手牌在 1280 宽差 1–2px，第 14 张折行 | 第 2 轮 `laptop1280.handRows: 2`、`needW 838 > 827` | 手牌区 `width:100% + container-type: inline-size`，牌宽 `min(58px, (100cqw − 80px)/14)` | 已核验（`handRows: 1`、`rowCounts: [14]`） |
| 10 | 图形牌面初版圆点被挤成一行（4 筒点径 15px 而非 24px） | 调试指标 `fDisplay: flex` | `.tile .face`（0,2,0）压过 `.face-dots{display:grid}`（0,1,0）→ 改单类 `.face`，后写覆盖切换 display | 已核验（4 筒 dotPx 24.1、8 筒 12） |
| 11 | 基线**完全没有音效**：落牌、碰杠、自摸全靠眼睛看（Q4 要） | `需求文档.md` 无音效要求；旧版 `index.html` 无音频 | 新增 `src/audio.js`：Web Audio **现场合成** 7 种音色（噪声带通 + 振荡器包络），0 文件；`act()` 按新事件播放最有代表性的一声；按钮轻触；顶栏「音效」开关 | 已核验（`audio.state: "running"`，counts 含 discard / pung / kong / draw / win / click） |
| 12 | 浏览器自动播放策略：页面一打开就 `new AudioContext()` 会被挂起，并在控制台留下告警（自检把它算作失败） | 首轮思路 | 只在 `pointerdown / keydown` 时创建并 `resume()`（`unlock`）；此前 `play()` 只计数不建节点 | 已核验（`errors: []`；`state: "running"`） |
| 13 | 结算面板只有「本局」与「本次对局累计」两行文字，看不出正确率涨没涨、哪种牌老打错（Q5 要） | 基线 `ui.js` 结算只有本局统计 | 每局结束把 `{seq, acc, dacc, correct, total, discards}` 追加进 `sc.history`（最多 30 局）；结算面板画近 20 局 SVG 折线（双线 + 虚线分段 + 悬停提示）+ 图例均值 + 常错牌型 Top 3 + 清空历史 | 已核验（`historyAfter1: 4 → historyAfter2: 5`、`lines.acc: m1 l4`、`dacc: m2 l2`、3 行常错表） |
| 14 | SVG 折线用 `viewBox` 缩放会让轴标签字体在宽屏/窄屏间忽大忽小 | 设计预判 | `mountTrend` 按 `.trend-plot` 实际像素宽度传 `w/h`，`viewBox` 与像素 1:1；`ResizeObserver` 在窗口/视口变化时重画 | 已核验（桌面 806×160、手机 338×131，`inside: true`） |
| 15 | （Godot 专属项）工程配置、场景树、设计冻结清单 | 本项目非 Godot | 不适用，不生成伪造证据 | 不适用 |
| 16 | 上家 / 下家手牌横排 3 行（6 列）占掉左右各 210px，两张侧席把中间牌墙挤到 574 宽（Q7 要） | 改动前实测：`.seat.left/.right` 210×193、手牌 3 行 6 列、`.board` 574×440、牌墩 20×29、牌池 482×346 | 侧席改**一列竖排**（flex 行：手牌列 + 碰杠列；席头绝对定位在顶部竖排），席位收窄到 `minmax(76px, 116px)`；牌墩 `--sw: clamp(19px, min(2.08vw, (100cqw − 88px) / 16.92), 30px)`、`--sh = --sw × 1.46`，侧墙宽高互换；牌池中心放宽到 `minmax(320px, 520px)` | 已核验（`seatLayout.left: {handDir: "column", handRows: 13, handCols: 1, tile: 22×30}`、`wallSize.stack: 30×44`、`.board` 762×590、`topOverflow: false`） |
| 17 | 手机 390 宽时 14 墩 × 20px = 306px 的顶墙顶出 242px 的牌池（30px×2），只是被侧墙挡住没造成页面横溢；1001 宽极窄桌面同理（牌墩 21px 时 333px > 牌池 328px） | 改动后新增指标 `wallSize.topOverflow` 在 390 与 1001 宽为 `true`（属基线遗留） | 手机（≤640）牌墩按视口收缩 `--sw: clamp(11px, (100vw − 178px)/14, 20px)`；桌面牌墩加「按牌池实际宽度反算」上界 `(100cqw − 88px)/16.92`（`.board` 设 `container-type: inline-size`） | 已核验（390 宽牌墩 15×22；1001 宽 19×28；`topOverflow: false`，360 / 320 宽同样不溢出） |
| 18 | 侧席空着的碰杠列 / 跨列席头会把单列手牌顶偏（手牌中心比席位中心偏 40px、再偏 7px） | 调试指标 `handCenter 68 vs seatCenter 110` | 碰杠块空时 `.melds:empty { display: none }`，侧席改 flex 绝对定位席头，不再用 grid 列占位 | 已核验（手牌中心 = 席位中心：1440 宽 110 = 110、1280 宽 110 = 110） |

---

## S4 设计系统（可直接照此改）

### 4.1 设计 token（`css/style.css` 顶部 `:root`）

| 组 | 变量 | 值 | 用途 |
|---|---|---|---|
| 墨/玉 | `--ink-950` / `--ink-900` / `--ink-800` | `#06110d` / `#0a1a15` / `#0f251e` | 页面底、面板底 |
| | `--jade-900` / `--jade-700` / `--jade-500` / `--jade-300` | `#0d3a2d` / `#14573f` / `#1d7459` / `#2f9d7a` | 桌面渐变、牌墙顶层、头像 |
| 木/金 | `--wood-900` / `--wood-700` / `--wood-500` | `#24120a` → `#5b3622` | 桌框、竹编纹 |
| | `--brass` / `--brass-soft` / `--brass-dim` | `#d8a94a` / `#f1d79b` / `rgba(...,.32)` | 标题、庄家、癞子、焦点环、主按钮、曲线主线 |
| 牌 | `--ivory` / `--ivory-2` / `--ivory-edge` | `#f9f4e2` / `#ece3c6` / `#cdbf99` | 牌面三段渐变与描边 |
| | `--back` / `--back-dark` | `#1c6b52` / `#0f4634` | 墨玉牌背与牌身厚度 |
| 花色 | `--wan` / `--tiao` / `--tong` / `--zhong` | `#b3221c` / `#146a37` / `#1b4c9c` / `#c01d1d` | 仅牌面图形（万子字、条子竹节、筒子圆点、红中印） |
| 推荐 | `--rec` / `--rec-bg` | `#f42fd0` / `#ffe6fb` | 仅「推荐打出」语义 |
| 文字 | `--text` / `--muted` | `#eef1ea` / `#a9b9b0` | 正文 / 次要信息 |
| 字体 | `--font-ui` / `--font-display` | 微软雅黑系 / 楷体系（STKaiti→KaiTi→Kaiti SC→Songti SC→SimSun） | 界面 / 万子与标题，全部本地字体 |

**语义隔离规则（硬约束，任何换色都不得破坏）**

1. 品红 `--rec` 只出现在「推荐打出」相关元素；不得用于警告或装饰。
2. 鎏金 `--brass` 表示「特殊/重点」：癞子、刚打出、庄家、标题、主按钮、曲线主线。
3. 红/绿/蓝只表示牌面花色（条子红竹节、筒子红点属于牌面花纹）；状态色（加分绿 `#8fe3b4`、失分红 `#ff9d9d`）只用于分值与标记。
4. 推荐牌必须有 ≥3 种非颜色线索：抬高 18px、白/品红双圈、上方「▼ 推荐」标签，其余手牌压暗到 `brightness(0.72)`。

### 4.2 组件规格

| 组件 | 结构（DOM） | 关键规格 |
|---|---|---|
| 顶栏 `.topbar` | `.brand` + `.controls`（3 开关 + 下拉 + 按钮） | sticky 置顶 + `blur(10px)`；1440 宽实测高 64px，390 宽 127px（两行） |
| 开关 `.switch` | `input[checkbox]` + `.switch-track` + `.switch-text` | 36×20 轨道，选中态鎏金渐变；`:focus-visible` 焦点环；`#opt-hint / #opt-reveal / #opt-sound` |
| 牌 `.tile` | `.face`（图形牌面）+ 可选 `.sub` + 可选 `.joker-tag` | `--tw/--th` 默认 42×58；`.small` 26×36；牌池 24×33；**手牌 `min(58px, (100cqw − 80px)/14) × 1.38`**；厚度 4 层 `box-shadow` |
| 癞子 `.tile.joker` | 同上 + `.joker-tag` | 金边 2px + 暖金渐变底 + 右上角圆形「癞」 |
| 推荐 `.tile.recommend` | 同牌 + `::before` 标签 | `translateY(-18px)`；`recommend-pulse` 1.15s 呼吸；`z-index:3` |
| 方牌 `.tile.back` | 无文字 | 墨玉渐变 + 45° 织纹 + 中心高光点 |
| 骰子 `.die` | 9 个 `<i>`，`data-v=1..6` | 22×22；按 `data-v` 点亮九宫格点位；`aria-label` 写点数 |
| 局面信息 `.info` | `.info-head` / `.info-row`×2 / `.info-wall` / `.scores` | 实测 320×236（桌面）；余牌条 `width = remaining/112` |
| 席位卡 `.seat` | `.seat-head` + `.hand` + `.melds` | 状态类 `is-turn / is-dealer / is-claim` |
| 提示框 `.hint` | `.hint-title` + `.hint-line` + `.hint-pick` | 左 3px 品红边；宽 `min(760px,100%)` |
| 操作按钮 `.actions button` | 文本按钮 | 高 ≈40px、圆角 999px；`.primary` 鎏金、`.special` 橙、默认玻璃；点击带 `click` 音效 |
| 牌墙 `.stack` | `.lyr.bottom` + `.lyr.top` | 状态 `next / head / tail / taken` |
| 结算 `.result > .result-card` | `.result-hero` + `.result-body`（detail / delta / stats / **trend** / review）+ `.result-foot` | 卡片 `min(880px,96vw)`、`max-height: 92vh` 内部滚动；`conic-gradient` 环形卡 |
| 训练曲线 `.result-trend` | `.trend-head`（标题 + 清空历史）+ `.trend-plot`（SVG）+ `.trend-legend` + `.trend-note` + `.trend-sub` + `.mistake-wrap` | 见 4.5 |
| 音效开关 `#opt-sound` | 复用 `.switch` | 默认开；`sc.sound`；关→开时播一声 `draw` 作确认 |

### 4.3 图形化牌面规格（Q2 定案）

所有牌面由 `ui.js` 的 `graphicalFace()` 生成，`css/style.css` 的「图形化牌面」段绘制，**无图片、无 Canvas、无 SVG 文件**。

| 花色 | DOM 类 | 绘制方式 | 尺寸关系（牌 72×100 实测） |
|---|---|---|---|
| 万子 1–9 | `.face-num` + `.sub-wan` | 楷体数字 +「萬」，`--wan` | 数字字高 40px = `0.40×th`，萬 30px = `0.30×th`；小牌 18.8 / 14.1px |
| 筒子 1–9 | `.face-dots`（grid + `container-type: size`）+ `.dot` | 径向渐变圆点 + 高光，蓝 `--tong`，红点 `--tong: #bf2a22` | 点径 `calc(100cqmin / --n × 0.80)`：1 筒 44.5、2/4 筒 24.1、3/5/6/7/9 筒 16、8 筒 12；1 筒 `big` ×0.74 |
| 筒子布局 | `DOT_LAYOUT` | 1 / 2 竖列 / 3 斜线 / 4 四角 / 5 四角+中心 / 6 两列三排 / 7 上斜 3+下 4 / 8 两列四排 / 9 九宫格 | 红点：5 筒中心、7 筒首点、9 筒中间一排 |
| 条子 2–9 | `.face-bamboo` + `.stick` | 绿渐变竹节 + 两处竹节深色带 + 高光，圆角 42%/10% | 竹节 `calc(100cqmin / --n × 0.36)` 宽 × 86% 高：2 条 10.8×37.9、5/9 条 7.2×25.3 |
| 条子布局 | `BAMBOO_LAYOUT` | 2 竖列 / 3 三角 / 4 两列 / 5 四角+中心 / 6 两列三排 / 7 上 3+下 4 / 8 两列四排 / 9 三列三排 | 红竹节：5 条中心、7 条首根、9 条中间竖列 |
| 幺鸡（1 条） | `.bird-face` > `.bird` > 6 个 `<b>` | 尾 / 身 / 翅 / 头 / 眼 / 喙（`clip-path: polygon`） | 6 部件齐全（自检 `parts: 6`） |
| 红中 | `.face-zhong` > `.zhong-char` | 朱印方块 + 米白「中」 | 印面 51.8×51.8（`74%` + `aspect-ratio:1`）；小牌 23.7×23.7 |
| 癞子说明 | `.sub-zhong` | 红中作癞子时右下角 `=X万` | `0.165×th` |

**实现要点（踩过的坑）**

1. `.face` 必须用**单类**选择器；`.tile .face`（0,2,0）会压过 `.face-dots{display:grid}`，圆点挤成一行。
2. `.face-dots/.face-bamboo` 同时写静态回落宽度（如 `width: 20%`）再被 `calc(100cqmin…)` 覆盖。
3. `.bird-face { container-type: normal }`，幺鸡不参与 `cqmin` 体系。
4. 手牌区也有 `container-type: inline-size`（供 `100cqw` 算牌宽），与牌面内部 `cqmin` 容器互不干扰。

### 4.4 音效规格（Q4 定案，`src/audio.js`）

**原则**：不加任何音频/字体/图片文件（守住「0 资源、双击即开」），全部用 Web Audio API **运行时合成**：
- 噪声「嗒」= 一阶低通白噪声（Buffer 只建一次复用）+ `bandpass` + 指数衰减包络 → 木质感，不像电子滴答；
- 闷响 = `sine` 振荡器下滑（`exponentialRampToValueAtTime`）模拟牌撞桌面的低频；
- 旋律 = `triangle` + 高八度 `sine` 泛音。

| 音效名 | 触发点（`main.js`） | 合成配方 | 相对音量 |
|---|---|---|---|
| `click` | 点操作按钮（`button()` 包一层） | 噪声 22ms，bandpass 2600Hz Q2.4 | 0.07 |
| `draw` | 摸牌事件 `draw`；音效开关由关→开时确认 | 噪声 34ms 2100Hz + sine 310→230Hz 70ms | 0.13 / 0.06 |
| `discard` | 出牌事件 `discard`（自己与 AI） | 噪声 55ms 1050Hz Q1.3 + sine 190→120Hz 100ms | 0.30 / 0.16 |
| `pung` | 碰事件 `pung` | 两声连击（0 / 75ms）：噪声 980Hz + sine 178Hz，第二声略轻 | 0.30→0.24 |
| `kong` | 明杠 `kong` / 暗杠 `concealedKong` / 补杠 `addKong` / `fourJokerKong` | 三声渐沉（900Hz→160Hz 递减）+ sine 92→58Hz 300ms 低鼓 | 0.23–0.28 / 0.15 |
| `win` | 自摸事件 `win` | C5-E5-G5-C6 五声音阶上行（音距 85ms，triangle 0.55s + 高八度泛音）+ 高频噪声微光 | 0.16 / 0.045 |
| `drawn` | 流局事件 `drawn` | G4→E4→C4 三音下行 triangle | 0.12 |

**播放规则**

- 一次操作可能带多条事件（AI 先摸牌再打出）：`playEventSound()` 按优先级 `win > drawn > kong类 > pung > discard > draw` 只放**一声**。
- 总音量 `MASTER = 0.55`；开关关掉后 `play()` 直接返回（仍计数，便于自检）。
- **自动播放策略**：`pointerdown / keydown`（捕获阶段）触发 `unlock()` 才 `new AudioContext()` 并 `resume()`；在此之前 `play()` 不创建节点，避免控制台告警。
- 自检 `SCAudio.report()` → `{ enabled, state, counts, voices }`；`verify-ui.mjs` 用 `--autoplay-policy=no-user-gesture-required` 让无头环境也能进入 `running`。

### 4.5 训练曲线与常错牌型规格（Q5 定案）

**数据结构（`localStorage` 键 `sc.history`，JSON 数组，最多 30 局）**

```json
{ "seq": 4, "n": 1, "at": 1790000000000,
  "acc": 1, "dacc": 0.5, "correct": 10, "total": 10, "dCorrect": 2, "dTotal": 4,
  "discards": [["w5", 0, "t3"], ["b7", 1, "b7"]] }
```

| 字段 | 含义 |
|---|---|
| `seq` | 跨场次连续的训练局序号（曲线横轴「第 N 局」） |
| `n` | 本场对局的第几局（悬停提示「本场第 n 局」） |
| `acc` / `dacc` | 本局出牌正确率 / 决策正确率（0–1，或 `null` 表示本局没有可统计项） |
| `correct`/`total`、`dCorrect`/`dTotal` | 分子分母，用于悬停提示 |
| `discards` | 每一手 `[打出的牌, 是否与推荐一致(0/1), 推荐的牌]`，用于常错牌型聚合 |

**折线图（`trendSvg` / `mountTrend`）**

| 项 | 规格 |
|---|---|
| 取数 | 最近 20 局；无历史时显示空状态文案 |
| 尺寸 | `viewBox` 与像素 1:1（`w` = `.trend-plot` 实际宽，`h` = 164 / 窄屏 132）；`ResizeObserver` 在宽度变化时重画 |
| 坐标 | 留白 L34 / R12 / T14 / B18；Y 轴 0 / 50 / 100% 三条网格（0 为实线）；横轴只标首尾「第 N 局」 |
| 出牌线 | 鎏金实线 `stroke: var(--brass)`，线宽 2.2，`stroke-linejoin: round`；数据点 3.6px 米白实心点 + 深色描边 |
| 决策线 | 米白虚线 `#cfe0d8`，1.6，`dasharray 5 4`；点 2.6px 空心；与出牌点重合（数值相同）时不再叠点 |
| 断线 | 某局 `null` 时折线断开（`M` 重新起笔），不硬连 |
| 悬停 | 每个点内嵌 `<title>`：`第 4 局（本场第 1 局） · 出牌正确率 100%（10/10） · 决策正确率 50%（2/4）` |
| 无障碍 | `role="img"` + `aria-label`（由 `trendLabel()` 生成平均与首尾值） |
| 图例 | 出牌正确率 / 决策正确率（有线才显示）/ `近 N 局平均：出牌 76% · 决策 75% · 最近 100%` |
| 说明 | 「曲线保留最近 20 局，历史存在本机浏览器（最多 30 局），刷新或重新开始对局都不会丢。」 |

**常错牌型 Top 3（`mistakeList`）**

- 聚合范围：近 20 局所有 `discards`，按「打出的牌」分组；
- 只保留打错 ≥1 次的牌，排序 `打错次数 ↓ → 该牌错误率 ↓ → 牌名`，取前 3；
- 列：`牌型`（图形牌面 + 名称）/ `你打过` / `打错`（红字）/ `正确率`（鎏金）/ `当时推荐`（打错时最常被推荐的前 2 张牌面）；
- 没有打错时显示「近 N 局没有打错的牌，继续保持。」。

**清空历史**：`trend-head` 右侧 `.link-btn`「清空历史」→ `totals.clearHistory()` → 清 `sc.history` 并重画结算面板为空状态。

### 4.6 动效规格

| 动效 | 触发 | 参数 | 降级 |
|---|---|---|---|
| 摸牌入场 `tile-in` | `.tile.new:not(.recommend)` | 0.24s ease-out，`translateY(-10px) scale(.9) opacity .35 → 1` | `prefers-reduced-motion` 关闭 |
| 推荐呼吸 `recommend-pulse` | 被推荐的牌 | 1.15s ease-in-out 无限循环，光晕 10px ↔ 22px | 关闭 |
| 行动方呼吸 `turn-glow` | `.badge.turn`、`.seat.is-turn` | 1.4s / 0.25s 边框与光晕过渡 | 徽章关闭，席位保留静态边 |
| 悬停/按下 | `.tile.clickable:hover` / 按钮 `:active` | 上浮 10px（推荐 21px）/ 下沉 2px | 关闭过渡 |
| 结算入场 `result-in` | `.result-card` 首次显示 | 0.28s ease-out，上移 14px + 缩 0.97 → 1 | 关闭 |
| 杠后补牌 `taken-blink` | `.stack.taken` | 0.9s × 4 次橙色光晕 | 关闭 |

### 4.7 响应式断点（Q1 桌面优先）

| 断点 | 布局 | 关键改动 |
|---|---|---|
| > 1240px（主场景） | 牌桌 + **300px** 侧栏，`max-width 1640`，内边距 18/24px | 三列 `minmax(76px,116px) / 1fr / minmax(76px,116px)`：**侧席一列竖排**、中间牌墙吃满余宽。手牌牌宽按手牌区宽度反算，14 张恒排一行。实测 1440×1100 `.table` 1074×1184~1207、`.board` 762×590、牌墩 30×44；1280×800 `.table` 914×1124~1150、`.board` 602×533、牌墩 27×39、手牌 14 张单行（牌 56×77） |
| ≤ 1240px | 牌桌 + 240px 侧栏，侧席 100px（仍为桌面布局、侧席仍竖排） | 三列收紧为 `minmax(84px,104px) / 1fr / minmax(84px,104px)`，侧席碰杠小牌 16×22；1100 宽实测 `.board` 532×470、牌墩 23×33；1001 宽 `.board` 433×478、牌墩 19×28 |
| ≤ 1000px | 单列；牌桌 上→左→右→中→我 纵向，左/右两家回到**横排折行** | 侧栏取消 sticky，日志 220px 高；手牌仍 `nowrap`（≥1001px 的 cqw 规则不再生效）；牌墩回到 20×29（900 宽实测 `.board` 836×440） |
| ≤ 640px | 顶栏两行；上 / 左·右并排 / 中 / 我 | 手牌 `nowrap` + `overflow-x:auto`，牌 42×60；**牌墩按视口收缩** `--sw: clamp(11px, (100vw−178px)/14, 20px)`（390 宽 15×22）整面墙不顶出牌池；结算卡内边距 14px；训练曲线按窄屏宽重画（338×131），常错表 3 行不横滑 |

**手牌尺寸公式**

```css
@media (min-width: 1001px) {
  .seat.bottom .hand.mine { width: 100%; flex-wrap: nowrap; container-type: inline-size; }
  .seat.bottom .hand.mine .tile:not(.small) {
    --tw: min(58px, calc((100cqw - 80px) / 14));
    --th: calc(var(--tw) * 1.38);
  }
}
```

80px = 14 个 4px gap + 16px 分隔符 + 2px `.new` 左边距 + 6px 余量。不支持 `cqw` 时回落 `clamp(40px, 4.2vw, 58px)`（回落路径未在旧浏览器实测）。

### 4.8 无障碍

- 每张牌 `title` + `aria-label` 写明「六万（癞子）（推荐打出）」；图形牌面同样有语义文本；骰子带点数 `aria-label`。
- 「推荐」不只靠颜色（4.1 硬约束 4）。
- 所有可点按钮、开关、牌有 `:focus-visible` 焦点环；开关 input 保留原生焦点与键盘空格切换。
- 折线图 `role="img"` + `aria-label` 概括平均与首尾；每个数据点带 `<title>`。
- 上家 / 下家手牌改成竖排单列后，牌本身的 `title` / `aria-label` 不变（每张牌仍有「六万」「六万（癞子）」这类语义文本），只是版式从横排改竖排。
- 音效可在顶栏一键关闭并本机记住；`prefers-reduced-motion` 关闭动效（不关音效——声音由用户独立开关控制）。
- 文本对比度：正文 `#eef1ea` on `#06110d` ≈ 16:1；次要文字 `#a9b9b0` ≈ 8:1；提示文字 `#dfe8e2` on `#081813` ≈ 12:1（sRGB 相对亮度估算）。

### 4.9 桌面牌桌：侧席单列 + 大牌墙（Q7 定案，≥1001px 生效）

**上家 / 下家（`.seat.left` / `.seat.right`）**

```css
.table { grid-template-columns: minmax(76px, 116px) minmax(0, 1fr) minmax(76px, 116px); }

.seat.left, .seat.right {                 /* 一行两块：手牌列 + 碰杠列，整体居中 */
  position: relative; align-self: stretch; width: 100%;
  display: flex; flex-direction: row; align-items: center; justify-content: center; gap: 4px;
  padding: 86px 4px 10px; text-align: center;
}
.seat.left .seat-head {                   /* 席头绝对定位在顶部，不参与宽度计算，手牌列才严格居中 */
  position: absolute; top: 12px; left: 0; right: 0;
  flex-direction: column; align-items: center; gap: 3px; margin: 0;
}
.seat.left .hand  { flex: none; flex-direction: column; flex-wrap: nowrap; gap: 0; }
.seat.left .hand .tile { --tw: clamp(19px, 1.6vw, 22px); --th: calc(var(--tw) * 1.38); margin-bottom: 3px; }
.seat.left .melds { flex: none; flex-direction: column; gap: 8px; }
.seat.left .melds:empty { display: none; }                       /* 没碰杠时整块不占位 */
.seat.left .meld  { flex-direction: column; align-items: center; gap: 2px; margin: 0; }
.seat.left .meld-tiles { flex-wrap: wrap; justify-content: center; max-width: 79px; row-gap: 2px; }
.seat.left .melds .tile.small { --tw: 18px; --th: 25px; }        /* 碰 3 张 56px / 明杠 4 张 75px，都一行 */
```

- **手牌一列自上而下**：14 张（摸牌后）在 1440 宽为 22×30 → 手牌列高 462px；1280 宽 20×28 → 392px；1100 宽 19×26 → 364px。牌的 `title` / `aria-label` 不变（每张牌仍是「六万」「六万（癞子）」这类语义文本），只是版式从横排改竖排。
- **碰 / 杠放在手牌右侧**（同一 flex 行）：块内是「标签在上、牌一行」；1440 / 1280 宽下手牌 22/20 + 间隔 4 + 碰 56 / 明杠 75 ≤ 席内宽 108，**碰与明杠都保持一行**（自检 `sideMelds.leftPung.meldCols: 3`、`rightKong.meldCols: 4`）。没有碰杠时 `.melds:empty { display:none }`，手牌列与席位中心完全对齐（自检 `handCenter == seatCenter`）。碰杠是横排，不改变手牌列高度，**不会把牌桌顶高**。
- **1001–1240 窄桌面**（媒体查询 `(min-width:1001px) and (max-width:1240px)`）：侧席收窄到 100px、碰杠小牌降到 16×22（碰 47px、明杠 63px 仍一行）；牌池中心列下限收到 272px、弃牌侧列 44px，信息卡不至于把两侧弃牌列挤没。
- **≤1000px**：这些规则整段不生效，上家 / 下家回到原来的横排折行（手机 390 宽 `handDir: "row"`、4 行 4 列）。

**中间牌墙（`.wall-* .stack`）**

| 项 | 改前 | 1440 宽 | 1280 宽 | 1100 宽 | 1001 宽 |
|---|---|---|---|---|---|
| 正面牌墩（上 / 下墙） | 20×29 | **30×44** | 27×39 | 23×33 | 19×28 |
| 侧面牌墩（左 / 右墙，转 90°） | 28×20 | **44×30** | 39×27 | 33×23 | 28×19 |
| 墩间距 | 2px | 3px | 3px | 3px | 3px |
| 一面墙 14 墩的长度 | 306px | 459px | 417px | 361px | 305px |
| 牌池（`.pond`）宽×高 | 482×346 | 631×458 | 480×412 | 421×359 | 334×379 |
| 牌池中心信息卡实得宽 | 320 | 465 | 320 | 295 | 272 |
| 牌墩面积 | 580px² | **1320px²（≈2.3×）** | 1053px² | 759px² | 532px² |
| 牌墙区域（`.board`） | 574×440 | **762×590** | 602×533 | 532×470 | 433×478 |

```css
@media (min-width: 1001px) {
  .board { padding: 12px; gap: 10px; container-type: inline-size; }
  .table {
    /* 取「2.08vw」与「按牌池可用宽度反算」的较小值，再夹在 19–30px。
       反算式：牌池宽 = 牌池容器 − 内边距 24 − 两侧墙 2×(--sh = 1.46×--sw) − 列间距 20；
       14 墩墙长 = 14×--sw + 13×3；两者相等留 4px 余量 → --sw = (100cqw − 88) / 16.92。 */
    --sw: clamp(19px, min(2.08vw, (100cqw - 88px) / 16.92), 30px);
    --sh: calc(var(--sw) * 1.46);
  }
  .wall { gap: 3px; }
  .wall-top .stack, .wall-bottom .stack { width: var(--sw); height: var(--sh); }
  .wall-left .stack, .wall-right .stack { width: var(--sh); height: var(--sw); }
  .pond { padding: 10px; gap: 8px; grid-template-columns: minmax(64px, 1fr) minmax(320px, 520px) minmax(64px, 1fr); }
  .pond-center { padding: 12px 14px; }
}
```

- 牌墩尺寸由两条约束共同决定：① **高度**不能把牌桌拉高——牌桌中段高度由侧席 14 张牌 + 席头决定（1440 宽 590px），一面墙 `14×30 + 13×3 = 459px` 加两侧墙 2×44 正好填满；② **宽度**不能顶出牌池——`(100cqw − 88px)/16.92` 在 1001–1100 宽接管，把牌墩压到 19–23px。
- 墩内两层错位与指示牌字号同步放大（`.wall-top .lyr { height: calc(100% - 10px) }`、`.lyr.top { bottom: 10px }`、`.lyr.up 11px`、侧墙 10px、红中 14px）。
- 手机（≤640）牌墩另按视口收缩，修掉基线遗留的顶墙顶出牌池 30px 的问题（见 S3 第 17 条）。

---

## S5 实施与验证记录

### 5.1 文件改动清单（改前 vs 改后）

| 文件 | 状态 | 说明 |
|---|---|---|
| `src/tiles.js` `winCheck.js` `scoring.js` `fourJoker.js` `wall.js` `game.js` `ai.js` `trainer.js` | **未改** | 规则、牌墙、计分、AI、训练统计原样保留 |
| `test/*.test.js`（5 个文件） | **未改** | 64 项测试原样保留 |
| `需求文档.md` | **未改** | 仍是规则唯一权威来源 |
| `index.html` | 重写（104 → 110 行） | 顶栏加 `#opt-sound` 音效开关；`<script src="src/audio.js">` 插在 `ui.js` 之前；所有原有 id 保持 |
| `src/audio.js` | **新增**（177 行） | Web Audio 现场合成 7 种音效；`SCAudio = { play, unlock, setEnabled, isEnabled, report }`；手势自动 `unlock` |
| `src/main.js` | 修改（256 → 332 行） | `sc.sound` 设置与开关；`act()` 按新事件放音（`playEventSound`）；`button()` 轻触音；`sc.history` 读写（`loadHistory / saveHistory / recordRound / clearHistory`，最多 30 局）；结算时把 `history` 与 `clearHistory` 挂到 `totals`；`重新开始` 文案注明「训练曲线历史保留」 |
| `src/ui.js` | 重写（266 → 606 行） | 导出 `SCUI` 的 13 个成员**完全一致**；新增 `svg()`、`trendPoints()`、`trendSvg()`、`mountTrend()`、`mistakeList()`、`trendSection()`；`renderResult` 在 stats 与 review 之间插入 `.result-trend`，挂载后按实测宽度画图 |
| `css/style.css` | 重写（519 → 1405 行） | 第 3 轮新增「训练曲线与常错牌型」段；第 4 轮（Q7）：`.table` 三列改 `minmax(76px,116px) / 1fr / minmax(76px,116px)`、新增「桌面：侧席单列」与「桌面：中间牌墙放大」两段（约 80 行：`.seat.left/.right` 竖排 grid、`.hand` column、`.melds` 第二列、`--sw/--sh` 牌墩、牌池加宽），≤640px 牌墩按视口收缩 |
| `tools/verify-ui.mjs` | 修改（347 → 413 行） | 第 3 轮：自动播放策略参数、预置 3 局历史后实打 2 局、`seededHistory / historyAfter1 / historyAfter2 / resultModal2 / round1Trend / round2Trend / resultMobile / audio / audioToggle / clearHistory`；第 4 轮（Q7）：`seatLayout`（侧席手牌 `handDir / handRows / handCols / tile / insideSeat`）、`wallSize`（牌墩尺寸、每面墙墩数、顶/侧墙是否溢出）、`sideMelds`（往侧席塞 3 张碰 + 4 张明杠验证排版） |
| `tools/verify-tiles.mjs`、`tools/tiles-gallery.html` | 第 2 轮新增 | 牌面几何自检与规格表 |
| `docs/screenshots/*.png` | 更新 | 桌面 / 笔记本 1280 / 移动 / 结算（桌面，5 局曲线）/ 结算（手机，338 宽曲线）/ 牌面规格表 共 6 张 |
| `README.md` | 更新 | 音效与训练曲线说明、验证命令、截图清单 |

### 5.2 验证证据（可复跑）

```bash
# 1. 规则回归：必须 64/64
cd shucheng-mahjong-v2 && npm test

# 2. UI 自检：无头 Edge；清空并预置 3 局历史 → 实打 2 局 → 检查三视口、结算、曲线、常错表、音效、清空历史
node tools/verify-ui.mjs
# 产物：tools/ui-report.json 与 tools/shots/v2-desktop.png | v2-laptop-1280.png | v2-mobile.png | v2-result.png | v2-result-mobile.png

# 3. 牌面自检：几何与数量校验 + 规格表截图
node tools/verify-tiles.mjs
# 产物：tools/tiles-report.json 与 tools/shots/tiles-gallery.png
```

**本轮实测（`tools/ui-report.json`，每次发牌随机，结构类指标稳定、计数类会变）**

| 指标 | 实测值 | 判定 |
|---|---|---|
| `npm test` | tests 64 / pass 64 / fail 0 | 通过 |
| 控制台错误/警告（`errors`） | `[]` | 通过 |
| 牌面自检 | `tiles: 61 / faces: 61 / problems: [] / errors: []` | 通过 |
| 桌面 1440×1100 | `overflowX: false`、`.topbar` 高 64、`.table` 1074×1184、`.board` 762×590、`.pond` 631×458、手牌牌面 58×80 | 通过 |
| 笔记本 1280×800 | `overflowX: false`、`handRows: 1`、`rowCounts: [14]`、牌 56×77、`.table` 914×1124、牌墩 27×39 | 通过 |
| 移动 390×844 | `overflowX: false`、`.topbar` 高 127、`.table` 370×1261、`.board` 334×406、`.pond` 254×326、手牌 42×60 | 通过 |
| 侧席单列（Q7，桌面） | `seatLayout.left/right`: `handDir: "column"`、`handRows: 13`、`handCols: 1`、牌 22×30、`insideSeat: true`、席位 116×590；手牌列中心 = 席位中心（110 = 110） | 通过 |
| 侧席单列（Q7，手机） | `handDir: "row"`、`handRows: 4`、`handCols: 4`、席位 161×237、牌 26×36（≤1000 宽回到横排折行，不被竖排撑高） | 通过 |
| 中间牌墙（Q7，桌面） | `wallSize`: `stack 30×44`、`stackSide 44×30`、`wallTop 631×44`（含 14 墩）、`wallLeft 44×458`、`stacksPerWall: 14`、`topOverflow: false`、`sideOverflow: false`；另在 1280 / 1100 / 1001 宽复量：牌墩 27×39 / 23×33 / 19×28，均 `topOverflow: false` | 通过 |
| 中间牌墙（Q7，手机） | `stack 15×22`、`wallTop 254×22`、`topOverflow: false`（修掉基线遗留的顶墙溢出） | 通过 |
| 侧席碰杠牌（Q7） | 注入 3 张碰 + 4 张明杠：`leftPung {meldTiles: 3, meldRows: 1, meldCols: 3}`、`rightKong {meldTiles: 4, meldRows: 1, meldCols: 4}`、`allInsideSeat: true`、`overflowX: false`，牌桌高度不变 | 通过 |
| 侧席 14 张牌（Q7） | 侧席各补 1 张到 14 张：1440 宽手牌 14 行、席高仍 590，牌桌高度 1184 不变；1280 / 1100 同样不变 | 通过 |
| 历史持久化（Q5） | `seededHistory: 3` → 第 1 局后 `historyAfter1: 4` → 第 2 局后 `historyAfter2: 5`；`historySample` 含 `seq/acc/dacc/discards` | 通过 |
| 训练曲线（5 局：3 示例 + 2 实打） | 标题「训练曲线 · 近 5 局」；`lines`: `acc {m:1, l:4}`（5 点连成一条）、`dacc {m:2, …}`（示例第 2 局 `dacc: null` 处断开重起笔；后续 `l` 随两局实打的决策次数为 0–2）；`accDots: 5`；`axisLabels: ["100%","50%","0%","第 1 局","第 5 局"]`；图例「近 5 局平均：出牌 76% · 决策 75% · 最近 100%」；SVG `aria-label` 完整 | 通过 |
| 折线几何 | 桌面 `plotBox 812×166`、`svgBox 806×160`、`inside: true`；手机 `svg 338×131`（ResizeObserver 重画） | 通过 |
| 常错牌型 Top 3 | 表头 `["牌型","你打过","打错","正确率","当时推荐"]`；3 行（示例历史中 `w5`/`z`/`b3` 各打错 2 次，正确率 0% / 0% / 33%）；`recTiles: 4`（当时推荐的牌以图形牌面渲染） | 通过 |
| 清空历史 | 点击后 `historyLen: 0`、`svgGone: true`、空状态文案出现 | 通过 |
| 结算面板（桌面） | 两局均 `shown: true`；第 2 局卡片约 854×982 适配 1440×1100（`fitsViewport: true`） | 通过 |
| 结算面板（手机） | `overflowX: false`、卡片 374×776 适配、`mistakeScrolls: false` | 通过 |
| 音效（Q4） | `toggle: true / checked: true`；`state: "running"`；`counts` 见 `discard / pung / kong / draw / win / click` 若干次；`voices` 7 种 | 通过 |
| 音效开关 | 关：`offEnabled: false`、`sc.sound = "0"`；再开：`onEnabled: true` | 通过 |

**未覆盖 / 未校验**：真实扬声器的主观音量与音色、Firefox/Safari 的 Web Audio 差异、自动播放策略在真实浏览器的首次点击时序（无头环境用 `--autoplay-policy=no-user-gesture-required` 代替）、`localStorage` 被用户清空后的历史丢失（属预期）、真实手机触屏手感、无楷体环境字形回退、不支持 `cqw` 的旧浏览器回落。

---

## S6 边界与待核实

| 事项 | 影响 | 提供方 | 闭合方式 | 不闭合后果 | 当前状态 |
|---|---|---|---|---|---|
| Q1 主场景桌面优先 | 断点权重与手牌尺寸上限 | 用户 | — | — | **已确认**（300px 侧栏 / 手牌 58×80 上限 / 1280 单行） |
| Q2 图形化牌面 | 牌面 DOM 与纯 CSS 规格 | 用户 | — | — | **已确认并落地**（4.3，61 张 0 问题） |
| Q3 徽韵墨绿 | `:root` token | 用户 | — | — | **已确认** |
| Q4 音效 | 新增 `src/audio.js`；无音频文件 | 用户 | — | — | **已确认并落地**（4.4，`state: running`） |
| Q5 训练曲线 | 结算新增曲线 + 常错牌型 + `sc.history` | 用户 | — | — | **已确认并落地**（4.5，5 局曲线 / Top3 / 清空） |
| Q7 侧席单列 + 大牌墙 | 桌面 ≥1001px：上家/下家手牌一列竖排、牌墩 30×44、牌池加宽；侧席碰杠放第二列 | 用户 | — | — | **已确认并落地**（4.9，`handRows: 1 列`、`stack 30×44`、碰杠 1 行） |
| 侧席手牌是否要「侧转 90°」（真实麻将朝向） | 现为牌面朝上竖排（字正），未做旋转 | 设计取舍 | 要旋转需交换宽高并重排字号（`.face-*` 用 `--th` 计算），改动面较大 | 观感更像真桌，但小牌更难认 | 待确认（默认不旋转） |
| 1001–1240 宽时侧席较挤（侧席 100px，信息卡 272–295 宽） | 三列同时放下 13 列手牌 + 牌墙 + 侧栏，宽度本来就紧；碰杠小牌降到 16×22、牌池中心下限 272px 才排得下 | 设计取舍 | 需要的话可在 ≤1240 直接改成「单列布局」（和 ≤1000 一样） | 该区间观感偏挤，功能正常 | 已记录（1001 / 1100 已实测无溢出） |
| 牌墙放大后牌桌变高约 126–150px | 1440 宽 `.table` 1058 → 1184~1207 | 设计取舍（要「尽量加大牌墙」的必然结果） | 若嫌高可把 `--sw` 上限从 30px 调到 26px | 900 高屏幕需要多滚一点 | 待确认 |
| 真实浏览器首次点击是否出声 | 自动播放策略：无头环境无法完全复现 | 目标浏览器 | 真实 Edge/Chrome 打开点一张牌听 | 首声可能延迟到第 2 次点击 | 待真机确认 |
| 音效主观音量/音色是否合适 | 目前 `MASTER 0.55`、单声峰值 0.07–0.30 | 用户听感 | 听一遍，需要则改 `audio.js` 里的 `MASTER` 或单一音色 | 无功能影响 | 待确认 |
| 常错牌型只统计「出牌」 | 决策（碰/杠/过）错误未纳入 Top3 | 设计取舍 | 需要的话把 `decisions` 也存进 history | 决策类错误只能在复盘表逐局看 | 已记录（默认按出牌统计） |
| 字体可用性（部分系统无楷体） | 万子数字与「萬」回落宋体/明体 | 系统环境 | 目标机器打开截图确认 | 无功能影响 | 待核验 |
| 不支持 `cqw` 的旧浏览器 | 手牌回落 `clamp(4.2vw)`，1280 宽可能折行 | 浏览器环境 | 如有旧浏览器需求，改为 JS 量宽写 `--tw` | 极旧浏览器观感略降 | 待核验（Edge/Chrome 已验证） |
| 图形牌面小牌清晰度（8 筒点径 5.5px） | 极小尺寸圆点密集 | 设计取舍 | 可对 `.small` 设点径下限或简化纹样 | 牌池小牌辨识度略降 | 待真机确认 |
| 工作区遗留临时文件：`tools/.chrome-profile-*`（含 `-dbg-*`、`-tiles-*`）、根目录 `shots/`、`repo.zip`、`shucheng-mahjong-src/`、`docs/screenshots/*.miora` | 仅占空间 | 用户 | 手动删除或授权清理 | 无 | 未清理（批量删除被安全策略拦截，不再重试） |

---

## 待确认清单

- ~~**Q1** 主场景~~ → **桌面优先（已确认）**
- ~~**Q2** 牌面风格~~ → **图形化牌面（已确认）**
- ~~**Q3** 主题方向~~ → **徽韵墨绿鎏金（已确认）**
- ~~**Q4** 音效~~ → **需要（已确认并落地）**：7 种 Web Audio 合成音效 + 顶栏开关，0 音频文件
- ~~**Q5** 训练曲线~~ → **需要（已确认并落地）**：近 20 局双折线 + 常错牌型 Top 3 + 清空历史
- **Q6** 是否把「AI 建议」扩展为大模型复盘（`需求文档.md` §12 第 9 条当前默认不做）—— 需要联网与 API Key，超出纯前端离线约束。**未确认，默认不做**。
- ~~**Q7** 上家/下家手牌一列竖排 + 尽量加大中间牌墙~~ → **已落地（2026-12-24 第 4 轮）**：桌面侧席竖排 1 列、牌墩 20×29 → 30×44、牌池 482 → 631 宽；顺带修了手机顶墙溢出。
- 可选微调（不阻塞）：音效总音量/单个音色、常错牌型是否纳入碰杠决策、曲线是否同时显示「本局手数」、侧席手牌是否侧转 90°、`--sw` 上限（牌墙大小 vs 牌桌高度）。

---

## 本轮产出 / 未完成 / 建议下一步

- **本轮产出**：`shucheng-mahjong-v2/`（可双击运行）、`docs/UI深化设计.md`（本文件）、`docs/screenshots/`（6 张实拍）、`tools/verify-ui.mjs` + `tools/ui-report.json`、`tools/verify-tiles.mjs` + `tools/tiles-report.json` + `tools/tiles-gallery.html`。
- **未完成**：Q6 大模型复盘（未确认）、浅色主题、真机触屏与 Firefox/Safari 验证、真实扬声器听感确认。
- **建议下一步**：在真实 Edge/Chrome 打开 `index.html` 打两局，听一下音效音量、看一眼结算面板的曲线是否好读；再看一眼桌面牌桌——侧席竖排与放大的牌墙是否符合预期（需要再大/再小就改 `style.css` 的 `--sw: clamp(21px, 2.08vw, 30px)` 上限；想更紧凑就把上限调到 26px）。

---

银橙AI出品，官网 https://yinchengai.cn/，反馈邮箱：yincheng@yinchengai.cn，微信公众号：银橙AI。
