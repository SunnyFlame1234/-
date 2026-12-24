/**
 * 牌面几何自检（零依赖）：无头打开 tools/tiles-gallery.html，
 * 核对 28 种牌面 + 红中：点/竹节/幺鸡数量、元素是否全部落在牌面内、尺寸是否合理。
 * 运行：node tools/verify-tiles.mjs   （退出码 0 = 通过）
 */
import { spawn } from 'node:child_process';
import { writeFileSync, existsSync, rmSync, mkdirSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const root = resolve(__dirname, '..');
const BROWSERS = [
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
  'C:/Program Files/Microsoft/Edge/Application/msedge.exe',
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
];
const browser = BROWSERS.find(p => existsSync(p));
if (!browser) { console.error('找不到 Edge / Chrome'); process.exit(2); }

const PORT = 9334;
const profile = resolve(__dirname, `.chrome-profile-tiles-${Date.now()}`);
const pageUrl = 'file:///' + resolve(__dirname, 'tiles-gallery.html').replace(/\\/g, '/');
const sleep = ms => new Promise(r => setTimeout(r, ms));
const proc = spawn(browser, ['--headless=new', '--disable-gpu', '--hide-scrollbars', '--no-first-run', '--no-default-browser-check',
  `--remote-debugging-port=${PORT}`, `--user-data-dir=${profile}`, 'about:blank'], { stdio: 'ignore' });

async function target() {
  for (let i = 0; i < 40; i++) {
    try { const list = await (await fetch(`http://127.0.0.1:${PORT}/json/list`)).json(); const p = list.find(t => t.type === 'page'); if (p) return p.webSocketDebuggerUrl; } catch { /* retry */ }
    await sleep(250);
  }
  throw new Error('无法连接浏览器调试端口');
}
const ws = new WebSocket(await target());
await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej; });
let seq = 0; const pending = new Map(); const errors = [];
ws.onmessage = ev => {
  const m = JSON.parse(ev.data);
  if (m.id && pending.has(m.id)) { const { res, rej } = pending.get(m.id); pending.delete(m.id); m.error ? rej(new Error(m.error.message)) : res(m.result); }
  else if (m.method === 'Runtime.exceptionThrown') errors.push(m.params.exceptionDetails.exception?.description || m.params.exceptionDetails.text);
  else if (m.method === 'Runtime.consoleAPICalled' && ['error', 'warning'].includes(m.params.type)) errors.push(m.params.type + ': ' + m.params.args.map(a => a.value ?? a.description).join(' '));
};
const send = (method, params = {}) => { const id = ++seq; ws.send(JSON.stringify({ id, method, params })); return new Promise((res, rej) => pending.set(id, { res, rej })); };
async function evaluate(expression) {
  const r = await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true });
  if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text);
  return r.result.value;
}
await send('Page.enable'); await send('Runtime.enable');
await send('Emulation.setDeviceMetricsOverride', { width: 1400, height: 1250, deviceScaleFactor: 1, mobile: false });
await send('Page.navigate', { url: pageUrl });
await sleep(1500);

const report = await evaluate(`(() => {
  const out = { tiles: 0, faces: [], problems: [], samples: {} };
  const inBox = (r, box, pad = 1.5) => r.left >= box.left - pad && r.right <= box.right + pad && r.top >= box.top - pad && r.bottom <= box.bottom + pad;
  const qa = s => [...document.querySelectorAll(s)];
  for (const tile of qa('#gallery .cell .tile')) {
    out.tiles++;
    const name = tile.getAttribute('aria-label') || tile.querySelector('.sub')?.textContent || 'back';
    const box = tile.getBoundingClientRect();
    const kind = tile.classList.contains('face-dots') ? 'dots' : '';
    const cls = [...tile.classList];
    const suit = cls.find(c => ['wan','tiao','tong','zhong'].includes(c)) || (cls.includes('back') ? 'back' : '?');
    const dots = [...tile.querySelectorAll('.dot')];
    const sticks = [...tile.querySelectorAll('.stick')];
    const bird = tile.querySelector('.bird');
    const seal = tile.querySelector('.zhong-char');
    let count = null;
    if (dots.length) {
      count = dots.length;
      const sizes = dots.map(d => d.getBoundingClientRect());
      const bad = dots.filter(d => { const r = d.getBoundingClientRect(); return !(r.width > 1 && r.height > 1) || !inBox(r, box); });
      if (bad.length) out.problems.push(name + ': ' + bad.length + ' 个圆点超出牌面或尺寸为 0');
      out.faces.push({ name, kind: 'dots', v: tile.querySelector('[data-v]')?.dataset.v, count, dotPx: +sizes[0].width.toFixed(1) });
    } else if (sticks.length) {
      count = sticks.length;
      const bad = sticks.filter(d => { const r = d.getBoundingClientRect(); return !(r.width > 1 && r.height > 1) || !inBox(r, box); });
      if (bad.length) out.problems.push(name + ': ' + bad.length + ' 根竹节超出牌面或尺寸为 0');
      const r0 = sticks[0].getBoundingClientRect();
      out.faces.push({ name, kind: 'bamboo', v: tile.querySelector('[data-v]')?.dataset.v, count, stick: [+r0.width.toFixed(1), +r0.height.toFixed(1)] });
    } else if (bird) {
      const parts = [...bird.querySelectorAll('b')];
      const bad = parts.filter(p => { const r = p.getBoundingClientRect(); return !(r.width > 0.8 && r.height > 0.8) || !inBox(r, box); });
      if (bad.length) out.problems.push(name + ': 幺鸡有 ' + bad.length + ' 个部件超出牌面或尺寸为 0');
      out.faces.push({ name, kind: 'bird', parts: parts.length });
    } else if (seal) {
      const r = seal.getBoundingClientRect();
      if (!(r.width > 1 && r.height > 1) || !inBox(r, box)) out.problems.push(name + ': 朱印超出牌面');
      out.faces.push({ name, kind: 'zhong', seal: [+r.width.toFixed(1), +r.height.toFixed(1)] });
    } else if (tile.querySelector('.face-num')) {
      const n = tile.querySelector('.face-num').getBoundingClientRect();
      const s = tile.querySelector('.sub-wan').getBoundingClientRect();
      if (!(n.height > 1 && s.height > 1) || !inBox(n, box) || !inBox(s, box)) out.problems.push(name + ': 万子文字超出牌面');
      out.faces.push({ name, kind: 'num', numH: +n.height.toFixed(1), wanH: +s.height.toFixed(1) });
    }
    if (suit === 'back') out.faces.push({ name, kind: 'back' });
  }
  // 期望数量：筒子 v→点数；条子 v→根数（1 条为幺鸡）
  const expect = { '1':1,'2':2,'3':3,'4':4,'5':5,'6':6,'7':7,'8':8,'9':9 };
  for (const f of out.faces.filter(f => f.kind === 'dots' || f.kind === 'bamboo')) {
    if (f.count !== expect[f.v]) out.problems.push(f.name + ': 数量 ' + f.count + ' ≠ ' + f.v);
  }
  // ---- 第 8 轮：点数排列 / 形状 / 配色探针（对照真牌，见 docs/UI深化设计.md 4.3） ----
  const layout = [];
  const chk = (name, cond, detail) => layout.push({ name, pass: !!cond, detail: detail || '' });
  const bigTiles = qa('#gallery .cell .tile').filter(t => t.getBoundingClientRect().width > 50);
  const findTile = label => bigTiles.find(t => (t.getAttribute('aria-label') || '') === label);
  const readDots = label => {
    const t = findTile(label);
    if (!t) return null;
    const fb = t.querySelector('.face-dots').getBoundingClientRect();
    return [...t.querySelectorAll('.dot')].map(el => {
      const r = el.getBoundingClientRect();
      return {
        x: +((((r.left + r.right) / 2 - fb.left) / fb.width) * 100).toFixed(2),
        y: +((((r.top + r.bottom) / 2 - fb.top) / fb.height) * 100).toFixed(2),
        red: el.classList.contains('red'), green: el.classList.contains('green'), big: el.classList.contains('big'),
        w: r.width / fb.width,
      };
    });
  };
  const readSticks = label => {
    const t = findTile(label);
    if (!t) return null;
    const fb = t.querySelector('.face-bamboo').getBoundingClientRect();
    return [...t.querySelectorAll('.stick')].map(el => {
      const r = el.getBoundingClientRect();
      const m = new DOMMatrixReadOnly(getComputedStyle(el).transform);
      return {
        x: +((((r.left + r.right) / 2 - fb.left) / fb.width) * 100).toFixed(2),
        y: +((((r.top + r.bottom) / 2 - fb.top) / fb.height) * 100).toFixed(2),
        red: el.classList.contains('red'), rot: Math.round(Math.atan2(m.b, m.a) * 180 / Math.PI),
      };
    });
  };
  const uniqSorted = (vals, tol) => {
    const out = [];
    for (const v of vals.slice().sort((a, b) => a - b)) if (!out.length || Math.abs(v - out[out.length - 1]) > tol) out.push(v);
    return out;
  };
  const rowsOf = (arr, tol = 1.8) => uniqSorted(arr.map(p => p.y), tol);
  const colsOf = (arr, tol = 2.5) => uniqSorted(arr.map(p => p.x), tol);
  const near = (a, b, tol) => Math.abs(a - b) <= tol;

  // 筒子：1 大圆；2 上绿下蓝；3 蓝红绿斜线；4 两蓝两绿对角；5 四角 + 红心；
  //       6 上 2 绿 + 下 4 红；7 上 3 绿斜线 + 下 4 红；8 两列四排全蓝；9 蓝 / 红 / 绿三行
  {
    const d = readDots('1筒');
    chk('1筒 大同心圆', d.length === 1 && d[0].big && d[0].w > 0.7);
  }
  {
    const d = readDots('2筒').sort((a, b) => a.y - b.y);
    chk('2筒 上绿下蓝', d.length === 2 && d[0].green && !d[0].red && !d[1].green && !d[1].red && d[0].y < d[1].y && near(d[0].x, d[1].x, 2));
  }
  {
    const d = readDots('3筒').sort((a, b) => a.y - b.y);
    chk('3筒 蓝红绿斜线', d.length === 3 && !d[0].green && !d[0].red && d[1].red && d[2].green && d[0].x < d[1].x && d[1].x < d[2].x && d[0].y < d[1].y && d[1].y < d[2].y);
  }
  {
    const d = readDots('4筒'); const g = d.filter(p => p.green); const b = d.filter(p => !p.green && !p.red);
    chk('4筒 两蓝两绿对角', d.length === 4 && g.length === 2 && b.length === 2 && rowsOf(d).length === 2 && colsOf(d).length === 2 &&
      (g[0].x - g[1].x) * (g[0].y - g[1].y) < 0);
  }
  {
    const d = readDots('5筒'); const r = d.filter(p => p.red); const corners = d.filter(p => !p.red);
    chk('5筒 四角 + 红心', d.length === 5 && r.length === 1 && near(r[0].x, 50, 3) && near(r[0].y, 50, 3) &&
      corners.length === 4 && rowsOf(corners).length === 2 && colsOf(corners).length === 2);
  }
  {
    const d = readDots('6筒'); const g = d.filter(p => p.green); const r = d.filter(p => p.red);
    chk('6筒 上二绿 + 下四红', d.length === 6 && g.length === 2 && r.length === 4 && rowsOf(g, 2).length === 1 &&
      rowsOf(r).length === 2 && colsOf(r).length === 2 && Math.max(...g.map(p => p.y)) < Math.min(...r.map(p => p.y)));
  }
  {
    const d = readDots('7筒'); const g = d.filter(p => p.green).sort((a, b) => a.y - b.y); const r = d.filter(p => p.red);
    chk('7筒 上三绿成斜线', g.length === 3 && g[0].x < g[1].x && g[1].x < g[2].x && g[0].y < g[1].y && g[1].y < g[2].y);
    chk('7筒 下四红成 2×2', r.length === 4 && rowsOf(r).length === 2 && colsOf(r).length === 2 && Math.max(...g.map(p => p.y)) < Math.min(...r.map(p => p.y)));
  }
  {
    const d = readDots('8筒');
    chk('8筒 两列四排全蓝', d.length === 8 && d.every(p => !p.red && !p.green) && colsOf(d).length === 2 && rowsOf(d).length === 4);
  }
  {
    const d = readDots('9筒'); const rows = rowsOf(d);
    const top = d.filter(p => near(p.y, rows[0], 1.8)); const mid = d.filter(p => near(p.y, rows[1], 1.8)); const bot = d.filter(p => near(p.y, rows[2], 1.8));
    chk('9筒 三行 蓝 / 红 / 绿', d.length === 9 && rows.length === 3 && colsOf(d).length === 3 &&
      top.length === 3 && top.every(p => !p.red && !p.green) && mid.length === 3 && mid.every(p => p.red) && bot.length === 3 && bot.every(p => p.green));
  }

  // 条子：2 竖二；3 上一下二；4 四角；5 四角 + 红心；6 上三下三；7 上红 + 中三 + 下三；
  //       8 上「倒 M」下「M」；9 中列红
  {
    const s = readSticks('2条');
    chk('2条 上下两节', s.length === 2 && rowsOf(s).length === 2 && near(s[0].x, s[1].x, 2) && s.every(p => p.rot === 0));
  }
  {
    const s = readSticks('3条'); const rows = rowsOf(s);
    const top = s.filter(p => near(p.y, rows[0], 1.8)); const bot = s.filter(p => near(p.y, rows[1], 1.8));
    chk('3条 上一下二', s.length === 3 && rows.length === 2 && top.length === 1 && near(top[0].x, 50, 3) && bot.length === 2 && Math.abs(bot[0].x - bot[1].x) > 20);
  }
  {
    const s = readSticks('4条');
    chk('4条 四角', s.length === 4 && rowsOf(s).length === 2 && colsOf(s).length === 2 && s.every(p => p.rot === 0));
  }
  {
    const s = readSticks('5条'); const r = s.filter(p => p.red);
    chk('5条 四角 + 中心红', s.length === 5 && r.length === 1 && near(r[0].x, 50, 3) && near(r[0].y, 50, 3));
  }
  {
    const s = readSticks('6条'); const rows = rowsOf(s);
    chk('6条 上三下三', s.length === 6 && rows.length === 2 && colsOf(s).length === 3 &&
      s.filter(p => near(p.y, rows[0], 1.8)).length === 3 && s.filter(p => near(p.y, rows[1], 1.8)).length === 3 && s.every(p => p.rot === 0));
  }
  {
    const s = readSticks('7条'); const rows = rowsOf(s); const r = s.filter(p => p.red);
    chk('7条 顶红 + 中三 + 下三', s.length === 7 && rows.length === 3 && r.length === 1 && r[0].y < rows[0] + 2 &&
      s.filter(p => near(p.y, rows[1], 1.8)).length === 3 && s.filter(p => near(p.y, rows[2], 1.8)).length === 3);
  }
  {
    const s = readSticks('8条'); const tilted = s.filter(p => Math.abs(p.rot) > 10); const upright = s.filter(p => Math.abs(p.rot) <= 2);
    const topT = tilted.filter(p => p.y < 50).sort((a, b) => a.x - b.x);
    const botT = tilted.filter(p => p.y > 50).sort((a, b) => a.x - b.x);
    chk('8条 四竖 + 上倒M / 下M', s.length === 8 && upright.length === 4 && tilted.length === 4 &&
      colsOf(upright).length === 2 && topT.length === 2 && botT.length === 2 &&
      topT[0].rot < -10 && topT[1].rot > 10 && botT[0].rot > 10 && botT[1].rot < -10);
  }
  {
    const s = readSticks('9条'); const rows = rowsOf(s); const r = s.filter(p => p.red);
    chk('9条 三行三列中列红', s.length === 9 && rows.length === 3 && colsOf(s).length === 3 && r.length === 3 && r.every(p => near(p.x, 50, 3)));
  }

  for (const c of layout) if (!c.pass) out.problems.push('排列探针未通过：' + c.name);
  out.layout = layout;
  out.layoutPass = layout.filter(c => c.pass).length;
  out.layoutTotal = layout.length;
  out.facesCount = out.faces.length;
  return out;
})()`);

report.errors = errors;
writeFileSync(resolve(__dirname, 'tiles-report.json'), JSON.stringify(report, null, 2));
// 牌面规格表整页截图，供人工目检与前后对比
const shotsDir = resolve(__dirname, 'shots');
mkdirSync(shotsDir, { recursive: true });
const lm = await send('Page.getLayoutMetrics');
await send('Emulation.setDeviceMetricsOverride', { width: 1400, height: Math.min(4000, Math.ceil(lm.cssContentSize.height)), deviceScaleFactor: 1, mobile: false });
await sleep(350);
const shotRes = await send('Page.captureScreenshot', { format: 'png' });
writeFileSync(resolve(shotsDir, 'tiles-gallery.png'), Buffer.from(shotRes.data, 'base64'));
const big = report.faces.filter(f => f.kind === 'dots' || f.kind === 'bamboo' || f.kind === 'bird');
console.log('tiles:', report.tiles, '| faces:', report.facesCount, '| layout:', report.layoutPass + '/' + report.layoutTotal, '| problems:', report.problems.length, '| errors:', errors.length);
for (const p of report.problems) console.log('  ! ' + p);
for (const c of report.layout) console.log('  ' + (c.pass ? '✓' : '✗') + ' ' + c.name);
for (const f of report.faces.filter(f => !['back'].includes(f.kind)).slice(0, 34)) console.log(' ', JSON.stringify(f));
if (errors.length) console.log(errors.join('\n'));

ws.close(); proc.kill(); await sleep(400);
try { rmSync(profile, { recursive: true, force: true }); } catch { /* 忽略 */ }
process.exit(report.problems.length || errors.length ? 1 : 0);
