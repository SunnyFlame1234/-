/**
 * UI 自检脚本（零依赖）：用本机 Edge/Chrome 无头模式打开 index.html，
 * 通过 DevTools 协议读取真实布局指标、收集控制台报错，并自动打一局拿到结算面板。
 *
 * 运行：node tools/verify-ui.mjs
 * 输出：tools/ui-report.json + shots/*.png
 */
import { spawn } from 'node:child_process';
import { mkdirSync, writeFileSync, existsSync, rmSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const root = resolve(__dirname, '..');
const shots = resolve(root, 'tools', 'shots');
mkdirSync(shots, { recursive: true });

const BROWSERS = [
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
  'C:/Program Files/Microsoft/Edge/Application/msedge.exe',
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe',
];
const browser = BROWSERS.find(p => existsSync(p));
if (!browser) { console.error('找不到 Edge / Chrome，跳过浏览器自检'); process.exit(2); }

const PORT = 9333;
const profile = resolve(root, 'tools', `.chrome-profile-${Date.now()}`);
const pageUrl = 'file:///' + resolve(root, 'index.html').replace(/\\/g, '/');
const sleep = ms => new Promise(r => setTimeout(r, ms));

const proc = spawn(browser, [
  '--headless=new', '--disable-gpu', '--hide-scrollbars', '--no-first-run', '--no-default-browser-check',
  // 无头环境没有真实手势；放开自动播放策略，音频才能进入 running 状态供自检读取
  '--autoplay-policy=no-user-gesture-required',
  `--remote-debugging-port=${PORT}`, `--user-data-dir=${profile}`, 'about:blank',
], { stdio: 'ignore' });

async function getTarget() {
  for (let i = 0; i < 40; i++) {
    try {
      const r = await fetch(`http://127.0.0.1:${PORT}/json/list`);
      const list = await r.json();
      const page = list.find(t => t.type === 'page');
      if (page) return page.webSocketDebuggerUrl;
    } catch { /* 端口还没起来 */ }
    await sleep(250);
  }
  throw new Error('无法连接浏览器调试端口');
}

const ws = new WebSocket(await getTarget());
await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej; });

let seq = 0;
const pending = new Map();
const errors = [];
ws.onmessage = ev => {
  const msg = JSON.parse(ev.data);
  if (msg.id && pending.has(msg.id)) {
    const { res, rej } = pending.get(msg.id);
    pending.delete(msg.id);
    msg.error ? rej(new Error(msg.error.message)) : res(msg.result);
  } else if (msg.method === 'Page.javascriptDialogOpening') {
    // 有未导出的对局记录时刷新页面会弹出 beforeunload 确认；自检里直接放行
    send('Page.handleJavaScriptDialog', { accept: true });
  } else if (msg.method === 'Runtime.exceptionThrown') {
    errors.push('exception: ' + (msg.params.exceptionDetails.exception?.description || msg.params.exceptionDetails.text));
  } else if (msg.method === 'Runtime.consoleAPICalled' && ['error', 'warning'].includes(msg.params.type)) {
    errors.push(`console.${msg.params.type}: ` + msg.params.args.map(a => a.value ?? a.description).join(' '));
  } else if (msg.method === 'Log.entryAdded' && msg.params.entry.level === 'error') {
    errors.push('log: ' + msg.params.entry.text);
  }
};
function send(method, params = {}) {
  const id = ++seq;
  ws.send(JSON.stringify({ id, method, params }));
  return new Promise((res, rej) => pending.set(id, { res, rej }));
}
async function evaluate(expression) {
  const r = await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true });
  if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text);
  return r.result.value;
}
async function shot(name) {
  const r = await send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: false });
  const file = resolve(shots, name);
  writeFileSync(file, Buffer.from(r.data, 'base64'));
  return file;
}

await send('Page.enable');
await send('Runtime.enable');
await send('Log.enable');
await send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 1100, deviceScaleFactor: 1, mobile: false });
await send('Page.navigate', { url: pageUrl });
await sleep(1800);
// 清掉上次运行留下的 sc.history，写入 3 局示例历史（含打错记录、其中一局没有决策可统计），再重载页面：
// 这样既能一次看到多点折线（实打两局后共 5 点），也能验证「常错牌型 Top 3」与折线遇空断开。
await evaluate(`(() => {
  localStorage.removeItem('sc.history');
  localStorage.removeItem('sc.log');
  localStorage.removeItem('sc.logMeta');
  const seed = [
    { seq: 1, n: 1, at: Date.now() - 3600e3, acc: 0.5, dacc: 1, correct: 5, total: 10, dCorrect: 1, dTotal: 1,
      discards: [['w5', 0, 't3'], ['b7', 1, 'b7'], ['z', 0, 'w9'], ['t1', 1, 't1'], ['b3', 0, 'b4']] },
    { seq: 2, n: 2, at: Date.now() - 2400e3, acc: 0.7, dacc: null, correct: 7, total: 10, dCorrect: 0, dTotal: 0,
      discards: [['w5', 0, 'b8'], ['t1', 1, 't1'], ['b3', 1, 'b3'], ['w2', 1, 'w2']] },
    { seq: 3, n: 3, at: Date.now() - 1200e3, acc: 0.6, dacc: 0.5, correct: 6, total: 10, dCorrect: 1, dTotal: 2,
      discards: [['z', 0, 'w9'], ['t5', 0, 't4'], ['w2', 1, 'w2'], ['b3', 0, 'b4']] },
  ];
  localStorage.setItem('sc.history', JSON.stringify(seed));
  location.reload();
})()`);
await sleep(1800);
await evaluate(`SCAudio.unlock()`);
const seededHistory = await evaluate(`JSON.parse(localStorage.getItem('sc.history') || '[]').length`);

const metricsExpr = `(() => {
  const q = s => document.querySelector(s);
  const qa = s => [...document.querySelectorAll(s)];
  const box = s => { const n = q(s); if (!n) return null; const r = n.getBoundingClientRect(); return { w: Math.round(r.width), h: Math.round(r.height), x: Math.round(r.x), y: Math.round(r.y) }; };
  const overflowX = document.documentElement.scrollWidth > document.documentElement.clientWidth + 1;
  const hand = qa('#seat0 .hand.mine .tile');
  const handBox = hand.length ? hand[hand.length - 1].getBoundingClientRect() : null;
  const handEl = q('#seat0 .hand.mine');
  // 手机端手牌是横向可滚动容器，滚出视口的部分属于预期，不算越界
  const handScrollable = handEl ? handEl.scrollWidth > handEl.clientWidth + 1 : false;
  const table = box('.table');
  const inTable = table && handBox ? (handBox.right <= table.x + table.w + 1 && handBox.left >= table.x - 1) : null;
  const tilesInsideTable = inTable === null ? null : (inTable || handScrollable);
  return {
    title: document.title,
    tiles: qa('.tile').length,
    handTiles: hand.length,
    clickable: qa('.tile.clickable').length,
    stacks: qa('.stack').length,
    walls: qa('.wall').length,
    dice: qa('.die').length,
    dicePipsVisible: qa('.die').length ? getComputedStyle(q('.die i[style]') || q('.die')).opacity : null,
    hintVisible: !!q('#hint') && !q('#hint').hidden,
    hintLines: qa('#hint .hint-line').length,
    status: q('#status')?.textContent,
    logLines: qa('#log .log-line').length,
    seatTurn: qa('.seat.is-turn').map(n => n.id),
    overflowX,
    tilesInsideTable,
    handScrollable,
    // Q7：上家 / 下家手牌是否一列竖排（桌面），牌的朝向与是否溢出侧席
    seatLayout: (() => {
      const one = id => {
        const s = q(id); if (!s) return null;
        const hand = s.querySelector('.hand');
        const tiles = hand ? [...hand.querySelectorAll('.tile')] : [];
        const t0 = tiles[0];
        const sr = s.getBoundingClientRect();
        const tr0 = t0 ? t0.getBoundingClientRect() : null;
        const head = s.querySelector('.seat-head');
        const hr = head ? head.getBoundingClientRect() : null;
        const hb = hand ? hand.getBoundingClientRect() : null;
        return {
          seat: box(id),
          // 席头与手牌列是否互压（旋转后手牌列变矮，看它是否还贴着席头）
          headBottom: hr ? Math.round(hr.bottom - sr.top) : null,
          handTop: hb ? Math.round(hb.top - sr.top) : null,
          overlapHeadHand: hr && hb ? hb.top < hr.bottom - 1 : null,
          handDir: hand ? getComputedStyle(hand).flexDirection : null,
          handRows: new Set(tiles.map(t => Math.round(t.offsetTop))).size,
          handCols: new Set(tiles.map(t => Math.round(t.offsetLeft))).size,
          count: tiles.length,
          // 第 6 轮：侧席牌面侧转 90°（getBoundingClientRect 给的是旋转后的视觉外框，offsetWidth/Height 是布局盒）
          tile: tr0 ? { w: Math.round(tr0.width), h: Math.round(tr0.height) } : null,
          box: t0 ? { w: t0.offsetWidth, h: t0.offsetHeight } : null,
          rotate: t0 ? getComputedStyle(t0).transform : null,
          insideSeat: tiles.every(t => { const r = t.getBoundingClientRect(); return r.left >= sr.left - 1 && r.right <= sr.right + 1 && r.top >= sr.top - 1 && r.bottom <= sr.bottom + 1; }),
        };
      };
      return { left: one('#seat3'), right: one('#seat1') };
    })(),
    // Q7：中间牌墙的牌墩尺寸（正面墩 / 侧面墩）与顶墙是否溢出
    wallSize: (() => {
      const size = n => n ? { w: Math.round(n.getBoundingClientRect().width), h: Math.round(n.getBoundingClientRect().height) } : null;
      const wt = q('.wall-top'), wl = q('.wall-left');
      return {
        stack: size(q('.wall-top .stack')),
        stackSide: size(q('.wall-left .stack')),
        wallTop: size(wt), wallLeft: size(wl),
        stacksPerWall: qa('.wall-top .stack').length,
        topOverflow: wt ? wt.scrollWidth > wt.clientWidth + 1 : null,
        sideOverflow: wl ? wl.scrollHeight > wl.clientHeight + 1 : null,
      };
    })(),
    // 第 7 轮：桌面（≥1241）下 #seat0 是 display:contents（席头 / 手牌 / 碰杠 直接作为 .me 的网格项），本身没有盒子，所以另记 me
    boxes: { table: box('.table'), board: box('.board'), pond: box('.pond'), info: box('.pond-center'), me: box('.me'), seat0: box('#seat0'), hand: box('#seat0 .hand.mine'), side: box('.side'), topbar: box('.topbar') },
    faces: {
      numTiles: qa('#seat0 .face-num').length,
      dotFaces: qa('#seat0 .face-dots').length,
      dots: qa('#seat0 .dot').length,
      dotPx: q('#seat0 .dot') ? +parseFloat(getComputedStyle(q('#seat0 .dot')).width).toFixed(1) : null,
      stickFaces: qa('#seat0 .face-bamboo:not(.bird-face)').length,
      sticks: qa('#seat0 .stick').length,
      birds: qa('#seat0 .bird').length,
      zhongSeals: qa('#seat0 .zhong-char').length,
      handTile: hand.length ? (() => { const r = hand[0].getBoundingClientRect(); return { w: Math.round(r.width), h: Math.round(r.height) }; })() : null,
    },
    activeEl: document.activeElement?.tagName,
  };
})()`;

const report = { url: pageUrl, browser, desktop: null, mobile: null, resultModal: null, seededHistory, errors };

report.desktop = await evaluate(metricsExpr);
await shot('v2-desktop.png');

// 第 6 轮：默认侧席牌是牌背（看不出朝向），临时打开「显示 AI 手牌」拍一张牌面侧转 90° 的实拍，再关回去
await evaluate(`(() => { const cb = document.getElementById('opt-reveal'); cb.checked = true; cb.dispatchEvent(new Event('change', { bubbles: true })); })()`);
await sleep(400);
report.sideReveal = await evaluate(`(() => {
  const one = id => {
    const s = document.querySelector(id); if (!s) return null;
    const tiles = [...s.querySelectorAll('.hand .tile')];
    const t0 = tiles[0];
    const sr = s.getBoundingClientRect();
    return {
      count: tiles.length,
      visual: t0 ? (() => { const r = t0.getBoundingClientRect(); return { w: Math.round(r.width), h: Math.round(r.height) }; })() : null,
      rotate: t0 ? getComputedStyle(t0).transform : null,
      rows: new Set(tiles.map(t => Math.round(t.offsetTop))).size,
      insideSeat: tiles.every(t => { const r = t.getBoundingClientRect(); return r.left >= sr.left - 1 && r.right <= sr.right + 1 && r.top >= sr.top - 1 && r.bottom <= sr.bottom + 1; }),
    };
  };
  return { left: one('#seat3'), right: one('#seat1'), reveals: document.getElementById('opt-reveal').checked };
})()`);
await shot('v2-side-rotated.png');
await evaluate(`(() => { const cb = document.getElementById('opt-reveal'); cb.checked = false; cb.dispatchEvent(new Event('change', { bubbles: true })); })()`);
await sleep(250);

// 第 7 轮：用户显示器 1920×1080 —— 必须「一屏看完手牌」：整页内容高 ≤ 视口高，手牌底边不出视口，无纵向滚动。
// 同时量最坏情况（我方有碰杠 + 操作按钮 + 两行超长提示）下的整页高，确认极端局面也不溢出。
await send('Emulation.setDeviceMetricsOverride', { width: 1920, height: 1080, deviceScaleFactor: 1, mobile: false });
await sleep(500);
report.desktop1920 = await evaluate(`(() => {
  const q = s => document.querySelector(s);
  const r = n => { if (!n) return null; const b = n.getBoundingClientRect(); return { w: Math.round(b.width), h: Math.round(b.height), y: Math.round(b.y), b: Math.round(b.bottom) }; };
  const hand = q('#seat0 .hand.mine');
  const tiles = [...hand.querySelectorAll('.tile:not(.small)')];
  const hb = hand.getBoundingClientRect();
  const tb = tiles.length ? tiles[0].getBoundingClientRect() : null;
  const de = document.documentElement;
  return {
    innerW: innerWidth, innerH: innerHeight,
    contentH: document.body.scrollHeight, docH: de.scrollHeight,
    scrollNeeded: de.scrollHeight > innerHeight + 1,
    handBottom: Math.round(hb.bottom), handVisible: Math.round(hb.bottom) <= innerHeight,
    tileBottom: tb ? Math.round(tb.bottom) : null,
    tile: tb ? { w: Math.round(tb.width), h: Math.round(tb.height) } : null,
    overflowX: de.scrollWidth > de.clientWidth + 1,
    topbar: r(q('.topbar')), table: r(q('.table')), board: r(q('.board')), pond: r(q('.pond')),
    seatTop: r(q('.seat.top')), seatL: r(q('.seat.left')), seatLHand: r(q('.seat.left .hand')),
    me: r(q('.me')), status: r(q('#status')), hint: r(q('#hint')), actions: r(q('#actions')), hand: r(hand),
    stack: (() => { const s = q('.wall-top .stack'); return s ? { w: Math.round(s.getBoundingClientRect().width), h: Math.round(s.getBoundingClientRect().height) } : null; })(),
    hintLines: q('#hint') ? q('#hint').querySelectorAll('.hint-line').length : 0,
  };
})()`);
await shot('v2-desktop-1920.png');
report.oneScreenStress = await evaluate(`(() => {
  const q = s => document.querySelector(s);
  const added = [];
  const melds = q('#seat0 .melds'), src = q('#seat2 .hand .tile.small');
  for (const [label, n] of [['碰', 3], ['明杠', 4]]) {
    const m = document.createElement('span'); m.className = 'meld';
    const lb = document.createElement('span'); lb.className = 'meld-label'; lb.textContent = label;
    const ts = document.createElement('span'); ts.className = 'meld-tiles';
    for (let i = 0; i < n; i++) ts.append(src.cloneNode(true));
    m.append(lb, ts); melds.append(m); added.push(m);
  }
  const acts = q('#actions');
  for (const t of ['自摸（清一色，每家 24 分）', '暗杠 9万', '补杠 3万']) {
    const b = document.createElement('button'); b.type = 'button'; b.textContent = t; acts.append(b); added.push(b);
  }
  const hint = q('#hint');
  const extra = document.createElement('div'); extra.className = 'hint-line';
  extra.textContent = '推荐发动 4 癞子杠（8 张里摸到能胡的牌的概率约 12%，超过 50% 就冲刺 ×8）';
  hint.append(extra); added.push(extra);
  const contentH = document.body.scrollHeight;
  const hb = q('#seat0 .hand.mine').getBoundingClientRect();
  const res = {
    innerH: innerHeight, contentH, scrollNeeded: document.body.scrollHeight > innerHeight,
    handBottom: Math.round(hb.bottom), handVisible: Math.round(hb.bottom) <= innerHeight,
    hint: (() => { const b = hint.getBoundingClientRect(); return { h: Math.round(b.height), y: Math.round(b.y), b: Math.round(b.bottom) }; })(),
    actions: (() => { const b = acts.getBoundingClientRect(); return { h: Math.round(b.height), w: Math.round(b.width) }; })(),
    meldsH: (() => { const b = melds.getBoundingClientRect(); return Math.round(b.height); })(),
    overflowX: document.documentElement.scrollWidth > document.documentElement.clientWidth + 1,
  };
  added.forEach(n => n.remove());
  return res;
})()`);
await sleep(200);

// 笔记本视口 1280×800：Q1 桌面优先，手牌必须单行不折行
await send('Emulation.setDeviceMetricsOverride', { width: 1280, height: 800, deviceScaleFactor: 1, mobile: false });
await sleep(500);
report.laptop1280 = await evaluate(`(() => {
  const handEl = document.querySelector('#seat0 .hand.mine');
  const tiles = [...handEl.querySelectorAll('.tile')];
  // offsetTop 不受入场动画 transform 影响，才能如实判断是否折行
  const tops = new Set(tiles.map(t => t.offsetTop));
  const items = [...handEl.children];
  const t = document.querySelector('.table').getBoundingClientRect();
  const h = handEl.getBoundingClientRect();
  const st = document.querySelector('.wall-top .stack');
  const wt = document.querySelector('.wall-top');
  return {
    stack: st ? { w: Math.round(st.getBoundingClientRect().width), h: Math.round(st.getBoundingClientRect().height) } : null,
    topOverflow: wt ? wt.scrollWidth > wt.clientWidth + 1 : null,
    board: (() => { const b = document.querySelector('.board').getBoundingClientRect(); return { w: Math.round(b.width), h: Math.round(b.height) }; })(),
    overflowX: document.documentElement.scrollWidth > document.documentElement.clientWidth + 1,
    handRows: tops.size,
    handW: Math.round(h.width), handH: Math.round(h.height),
    tableW: Math.round(t.width), tableH: Math.round(t.height),
    tile: tiles.length ? (() => { const r = tiles[0].getBoundingClientRect(); return [Math.round(r.width), Math.round(r.height)]; })() : null,
    rowCounts: [...tops].map(k => tiles.filter(x => x.offsetTop === k).length),
    needW: Math.round(items.reduce((s, x) => s + x.offsetWidth, 0) + (items.length - 1) * 4),
    scrollW: handEl.scrollWidth,
    fitsTable: h.width <= t.width,
  };
})()`);
await shot('v2-laptop-1280.png');

// 第 6 轮：1100×900（原 1001–1240「窄桌面」区间）改为单列 —— 侧栏落到牌桌下方、左右两家回到横排
await send('Emulation.setDeviceMetricsOverride', { width: 1100, height: 900, deviceScaleFactor: 1, mobile: false });
await sleep(500);
report.tablet1100 = await evaluate(`(() => {
  const q = s => document.querySelector(s);
  const t = q('.table').getBoundingClientRect();
  const side = q('.side').getBoundingClientRect();
  const layout = getComputedStyle(q('.layout'));
  const seatHand = id => {
    const hand = q(id + ' .hand');
    const ts = [...hand.querySelectorAll('.tile')];
    return {
      dir: getComputedStyle(hand).flexDirection,
      rows: new Set(ts.map(x => Math.round(x.offsetTop))).size,
      cols: new Set(ts.map(x => Math.round(x.offsetLeft))).size,
      transform: ts[0] ? getComputedStyle(ts[0]).transform : null,
    };
  };
  const st = q('.wall-top .stack').getBoundingClientRect();
  const wt = q('.wall-top');
  return {
    overflowX: document.documentElement.scrollWidth > document.documentElement.clientWidth + 1,
    layoutCols: layout.gridTemplateColumns.split(' ').length,
    tableW: Math.round(t.width), tableH: Math.round(t.height),
    sideBelowTable: Math.round(side.y) >= Math.round(t.y + t.height) - 2,
    sideHands: { left: seatHand('#seat3'), right: seatHand('#seat1') },
    stack: { w: Math.round(st.width), h: Math.round(st.height) },
    topOverflow: wt ? wt.scrollWidth > wt.clientWidth + 1 : null,
  };
})()`);
await shot('v2-tablet-1100.png');

// 移动端视口
await send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 2, mobile: true });
await sleep(600);
report.mobile = await evaluate(metricsExpr);
await shot('v2-mobile.png');

// 回到桌面，自动打完一局（加快 AI 出牌），验证结算面板
await send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 1100, deviceScaleFactor: 1, mobile: false });
await evaluate(`(() => {
  const delay = document.getElementById('opt-delay');
  delay.value = '300';
  delay.dispatchEvent(new Event('change', { bubbles: true }));
})()`);
await sleep(500);

/** 自动打完一局：有按钮先按（优先自摸），没有就出推荐牌，直到结算面板出现。 */
async function playUntilResult() {
  for (let i = 0; i < 900; i++) {
    const state = await evaluate(`(() => {
      if (!document.getElementById('result').hidden) return 'result';
      const acts = [...document.querySelectorAll('#actions button')];
      if (acts.length) {
        const pick = acts.find(b => /自摸/.test(b.textContent)) || acts[0];
        pick.click();
        return 'action:' + pick.textContent;
      }
      const rec = document.querySelector('#seat0 .hand.mine .tile.recommend.clickable') || document.querySelector('#seat0 .hand.mine .tile.clickable');
      if (rec) { rec.click(); return 'discard'; }
      return 'wait';
    })()`);
    if (state === 'result') return true;
    await sleep(140);
  }
  return false;
}

const readResult = `(() => {
  const r = document.getElementById('result');
  if (!r || r.hidden) return { shown: false };
  const q = s => r.querySelector(s);
  const qa = s => [...r.querySelectorAll(s)];
  const card = q('.result-card');
  const rect = card.getBoundingClientRect();
  return {
    shown: true,
    title: q('.hero-title')?.textContent,
    kicker: q('.hero-kicker')?.textContent,
    deltas: qa('.delta').map(n => n.textContent),
    statCards: qa('.stat-card').map(n => n.textContent),
    totals: q('.totals-line')?.textContent || null,
    reviewTables: qa('.review').length,
    nextButton: q('.result-foot .primary')?.textContent,
    cardBox: { w: Math.round(rect.width), h: Math.round(rect.height) },
    viewport: { w: innerWidth, h: innerHeight },
    fitsViewport: rect.width <= innerWidth && rect.height <= innerHeight,
  };
})()`;

const readTrend = `(() => {
  const r = document.getElementById('result');
  const qa = s => [...r.querySelectorAll(s)];
  const svg = r.querySelector('.trend-svg');
  const sec = r.querySelector('.result-trend');
  const seg = d => ({ m: (d.match(/M/g) || []).length, l: (d.match(/L/g) || []).length });
  return {
    section: !!sec,
    title: r.querySelector('.result-trend .section-title')?.textContent || null,
    svg: svg ? { w: +svg.getAttribute('width'), h: +svg.getAttribute('height'), aria: svg.getAttribute('aria-label') } : null,
    plotBox: (() => { const p = r.querySelector('.trend-plot'); if (!p) return null; const b = p.getBoundingClientRect(); return { w: Math.round(b.width), h: Math.round(b.height) }; })(),
    svgBox: svg ? (() => { const b = svg.getBoundingClientRect(); const p = svg.closest('.trend-plot').getBoundingClientRect(); return { w: Math.round(b.width), h: Math.round(b.height), inside: b.left >= p.left - 1 && b.right <= p.right + 1 && b.bottom <= p.bottom + 1 }; })() : null,
    lines: qa('.trend-line').map(n => Object.assign({ cls: n.getAttribute('class').replace('trend-line ', '') }, seg(n.getAttribute('d') || ''))),
    accDots: qa('.trend-dot.acc').length,
    daccDots: qa('.trend-dot.dacc').length,
    dotTips: qa('.trend-dot.acc title').map(t => t.textContent),
    axisLabels: qa('.trend-axis').map(t => t.textContent),
    legend: qa('.trend-legend .trend-key, .trend-legend .trend-avg').map(n => n.textContent.trim()),
    note: r.querySelector('.trend-note')?.textContent || null,
    mistakeHeaders: qa('.mistake-table th').map(t => t.textContent),
    mistakeRows: qa('.mistake-table tbody tr').map(tr => [...tr.children].map(td => td.textContent.trim()).join(' | ')),
    recTiles: qa('.mk-rec .tile').length,
    emptyText: r.querySelector('.trend-empty')?.textContent || null,
    clearBtn: r.querySelector('.trend-head .link-btn')?.textContent || null,
  };
})()`;

const historyLen = `(() => { try { return JSON.parse(localStorage.getItem('sc.history') || '[]').length; } catch (e) { return -1; } })()`;

// 第 1 局
const round1 = await playUntilResult();
report.resultModal = await evaluate(readResult);
report.round1Trend = await evaluate(readTrend);
report.historyAfter1 = await evaluate(historyLen);
if (round1) await shot('v2-result.png');

// 提示词 1225 建议：关闭结算窗口看桌面复盘（× / 遮罩 / Esc），再点「查看结算」重新打开
const reviewState = `(() => {
  const r = document.getElementById('result');
  return {
    resultHidden: r.hidden,
    closeX: !!r.querySelector('.result-close'),
    secondary: r.querySelector('.result-foot .secondary')?.textContent || null,
    actions: [...document.querySelectorAll('#actions button')].map(b => b.textContent),
    pondTiles: document.querySelectorAll('[class*="pond"] .tile').length,
    status: document.getElementById('status')?.textContent || null,
  };
})()`;
const reopen = `(() => { const b = [...document.querySelectorAll('#actions button')].find(b => b.textContent === '查看结算'); if (b) b.click(); return !!b; })()`;
if (round1) {
  report.review = { before: await evaluate(reviewState) };
  await evaluate(`document.querySelector('#result .result-close')?.click()`);
  await sleep(300);
  report.review.afterCloseX = await evaluate(reviewState);
  await shot('v2-review.png');
  report.review.reopened = await evaluate(reopen);
  await sleep(300);
  report.review.afterReopen = await evaluate(reviewState);
  await evaluate(`document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }))`);
  await sleep(300);
  report.review.afterEsc = await evaluate(reviewState);
  await evaluate(reopen);
  await sleep(300);
  await evaluate(`(() => { const r = document.getElementById('result'); r.dispatchEvent(new MouseEvent('click', { bubbles: true })); })()`);
  await sleep(300);
  report.review.afterBackdrop = await evaluate(reviewState);
  await evaluate(reopen);
  await sleep(300);
  report.review.final = await evaluate(reviewState);
  const v = report.review;
  report.review.ok = !!(v.before.closeX && v.before.secondary && !v.before.resultHidden
    && v.afterCloseX.resultHidden && v.afterCloseX.actions.includes('查看结算') && v.afterCloseX.actions.includes('下一局')
    && !v.afterReopen.resultHidden && v.afterEsc.resultHidden && v.afterBackdrop.resultHidden && !v.final.resultHidden);
}

// 第 2 局：点「下一局」再自动打完，验证历史累积、曲线从 1 个点变成 2 个点
await evaluate(`(() => { const b = document.querySelector('#result .result-foot .primary'); if (b) b.click(); })()`);
await sleep(500);
const round2 = await playUntilResult();
report.resultModal2 = await evaluate(readResult);
report.round2Trend = await evaluate(readTrend);
report.historyAfter2 = await evaluate(historyLen);
report.historySample = await evaluate(`(() => { try { return JSON.parse(localStorage.getItem('sc.history') || '[]').slice(-1)[0] || null; } catch (e) { return null; } })()`);
if (round2) await shot('v2-result.png');

// 提示词 1227 建议：结算时写想法 → 存进 sc.log；记录面板、导出（不含 Key）、上限
report.gameLog = await evaluate(`(async () => {
  const q = s => document.querySelector(s);
  const ta = q('#round-note');
  const out = { hasNote: !!ta, hasStatus: !!q('#note-status'), statusText: q('#note-status')?.textContent || null };
  if (ta) { ta.value = '下家第3手拆对子太早'; ta.dispatchEvent(new Event('input', { bubbles: true })); }
  await new Promise(r => setTimeout(r, 700)); // 想法是防抖保存的
  const log = JSON.parse(localStorage.getItem('sc.log') || '[]');
  out.records = log.length;
  out.lastNote = log.length ? log[log.length - 1].note : null;
  out.aiDecisions = log.length ? log[log.length - 1].ai.length : 0;
  out.humanEntries = log.length ? log[log.length - 1].human.entries.length : 0;
  out.btn = q('#btn-log')?.textContent || null;
  q('#btn-log').click();
  out.panelOpen = !q('#log-panel').hidden;
  out.countText = q('#log-count').textContent;
  // 导出：拦截下载，检查内容里没有 key
  let blobText = null;
  const origCreate = URL.createObjectURL;
  URL.createObjectURL = b => { b.text().then(t => { blobText = t; }); return origCreate.call(URL, b); };
  q('#log-export').click();
  await new Promise(r => setTimeout(r, 200));
  URL.createObjectURL = origCreate;
  out.exported = !!blobText;
  if (blobText) {
    const j = JSON.parse(blobText);
    out.exportFormat = j.format; out.exportCount = j.count;
    out.exportHasKey = /apiKey|baseUrl|sk-/.test(blobText);
    out.exportHasNote = j.records.some(r => r.note.includes('拆对子'));
  }
  out.unexportedAfter = JSON.parse(localStorage.getItem('sc.logMeta') || '{}').exportedSeq;
  // 精简导出：brief 标记、不含事件流水和终局手牌、保留想法
  let briefText = null;
  const origCreate2 = URL.createObjectURL;
  URL.createObjectURL = b => { b.text().then(t => { briefText = t; }); return origCreate2.call(URL, b); };
  const briefBtn = q('#log-export-brief');
  if (briefBtn) briefBtn.click();
  await new Promise(r => setTimeout(r, 200));
  URL.createObjectURL = origCreate2;
  out.briefExported = !!briefText;
  if (briefText) {
    const j = JSON.parse(briefText);
    out.briefFlag = j.brief === true;
    out.briefNoEvents = j.records.every(r => !('events' in r) && !('finalHands' in r));
    out.briefHasNote = j.records.some(r => r.note.includes('拆对子'));
    out.briefHasEntries = j.records.every(r => Array.isArray(r.human.entries));
    out.briefSmaller = blobText ? briefText.length < blobText.length : false;
  }
  q('#log-close').click();
  out.panelClosed = q('#log-panel').hidden;
  return out;
})()`);
report.gameLog.dirRow = await evaluate(`(() => { document.getElementById('btn-log').click(); const t = document.getElementById('log-dir-text').textContent; const pick = !document.getElementById('log-dir-pick').hidden; document.getElementById('log-close').click(); return { t, pick }; })()`);
report.gameLog.ok = !!(report.gameLog.dirRow.t && report.gameLog.hasNote && report.gameLog.hasStatus && report.gameLog.records >= 2
  && report.gameLog.lastNote === '下家第3手拆对子太早' && report.gameLog.panelOpen && report.gameLog.exported
  && report.gameLog.exportFormat === 'shucheng-mahjong-log' && !report.gameLog.exportHasKey
  && report.gameLog.exportHasNote && report.gameLog.panelClosed && report.gameLog.aiDecisions > 0
  && report.gameLog.briefExported && report.gameLog.briefFlag && report.gameLog.briefNoEvents
  && report.gameLog.briefHasNote && report.gameLog.briefHasEntries && report.gameLog.briefSmaller);

// 结算面板在手机视口下：训练曲线要按窄屏重画（ResizeObserver），卡片不横向溢出
await send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 2, mobile: true });
await sleep(700);
report.resultMobile = await evaluate(`(() => {
  const r = document.getElementById('result');
  const card = r.querySelector('.result-card');
  const rect = card.getBoundingClientRect();
  const svg = r.querySelector('.trend-svg');
  const sr = svg ? svg.getBoundingClientRect() : null;
  const plot = r.querySelector('.trend-plot');
  const wrap = r.querySelector('.mistake-wrap');
  return {
    overflowX: document.documentElement.scrollWidth > document.documentElement.clientWidth + 1,
    card: { w: Math.round(rect.width), h: Math.round(rect.height) },
    fits: rect.width <= innerWidth + 1,
    svg: svg ? { w: Math.round(sr.width), h: Math.round(sr.height) } : null,
    plotW: plot ? Math.round(plot.clientWidth) : null,
    mistakeRows: r.querySelectorAll('.mistake-table tbody tr').length,
    mistakeScrolls: wrap ? wrap.scrollWidth > wrap.clientWidth + 1 : null,
  };
})()`);
await shot('v2-result-mobile.png');
await send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 1100, deviceScaleFactor: 1, mobile: false });
await sleep(400);

// 音效（Q4）：Web Audio 现场合成，检查 AudioContext 状态与各音效触发次数
report.audio = await evaluate(`(() => { const a = SCAudio.report(); const cb = document.getElementById('opt-sound'); return Object.assign({ toggle: !!cb, checked: cb ? cb.checked : null }, a); })()`);
// 音效开关关闭后不再出声，但 play 仍会记数（自检用），随后恢复
report.audioToggle = await evaluate(`(() => {
  const cb = document.getElementById('opt-sound');
  const before = SCAudio.report();
  cb.checked = false; cb.dispatchEvent(new Event('change', { bubbles: true }));
  const off = SCAudio.report();
  const stored = localStorage.getItem('sc.sound');
  cb.checked = true; cb.dispatchEvent(new Event('change', { bubbles: true }));
  return { offEnabled: off.enabled, storedWhenOff: stored, onEnabled: SCAudio.report().enabled, before: before.state };
})()`);

// 清空历史按钮：点一下后 localStorage 清空、结算面板变成空状态
report.clearHistory = await evaluate(`(() => {
  const btn = document.querySelector('#result .trend-head .link-btn');
  if (!btn) return { btn: null };
  btn.click();
  return { btn: btn.textContent, historyLen: (() => { try { return JSON.parse(localStorage.getItem('sc.history') || '[]').length; } catch (e) { return -1; } })(), emptyText: document.querySelector('#result .trend-empty')?.textContent || null, svgGone: !document.querySelector('#result .trend-svg') };
})()`);

// 侧席碰杠牌（Q7）：手牌一列竖排后，碰（3 张）/ 明杠（4 张）放在手牌右侧第二列。
// 这里往侧席临时塞两个假碰杠块（只在 DOM 上验证排版，不影响对局与存档）。
report.sideMelds = await evaluate(`(() => {
  const src = document.querySelector('#seat2 .hand .tile.small');
  const fake = (id, n, label) => {
    const melds = document.querySelector(id + ' .melds');
    const meld = document.createElement('span'); meld.className = 'meld'; meld.dataset.mock = '1';
    const lb = document.createElement('span'); lb.className = 'meld-label'; lb.textContent = label;
    const ts = document.createElement('span'); ts.className = 'meld-tiles';
    for (let i = 0; i < n; i++) ts.append(src.cloneNode(true));
    meld.append(lb, ts); melds.append(meld);
  };
  fake('#seat3', 3, '碰'); fake('#seat1', 4, '明杠');
  const read = id => {
    const s = document.querySelector(id);
    const sr = s.getBoundingClientRect();
    const tiles = [...s.querySelectorAll('.hand .tile, .melds .tile')];
        const mt = [...s.querySelectorAll('.meld[data-mock] .tile')];
    const m0 = mt[0];
    const m0r = m0 ? m0.getBoundingClientRect() : null;
    return {
      meldTiles: mt.length,
      meldRows: new Set(mt.map(t => Math.round(t.offsetTop))).size,
      meldCols: new Set(mt.map(t => Math.round(t.offsetLeft))).size,
      // 第 7 轮：侧席碰杠也侧转 90°（与手中牌同向），这里记下变换矩阵与视觉外框
      meldRotate: m0 ? getComputedStyle(m0).transform : null,
      meldTileVisual: m0r ? { w: Math.round(m0r.width), h: Math.round(m0r.height) } : null,
      meldLabels: [...s.querySelectorAll('.meld[data-mock] .meld-label')].map(n => n.textContent),
      allInsideSeat: tiles.every(t => { const r = t.getBoundingClientRect(); return r.left >= sr.left - 1 && r.right <= sr.right + 1 && r.top >= sr.top - 1 && r.bottom <= sr.bottom + 1; }),
      seat: { w: Math.round(sr.width), h: Math.round(sr.height) },
    };
  };
  return {
    overflowX: document.documentElement.scrollWidth > document.documentElement.clientWidth + 1,
    leftPung: read('#seat3'), rightKong: read('#seat1'),
  };
})()`);

// ---------- 「電脳」主题（Q8） ----------
// 顶栏「電脳主题」开关打开后：<html data-theme="denno">，桌面/牌面/牌背/信息板换成電脳麻将的取色，
// 且牌桌尺寸不变（只换颜色与质感，不动布局）。测完再刷新一次确认本机记住，最后切回默认。
const cssProbe = `(() => {
  const cs = (s, p) => { const n = document.querySelector(s); return n ? getComputedStyle(n)[p] : null; };
  const box = s => { const n = document.querySelector(s); if (!n) return null; const r = n.getBoundingClientRect(); return { w: Math.round(r.width), h: Math.round(r.height) }; };
  const wan = document.querySelector('#seat0 .hand.mine .tile.wan');
  // 牌背取「任意一面墙里的一层牌背」——起牌位置随机，某一面墙可能整面被发完，不能写死 .wall-top
  const lyr = document.querySelector('.wall .lyr:not(.up)');
  return {
    theme: document.documentElement.dataset.theme || null,
    toggle: document.getElementById('opt-theme')?.checked ?? null,
    stored: localStorage.getItem('sc.theme'),
    bodyBg: cs('body', 'backgroundColor'), bodyBgImage: cs('body', 'backgroundImage'),
    topbarBg: cs('.topbar', 'backgroundColor'),
    tableBg: cs('.table', 'backgroundColor'), tableBgImage: cs('.table', 'backgroundImage'),
    tableBorder: cs('.table', 'borderTopColor'), tableRadius: cs('.table', 'borderTopLeftRadius'),
    infoBg: cs('.pond-center', 'backgroundColor'),
    // 普通白牌：避开「推荐打出」（青底）与癞子（淡金底 + 金框）这两张特殊牌
    tileBg: cs('#seat0 .hand.mine .tile:not(.recommend):not(.joker)', 'backgroundColor'), tileBgImage: cs('#seat0 .hand.mine .tile:not(.recommend):not(.joker)', 'backgroundImage'),
    tileBorder: cs('#seat0 .hand.mine .tile:not(.recommend):not(.joker)', 'borderTopColor'), tileRadius: cs('#seat0 .hand.mine .tile:not(.recommend):not(.joker)', 'borderTopLeftRadius'),
    stackBack: lyr ? getComputedStyle(lyr).backgroundColor : null, stackBackImage: lyr ? getComputedStyle(lyr).backgroundImage : null,
    backTile: cs('#seat2 .tile.back', 'backgroundColor'),
    wanNum: wan ? getComputedStyle(wan.querySelector('.face-num')).color : null,
    wanSub: wan ? getComputedStyle(wan.querySelector('.sub-wan')).color : null,
    newBtnBg: cs('#btn-new', 'backgroundColor'), newBtnRadius: cs('#btn-new', 'borderTopLeftRadius'),
    scoreFont: cs('.score-val', 'fontFamily'),
    seatNameTurn: cs('.seat.is-turn .seat-name', 'color'),
    keyNextOutline: cs('.key-next', 'outlineColor'),
    // 主操作按钮颜色：临时塞一个 .primary 进 #actions 读计算样式再移除（自摸 / 碰杠时弹出的主按钮同款）
    primaryBtn: (() => {
      const a = document.getElementById('actions'); if (!a) return null;
      const b = document.createElement('button'); b.className = 'primary'; b.type = 'button'; b.textContent = '探针';
      a.append(b); const s = getComputedStyle(b); const out = { bg: s.backgroundColor, color: s.color }; b.remove(); return out;
    })(),
    overflowX: document.documentElement.scrollWidth > document.documentElement.clientWidth + 1,
    boxes: { table: box('.table'), board: box('.board'), stack: box('.wall-top .stack') },
  };
})()`;
const toggleTheme = on => evaluate(`(() => { const cb = document.getElementById('opt-theme'); cb.checked = ${on}; cb.dispatchEvent(new Event('change', { bubbles: true })); return cb.checked; })()`);

report.themeBaseline = await evaluate(`(() => {
  const cs = (s, p) => { const n = document.querySelector(s); return n ? getComputedStyle(n)[p] : null; };
  const box = s => { const n = document.querySelector(s); if (!n) return null; const r = n.getBoundingClientRect(); return { w: Math.round(r.width), h: Math.round(r.height) }; };
  return { theme: document.documentElement.dataset.theme || null, tableBg: cs('.table', 'backgroundColor'), tableBgImage: cs('.table', 'backgroundImage'), tileBg: cs('#seat0 .hand.mine .tile:not(.recommend):not(.joker)', 'backgroundColor'), stackBack: cs('.wall .lyr:not(.up)', 'backgroundColor'), newBtnRadius: cs('#btn-new', 'borderTopLeftRadius'), primaryBtn: (() => { const a = document.getElementById('actions'); if (!a) return null; const b = document.createElement('button'); b.className = 'primary'; b.type = 'button'; a.append(b); const s = getComputedStyle(b); const out = { bg: s.backgroundColor, color: s.color }; b.remove(); return out; })(), boxes: { table: box('.table'), board: box('.board'), stack: box('.wall-top .stack') } };
})()`);
await toggleTheme(true);
await sleep(400);
await shot('v2-theme-denno-result.png');      // 结算面板在電脳主题下的样子（此刻面板还开着）
await evaluate(`(() => { const b = document.querySelector('#result .result-foot .primary'); if (b) b.click(); })()`);
await sleep(700);                              // 点「下一局」收起结算面板，露出牌桌（新一局三家手牌 = 金背）
report.themeDenno = await evaluate(cssProbe);
await shot('v2-theme-denno.png');
// 刷新一次：index.html 头部的小脚本要在首屏前就挂上 data-theme，开关也要是勾上的
await evaluate(`(setTimeout(() => location.reload(), 60), true)`);
await sleep(1800);
report.themePersist = await evaluate(`(() => {
  const cs = (s, p) => { const n = document.querySelector(s); return n ? getComputedStyle(n)[p] : null; };
  return { theme: document.documentElement.dataset.theme || null, toggle: document.getElementById('opt-theme')?.checked ?? null, stored: localStorage.getItem('sc.theme'), tableBg: cs('.table', 'backgroundColor'), overflowX: document.documentElement.scrollWidth > document.documentElement.clientWidth + 1 };
})()`);
// 手机视口下電脳主题也不横向溢出
await send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 2, mobile: true });
await sleep(600);
report.themeDennoMobile = await evaluate(`(() => {
  const cs = (s, p) => { const n = document.querySelector(s); return n ? getComputedStyle(n)[p] : null; };
  const t = document.querySelector('.table').getBoundingClientRect();
  return { theme: document.documentElement.dataset.theme || null, tableBg: cs('.table', 'backgroundColor'), tableBorderWidth: cs('.table', 'borderTopWidth'), tableRadius: cs('.table', 'borderTopLeftRadius'), table: { w: Math.round(t.width), h: Math.round(t.height) }, overflowX: document.documentElement.scrollWidth > document.documentElement.clientWidth + 1, topOverflow: (() => { const w = document.querySelector('.wall-top'); return w ? w.scrollWidth > w.clientWidth + 1 : null; })() };
})()`);
await send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 1100, deviceScaleFactor: 1, mobile: false });
await sleep(400);
// 切回徽韵：属性移除、存储记 huiyun、牌桌回到徽韵配色
await toggleTheme(false);
await sleep(300);
report.themeOff = await evaluate(`(() => {
  const cs = (s, p) => { const n = document.querySelector(s); return n ? getComputedStyle(n)[p] : null; };
  return { theme: document.documentElement.dataset.theme || null, toggle: document.getElementById('opt-theme')?.checked ?? null, stored: localStorage.getItem('sc.theme'), tableBg: cs('.table', 'backgroundColor'), overflowX: document.documentElement.scrollWidth > document.documentElement.clientWidth + 1 };
})()`);

// ---------- 大模型设置（提示词 1225 建议第 2 条） ----------
// 默认关闭；打开面板看默认值、可选服务商（含 Ollama 本地免费、有免费额度的服务商）、卡片不溢出；Esc 能关。
report.llmPanel = await evaluate(`(() => {
  const $ = id => document.getElementById(id);
  const btn = $('btn-llm'), panel = $('llm-panel');
  const before = { label: btn.textContent, on: btn.classList.contains('on'), hidden: panel.hidden };
  btn.click();
  const opts = [...$('llm-provider').options].map(o => o.textContent);
  const card = panel.querySelector('.llm-card').getBoundingClientRect();
  return {
    before,
    open: {
      hidden: panel.hidden,
      enabled: $('llm-enabled').checked,
      provider: $('llm-provider').value,
      base: $('llm-base').value,
      model: $('llm-model').value,
      key: $('llm-key').value,
      timeout: $('llm-timeout').value,
      options: opts.length,
      ollamaFree: opts.some(t => /Ollama/.test(t) && /免费/.test(t)),
      freeTier: opts.some(t => /免费额度|免费模型/.test(t)),
      card: { w: Math.round(card.width), h: Math.round(card.height) },
      cardFits: card.width <= innerWidth && card.height <= innerHeight,
      overflowX: document.documentElement.scrollWidth > document.documentElement.clientWidth + 1,
      note: $('llm-provider-note').textContent,
    },
  };
})()`);
await shot('v2-llm-panel.png');
report.llmPanel.closedByEsc = await evaluate(`(() => { document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' })); return document.getElementById('llm-panel').hidden; })()`);

// 用假的 fetch 模拟 OpenAI 兼容接口：按提示词里的可选操作回一个 JSON，并记录请求内容和是哪一家发的。
// 三家分别配置：下家 = Ollama 本地（无 Key）、对家 = 自定义接口（另一个地址 / 模型 / Key）、上家 = 不启用（本地 AI）。
report.llmTest = await evaluate(`(async () => {
  const sleep = ms => new Promise(r => setTimeout(r, ms));
  const $ = id => document.getElementById(id);
  const tab = s => document.querySelector('#llm-panel .llm-tab[data-seat="' + s + '"]');
  window.__llmRealFetch = window.fetch;
  window.__llmCalls = [];
  window.__llmMode = 'ok';
  window.fetch = async (url, init) => {
    // 自定义供应商的「获取模型列表」：GET {base}/models
    if (init && init.method === 'GET' && String(url).endsWith('/models')) {
      window.__llmCalls.push({ url: String(url), method: 'GET', auth: (init.headers && init.headers.Authorization) || null, body: {}, models: true });
      return { ok: true, status: 200, text: async () => JSON.stringify({ data: [{ id: 'relay-big' }, { id: 'seat2-model' }] }) };
    }
    const body = JSON.parse((init && init.body) || '{}');
    const user = body.messages && body.messages.length ? body.messages[body.messages.length - 1].content : '';
    const seatM = user.match(/你坐「(下家|对家|上家)」/);
    const call = { url: String(url), method: init && init.method, auth: (init && init.headers && init.headers.Authorization) || null, body, hasHand: user.includes('【你的手牌】'), seat: seatM ? seatM[1] : null };
    window.__llmCalls.push(call);
    if (window.__llmMode === 'fail') return { ok: false, status: 401, text: async () => '{"error":"invalid key"}' };
    const lines = user.split('\\n');
    const code = head => { const l = lines.find(x => x.includes(head)); const m = l && l.match(/\\(代码 ([wtb][1-9]|z)\\)/); return m ? m[1] : null; };
    let content = '{"action":"pass"}';
    if (lines.some(l => l.includes('- 自摸胡牌：'))) content = '{"action":"win"}';
    else if (lines.some(l => l.includes('- 出牌：'))) { const t = code('可选牌：'); if (t) content = JSON.stringify({ action: 'discard', tile: t }); }
    else if (lines.some(l => l.includes('- 暗杠：'))) { const t = code('- 暗杠：'); if (t) content = JSON.stringify({ action: 'concealedKong', tile: t }); }
    else if (lines.some(l => l.includes('- 补杠：'))) { const t = code('- 补杠：'); if (t) content = JSON.stringify({ action: 'addKong', tile: t }); }
    else if (lines.some(l => l.includes('- 4 癞子杠：'))) content = '{"action":"fourJokerKong","layer":"top"}';
    call.content = content;
    return { ok: true, status: 200, text: async () => JSON.stringify({ choices: [{ message: { content } }] }) };
  };

  // ① 「应用到另外两家」后点「取消」：不保存，本机配置不变
  $('btn-llm').click();
  $('llm-enabled').checked = true;
  $('llm-copy').click();
  const copyTabs = [...document.querySelectorAll('#llm-panel .llm-tab')].map(b => b.textContent);
  $('llm-cancel').click();
  const afterCancel = localStorage.getItem('sc.llm');

  // ② 正式配置三家
  $('btn-llm').click();
  const tabsAtOpen = [...document.querySelectorAll('#llm-panel .llm-tab')].map(b => ({ text: b.textContent, on: b.classList.contains('on') }));
  // 下家：Ollama 本地，测试连接
  $('llm-provider').value = 'ollama';
  $('llm-provider').dispatchEvent(new Event('change', { bubbles: true }));
  $('llm-enabled').checked = true;
  $('llm-key').value = '';
  $('llm-test').click();
  await sleep(300);
  const testText = $('llm-test-result').textContent;
  const testClass = $('llm-test-result').className;
  // 对家：像 WorkBuddy 一样新增自定义供应商（名称 / 接口格式 / 地址 / Key / 获取模型列表 / 测试），确定后自动选中
  tab(2).click();
  const seat2Initial = { enabled: $('llm-enabled').checked, testText: $('llm-test-result').textContent };
  const newOpt = [...$('llm-provider').options].find(o => /新增自定义供应商/.test(o.textContent));
  $('llm-provider').value = newOpt.value;
  $('llm-provider').dispatchEvent(new Event('change', { bubbles: true }));
  const cpViewShown = !$('llm-cp-view').hidden && $('llm-seat-view').hidden;
  const formats = [...$('llm-cp-format').options].map(o => o.textContent);
  // 不填就点确定：给出提示，不关闭编辑页
  $('llm-cp-done').click();
  const emptyError = $('llm-test-result').textContent;
  $('llm-cp-name').value = '我的中转站';
  $('llm-cp-format').value = 'openai';
  $('llm-cp-base').value = 'https://seat2.example/v1';
  $('llm-cp-key').value = 'sk-seat2';
  $('llm-cp-fetch').click();
  await sleep(300);
  const fetchedModels = $('llm-cp-models').value.split(String.fromCharCode(10));
  const fetchText = $('llm-test-result').textContent;
  $('llm-cp-models').value = ['seat2-model', 'relay-big'].join(String.fromCharCode(10));
  $('llm-cp-test').click();
  await sleep(300);
  const cpTestText = $('llm-test-result').textContent;
  $('llm-cp-done').click();
  const afterDone = {
    backToSeat: !$('llm-seat-view').hidden && $('llm-cp-view').hidden,
    providerText: $('llm-provider').selectedOptions[0] && $('llm-provider').selectedOptions[0].textContent,
    model: $('llm-model').value,
    baseRowHidden: $('llm-base-row').hidden, keyRowHidden: $('llm-key-row').hidden,
    editVisible: !$('llm-cp-edit').hidden,
    modelOptions: [...$('llm-model-list').options].map(o => o.value),
  };
  $('llm-enabled').checked = true;
  // 上家：保持不启用；再切回下家，确认下家的表单没被对家覆盖
  tab(3).click();
  const seat3Enabled = $('llm-enabled').checked;
  tab(1).click();
  const seat1Back = { provider: $('llm-provider').value, model: $('llm-model').value, key: $('llm-key').value, enabled: $('llm-enabled').checked, testText: $('llm-test-result').textContent };
  const tabsBeforeSave = [...document.querySelectorAll('#llm-panel .llm-tab')].map(b => b.textContent);
  $('llm-save').click();
  const saved = JSON.parse(localStorage.getItem('sc.llm') || 'null');
  const c0 = window.__llmCalls[0];
  const pick = c => c && { enabled: c.enabled, provider: c.provider, model: c.model };
  return {
    copyTabs, cancelKeptOld: afterCancel === null || !JSON.parse(afterCancel).seats || Object.values(JSON.parse(afterCancel).seats).every(c => !c.enabled),
    tabsAtOpen, testText, testClass,
    testCall: c0 ? { url: c0.url, method: c0.method, hasAuth: !!c0.auth, model: c0.body.model, stream: c0.body.stream, temperature: c0.body.temperature } : null,
    seat2Initial, seat3Enabled, seat1Back, tabsBeforeSave,
    customProvider: { cpViewShown, formats, emptyError, fetchedModels, fetchText, cpTestText, afterDone,
      saved: saved && saved.custom ? saved.custom.map(c => ({ name: c.name, format: c.format, baseUrl: c.baseUrl, hasKey: !!c.apiKey, models: c.models })) : null },
    panelHiddenAfterSave: $('llm-panel').hidden,
    btnLabel: $('btn-llm').textContent, btnOn: $('btn-llm').classList.contains('on'),
    saved: saved && saved.seats ? { 1: pick(saved.seats[1]), 2: pick(saved.seats[2]), 3: pick(saved.seats[3]) } : saved,
    status: $('status').textContent,
  };
})()`);

// 启用后：下家、对家各自走自己的大模型接口（请求地址 / 模型 / Key 互不串），上家不发请求（本地 AI）；
// 然后把假接口切成 401，确认失败时退回本地 AI、对局继续，最后在面板里把三家都关掉。
report.llmPlay = await evaluate(`(async () => {
  const sleep = ms => new Promise(r => setTimeout(r, ms));
  const $ = id => document.getElementById(id);
  const tab = s => document.querySelector('#llm-panel .llm-tab[data-seat="' + s + '"]');
  const logText = () => $('log').textContent;
  const playCallsOf = seat => window.__llmCalls.filter(c => c.hasHand && c.seat === seat);
  const drive = async (test, max = 900) => {
    for (let i = 0; i < max; i++) {
      if (test()) return true;
      const acts = [...document.querySelectorAll('#actions button')];
      if (acts.length) {
        const next = acts.find(b => b.textContent === '下一局');
        const pick = acts.find(b => /自摸/.test(b.textContent)) || acts.find(b => /^(碰|过|明杠)/.test(b.textContent)) || next || acts[0];
        pick.click();
      } else if ($('result').hidden) {
        const rec = document.querySelector('#seat0 .hand.mine .tile.recommend.clickable') || document.querySelector('#seat0 .hand.mine .tile.clickable');
        if (rec) rec.click();
      } else {
        const nb = document.querySelector('#result .result-foot .primary');
        if (nb) nb.click();
      }
      await sleep(120);
    }
    return test();
  };
  const seen = await drive(() => playCallsOf('下家').length > 0 && playCallsOf('对家').length > 0 && /（大模型[^）]*）决定：打出/.test(logText()));
  const c1 = playCallsOf('下家'), c2 = playCallsOf('对家'), c3 = playCallsOf('上家');
  const perSeat = {
    下家: { calls: c1.length, urls: [...new Set(c1.map(c => c.url))], models: [...new Set(c1.map(c => c.body.model))], auth: [...new Set(c1.map(c => c.auth))] },
    对家: { calls: c2.length, urls: [...new Set(c2.map(c => c.url))], models: [...new Set(c2.map(c => c.body.model))], auth: [...new Set(c2.map(c => c.auth))] },
    上家: { calls: c3.length },
  };
  const upperUsesLocalNow = () => playCallsOf('上家').length === 0 && !/上家（大模型/.test(logText()) && /上家打出/.test(logText());
  const failBefore = (logText().match(/大模型调用失败/g) || []).length;
  window.__llmMode = 'fail';
  const seenFail = await drive(() => (logText().match(/大模型调用失败/g) || []).length > failBefore && /上家打出/.test(logText()));
  const upperUsesLocal = upperUsesLocalNow();
  const failLines = [...document.querySelectorAll('#log .log-line')].map(n => n.textContent);
  const failIdx = failLines.map((t, i) => (/大模型调用失败/.test(t) ? i : -1)).filter(i => i >= 0).pop();
  const afterFail = failIdx >= 0 ? failLines.slice(failIdx, failIdx + 3) : [];
  const statusError = $('status').classList.contains('error');
  // 三家都关掉：按钮回到「大模型：关」
  $('btn-llm').click();
  for (const s of [1, 2, 3]) { tab(s).click(); $('llm-enabled').checked = false; }
  $('llm-save').click();
  const saved = JSON.parse(localStorage.getItem('sc.llm') || 'null');
  const disabled = !!saved && !!saved.seats && [1, 2, 3].every(s => saved.seats[s].enabled === false)
    && saved.custom.length === 1 && saved.custom[0].apiKey === 'sk-seat2' && saved.seats[2].provider === saved.custom[0].id
    && $('btn-llm').textContent === '大模型：关' && !$('btn-llm').classList.contains('on');
  window.fetch = window.__llmRealFetch;
  return {
    seen, perSeat, upperUsesLocal,
    logSample: failLines.filter(t => /（大模型/.test(t)).slice(0, 4),
    seenFail, afterFail, statusError, disabled,
  };
})()`);
await sleep(300);
// 面板截图：打开后切到「对家」标签（自定义接口那一页）
await evaluate(`(() => { document.getElementById('btn-llm').click(); document.querySelector('#llm-panel .llm-tab[data-seat="2"]').click(); return true; })()`);
await sleep(200);
await shot('v2-llm-panel.png');
report.llmCustomEdit = await evaluate(`(() => {
  const $ = id => document.getElementById(id);
  const editBtn = $('llm-cp-edit');
  const visible = !editBtn.hidden;
  editBtn.click();
  return { editVisible: visible, name: $('llm-cp-name').value, base: $('llm-cp-base').value, models: $('llm-cp-models').value.split('\\n'), deleteVisible: !$('llm-cp-delete').hidden };
})()`);
await sleep(200);
await shot('v2-llm-custom.png');
report.llmCustomEdit.escBack = await evaluate(`(() => { document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' })); return !document.getElementById('llm-seat-view').hidden && !document.getElementById('llm-panel').hidden; })()`);
await evaluate(`document.getElementById('llm-cancel').click()`);

writeFileSync(resolve(__dirname, 'ui-report.json'), JSON.stringify(report, null, 2));
console.log(JSON.stringify(report, null, 2));

ws.close();
proc.kill();
await sleep(400);
try { rmSync(profile, { recursive: true, force: true }); } catch { /* 浏览器刚退出时可能还被占用，下次运行再清 */ }
process.exit(errors.length ? 1 : 0);
