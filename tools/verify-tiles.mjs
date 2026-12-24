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
console.log('tiles:', report.tiles, '| faces:', report.facesCount, '| problems:', report.problems.length, '| errors:', errors.length);
for (const p of report.problems) console.log('  ! ' + p);
for (const f of report.faces.filter(f => !['back'].includes(f.kind)).slice(0, 34)) console.log(' ', JSON.stringify(f));
if (errors.length) console.log(errors.join('\n'));

ws.close(); proc.kill(); await sleep(400);
try { rmSync(profile, { recursive: true, force: true }); } catch { /* 忽略 */ }
process.exit(report.problems.length || errors.length ? 1 : 0);
