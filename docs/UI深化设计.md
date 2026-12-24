# 舒城麻将训练版 · UI 深化设计说明（v2 主题「徽韵」+ 可选「電脳」 · 第 6 轮）

> 基线：`SunnyFlame1234/-`（舒城麻将训练版 v2，纯 HTML + CSS + 原生 JS，无构建、无依赖）
> 只动界面/表现层（`index.html` / `css/style.css` / `src/ui.js` / `src/audio.js` / `src/main.js`），规则层与 `test/` 零改动。
> 已确认并落地：Q1 桌面优先 · Q2 图形化牌面 · Q3 徽韵墨绿 · **Q4 音效** · **Q5 训练曲线** · **Q7 上家/下家手牌一列竖排 + 中间牌墙放大** · **Q8 新增「電脳」主题（可切换，默认仍为徽韵）** · **第 6 轮（Q7 收尾 + Q8 微调）：侧席牌面侧转 90°、牌墩封顶 30→26px、1001–1240 改单列、電脳主按钮改青底**；Q6（大模型复盘）未确认，默认不做。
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
| 7 | **Q7 侧席单列 + 牌墙放大已落地（桌面 ≥1241px，第 6 轮调整见第 9 行）**：上家 / 下家手牌改成**一列竖排**（13~14 张自上而下），席位收窄到 116px，让出的宽度全给中间；牌墩从 20×29 放大（第 6 轮封顶 **26×38**，14 墩一面墙），牌池中心加宽到 320–520px。碰 / 杠的牌放在手牌右侧第二列，没有碰杠时该列自动收成 0 宽。 | 桌面 1440 看牌桌；自检见 `ui-report.json` 的 `seatLayout`、`wallSize`、`sideMelds`。 |
| 8 | **Q8「電脳」主题已落地（可选皮肤，默认仍为徽韵）**：参考开源项目 `kobalab/Majiang`（電脳麻将）的界面取色与扁平风格，做成 `html[data-theme="denno"]` 下的**纯 CSS 覆盖**——黑页 + 纯色绿桌 `#115544` + 白牌 + 金背金墙 `#e5b343` + 深灰面板 `#111` + 青色 `#00e5ff` 只标当前行动方、推荐牌与主按钮；顶栏新增「電脳主题」开关（`sc.theme`，记住选择、刷新不闪）。不改 DOM、不改尺寸与断点。 | 顶栏打开「電脳主题」；自检见 `ui-report.json` 的 `themeBaseline / themeDenno / themePersist / themeDennoMobile / themeOff` 与截图 `v2-theme-denno.png`、`v2-theme-denno-result.png`。 |
| 9 | **第 6 轮（Q7 收尾 + Q8 微调）已落地**：① 上家 / 下家手牌**牌面侧转 90°**（真桌朝向，上家顺时针、下家逆时针；碰杠牌仍正放），手牌列高从 462 → **约 347**；② 牌墩上限 **30 → 26px**（1440 宽 26×38），牌桌高度 1184~1207 → **约 1117~1141**；③ **1001–1240 改单列**（桌面三列只在 ≥1241 生效，侧栏落到牌桌下方）；④ 電脳主题主操作按钮（自摸 / 碰杠主按钮 / 结算「下一局」）由金底改**青底深字** `#00e5ff / #06262b`，金色只留给牌背、牌墙、标题等（主按钮不再用金）。 | 桌面 1440 看牌桌；1100×900 看单列；顶栏开「電脳主题」看青色主按钮。自检见 5.2 的 `seatLayout`（`rotate` / `tile 30×22`）、`sideReveal`、`tablet1100`、`primaryBtn` 与截图 `v2-side-rotated.png`、`v2-tablet-1100.png`。 |
| 10 | 规则与训练口径未被改动：`npm test` **64/64**；牌面自检 **61 牌面 0 问题**；无头浏览器自动打完**两局**、控制台 **0 报错**；1440 / 1280 / 1100 / 390 四个视口与手机结算面板均无横向溢出。 | 见 5.2，可复跑三条命令。 |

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
| 已确认决策 | Q1 桌面优先；Q2 图形化牌面；Q3 徽韵墨绿；**Q4 音效（需要）**；**Q5 训练曲线（需要）**；**Q7 上家/下家手牌一列竖排 + 尽量加大中间牌墙**；**Q8 新增「電脳」主题（推荐项，纯 CSS 覆盖、顶栏可切换、徽韵原样保留、默认先保持徽韵）** —— 用户 2026-12-24 确认。**第 6 轮三项确认（2026-12-24 18:13）**：① 電脳**不设默认**（保持徽韵）；② 電脳下主按钮**改青底**（是）；③ Q7 三项收尾**都做**（侧席侧转 90°、牌墩上限 26px、1001–1240 改单列） |

**显式假设（已按 Q1–Q5、Q7、Q8、第 6 轮收敛）**

- **【假设 H1】** 主场景桌面 1280–1640 宽，手机 390 宽作为次场景可玩。
- **【假设 H2】** 视觉方向「徽韵·墨绿鎏金」——与舒城（六安、万佛湖、舒席、徽派）地域气质一致，且与原版「绿呢 + 象牙牌」语义延续。
- **【假设 H3】** 不引入图片/字体/音频文件等外部资源，守住需求文档第 11 节「纯前端、启动快、体积小」硬约束；音效因此改为**运行时合成**，产物仍是 0 个二进制资源。
- **【假设 H4】** 颜色语义隔离：品红只给「推荐打出」，鎏金只给癞子/刚打出/标题/庄家/主按钮（徽韵下；**電脳下主按钮改青底 `#00e5ff` + 深字 `#06262b`，金只留给牌背/牌墙/标题等**）/曲线主线，红绿蓝只给牌面花色。
- **【假设 H5】** 训练历史视为「本机训练记录」：`重新开始对局` 只清本场累计分，不清历史；要清历史用结算面板里的「清空历史」（带 `title` 说明）。
- **【假设 H6】** 主题是「**可切换的皮肤**」而非替换：`sc.theme` 只存 `'denno'` / `'huiyun'`，未设置等同徽韵；切换只改 `<html data-theme>`，不重绘、不重开对局，牌桌尺寸与断点不受影响。
- **【假设 H7】** 参考 `kobalab/Majiang`（MIT）时**只取配色与风格特征**（由其公开仓库 `dist/img/game.png` 截图与 `dist/img/*.gif` 牌图统计主色，并对照其 `src/css/*.styl` 的组件规格），**不复制任何图片、字体、代码或音频**，守住 0 外部资源（4.10）。
- **【假设 H8】** 侧席「侧转 90°」只转**手牌**，碰 / 杠的亮牌保持正放（字正）：碰杠牌只有 18×25，侧转后小字难认；这是有意的取舍，若要全桌一致可再议。
- **【假设 H9】** 「1001–1240 改单列」意味着该宽度下页面会变长（牌桌纵向堆叠，1100 宽实测表高 1240 + 侧栏在下方），换来的是不再有三列挤在一起的小牌；桌面三列布局的入口宽度收窄到 ≥1241。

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
| 19 | 界面只有**一套皮肤**（徽韵：渐变绿呢 + 木框 + 竹编纹 + 墨玉牌背 + 品红推荐），没有可选风格；用户希望参考 `kobalab/Majiang`（電脳麻将）那种黑底 + 纯绿桌 + 白牌 + 金背的暗夜扁平观感（Q8） | 对 `kobalab/Majiang` 公开仓库取色：`dist/img/game.png` 主色 `#205040` 40% / `#081008` / `#f8f8f8` / `#303030` / `#d8b058` / `#881810`；牌背 `pai.gif` 纯金 `#e5b343`；万子数字 `#990000`、牌底白 `#f8f8f8`、灰边 `#707070`；筒子主体 `#041c13`、幺鸡 `#003300`；`board.styl` 牌桌纯色 `#154`、`base.styl` 界面字体 STKaiti/Georgia/Verdana、`0ff` 标当前手番、`0f00` 加分、`f00` 负分；牌宽高比 5:7 | **不改原有样式**，在 `style.css` 末尾加整段 `html[data-theme="denno"]` 覆盖：token 换色 + 组件级去渐变/去纹理/去大圆角/去呼吸动画；顶栏加第 4 个开关 `#opt-theme`（`sc.theme`）；`index.html` 头部内联脚本首屏前读 `sc.theme` 挂 `data-theme` 防闪烁；`main.js` 的 `applyTheme()` 只切属性 | 已核验（`themeDenno`: `tableBg rgb(17,85,68)`、`tableBgImage none`、`bodyBg rgb(0,0,0)`、`infoBg rgb(17,17,17)`、`stackBack rgb(229,179,67)`、`seatNameTurn rgb(0,229,255)`、`boxes` 与徽韵同尺寸；`themePersist` 刷新后仍 denno；`themeOff` 切回徽韵 `tableBg rgb(12,47,36)`） |
| 20 | 第 5 轮留下的三处「不够好」：① 侧席手牌竖排但字是正的，不像真桌；② 牌墩放大到 30px 后牌桌偏高（1440 宽 1184~1207，900 高屏要滚）；③ 1001–1240 三列硬挤（侧席 100px、牌墩 19px、信息卡 272 宽）；④ 電脳主题里金色同时是牌背与主按钮色，主按钮不突出 | 用户 2026-12-24 18:13 三项答复：不设默认 / 主按钮改青 / Q7 三项都做；牌墩高度约束见 4.9 | ① `.seat.left .hand .tile { transform: rotate(90deg) }`、`.seat.right … { rotate(-90deg) }`，`margin-bottom: -6px` 抵消旋转不占位（中心距 = --th−6，视觉缝 ≈ 2.4px），`.hand { padding: 0 4px }` 给旋转后多出的 8px 留位；② `--sw` 上限 `30px → 26px`（1440 宽 26×38、1280 宽 26×38）；③ 断点整体上移：`min-width: 1001px → 1241px`，`max-width: 1000px → 1240px` 并删掉 `(min-width:1001px) and (max-width:1240px)` 补丁段与電脳 ≤1000 的边框补丁；④ 電脳下 `.actions button.primary` 与 `.result-foot .primary` 改 `#00e5ff` 底 + `#06262b` 字 | 已核验：`seatLayout.left/right` 视觉 `tile 30×22`、`box 22×30`、`rotate` 矩阵 `(0,1,-1,0,0,0)` / `(0,-1,1,0,0,0)`、`handRows 13 / handCols 1`、`overlapHeadHand: false`、`insideSeat: true`；`wallSize.stack 26×38`、`.table` 高 1117~1141、`.board` 762×523；`tablet1100`：`layoutCols 1 / sideBelowTable true / 侧席横排 1 行 13 列 / overflowX false`；`themeDenno.primaryBtn { bg rgb(0,229,255), color rgb(6,38,43) }` |

---

## S4 设计系统（可直接照此改）

### 4.1 设计 token（`css/style.css` 顶部 `:root`）

| 组 | 变量 | 值 | 用途 |
|---|---|---|---|
| 墨/玉 | `--ink-950` / `--ink-900` / `--ink-800` | `#06110d` / `#0a1a15` / `#0f251e` | 页面底、面板底 |
| | `--jade-900` / `--jade-700` / `--jade-500` / `--jade-300` | `#0d3a2d` / `#14573f` / `#1d7459` / `#2f9d7a` | 桌面渐变、牌墙顶层、头像 |
| 木/金 | `--wood-900` / `--wood-700` / `--wood-500` | `#24120a` → `#5b3622` | 桌框、竹编纹 |
| | `--brass` / `--brass-soft` / `--brass-dim` | `#d8a94a` / `#f1d79b` / `rgba(...,.32)` | 标题、庄家、癞子、焦点环、主按钮（徽韵下鎏金；電脳下主按钮改青底，见 4.10）、曲线主线 |
| 牌 | `--ivory` / `--ivory-2` / `--ivory-edge` | `#f9f4e2` / `#ece3c6` / `#cdbf99` | 牌面三段渐变与描边 |
| | `--back` / `--back-dark` | `#1c6b52` / `#0f4634` | 墨玉牌背与牌身厚度 |
| 花色 | `--wan` / `--tiao` / `--tong` / `--zhong` | `#b3221c` / `#146a37` / `#1b4c9c` / `#c01d1d` | 仅牌面图形（万子字、条子竹节、筒子圆点、红中印） |
| 推荐 | `--rec` / `--rec-bg` | `#f42fd0` / `#ffe6fb` | 仅「推荐打出」语义 |
| 文字 | `--text` / `--muted` | `#eef1ea` / `#a9b9b0` | 正文 / 次要信息 |
| 字体 | `--font-ui` / `--font-display` | 微软雅黑系 / 楷体系（STKaiti→KaiTi→Kaiti SC→Songti SC→SimSun） | 界面 / 万子与标题，全部本地字体 |

**「電脳」主题 token 覆盖（`html[data-theme="denno"]`，只覆盖值、不改变量名）**

| 变量 | 徽韵 | 電脳 | 语义 |
|---|---|---|---|
| `--ink-950/900/800` | `#06110d / #0a1a15 / #0f251e` | `#000 / #000 / #0b0b0b` | 页面纯黑、面板底 |
| `--jade-900/700/500` | `#0d3a2d / #14573f / #1d7459` | `#0c3f33 / #115544 / #115544` | 牌桌纯色 `#115544`（无渐变） |
| `--wood-900/700/500` | `#24120a → #5b3622` | `#000 / #0b0b0b / #161616` | 桌框收成黑边 |
| `--brass / --brass-soft / --brass-dim` | `#d8a94a / #f1d79b / rgba(…,.32)` | `#e5b343 / #f2c464 / rgba(229,179,67,.32)` | 金（牌背、牌墙、标题等；**主按钮不再用金**，改青底 `#00e5ff` + 深字 `#06262b`，见 4.10） |
| `--ivory / --ivory-2 / --ivory-edge` | `#f9f4e2 / #ece3c6 / #cdbf99` | `#fff / #f4f4f4 / #707070` | 纯白牌面 + 灰描边 |
| `--back / --back-dark` | `#1c6b52 / #0f4634` | `#e5b343 / #a07d29` | **金背**（電脳麻将 `pai.gif` 纯金） |
| `--wan / --tiao / --tong / --zhong` | `#b3221c / #146a37 / #1b4c9c / #c01d1d` | `#990000 / #003300 / #0b2b22 / #990000` | 万子「萬」暗红、条子深绿、筒子深墨绿、红中暗红 |
| `--rec / --rec-bg` | `#f42fd0 / #ffe6fb` | `#00e5ff / #eaffff` | 推荐牌改青色（与金背区分；主按钮也改用同色系青底，见 4.10） |
| `--text / --muted / --panel / --panel-line` | `#eef1ea / #a9b9b0 / …` | `#fff / #b4b4b4 / #111 / #262626` | 文字与面板 |
| `--font-num`（新增） | — | `Georgia, "Times New Roman", "Songti SC", "SimSun", serif` | 分值 / 正确率 / 余牌数等数字（对应電脳麻将 `defen-font: Georgia`） |

**语义隔离规则（硬约束，任何换色都不得破坏）**

1. 品红 `--rec` 只出现在「推荐打出」相关元素；不得用于警告或装饰。
2. 鎏金 `--brass` 表示「特殊/重点」：癞子、刚打出、庄家、标题、主按钮（徽韵下；**電脳下主按钮改用青底 `#00e5ff` + 深字 `#06262b`**，金只留给牌背/牌墙/标题等）、曲线主线。
3. 红/绿/蓝只表示牌面花色（条子红竹节、筒子红点属于牌面花纹）；状态色（加分绿 `#8fe3b4`、失分红 `#ff9d9d`）只用于分值与标记。
4. 推荐牌必须有 ≥3 种非颜色线索：抬高 18px、白/品红双圈、上方「▼ 推荐」标签，其余手牌压暗到 `brightness(0.72)`。
5. **「電脳」主题下保持同样的语义隔离**：青色 `--rec`（`#00e5ff`）只给推荐牌、当前行动方名字/头像/角标、下一张摸牌圈、加分与**主按钮底色**（主按钮深字 `#06262b`）；金色 `--brass` 只给牌背/牌墙/标题/癞子/开关选中/分值倍率等，**不再给主按钮**；负分工色为 `#ff5555`；品红在電脳主题下不再出现。推荐牌的多重线索不变（抬高 18px + 白/青双圈 + `▼ 推荐` 标签 + 其余手牌 `opacity:.8`，只是关闭了呼吸动画）。

### 4.2 组件规格

| 组件 | 结构（DOM） | 关键规格 |
|---|---|---|
| 顶栏 `.topbar` | `.brand` + `.controls`（**4 开关** + 下拉 + 按钮） | sticky 置顶 + `blur(10px)`；1440 宽实测高 64px，390 宽 127px（两行）；電脳主题下纯黑底 `#0a0a0a`、无模糊无阴影 |
| 开关 `.switch` | `input[checkbox]` + `.switch-track` + `.switch-text` | 36×20 轨道，选中态鎏金渐变；`:focus-visible` 焦点环；`#opt-hint / #opt-reveal / #opt-sound / #opt-theme`（電脳主题开关，電脳下轨道改 4px 方角、选中 `#e5b343`） |
| 牌 `.tile` | `.face`（图形牌面）+ 可选 `.sub` + 可选 `.joker-tag` | `--tw/--th` 默认 42×58；`.small` 26×36；牌池 24×33；**手牌 `min(58px, (100cqw − 80px)/14) × 1.38`**；厚度 4 层 `box-shadow` |
| 癞子 `.tile.joker` | 同上 + `.joker-tag` | 金边 2px + 暖金渐变底 + 右上角圆形「癞」 |
| 推荐 `.tile.recommend` | 同牌 + `::before` 标签 | `translateY(-18px)`；`recommend-pulse` 1.15s 呼吸；`z-index:3` |
| 方牌 `.tile.back` | 无文字 | 墨玉渐变 + 45° 织纹 + 中心高光点 |
| 骰子 `.die` | 9 个 `<i>`，`data-v=1..6` | 22×22；按 `data-v` 点亮九宫格点位；`aria-label` 写点数 |
| 局面信息 `.info` | `.info-head` / `.info-row`×2 / `.info-wall` / `.scores` | 实测 320×236（桌面）；余牌条 `width = remaining/112` |
| 席位卡 `.seat` | `.seat-head` + `.hand` + `.melds` | 状态类 `is-turn / is-dealer / is-claim` |
| 提示框 `.hint` | `.hint-title` + `.hint-line` + `.hint-pick` | 左 3px 品红边；宽 `min(760px,100%)` |
| 操作按钮 `.actions button` | 文本按钮 | 高 ≈40px、圆角 999px；`.primary` 徽韵鎏金 / **電脳改青底 `#00e5ff` + 深字 `#06262b`**（hover `#4deaff`）、`.special` 橙、默认玻璃；点击带 `click` 音效 |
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

> **「電脳」主题下**：`recommend-pulse` 与候选席位的 `turn-glow` 关闭（`animation: none`，对应電脳麻将的静态扁平观感），推荐牌与当前行动方改由静止的「描边 + 颜色 + 位置」表达；其余动效（摸牌入场、悬停、结算入场）保持不变。`prefers-reduced-motion` 仍对两套主题一视同仁。

### 4.7 响应式断点（Q1 桌面优先）

| 断点 | 布局 | 关键改动 |
|---|---|---|
| > 1240px（主场景，`@media (min-width: 1241px)`） | 牌桌 + **300px** 侧栏，`max-width 1640`，内边距 18/24px | 三列 `minmax(76px,116px) / 1fr / minmax(76px,116px)`：**侧席一列竖排且牌面侧转 90°**（碰/杠保持正放）、中间牌墙吃满余宽。手牌牌宽按手牌区宽度反算，14 张恒排一行。**第 6 轮：牌墩上限 30 → 26px（26×38）**。实测 1440×1100 `.table` 1074×1117~1141、`.board` 762×523、牌墩 26×38、手牌 58×80；1280×800 `.table` 914×1114~1137、`.board` 602×523、牌墩 26×38、手牌 14 张单行（牌 56×77） |
| ≤ 1240px（第 6 轮起，含原 ≤1000px 规则） | **单列**；牌桌 上→左→右→中→我 纵向，左/右两家回到**横排折行**（`handDir:"row"`） | 原 `≤1000px` 规则整体上移：侧栏落到牌桌下方（`position: static`），日志 220px 高，牌桌边框 8px / 圆角 18px、内边距 10px，牌池恢复 `minmax(48px,1fr) minmax(196px,2.4fr) minmax(48px,1fr)`；手牌不再走 ≥1241px 的 cqw 规则；牌墩 20×29。1100×900 实测 `layoutCols:1`、`sideBelowTable:true`、`.table` 1072×1216~1240、牌墩 20×29、`overflowX:false` |
| ≤ 640px | 顶栏两行；上 / 左·右并排 / 中 / 我 | 手牌 `nowrap` + `overflow-x:auto`，牌 42×60；**牌墩按视口收缩** `--sw: clamp(11px, (100vw−178px)/14, 20px)`（390 宽 15×22）整面墙不顶出牌池；结算卡内边距 14px；训练曲线按窄屏宽重画（338×131），常错表 3 行不横滑 |

**手牌尺寸公式**

```css
@media (min-width: 1241px) {
  .seat.bottom .hand.mine { width: 100%; flex-wrap: nowrap; container-type: inline-size; }
  .seat.bottom .hand.mine .tile:not(.small) {
    --tw: min(58px, calc((100cqw - 80px) / 14));
    --th: calc(var(--tw) * 1.38);
  }
}
```

80px = 14 个 4px gap + 16px 分隔符 + 2px `.new` 左边距 + 6px 余量。不支持 `cqw` 时回落 `clamp(40px, 4.2vw, 58px)`（回落路径未在旧浏览器实测）。**第 6 轮**：媒体查询由 `1001px` 改为 `1241px`，与单列断点上移保持一致（1001–1240 现在走单列，手牌 14 张仍靠 `nowrap` 排一行）。

**侧席手牌侧转 90° 的几何（第 6 轮）**

```css
.seat.left .hand .tile, .seat.right .hand .tile {
  --tw: clamp(19px, 1.6vw, 22px);
  --th: calc(var(--tw) * 1.38);
  margin-bottom: -6px;              /* 相邻牌中心距压到 --th − 6 ≈ 24.36px（= 旋转后牌宽 30 + 缝 ~2.4） */
  transform: rotate(90deg);         /* 上家（左）顺时针：matrix(0, 1, -1, 0, 0, 0) */
}
.seat.right .hand .tile { transform: rotate(-90deg); } /* 下家（右）逆时针：matrix(0, -1, 1, 0, 0, 0) */
.seat.left .hand, .seat.right .hand { padding: 0 4px; } /* 给旋转后多出的 --th − --tw ≈ 8px 留位 */
```

`transform` 不占布局位：牌的布局盒仍是 `22×30`（`offsetWidth/Height`），视觉外框变成 `30×22`（`getBoundingClientRect`）。侧席手牌列高由 14×33 = 462 降到约 **347**（13 张明牌 + 摸牌位），牌桌中段随之变矮。**碰 / 杠牌保持正放**（H8）：碰杠是亮出来的小组，字号只有 18×25，转 90° 反而难认。

### 4.8 无障碍

- 每张牌 `title` + `aria-label` 写明「六万（癞子）（推荐打出）」；图形牌面同样有语义文本；骰子带点数 `aria-label`。
- 「推荐」不只靠颜色（4.1 硬约束 4）。
- 所有可点按钮、开关、牌有 `:focus-visible` 焦点环；开关 input 保留原生焦点与键盘空格切换。
- 折线图 `role="img"` + `aria-label` 概括平均与首尾；每个数据点带 `<title>`。
- 上家 / 下家手牌改成竖排单列后，牌本身的 `title` / `aria-label` 不变（每张牌仍有「六万」「六万（癞子）」这类语义文本），只是版式从横排改竖排。
- 音效可在顶栏一键关闭并本机记住；`prefers-reduced-motion` 关闭动效（不关音效——声音由用户独立开关控制）。
- 文本对比度：正文 `#eef1ea` on `#06110d` ≈ 16:1；次要文字 `#a9b9b0` ≈ 8:1；提示文字 `#dfe8e2` on `#081813` ≈ 12:1（sRGB 相对亮度估算）。
- **「電脳」主题对比度估算**：白牌面 `#fff`（黑字 `#141414`）on 绿桌 `#115544` ≈ 8.7:1；面板次要文字 `#b4b4b4` on `#111` ≈ 9.2:1；金色标题字 `#e5b343` on `#111` ≈ 9.8:1；**主按钮青底深字 `#06262b` on `#00e5ff` ≈ 12:1**（第 6 轮由金底黑字改为青底深字，实测 `rgb(0,229,255)` / `rgb(6,38,43)`）；青色状态字 `#00e5ff` on `#111` ≈ 12.4:1；负分 `#ff5555` on `#111` ≈ 6.1:1。均高于 WCAG AA 正文 4.5:1。電脳主题开关带 `title` 说明，`aria` 语义不变。

### 4.9 桌面牌桌：侧席单列 + 侧转 90° + 大牌墙（Q7 定案 + 第 6 轮收尾，≥1241px 生效）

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
.seat.left .hand  { flex: none; flex-direction: column; flex-wrap: nowrap; gap: 0; padding: 0 4px; }
.seat.left .hand .tile {
  --tw: clamp(19px, 1.6vw, 22px); --th: calc(var(--tw) * 1.38);
  margin-bottom: -6px;                 /* 第 6 轮：旋转后相邻牌中心距 ≈ 24.36px */
  transform: rotate(90deg);            /* 第 6 轮：上家牌面侧转 90°（下家 rotate(-90deg)） */
}
.seat.left .melds { flex: none; flex-direction: column; gap: 8px; }
.seat.left .melds:empty { display: none; }                       /* 没碰杠时整块不占位 */
.seat.left .meld  { flex-direction: column; align-items: center; gap: 2px; margin: 0; }
.seat.left .meld-tiles { flex-wrap: wrap; justify-content: center; max-width: 79px; row-gap: 2px; }
.seat.left .melds .tile.small { --tw: 18px; --th: 25px; }        /* 碰 3 张 56px / 明杠 4 张 75px，都一行；保持正放（不旋转） */
```

- **手牌一列自上而下，牌面侧转 90°**（第 6 轮）：牌的布局盒仍是 22×30（`offsetWidth/Height`），旋转后视觉外框为 30×22（`getBoundingClientRect`）；`margin-bottom:-6px` 把相邻牌中心距压到 `--th − 6 ≈ 24.36px`，手牌列高由 14×33 = 462 降到约 **347**（自检 `seatLayout.left.tile:{w:30,h:22}`、`box:{w:22,h:30}`、`rotate:"matrix(0, 1, -1, 0, 0, 0)"`，右席 `matrix(0, -1, 1, 0, 0, 0)`）。牌的 `title` / `aria-label` 不变（每张牌仍是「六万」「六万（癞子）」这类语义文本），只是版式从横排改竖排并侧转。
- **碰 / 杠放在手牌右侧**（同一 flex 行），**保持正放**：块内是「标签在上、牌一行」；1440 / 1280 宽下手牌视觉宽 30 + 留白 8 + 间隔 4 + 碰 56 / 明杠 75 ≤ 席内宽 108，**碰与明杠都保持一行**（自检 `sideMelds.leftPung.meldCols: 3`、`rightKong.meldCols: 4`、`allInsideSeat:true`）。没有碰杠时 `.melds:empty { display:none }`，手牌列与席位中心完全对齐。碰杠是横排，不改变手牌列高度，**不会把牌桌顶高**。
- **1001–1240 窄桌面：已整段删除**（第 6 轮）：该区间改为单列（见 4.7），原 `(min-width:1001px) and (max-width:1240px)` 补丁（侧席收窄 100px、碰杠 16×22、牌池中心 272px）随之取消。
- **≤1240px**：这些规则整段不生效（`@media (min-width: 1241px)`），上家 / 下家回到原来的横排折行（1100 宽 `handDir:"row"`、1 行 13 列、`transform:"none"`；手机 390 宽 4 行 4 列）。

**中间牌墙（`.wall-* .stack`）**

| 项 | 改前（第 5 轮前） | 第 6 轮 1440 宽（实测） | 1280 宽（实测） |
|---|---|---|---|
| 正面牌墩（上 / 下墙） | 20×29 | **26×38** | **26×38** |
| 侧面牌墩（左 / 右墙，侧转 90°） | 28×20 | **38×26** | **38×26** |
| 墩间距 | 2px | 3px | 3px |
| 一面墙 14 墩的长度 | 306px | 403px（`14×26+13×3`） | 403px |
| 牌池（`.pond`）宽×高 | 482×346 | 642×403 | 未单测（`.board` 602 宽） |
| 牌池中心信息卡实得宽 | 320 | 476 | 未单测 |
| 牌墩面积 | 580px² | **988px²（≈1.7×）** | 988px² |
| 牌墙区域（`.board`） | 574×440 | **762×523** | 602×523 |

> 第 6 轮封顶：牌墩上限 30 → **26px**（面积 1320 → 988px²，仍是改前 580 的 ≈1.7 倍），1440 宽牌桌总高由 1184~1207 降到 1117~1141。1100 宽起改走单列，牌墩回到 20×29；390 宽 15×22。

```css
@media (min-width: 1241px) {
  .board { padding: 12px; gap: 10px; container-type: inline-size; }
  .table {
    /* 取「2.08vw」与「按牌池可用宽度反算」的较小值，再夹在 19–26px（第 6 轮上限 30 → 26）。
       反算式：牌池宽 = 牌池容器 − 内边距 24 − 两侧墙 2×(--sh = 1.46×--sw) − 列间距 20；
       14 墩墙长 = 14×--sw + 13×3；两者相等留 4px 余量 → --sw = (100cqw − 88) / 16.92。 */
    --sw: clamp(19px, min(2.08vw, (100cqw - 88px) / 16.92), 26px);
    --sh: calc(var(--sw) * 1.46);
  }
  .wall { gap: 3px; }
  .wall-top .stack, .wall-bottom .stack { width: var(--sw); height: var(--sh); }
  .wall-left .stack, .wall-right .stack { width: var(--sh); height: var(--sw); }
  .pond { padding: 10px; gap: 8px; grid-template-columns: minmax(64px, 1fr) minmax(320px, 520px) minmax(64px, 1fr); }
  .pond-center { padding: 12px 14px; }
}
```

- 牌墩尺寸由两条约束共同决定：① **高度**不再由牌墩主导——一面墙 `14×26 + 13×3 = 403px` 加两侧墙 2×38 = 479px，小于 `.board` 523px 高；牌桌中段高度改由侧席（席头 55 + 手牌列约 347）与牌池内容（信息卡 222）决定，牌墩只负责填满剩余空间；② **宽度**不能顶出牌池——`(100cqw − 88px)/16.92` 在窄桌面接管，牌墩被压到 19–25px（`overflowX:false`、`topOverflow:false`、`sideOverflow:false`）。
- 墩内两层错位与指示牌字号同步放大（`.wall-top .lyr { height: calc(100% - 10px) }`、`.lyr.top { bottom: 10px }`、`.lyr.up 11px`、侧墙 10px、红中 14px）。
- 手机（≤640）牌墩另按视口收缩，修掉基线遗留的顶墙顶出牌池 30px 的问题（见 S3 第 17 条）。

### 4.10 「電脳」主题规格（Q8 定案，可切换皮肤，默认不启用）

**参考来源与边界**：`kobalab/Majiang`（電脳麻将，MIT，HTML5 + JS，固定 800×680 画布 + CSS `translate/rotate`）。本项目**只借鉴配色与扁平风格**：颜色取自其仓库 `dist/img/game.png`（界面截图）与 `dist/img/*.gif`（牌图）的像素统计，组件观感对照其 `src/css/{board,pai,shoupai,he,desktop,font,base}.styl`。**没有引用**对方的任何 gif 牌图、字体文件、CSS 或 JS 代码，仍然 0 图片 / 0 外部字体 / 0 音频文件。

**取色对照表（来源实测主色 → 本项目落点）**

| 来源（kobalab/Majiang） | 实测颜色 | 占比 / 位置 | 本项目（`html[data-theme="denno"]`） |
|---|---|---|---|
| 牌桌（`game.png`） | `#205040` | 40%（最大色块） | 牌桌纯色 `#115544`（压暗一档，白牌与金字对比更高）；**去掉**渐变、竹编纹、木框、内阴影，只留 6px 圆角黑边 |
| 页面 / 留白 | `#081008` / `#000000` | 黑底 | 页面 `#000`，`body::before` 纹理关闭，顶栏 `#0a0a0a` |
| 面板 / 底栏 | `#303030` | 信息条与按钮底 | 信息卡 / 提示框 / 日志卡 / 菜单 `#111`，分隔线 `#262626`，角标 2–4px 方角 |
| 白牌 | `#f8f8f8` 94% | 牌底 | 牌面 `#fff` → `#f4f4f4` 二级白，1px `#707070` 灰边，圆角 5px，去三段象牙渐变 |
| 金（牌背 `pai.gif`） | `#e5b343` 87%，暗部 `#a07d29` | 牌背 | 牌背与牌墙墩 `#e5b343`，牌身厚度 / 边 `#a07d29`；金只给牌背、牌墙、标题等（**第 6 轮起主按钮不用金**，改青底 `#00e5ff` + 深字 `#06262b`） |
| 万子数字 | `#990000`（6%） | 数字暗红 | 数字 `#141414`，只把「萬」保留 `#990000`（黑数字在缩小牌上更清晰） |
| 灰边 | `#707070` | 牌描边 | 牌描边 `#707070`，癞子牌改 **2px 金框 + 淡金底 `#fff8dc`**（与普通白牌一眼可分） |
| 筒子 | `#041c13` | 深墨绿主体 | 筒子 `--tong: #0b2b22`（略提亮，红点仍红） |
| 幺鸡 | `#003300 / #002b00` + `#330000` | 深绿 + 暗红 | 条子 `--tiao: #003300`（红竹节保留） |
| 红中 | 暗红 | — | **不做朱印方块**，直接一个大红「中」`#b01d18`（`calc(--th × 0.56)`） |
| 当前手番 / 状态 | `#0ff`（青） | 行动方 | `--rec: #00e5ff`：当前行动方名字 / 头像 / 角标、下一张摸牌圈、加分数字、推荐牌、**主按钮底色**（第 6 轮，深字 `#06262b`） |
| 负分 | `#f00` | 失分 | `#ff5555`（面板上比纯红更柔，对比 6.1:1） |
| 字体 | `STKaiti serif` / `Georgia serif` / `Verdana` | 标题 / 分值 / 菜单 | 标题与万子仍用本地楷体；**新增 `--font-num: Georgia`** 给分值、增减分、正确率、余牌数、曲线数字；界面仍用本地无衬线 |

**组件覆盖（全部在 `style.css` 末尾「第 5 轮（Q8）」段，约 260 行）**

| 组件 | 電脳主题下的规则 |
|---|---|
| 顶栏 `.topbar` | `#0a0a0a` 纯色、`backdrop-filter:none`、无 `box-shadow`；品牌印章改 4px 方角 `#b01d18`；`#opt-theme` 开关轨道 4px 方角、选中 `#e5b343` |
| 牌桌 `.table/.board/.pond` | 纯色 `#115544`、6px 圆角、`border-color:#000`；`.board/.pond` 透明；`.pond-center` 改 `#111` 4px 圆角小面板；席位 `background/border/box-shadow` 全透明 |
| 席位 `.seat.is-turn` | **不加边框**（第一版描了整圈青框，与「只把名字变青」不符已撤回）；只 `.seat.is-turn .avatar` / `.seat-name` / `.badge.turn` 变 `#00e5ff`，`.badge.turn` 方角、`animation:none` |
| 牌 `.tile` | `#fff` 底、`#707070` 边、5px 圆角、单层 `0 2px 3px` 阴影；`.tile.back` 金；`.lyr` 金底 `#a07d29` 边；`.stack.next` 改 2px 青描边（`outline`），不再用金色光圈 |
| 推荐牌 `.tile.recommend` | 2px 青边 + 外圈 2px 青 `outline` + 白环 + `translateY(-18px)`；`▼ 推荐` 标签青底深字；`animation:none`；其余手牌 `filter:none; opacity:.8` |
| 按钮 `.actions button` | `#111` 底 + `#555` 边 + 白字，4px 圆角、无阴影；**`.primary` 青底 `#00e5ff` + 深字 `#06262b`**（第 6 轮由金底黑字改，hover `#4deaff`；自检 `primaryBtn { bg rgb(0,229,255), color rgb(6,38,43) }`）；`.special`（4 癞子杠）橙 `#ff8a3d` 黑字；结算 `.result-foot .primary` 同样青底深字，hover `#4deaff` |
| 提示框 `.hint` | `#111` 底、无圆角大阴影、左 3px 青边替代品红边 |
| 结算 `.result-card` | 遮罩 `rgba(0,0,0,.8)` 无模糊；卡片 `#111`、`#333` 边、6px 圆角；环形卡、曲线（`--brass` 金实线 / 米白虚线）、复盘表、Top3 表沿用结构，只换色与数字字体 |
| 骰子 `.die` / 余牌条 `.wall-gauge` | 白底黑点；余牌条直角 |
| 关闭的动效 | `recommend-pulse`、`turn-glow` 关闭（见 4.6 附注） |

**开关与持久化**

- 顶栏 `#opt-theme`（`.switch`，文案「電脳主题」）：关 = 徽韵，开 = 電脳；`main.js` 写 `sc.theme = 'denno' | 'huiyun'` 并调 `applyTheme()`。
- `index.html` `<head>` 在样式表之前有一行内联脚本：`localStorage.getItem('sc.theme') === 'denno'` 时先给 `<html>` 挂 `data-theme="denno"`，**避免刷新时先闪一帧徽韵**（自检 `themePersist` 验证）；`localStorage` 不可读时静默回落到徽韵。
- `applyTheme()` 只增删 `<html data-theme>`，不重绘牌桌、不改变正在进行的对局；切换在手机（390×844）同样生效（自检 `themeDennoMobile`: `tableBorderWidth 8px / tableRadius 4px / overflowX false`）。
- **默认仍是徽韵**（未设置 `sc.theme` → 无 `data-theme`）；第 6 轮用户已确认**不把電脳设为默认**，此项关闭。

**不变的量**：DOM 结构、`SCUI` 导出、规则层、断点与文案全部不变（電脳只管换色）。自检对比 `boxes`：徽韵与電脳的 `.table` 宽 1074、`.board` 762×523、牌墩 26×38 一致（`.table` 高 944 vs 1141 的差异来自两局随机牌型不同导致的提示条/手牌行数，不是主题引起）。第 6 轮改的是几何（牌墩封顶 26、侧席侧转 90°、断点上移 1240）与電脳主按钮配色，与主题开关本身无关。

---

## S5 实施与验证记录

### 5.1 文件改动清单（改前 vs 改后）

| 文件 | 状态 | 说明 |
|---|---|---|
| `src/tiles.js` `winCheck.js` `scoring.js` `fourJoker.js` `wall.js` `game.js` `ai.js` `trainer.js` | **未改** | 规则、牌墙、计分、AI、训练统计原样保留 |
| `test/*.test.js`（5 个文件） | **未改** | 64 项测试原样保留 |
| `需求文档.md` | 仅追加说明 | 规则条款**未改**；仅在 UI 深化条目末尾追加第 5 轮（Q8）与第 6 轮（Q7 收尾 + 電脳主按钮改青底）两句（见第 333 行） |
| `index.html` | 重写（104 → **117 行**）；第 6 轮未改 | 顶栏加 `#opt-sound` 音效开关与第 5 轮 `#opt-theme`（電脳主题）开关；`<head>` 加读 `sc.theme` 的首屏前内联脚本防闪；`<script src="src/audio.js">` 插在 `ui.js` 之前；所有原有 id 保持 |
| `src/audio.js` | **新增**（177 行） | Web Audio 现场合成 7 种音效；`SCAudio = { play, unlock, setEnabled, isEnabled, report }`；手势自动 `unlock` |
| `src/main.js` | 修改（256 → **347 行**） | `sc.sound` 设置与开关；`act()` 按新事件放音（`playEventSound`）；`button()` 轻触音；`sc.history` 读写（`loadHistory / saveHistory / recordRound / clearHistory`，最多 30 局）；结算时把 `history` 与 `clearHistory` 挂到 `totals`；`重新开始` 文案注明「训练曲线历史保留」；第 5 轮：`settings.theme`（读 `sc.theme === 'denno'`）、`applyTheme()`、`#opt-theme` 监听 |
| `src/ui.js` | 重写（266 → 606 行） | 导出 `SCUI` 的 13 个成员**完全一致**；新增 `svg()`、`trendPoints()`、`trendSvg()`、`mountTrend()`、`mistakeList()`、`trendSection()`；`renderResult` 在 stats 与 review 之间插入 `.result-trend`，挂载后按实测宽度画图（第 5 轮未改） |
| `css/style.css` | 重写（519 → **1670 行**） | 第 3 轮新增「训练曲线与常错牌型」段；第 4 轮（Q7）：`.table` 三列改 `minmax(76px,116px) / 1fr / minmax(76px,116px)`、新增「桌面：侧席单列」与「桌面：中间牌墙放大」两段（约 80 行）；第 5 轮（Q8）：末尾新增「第 5 轮（Q8）：電脳主题」段（约 260 行，`html[data-theme="denno"]` 的 token 覆盖 + 组件覆盖）；**第 6 轮**：① `≤1240px` 单列断点（原 ≤1000 规则整体上移，删掉 `1001–1240` 窄桌面补丁段，桌面三列段改 `@media (min-width: 1241px)`）；② 侧席手牌 `rotate(±90deg)` + `margin-bottom:-6px` + `padding:0 4px`；③ `--sw` 上限 30 → 26px；④ denno 主按钮与结算主按钮改青底 `#00e5ff` / 深字 `#06262b`（hover `#4deaff`），denno 牌桌边框补丁 `max-width:1000px` → `1240px` |
| `tools/verify-ui.mjs` | 修改（347 → **561 行**） | 第 3 轮：自动播放策略参数、预置 3 局历史后实打 2 局、`seededHistory / historyAfter1 / historyAfter2 / resultModal2 / round1Trend / round2Trend / resultMobile / audio / audioToggle / clearHistory`；第 4 轮（Q7）：`seatLayout / wallSize / sideMelds`；第 5 轮（Q8）：`cssProbe`（读 20 项主题相关计算样式）、`themeBaseline / themeDenno / themeDennoMobile / themePersist / themeOff`，并新增两张電脳主题截图；**第 6 轮**：`seatLayout` 增 `tile / box / rotate / headBottom / handTop / overlapHeadHand`、新增 `sideReveal`（临时开「显示 AI 手牌」拍 `v2-side-rotated.png`）、`laptop1280` 增 `stack / topOverflow / board / fitsTable`、新增 `tablet1100`（1100×900 单列，拍 `v2-tablet-1100.png`）、`themeBaseline / themeDenno` 增 `primaryBtn` 探针，牌背 / 白牌探针改为 `.wall .lyr:not(.up)` 与 `#seat0 .hand.mine .tile:not(.recommend):not(.joker)` |
| `tools/verify-tiles.mjs`、`tools/tiles-gallery.html` | 第 2 轮新增 | 牌面几何自检与规格表 |
| `docs/screenshots/*.png` | 更新（6 → **10 张**） | 桌面 / 笔记本 1280 / 移动 / 结算（桌面，5 局曲线）/ 结算（手机，338 宽曲线）/ 牌面规格表 + 電脳主题桌面（`v2-theme-denno.png`）、電脳主题结算（`v2-theme-denno-result.png`）+ **第 6 轮新增：侧席侧转 90° 实拍（`v2-side-rotated.png`，临时开「显示 AI 手牌」）、1100 宽单列（`v2-tablet-1100.png`）** |
| `README.md` | 更新 | 電脳主题说明（主按钮青底）、`sc.theme` 存储键、verify-ui 检查项、截图清单、Q7 断点与牌墩 26×38 |

### 5.2 验证证据（可复跑）

```bash
# 1. 规则回归：必须 64/64
cd shucheng-mahjong-v2 && npm test

# 2. UI 自检：无头 Edge；清空并预置 3 局历史 → 实打 2 局 → 检查四视口（1440 / 1280 / 1100 / 390）、结算、曲线、常错表、音效、清空历史、侧席侧转单列/牌墙、并切换验证電脳主题（含主按钮青底、刷新记住与切回）
node tools/verify-ui.mjs
# 产物：tools/ui-report.json 与 tools/shots/v2-desktop.png | v2-laptop-1280.png | v2-tablet-1100.png | v2-mobile.png | v2-side-rotated.png | v2-result.png | v2-result-mobile.png | v2-theme-denno.png | v2-theme-denno-result.png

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
| 桌面 1440×1100 | `overflowX: false`、`.topbar` 高 64、`.table` 1074×1117~1141、`.board` 762×523、`.pond` 642×403、`.info` 476×222、`.side` 300×974、手牌牌面 58×80、牌墩 26×38 | 通过 |
| 笔记本 1280×800 | `overflowX: false`、`handRows: 1`、`rowCounts: [14]`、牌 56×77、`handW 858 / needW 856 / fitsTable: true`、`.table` 914×1114~1137、`.board` 602×523、牌墩 26×38、`topOverflow: false` | 通过 |
| 平板 1100×900（第 6 轮新增） | `overflowX: false`、`layoutCols: 1`、`sideBelowTable: true`、`.table` 1072×1216~1240、牌墩 20×29、`topOverflow: false`；侧席 `handDir: "row"`、`rows: 1`、`cols: 13`、`transform: "none"`（1001–1240 已改单列） | 通过 |
| 移动 390×844 | `overflowX: false`、`.topbar` 高 127、`.table` 370×1261~1266、`.board` 334×388、`.pond` 254×308、手牌 42×60、牌墩 15×22 | 通过 |
| 侧席竖排 + 侧转 90°（Q7 + 第 6 轮，桌面） | `seatLayout.left/right`: `handDir: "column"`、`handRows: 13`、`handCols: 1`、**视觉 `tile {w:30,h:22}` / 布局盒 `box {w:22,h:30}`**、`rotate: "matrix(0, 1, -1, 0, 0, 0)"`（左）/ `"matrix(0, -1, 1, 0, 0, 0)"`（右）、`insideSeat: true`、席位 116×523、`headBottom: 55`、`handTop: 141`、`overlapHeadHand: false` | 通过 |
| 侧席侧转实拍（第 6 轮新增） | `sideReveal`（临时勾选「显示 AI 手牌」）：左右各 13 张、`visual {w:30,h:22}`、`rows: 13`、`insideSeat: true`、`reveals: true`；`v2-side-rotated.png` 逐像素核对牌面文字已横倒 | 通过 |
| 侧席横排（手机） | `handDir: "row"`、`handRows: 4`、`handCols: 4`、`rotate: "none"`、席位 161×237、牌 26×36、`overlapHeadHand: false`（≤1240 宽回到横排折行，不被竖排撑高） | 通过 |
| 中间牌墙（Q7 + 第 6 轮，桌面） | `wallSize`: `stack 26×38`、`stackSide 38×26`、`wallTop 642×38`（含 14 墩）、`wallLeft 38×403`、`stacksPerWall: 14`、`topOverflow: false`、`sideOverflow: false`；1280 宽 `stack 26×38`、`.board` 602×523、`topOverflow: false` | 通过 |
| 中间牌墙（手机） | `stack 15×22`、`wallTop 254×22`、`wallLeft 22×308`、`topOverflow: false`（修掉基线遗留的顶墙溢出） | 通过 |
| 侧席碰杠牌（Q7） | 注入 3 张碰 + 4 张明杠：`leftPung {meldTiles: 3, meldRows: 1, meldCols: 3}`、`rightKong {meldTiles: 4, meldRows: 1, meldCols: 4}`、`allInsideSeat: true`、`overflowX: false`、席位 116×523（**碰杠保持正放**，H8） | 通过 |
| 历史持久化（Q5） | `seededHistory: 3` → 第 1 局后 `historyAfter1: 4` → 第 2 局后 `historyAfter2: 5`；`historySample` 含 `seq/acc/dacc/discards` | 通过 |
| 训练曲线（5 局：3 示例 + 2 实打） | 标题「训练曲线 · 近 5 局」；`lines`: `acc {m:1, l:4}`（5 点连成一条）、`dacc {m:2, l:2}`（示例第 2 局 `dacc: null` 处断开重起笔）；`accDots: 5`、`daccDots: 3`；`axisLabels: ["100%","50%","0%","第 1 局","第 5 局"]`；图例「近 5 局平均：出牌 76% · 决策 63% · 最近 100%」；SVG `aria-label` 完整 | 通过 |
| 折线几何 | 桌面 `plotBox 812×166`、`svgBox 806×160`、`inside: true`；手机 `svg 338×131`（ResizeObserver 重画） | 通过 |
| 常错牌型 Top 3 | 表头 `["牌型","你打过","打错","正确率","当时推荐"]`；3 行（`中=7万红中`/`3筒`/`五萬5万`，正确率 0% / 33% / 33%）；`recTiles: 4`（当时推荐的牌以图形牌面渲染） | 通过 |
| 清空历史 | 点击后 `historyLen: 0`、`svgGone: true`、空状态文案出现 | 通过 |
| 结算面板（桌面） | 两局均 `shown: true`；第 1 局 `card 854×982`、第 2 局 `card 861×990`，均适配 1440×1100（`fitsViewport: true`）、`nextButton: "下一局"` | 通过 |
| 结算面板（手机） | `overflowX: false`、卡片 374×776 适配、`mistakeScrolls: false` | 通过 |
| 音效（Q4） | `toggle: true / checked: true`；`state: "running"`；`counts` 见 `discard / pung / kong / draw / win / click` 若干次；`voices` 7 种 | 通过 |
| 音效开关 | 关：`offEnabled: false`、`sc.sound = "0"`；再开：`onEnabled: true` | 通过 |
| 主题基线（Q8，未开電脳） | `themeBaseline`: `theme: null`、`tableBg rgb(12,47,36)` + 径向/竹编 `tableBgImage`、`newBtnRadius 999px`、`primaryBtn { bg rgba(0,0,0,0), color rgb(37,26,8) }`（徽韵 `.primary` 是金色渐变底，`background-color` 透明）、`tileBg rgba(0,0,0,0)`（渐变牌面）、`stackBack rgba(0,0,0,0)`（墨玉渐变牌背）、`boxes` table 1074×944 / board 762×523 / stack 26×38 —— 徽韵外观未被第 6 轮破坏 | 通过 |
| 電脳主题开启（Q8，新一局无提示条） | `themeDenno`: `theme: "denno"`、`toggle: true`、`stored: "denno"`；`bodyBg rgb(0,0,0)` / `bodyBgImage none`；`topbarBg rgb(10,10,10)`；`tableBg rgb(17,85,68)` / `tableBgImage none` / `tableBorder rgb(0,0,0)` / `tableRadius 6px`；`infoBg rgb(17,17,17)`；`tileBg rgb(255,255,255)` / `tileBgImage none` / `tileBorder rgb(112,112,112)` / `tileRadius 5px`（普通白牌，已避开推荐牌与癞子）；`stackBack rgb(229,179,67)` / `stackBackImage none`、`backTile rgb(229,179,67)`；`wanNum rgb(20,20,20)`、`wanSub rgb(153,0,0)`；`newBtnBg rgb(17,17,17)`、`newBtnRadius 4px`；`scoreFont Georgia…`；`seatNameTurn rgb(0,229,255)`、`keyNextOutline rgb(0,229,255)`；**`primaryBtn { bg rgb(0,229,255), color rgb(6,38,43) }`（第 6 轮：青底深字）**；`overflowX false`；`boxes` table 1074×1141 / board 762×523 / stack 26×38（与徽韵同尺寸） | 通过 |
| 主题持久化（Q8，刷新后） | `themePersist`: `theme: "denno"`、`toggle: true`、`stored: "denno"`、`tableBg rgb(17,85,68)`、`overflowX false`（首屏前内联脚本生效，不闪徽韵） | 通过 |
| 電脳主题手机（Q8，390×844） | `themeDennoMobile`: `theme: "denno"`、`tableBg rgb(17,85,68)`、`tableBorderWidth 8px`、`tableRadius 4px`、`table 370×1241~1264`、`overflowX false`、`topOverflow false` | 通过 |
| 主题切回（Q8） | `themeOff`: `theme: null`、`toggle: false`、`stored: "huiyun"`、`tableBg rgb(12,47,36)`、`overflowX false` | 通过 |
| 两张電脳截图主色 | `v2-theme-denno.png`：`#115544 44.56%` / `#111111 23.27%` / `#000000 14.98%` / `#0a0a0a 4.86%` / `#ffffff 3.1%` / `#e5b343 2.83%` / `#1b1b1b 0.97%` / `#a07d29 0.28%` / `#707070 0.21%`，青色像素 1412（行动方名字/角标/推荐牌/下一张圈等）；ASCII 构图：黑页 + 纯绿桌 + 金色牌墙（上下左右）+ `#111` 中心 + 白手牌 + 黑侧栏。`v2-theme-denno-result.png`：`#111111 35.45%` / `#030303 13.51%` / `#03110d 10.48%` / `#000000 8.72%` / `#171717 7.46%` / `#0a0a0a 6.06%` / `#ffffff 2.12%`，`#00e5ff` 7254 px（含「下一局」按钮；按钮区逐像素核对为 `#00e5ff` 底 + `#06262b` 字） | 通过 |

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
| Q7 侧席单列 + 大牌墙 | 桌面 ≥1241px（第 6 轮上移）：上家/下家手牌一列竖排**并侧转 90°**、牌墩 **26×38**、牌池加宽；侧席碰杠放第二列且保持正放 | 用户 | — | — | **已确认并落地**（4.9；第 6 轮收尾：`handRows: 1 列`、`tile 30×22 / box 22×30`、`rotate ±90`、`stack 26×38`、碰杠 1 行） |
| Q8 「電脳」主题（参考 kobalab/Majiang） | 新增第 5 套可选皮肤：`html[data-theme="denno"]` 纯 CSS 覆盖 + 顶栏 `#opt-theme` 开关 + `sc.theme` 持久化 + 首屏防闪；不改 DOM/规则 | 用户 | — | — | **已确认并落地**（4.10，`themeDenno/themePersist/themeOff` 全通过；徽韵基线未变；第 6 轮主按钮改青底） |
| 電脳主题是否设为**默认**主题 | 现在默认徽韵，首次打开需手动开一次开关；`sc.theme` 默认值与首屏脚本的 `=== 'denno'` 判断要改成 `!== 'huiyun'` 之类的反向逻辑 | 用户 | 改 3 处：`index.html` 内联脚本、`main.js` 的 `settings.theme` 与 `applyTheme`、README/设计文档说明 | 不改则新用户默认看到徽韵，需手动切换 | **已确认：不设默认**（用户 2026-12-24 18:13 答复「1、不需要」；代码未动，仍默认徽韵） |
| 電脳主题下「金色」同时是牌背/牌墙与主按钮色 | 与参考项目一致（金背 + 金按钮），但金色不再只表示「特殊/重点」；已用青色作推荐/行动方/加分来区分 | 用户 | 只改 `.actions button.primary` 与 `.result-foot .primary` 两行 | 不影响可读性，仅语义纯度 | **已确认：需要改青底 → 已落地**（用户答复「2、需要」；青底 `#00e5ff` + 深字 `#06262b`，hover `#4deaff`，自检 `primaryBtn { bg rgb(0,229,255), color rgb(6,38,43) }`） |
| 電脳主题未提供「亮色/浅色」皮肤 | 参考项目本身也是暗色底，未做浅色变体 | 设计取舍 | 需要时再加 `data-theme="light"` 一套 token | 白天户外可读性一般 | 已记录（默认不做） |
| 侧席手牌是否要「侧转 90°」（真实麻将朝向） | 原为牌面朝上竖排（字正），未做旋转 | 用户 | `rotate(90deg)` / `rotate(-90deg)` + `margin-bottom:-6px` + `padding:0 4px`；碰杠保持正放（H8） | 观感更像真桌；旋转后牌面是小号 30×22，字比正放略小 | **已确认：需要 → 已落地**（用户答复「3、需要」；自检 `tile 30×22 / box 22×30`、`rotate` 矩阵、`overlapHeadHand:false`、`sideReveal` 实拍） |
| 1001–1240 宽时侧席较挤（侧席 100px，信息卡 272–295 宽） | 三列同时放下 13 列手牌 + 牌墙 + 侧栏，宽度本来就紧；碰杠小牌降到 16×22、牌池中心下限 272px 才排得下 | 用户 | 把 ≤1000 的单列规则整体上移到 ≤1240，删掉 `1001–1240` 补丁段，桌面三列只在 ≥1241 生效（H9） | 1001–1240 页面变长（1100×900 `.table` 1072×1216~1240，侧栏落到牌桌下方），需要向下滚 | **已确认：需要 → 已落地**（用户答复「3、需要」；`tablet1100`: `layoutCols:1`、`sideBelowTable:true`、`overflowX:false`） |
| 牌墙放大后牌桌变高约 126–150px | 1440 宽 `.table` 1058 → 1184~1207 | 用户 | `--sw` 上限 30px → 26px（`--sh` 同步 1.46 倍） | 牌墩面积 1320 → 988px²（仍为改前 580 的 ≈1.7 倍），牌桌高 1184~1207 → 1117~1141 | **已确认：限 26px → 已落地**（用户答复「3、需要」） |
| 1100 宽改单列后页面变长（`.table` 高 1216~1240） | 单列把牌桌 上→左→右→中→我 纵向排开，侧栏落到牌桌下方 | 设计取舍（用户已选单列） | 如嫌长可把左/右席并排（≤640 手机块已有并排规则） | 1100×900 首屏只能看到牌桌上半部，手牌要下滑 | 已记录，待真机观感确认 |
| 侧席侧转后碰杠牌保持正放 | 碰杠是亮出来的小组，字号只有 18×25，转 90° 反而难认 | 设计取舍（H8） | 如需也旋转，在 `.seat.left/.right .melds .tile` 上加同样的 `transform` | 侧席视觉上「手牌横、碰杠竖」略不统一 | 已记录（默认正放，`sideMelds` 实测 1 行） |
| 真实浏览器首次点击是否出声 | 自动播放策略：无头环境无法完全复现 | 目标浏览器 | 真实 Edge/Chrome 打开点一张牌听 | 首声可能延迟到第 2 次点击 | 待真机确认 |
| 音效主观音量/音色是否合适 | 目前 `MASTER 0.55`、单声峰值 0.07–0.30 | 用户听感 | 听一遍，需要则改 `audio.js` 里的 `MASTER` 或单一音色 | 无功能影响 | 待确认 |
| 常错牌型只统计「出牌」 | 决策（碰/杠/过）错误未纳入 Top3 | 设计取舍 | 需要的话把 `decisions` 也存进 history | 决策类错误只能在复盘表逐局看 | 已记录（默认按出牌统计） |
| 字体可用性（部分系统无楷体） | 万子数字与「萬」回落宋体/明体 | 系统环境 | 目标机器打开截图确认 | 无功能影响 | 待核验 |
| 不支持 `cqw` 的旧浏览器 | 手牌回落 `clamp(4.2vw)`，1280 宽可能折行 | 浏览器环境 | 如有旧浏览器需求，改为 JS 量宽写 `--tw` | 极旧浏览器观感略降 | 待核验（Edge/Chrome 已验证） |
| 图形牌面小牌清晰度（8 筒点径 5.5px） | 极小尺寸圆点密集 | 设计取舍 | 可对 `.small` 设点径下限或简化纹样 | 牌池小牌辨识度略降 | 待真机确认 |
| 工作区遗留临时文件：`tools/.chrome-profile-*`（含 `-dbg-*`、`-tiles-*`）、工程根 `.chrome-profile-dbg-*`、根目录 `shots/`、`repo.zip`、`shucheng-mahjong-src/`、`docs/screenshots/*.miora` 2 个 | 仅占空间 | 用户 | 手动删除或授权清理 | 无 | 未清理（批量删除被安全策略拦截，不再重试；本轮自建的 `tools/.verify-last.log` 已删，第 5 轮取色调研目录 `tmp-ref/` 也已删） |

---

## 待确认清单

- ~~**Q1** 主场景~~ → **桌面优先（已确认）**
- ~~**Q2** 牌面风格~~ → **图形化牌面（已确认）**
- ~~**Q3** 主题方向~~ → **徽韵墨绿鎏金（已确认）**
- ~~**Q4** 音效~~ → **需要（已确认并落地）**：7 种 Web Audio 合成音效 + 顶栏开关，0 音频文件
- ~~**Q5** 训练曲线~~ → **需要（已确认并落地）**：近 20 局双折线 + 常错牌型 Top 3 + 清空历史
- **Q6** 是否把「AI 建议」扩展为大模型复盘（`需求文档.md` §12 第 9 条当前默认不做）—— 需要联网与 API Key，超出纯前端离线约束。**未确认，默认不做**。
- ~~**Q7** 上家/下家手牌一列竖排 + 尽量加大中间牌墙~~ → **已落地（2026-12-24 第 4 轮）**：桌面侧席竖排 1 列、牌墩 20×29 → 30×44、牌池 482 → 631 宽；顺带修了手机顶墙溢出。**第 6 轮收尾（用户答复「3、需要」）**：侧席牌面侧转 90°、牌墩上限 30 → 26px、1001–1240 改单列。
- ~~**Q8** 参考電脳麻将（`kobalab/Majiang`）风格~~ → **已落地（2026-12-24 第 5 轮）**：新增可选「電脳」主题（纯 CSS 覆盖 + 顶栏开关 `#opt-theme` + `sc.theme` 记住 + 首屏防闪），徽韵原样保留、默认仍为徽韵。
- ~~**Q8 待你定**：是否把電脳设为默认？電脳下主按钮要不要改青底？~~ → **已确认（用户 2026-12-24 18:13）**：**「1、不需要」默认仍徽韵**（代码未动）；**「2、需要」主按钮改青底 `#00e5ff` + 深字 `#06262b`**（第 6 轮已落地，自检 `primaryBtn` 通过）。
- 可选微调（不阻塞）：音效总音量/单个音色、常错牌型是否纳入碰杠决策、曲线是否同时显示「本局手数」、1100 宽单列后页面变长的观感、侧席碰杠是否也跟着侧转（H8 现为保持正放）、粉红/浅色皮肤。

---

## 本轮产出 / 未完成 / 建议下一步

- **本轮产出（第 6 轮 · Q7 收尾 + Q8 微调）**：`shucheng-mahjong-v2/`（可双击运行）、`docs/UI深化设计.md`（本文件，含 4.9 侧转几何与断点表、4.10 主按钮青底）、`docs/screenshots/`（**10 张**实拍，第 6 轮新增 `v2-side-rotated.png`、`v2-tablet-1100.png` 并重拍其余 8 张）、`tools/verify-ui.mjs`（**561 行**，新增 `sideReveal / tablet1100 / primaryBtn` 等探针）+ `tools/ui-report.json`、`tools/verify-tiles.mjs` + `tools/tiles-report.json` + `tools/tiles-gallery.html`。
- **改动清单（4 项，全部已完成并回归）**：① 默认仍徽韵（未改 `index.html` / `main.js`）；② 電脳主按钮与结算「下一局」按钮改青底 `#00e5ff` + 深字 `#06262b`（hover `#4deaff`，金只留给牌背/牌墙/标题等）；③ 侧席手牌 `rotate(±90deg)` + `margin-bottom:-6px`（视觉 30×22、手牌列高 462 → ≈347，碰杠保持正放）；④ `--sw` 上限 30 → 26px（牌墩 26×38，牌桌高 1117~1141）；⑤ ≤1240 改单列（1100×900 `layoutCols:1`、侧栏落到牌桌下方）。回归：`npm test` 64/64、`verify-ui` exit 0 / `errors: []`、`verify-tiles` 61/61。
- **未完成**：Q6 大模型复盘（未确认）、浅色主题、真机触屏与 Firefox/Safari 验证、真实扬声器听感确认、1100 宽单列后的真机观感确认、侧席侧转后小牌可读性的真机确认（无头截图只能验几何与颜色，不能代替目检）。
- **建议下一步**：在真实 Edge/Chrome 打开 `index.html`，重点看三处：① 桌面宽 ≥1241 时侧席手牌侧转 90°、字横倒后还认不认得出（`docs/screenshots/v2-side-rotated.png` 是开「显示 AI 手牌」的实拍）；② 1100 宽左右（平板横屏 / 小笔记本）现在是单列、页面变长，能否接受；③ 切到「電脳主题」看青底主按钮与金背是否够醒目——顺手确认刷新后仍停在電脳。三项里若有想回退的（比如 1100 宽想改回三列、碰杠也想侧转），告诉我即可单点调整。
- **第 1–5 轮回顾**：Q1 桌面优先（侧栏 300px、1280 手牌单行 14 张）· Q2 图形化牌面（61 张 0 问题）· Q3 徽韵墨绿 · Q4 音效（7 种合成）· Q5 训练曲线 + 常错 Top3 · Q7 侧席竖排 + 牌墩 26×38（4.9）· Q8 電脳主题 + 主按钮青底（4.10）。

---

银橙AI出品，官网 https://yinchengai.cn/，反馈邮箱：yincheng@yinchengai.cn，微信公众号：银橙AI。
