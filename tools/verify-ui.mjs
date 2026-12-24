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

// 第 2 局：点「下一局」再自动打完，验证历史累积、曲线从 1 个点变成 2 个点
await evaluate(`(() => { const b = document.querySelector('#result .result-foot .primary'); if (b) b.click(); })()`);
await sleep(500);
const round2 = await playUntilResult();
report.resultModal2 = await evaluate(readResult);
report.round2Trend = await evaluate(readTrend);
report.historyAfter2 = await evaluate(historyLen);
report.historySample = await evaluate(`(() => { try { return JSON.parse(localStorage.getItem('sc.history') || '[]').slice(-1)[0] || null; } catch (e) { return null; } })()`);
if (round2) await shot('v2-result.png');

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

writeFileSync(resolve(__dirname, 'ui-report.json'), JSON.stringify(report, null, 2));
console.log(JSON.stringify(report, null, 2));

ws.close();
proc.kill();
await sleep(400);
try { rmSync(profile, { recursive: true, force: true }); } catch { /* 浏览器刚退出时可能还被占用，下次运行再清 */ }
process.exit(errors.length ? 1 : 0);
