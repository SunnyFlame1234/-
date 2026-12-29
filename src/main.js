/**
 * 启动和行牌控制：人类玩家坐座位 0，另外三家是 AI。
 * 每次状态变化后调用 step()：轮到 AI 就延时替它行动，轮到人类就显示可选操作并等待点击。
 */
(function (root) {
  'use strict';
  const { SCTiles: Tiles, SCGame: Game, SCAI: AI, SCTrainer: { Trainer }, SCUI: UI, SCAudio: Sound, SCLLM: LLM, SCGameLog: GameLog } = root;
  const HUMAN = 0;
  const $ = id => document.getElementById(id);
  const { el } = UI;

  const settings = {
    hint: localStorage.getItem('sc.hint') !== '0',
    reveal: localStorage.getItem('sc.reveal') === '1',
    // Q4：音效默认开，第一次点击页面后出声（浏览器自动播放策略）；关掉后本机记住。
    sound: localStorage.getItem('sc.sound') !== '0',
    // 提示词 1224 建议第 5 条：其他玩家每人出牌 5 秒。换了新的存储键，旧版存的 0.6 秒不再生效。
    delay: Number(localStorage.getItem('sc.aiDelay') || 5000),
    // Q8：「電脳」主题（参考 kobalab/Majiang 的暗夜扁平风格），默认关 = 徽韵；开了本机记住。
    theme: localStorage.getItem('sc.theme') === 'denno',
  };
  /** Q8：主题只换 CSS（<html data-theme="denno">），不改 DOM 结构、不改对局逻辑。 */
  function applyTheme() {
    if (settings.theme) document.documentElement.setAttribute('data-theme', 'denno');
    else document.documentElement.removeAttribute('data-theme');
  }
  applyTheme();
  /** 别人打出牌后等 AI 决定碰杠的时间。只是给人看清刚打出的牌，不算进每手的 5 秒。 */
  const CLAIM_DELAY = 500;

  /** 提示词 1225 建议第 2 条：其他三家 AI 的大模型配置（存本机 localStorage 的 sc.llm，默认不启用）。 */
  let llmConfig = LLM.loadConfig(localStorage);
  /** 下家=1、对家=2、上家=3 各有一份配置，可以分别用不同的模型和接口。 */
  const llmSeat = seat => LLM.seatConfig(llmConfig, seat);
  /** 正在进行的大模型请求的取消器：换局 / 重新开始时 abort。 */
  let llmAbort = null;
  /** 人类碰杠选择后，正在等大模型替其他玩家决定时忽略重复点击。 */
  let claimBusy = false;
  /** 大模型设置面板里三家的草稿（打开面板时从已保存配置复制，点「保存」才写回）。 */
  let llmDraft = null;
  /** 设置面板当前显示哪一家（1 下家 / 2 对家 / 3 上家）。 */
  let llmTab = 1;
  /** 设置面板里每一家的「测试连接 / 提示」结果。 */
  const llmTestState = { 1: { cls: 'llm-test', text: '' }, 2: { cls: 'llm-test', text: '' }, 3: { cls: 'llm-test', text: '' } };

  let match;
  let round;
  let trainer;
  let timer = null;
  let ticker = null;
  let settled = false;
  /** 提示词 1225 建议：本局结束后用户把结算窗口关掉了（在看桌面复盘）。下一局开始时复位。 */
  let reviewing = false;
  /** 整场对局累计的出牌正确率（每局的 Trainer 只管本局）。 */
  const emptyTotals = () => ({ rounds: 0, correct: 0, total: 0, decisionCorrect: 0, decisionTotal: 0 });
  let totals = emptyTotals();

  /**
   * Q5 训练曲线：每局结束把这一局的正确率和每一手出牌追加到历史，存本机 localStorage（sc.history），
   * 刷新页面 / 重新开始对局后曲线仍然连续；最多保留最近 30 局，曲线取最近 20 局。
   */
  const HISTORY_KEY = 'sc.history';
  const HISTORY_KEEP = 30;
  function loadHistory() {
    try {
      const raw = JSON.parse(localStorage.getItem(HISTORY_KEY) || '[]');
      if (!Array.isArray(raw)) return [];
      return raw.filter(h => h && typeof h.n === 'number' && typeof h.total === 'number').slice(-HISTORY_KEEP);
    } catch (err) {
      return [];
    }
  }
  function saveHistory() {
    try { localStorage.setItem(HISTORY_KEY, JSON.stringify(history)); } catch (err) { /* 存不了就只在本次会话里留着 */ }
  }
  let history = loadHistory();

  // ---------- 提示词 1227 建议：对局记录（想法 + 出牌数据），存 sc.log，满了丢最早的，可导出 JSON ----------
  let gameLog = GameLog.load(localStorage);
  let logCap = GameLog.loadCap(localStorage);
  let logMeta = GameLog.loadMeta(localStorage);
  let logWarn = localStorage.getItem('sc.logWarn') !== '0';
  /** 本局三家 AI 的决策流水（局终写进记录），newRound 时清空。 */
  let aiLog = [];
  /** 本局结算后对应的记录 id（想法写到这条上）。 */
  let currentLogId = null;
  let noteTimer = null;
  let capPrompted = false;
  let pendingCapPrompt = false;

  // 保存位置：用浏览器的文件夹授权（File System Access，Chrome / Edge），选好后每局自动写一个 JSON 到该文件夹。
  // 文件夹句柄存在 IndexedDB；新开浏览器后需要点一次「重新授权」。不支持的浏览器只能用「导出 JSON」。
  let dirHandle = null;
  let dirState = window.showDirectoryPicker ? 'none' : 'unsupported'; // none | ok | need-permission | error | unsupported
  let dirNote = '';
  function idb(mode, fn) {
    return new Promise((res, rej) => {
      const o = indexedDB.open('sc-log', 1);
      o.onupgradeneeded = () => o.result.createObjectStore('kv');
      o.onerror = () => rej(o.error);
      o.onsuccess = () => {
        const tx = o.result.transaction('kv', mode);
        const r = fn(tx.objectStore('kv'));
        tx.oncomplete = () => res(r.result);
        tx.onerror = () => rej(tx.error);
      };
    });
  }
  function dirText() {
    if (dirState === 'unsupported') return '当前浏览器不支持选择文件夹，请用「导出 JSON」（建议用 Chrome / Edge）。';
    if (dirState === 'none') return '浏览器本机（需手动导出）';
    const base = `文件夹「${dirHandle.name}」`;
    if (dirState === 'ok') return `${base}（每局自动保存一个 JSON）`;
    if (dirState === 'need-permission') return `${base}（需要重新授权后才能写入）`;
    return `${base}（写入失败：${dirNote}）`;
  }
  async function loadDir() {
    if (dirState === 'unsupported') return;
    try {
      dirHandle = await idb('readonly', s => s.get('dir'));
      if (!dirHandle) return;
      dirState = (await dirHandle.queryPermission({ mode: 'readwrite' })) === 'granted' ? 'ok' : 'need-permission';
    } catch (err) {
      dirHandle = null;
    }
    refreshLogPanel();
  }
  async function pickDir() {
    try {
      const h = await window.showDirectoryPicker({ id: 'sc-mahjong-log', mode: 'readwrite' });
      dirHandle = h;
      dirState = 'ok';
      await idb('readwrite', s => s.put(h, 'dir')).catch(() => {});
      for (const r of gameLog) await writeRecord(r); // 把已有记录也补写进去
      refreshLogPanel('已设置保存位置，已有记录已写入该文件夹。');
    } catch (err) {
      if (err && err.name !== 'AbortError') refreshLogPanel(`设置失败：${err.message}`);
    }
  }
  async function regrantDir() {
    try {
      dirState = (await dirHandle.requestPermission({ mode: 'readwrite' })) === 'granted' ? 'ok' : 'need-permission';
      if (dirState === 'ok') for (const r of gameLog) await writeRecord(r);
    } catch (err) {
      dirState = 'error';
      dirNote = err.message;
    }
    refreshLogPanel();
  }
  async function clearDir() {
    dirHandle = null;
    dirState = window.showDirectoryPicker ? 'none' : 'unsupported';
    await idb('readwrite', s => s.delete('dir')).catch(() => {});
    refreshLogPanel('已取消，之后只存在浏览器里，需手动导出。');
  }
  /** 把一局（或多局）写进已选文件夹：每局一个文件，想法改了就覆盖同名文件，所以不受局数上限影响。 */
  async function writeFile(name, payload) {
    if (dirState !== 'ok' || !dirHandle) return false;
    try {
      const fh = await dirHandle.getFileHandle(name, { create: true });
      const w = await fh.createWritable();
      await w.write(JSON.stringify(payload, null, 1));
      await w.close();
      return true;
    } catch (err) {
      dirState = /permission|allowed|denied/i.test(err.message) ? 'need-permission' : 'error';
      dirNote = err.message;
      refreshLogPanel();
      return false;
    }
  }
  const recordFileName = r => GameLog.exportFilename(new Date(r.at)).replace('记录-', `第${String(r.seq).padStart(4, '0')}局-`);
  async function writeRecord(r) {
    if (await writeFile(recordFileName(r), GameLog.exportPayload([r], { cap: logCap }))) {
      logMeta = { exportedSeq: Math.max(logMeta.exportedSeq, r.seq || 0) };
      GameLog.saveMeta(localStorage, logMeta);
      updateLogButton();
    }
  }

  const unexportedCount = () => GameLog.unexported(gameLog, logMeta).length;
  function updateLogButton() {
    const b = $('btn-log');
    if (!b) return;
    const n = unexportedCount();
    b.textContent = `记录：${gameLog.length} 局`;
    b.classList.toggle('pending', n > 0);
    b.title = `对局记录：已存 ${gameLog.length} / 上限 ${logCap} 局，${n} 局未导出。点击管理或导出给开发者分析`;
  }
  function seatInfo() {
    return [0, 1, 2, 3].map(s => {
      if (s === HUMAN) return { seat: s, kind: 'human' };
      const c = llmSeat(s);
      return c.enabled ? { seat: s, kind: 'llm', model: `${c.provider || ''}/${c.model || ''}` } : { seat: s, kind: 'local' };
    });
  }
  /** 局终：把本局存成一条记录（想法稍后由用户填，写在同一条上）。 */
  function recordGameLog(s) {
    const rec = GameLog.buildRecord({ seq: GameLog.nextSeq(gameLog), round, match, summary: s, seats: seatInfo(), aiDecisions: aiLog, note: '' });
    gameLog = GameLog.save(localStorage, GameLog.append(gameLog, rec, logCap).records);
    currentLogId = rec.id;
    writeRecord(rec);
    if (gameLog.length >= logCap && !capPrompted) {
      capPrompted = true;
      pendingCapPrompt = true;
    }
    updateLogButton();
  }
  const currentNote = () => { const r = gameLog.find(x => x.id === currentLogId); return r ? r.note || '' : ''; };
  function setNote(text) {
    if (!GameLog.setNote(gameLog, currentLogId, text)) return;
    clearTimeout(noteTimer);
    noteTimer = setTimeout(flushNote, 400); // 边写边存，但不是每个字都写一次
  }
  function flushNote() {
    if (noteTimer === null) return;
    clearTimeout(noteTimer);
    noteTimer = null;
    gameLog = GameLog.save(localStorage, gameLog);
    const cur = gameLog.find(x => x.id === currentLogId);
    if (cur) writeRecord(cur);
  }
  /** 导出记录：brief=true 为精简版（去掉事件流水和终局手牌，体积小很多）。 */
  function exportLog(brief) {
    flushNote();
    if (!gameLog.length) return refreshLogPanel('还没有记录，先打完一局再导出。');
    const now = new Date();
    const opts = { now: now.getTime(), cap: logCap };
    const payload = brief ? GameLog.exportBriefPayload(gameLog, opts) : GameLog.exportPayload(gameLog, opts);
    const name = brief ? GameLog.exportBriefFilename(now) : GameLog.exportFilename(now);
    const url = URL.createObjectURL(new Blob([JSON.stringify(payload, null, 1)], { type: 'application/json' }));
    const a = el('a', { href: url, download: name });
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 2000);
    logMeta = { exportedSeq: gameLog[gameLog.length - 1].seq || 0 };
    GameLog.saveMeta(localStorage, logMeta);
    capPrompted = false;
    updateLogButton();
    refreshLogPanel(`已导出${brief ? '精简版 ' : ' '}${gameLog.length} 局（${name}），请到浏览器的下载目录找文件。`);
    if (!$('result').hidden) step();
  }
  function clearLog() {
    if (!confirm('清空全部对局记录？（未导出的想法和数据会丢失）')) return;
    gameLog = [];
    currentLogId = null;
    GameLog.save(localStorage, gameLog);
    capPrompted = false;
    updateLogButton();
    refreshLogPanel('已清空。');
    if (!$('result').hidden) step();
  }
  function refreshLogPanel(msg) {
    const n = unexportedCount();
    $('log-count').textContent = `已存 ${gameLog.length} / 上限 ${logCap} 局，其中 ${n} 局未导出。`;
    $('log-cap').value = String(logCap);
    $('log-warn').checked = logWarn;
    $('log-dir-text').textContent = dirText();
    $('log-dir-pick').hidden = dirState === 'unsupported';
    $('log-dir-pick').textContent = dirState === 'none' ? '选择文件夹…' : '更换文件夹…';
    $('log-dir-regrant').hidden = dirState !== 'need-permission';
    $('log-dir-clear').hidden = dirState === 'none' || dirState === 'unsupported';
    if (msg !== undefined) $('log-msg').textContent = msg;
  }
  function openLogPanel(msg) {
    flushNote();
    refreshLogPanel(typeof msg === 'string' ? msg : '');
    $('log-panel').hidden = false;
  }
  function closeLogPanel() {
    $('log-panel').hidden = true;
  }
  function bindLogPanel() {
    $('btn-log').addEventListener('click', () => openLogPanel());
    $('log-close').addEventListener('click', closeLogPanel);
    $('log-close-x').addEventListener('click', closeLogPanel);
    $('log-panel').addEventListener('click', e => { if (e.target === $('log-panel')) closeLogPanel(); });
    $('log-export').addEventListener('click', () => exportLog(false));
    $('log-export-brief').addEventListener('click', () => exportLog(true));
    $('log-dir-pick').addEventListener('click', pickDir);
    $('log-dir-regrant').addEventListener('click', regrantDir);
    $('log-dir-clear').addEventListener('click', clearDir);
    loadDir();
    $('log-clear').addEventListener('click', clearLog);
    $('log-warn').addEventListener('change', () => {
      logWarn = $('log-warn').checked;
      localStorage.setItem('sc.logWarn', logWarn ? '1' : '0');
    });
    $('log-cap').addEventListener('change', () => {
      logCap = GameLog.normalizeCap($('log-cap').value);
      GameLog.saveCap(localStorage, logCap);
      if (gameLog.length > logCap) {
        gameLog = GameLog.save(localStorage, gameLog.slice(-logCap));
        refreshLogPanel(`上限调小了，已删除最早的记录，现存 ${gameLog.length} 局。`);
      } else refreshLogPanel();
      updateLogButton();
    });
    // 关闭 / 刷新页面：先把正在写的想法存好；有没导出的记录就让浏览器弹出确认
    window.addEventListener('beforeunload', e => {
      flushNote();
      if (logWarn && unexportedCount()) {
        e.preventDefault();
        e.returnValue = '';
      }
    });
    updateLogButton();
  }

  /** 记一条 AI 决策（局终随记录导出，用来分析三家 AI 的出牌）。 */
  function logAi(r, seat, ph, src, act, extra = {}) {
    aiLog.push({ seat, ph, src, act, left: r.wall.remaining, ...extra });
  }
  const sortedHand = (r, seat) => r.players[seat].hand.slice().sort();
  function logLocalTurn(r, seat, hand, a, src = 'local', extra = {}) {
    logAi(r, seat, 'turn', src, a.type, {
      hand, tile: a.tile || a.key,
      why: a.analysis && a.analysis[0] ? a.analysis[0].text : undefined,
      hurry: a.situation ? a.situation.hurry : undefined,
      threat: a.situation ? a.situation.threat : undefined,
      holdKong: a.holdKong ? true : undefined,
      abandonWin: a.abandonWin ? true : undefined,
      ...extra,
    });
  }

  function recordRound(s) {
    history.push({
      seq: (history.length ? history[history.length - 1].seq || 0 : 0) + 1, // 跨场次连续的训练局序号（曲线横轴）
      n: match.rounds.length,               // 本次对局的第几局
      at: Date.now(),
      acc: s.accuracy,                      // 出牌正确率（0–1 或 null）
      dacc: s.decisions.accuracy,           // 碰杠/自摸决策正确率
      correct: s.correct,
      total: s.total,
      dCorrect: s.decisions.correct,
      dTotal: s.decisions.total,
      // 每一手：[打出的牌, 是否与推荐一致, 推荐的牌]
      discards: s.entries.map(e => [e.chosen, e.correct ? 1 : 0, e.recommended]),
    });
    if (history.length > HISTORY_KEEP) history = history.slice(-HISTORY_KEEP);
    saveHistory();
  }

  function clearHistory() {
    history = [];
    saveHistory();
    step(); // 结算面板还开着，重画一次让它变成空状态
  }

  function newMatch() {
    match = new Game.Match({ startDealer: HUMAN });
    totals = emptyTotals();
    newRound();
  }

  function newRound() {
    flushNote();
    aiLog = [];
    currentLogId = null;
    stopTimers();
    round = match.newRound();
    trainer = new Trainer({ seat: HUMAN });
    settled = false;
    reviewing = false;
    $('result').hidden = true;
    step();
  }

  function stopTimers() {
    clearTimeout(timer);
    clearInterval(ticker);
    timer = ticker = null;
    if (llmAbort) {
      llmAbort.abort();
      llmAbort = null;
    }
    claimBusy = false;
  }

  /**
   * 延时 ms 毫秒后替 AI 行动。给了 label 就在状态栏显示倒计时，例如“下家思考中…… 4 秒”。
   */
  function later(fn, ms = settings.delay, label = null) {
    stopTimers();
    const due = Date.now() + ms;
    if (label) {
      const tick = () => setStatus(`${label} ${Math.max(1, Math.ceil((due - Date.now()) / 1000))} 秒`);
      tick();
      if (ms >= 1000) ticker = setInterval(tick, 250);
    }
    timer = setTimeout(() => { stopTimers(); act(fn); }, ms);
  }

  /**
   * 执行一个会改变局面的操作，然后继续行牌。规则层报错时显示出来，不让界面卡住。
   * fn 可以是 async（大模型请求）：返回 Promise 时由它自己收尾并调用 step()，这里只兜底报错。
   */
  function act(fn) {
    const from = round ? round.events.length : 0;
    let result;
    try {
      result = fn();
    } catch (err) {
      console.error(err);
      setStatus('出错：' + err.message, true);
      return;
    }
    if (result && typeof result.then === 'function') {
      result.catch(err => {
        console.error(err);
        setStatus('出错：' + err.message, true);
      });
      return;
    }
    finishAct(round, from);
  }

  /** 一次操作结束：放对应的音效并继续行牌。r 是这次操作所属的局（防止异步返回时已经换局）。 */
  function finishAct(r, from) {
    if (!r) return;
    if (r.events.length > from) playEventSound(r.events.slice(from));
    if (r === round) step();
  }

  /** 新事件里挑最有代表性的一声播放（一次操作可能带摸牌 + 出牌，只放落牌那声）。 */
  const SOUND_ORDER = ['win', 'drawn', 'kong', 'fourJokerKong', 'addKong', 'concealedKong', 'pung', 'discard', 'draw'];
  const SOUND_OF = {
    win: 'win', drawn: 'drawn', kong: 'kong', fourJokerKong: 'kong', addKong: 'kong',
    concealedKong: 'kong', pung: 'pung', discard: 'discard', draw: 'draw',
  };
  function playEventSound(events) {
    for (const type of SOUND_ORDER) {
      if (events.some(e => e.type === type)) {
        Sound.play(SOUND_OF[type]);
        return;
      }
    }
  }

  function setStatus(text, isError = false) {
    $('status').textContent = text;
    $('status').classList.toggle('error', isError);
  }

  function step() {
    render();
    if (round.result) {
      if (!settled) {
        settled = true;
        match.finishRound(round);
        const s = trainer.summary();
        totals.rounds++;
        totals.correct += s.correct;
        totals.total += s.total;
        totals.decisionCorrect += s.decisions.correct;
        totals.decisionTotal += s.decisions.total;
        recordRound(s);
        recordGameLog(s);
        render();
      }
      setStatus(round.result.type === 'win' ? '本局结束' : '流局');
      totals.history = history;
      totals.clearHistory = clearHistory;
      totals.note = { get: currentNote, set: setNote, flush: flushNote };
      totals.log = { count: gameLog.length, cap: logCap, unexported: unexportedCount(), onOpen: () => openLogPanel() };
      if (reviewing) return showReview();
      UI.renderResult(round, match, trainer.summary(), $('result'), newRound, totals, closeResult);
      if (pendingCapPrompt) {
        pendingCapPrompt = false;
        openLogPanel(`已存满 ${logCap} 局。建议现在导出；继续游戏会自动删除最早的记录。`);
      }
      return;
    }
    if (round.phase === 'claim') {
      const opts = round.claimOptions();
      if (opts[HUMAN]) return showClaim(opts[HUMAN]);
      setStatus(`${UI.SEAT_NAMES[round.lastDiscard.seat]}打出 ${Tiles.tileName(round.lastDiscard.tile)}，等待碰杠……`);
      return later(() => resolveAiClaims(), CLAIM_DELAY);
    }
    if (round.current === HUMAN) return showTurn();
    const seat = round.current;
    // 大模型：轮到它就立刻发请求，和「AI 每手用时」的等待同时进行（不是等完再问），出牌不会额外变慢
    if (llmSeat(seat).enabled) return startLlmTurn(seat);
    later(() => aiTurn(seat), settings.delay, `${UI.SEAT_NAMES[seat]}思考中……`);
  }

  // ---------- 其他三家 AI：启用大模型时由大模型决定，否则（或失败时）用本地 AI ----------

  /** 轮到 AI 座位出牌（延时到点后调用）：本地 AI。 */
  function aiTurn(seat) {
    const r = round;
    if (r !== round || r.result || r.phase !== 'turn' || r.current !== seat) return;
    const hand = sortedHand(r, seat);
    const a = AI.playTurn(r, seat);
    logLocalTurn(r, seat, hand, a);
    return a;
  }

  /**
   * 给大模型的「本地算法分析」：本地 AI 精确算好的推荐和前几个候选（向听数、有效进张）。
   * 大模型在这个基础上判断，牌效率不会出低级错误；它主要负责读牌、防守和碰杠取舍。
   */
  function llmAdvice(r, seat) {
    const lines = [];
    const sit = situationText(r, seat);
    if (r.phase === 'turn') {
      const a = AI.chooseTurnAction(r, seat);
      if (a.type === 'win') return ['推荐：自摸。能胡就胡，除非 4 癞子杠的期望更高。'];
      if (a.type === 'fourJokerKong') return [`推荐：发动 4 癞子杠（8 张里有能胡的牌的概率约 ${Math.round(a.decision.probability * 100)}%，超过 50% 就冲刺 ×8）。`];
      if (a.type === 'addKong' || a.type === 'concealedKong') return [`推荐：${kongText(a, r.wall.remaining)}。`, sit];
      const best = a.analysis[0];
      const good = a.analysis.filter(e => AI.sameQuality(e, best, a.situation && a.situation.hurry));
      // 经验第 1、4 条：有杠但还没到「杠后必胡」→ 先留着，不拆杠牌。
      if (a.holdKong) lines.push(holdText(a.holdKong));
      lines.push(`推荐打：${good.map(e => `${Tiles.tileName(e.tile)}（${AI.describe(e)}）`).join('；')}。这些打出后效果一样好。`);
      for (const e of a.analysis.slice(good.length, good.length + 3)) lines.push(e.text);
      lines.push(sit);
      return lines;
    }
    return [`推荐：${claimAdvice(r, seat)}。`, sit];
  }

  /** 杠的推荐说法（人类提示和大模型分析共用）。 */
  function kongText(a, wallRemaining) {
    const name = `${a.type === 'addKong' ? '补杠' : '暗杠'} ${Tiles.tileName(a.key)}`;
    if (a.abandonWin) {
      return a.kongUniversal
        ? `${name}（杠完无论补到什么牌都胡，必杠上开花，比现在直接自摸的 ${a.winTotal} 分划算，可以舍弃小胡；杠开期望 ${Math.round(a.bloom.ev)} 分）`
        : `${name}（杠开概率约 ${Math.round(a.bloom.p * 100)}%，杠开期望 ${Math.round(a.bloom.ev)} 分，比直接自摸的 ${a.winTotal} 分高，值得舍弃小胡）`;
    }
    if (a.kongUniversal) return `${name}（杠完无论补到什么牌都胡，必杠上开花）`;
    if (a.kongReady) return `${name}（杠完就听牌，补牌有机会杠上开花；对手威胁高或牌墙将尽，不再等必胡）`;
    return `${name}（牌墙只剩 ${wallRemaining} 张，抓紧开杠）`;
  }

  /** 先不杠的说法。 */
  function holdText(h) {
    const kind = h.type === 'addKong' ? '补杠' : '暗杠';
    return h.waitUniversal
      ? `先不杠 ${Tiles.tileName(h.key)}：杠完虽然听牌，但再摸到合适的牌就能「杠后必胡」，对手威胁不大，先等（追求杠上开花 ×4 / ×8 / ×12）。`
      : `先不杠 ${Tiles.tileName(h.key)}：现在${kind}还没听牌（没听牌，都不杠），先留着等杠后必胡再杠（追求杠上开花 ×4 / ×8 / ×12）。`;
  }

  /** 局面一句话：对手有没有大牌、要不要快胡（只用公开信息）。 */
  function situationText(r, seat) {
    const s = AI.situation(r, seat);
    if (s.hurry) return `局面：快胡模式——${s.reasons.join('、') || '对手可能有大牌'}。听牌时优先选能胡张数多的打法，尽快自摸，不等必杠开。`;
    return `局面：对手威胁${{ low: '低', mid: '中', high: '高' }[s.threat]}${s.reasons.length ? `（${s.reasons.join('、')}）` : ''}，不用抢快，可以追求大牌和杠开。`;
  }

  /**
   * 别人出牌后「碰 / 明杠 / 过」的推荐说法。
   * 1226：碰不只看向听数，还看综合期望分（听牌概率、胡牌概率、对对胡等大牌可能）。
   */
  function claimAdvice(r, seat) {
    const c = AI.chooseClaim(r, seat);
    const opt = r.claimOptions()[seat] || {};
    if (c === 'pung') return opt.kong ? '碰（杠完还没听牌，先不杠：把第 4 张留在手里，之后等杠后必胡再补杠）' : '碰（碰后向听数变少，或综合期望分更高：听牌 / 胡牌概率更大，或有对对胡等大牌苗头）';
    if (c === 'kong') return '明杠（杠完就听牌，补牌有机会杠上开花）';
    return '过（碰杠后综合期望分不会更高）';
  }

  /** 大模型的决定和本地推荐是否一致（行牌记录里标出来，方便看它是「有想法」还是乱打）。 */
  function sameAsLocal(r, seat, action) {
    if (r.phase === 'claim') return action.type === AI.chooseClaim(r, seat);
    const a = AI.chooseTurnAction(r, seat);
    if (a.type !== action.type) return false;
    if (a.type === 'discard') return a.analysis.filter(e => AI.sameQuality(e, a.analysis[0])).some(e => e.tile === action.tile);
    if (a.type === 'addKong' || a.type === 'concealedKong') return a.key === action.key;
    return true;
  }

  function llmDecisionText(r, seat, res) {
    const tag = sameAsLocal(r, seat, res.action) ? '' : '【与本地推荐不同】';
    return `${UI.SEAT_NAMES[seat]}（大模型 ${(res.ms / 1000).toFixed(1)} 秒）决定：${LLM.describeAction(res.action, r.ctx)}${tag}`;
  }

  /**
   * 大模型座位的回合：立刻发请求，同时按「AI 每手用时」倒计时；两者都完成才出牌。
   * 模型比设定用时快 → 和本地 AI 一样快；模型慢 → 等它（最多到超时，超时就改用本地 AI）。
   */
  function startLlmTurn(seat) {
    const r = round;
    stopTimers();
    const ctrl = new AbortController();
    llmAbort = ctrl;
    const t0 = Date.now();
    const due = t0 + settings.delay;
    const name = UI.SEAT_NAMES[seat];
    const tick = () => {
      const left = Math.ceil((due - Date.now()) / 1000);
      setStatus(left > 0 ? `${name}（大模型）思考中…… ${left} 秒` : `${name}（大模型）思考中…… 已用 ${Math.floor((Date.now() - t0) / 1000)} 秒`);
    };
    tick();
    ticker = setInterval(tick, 250);
    LLM.decide({ round: r, seat, config: llmSeat(seat), advice: llmAdvice(r, seat), signal: ctrl.signal }).then(res => {
      if (ctrl.signal.aborted || r !== round) return;
      timer = setTimeout(() => {
        clearInterval(ticker);
        timer = ticker = null;
        if (llmAbort === ctrl) llmAbort = null;
        act(() => applyLlmTurn(r, seat, res));
      }, Math.max(0, due - Date.now()));
    });
  }

  /** 执行大模型的决定；失败或不合法时改用本地 AI。 */
  function applyLlmTurn(r, seat, res) {
    if (r !== round || r.result || r.phase !== 'turn' || r.current !== seat) return;
    const hand = sortedHand(r, seat);
    if (res.ok) {
      const same = sameAsLocal(r, seat, res.action);
      r.events.push({ type: 'llm', seat, ok: true, action: res.action, ms: res.ms, text: llmDecisionText(r, seat, res) });
      try {
        const local = same ? null : AI.chooseTurnAction(r, seat);
        LLM.applyTurnAction(r, seat, res.action);
        logAi(r, seat, 'turn', 'llm', res.action.type, {
          hand, tile: res.action.tile || res.action.key, ms: res.ms, reason: res.action.reason,
          ...(same ? {} : { diff: true, local: `${local.type}${local.tile || local.key ? ':' + (local.tile || local.key) : ''}` }),
        });
        return;
      } catch (err) {
        r.events.push({ type: 'llm', seat, ok: false, ms: res.ms, text: `${UI.SEAT_NAMES[seat]}大模型选的操作执行失败（${err.message}），改用本地 AI` });
      }
    } else {
      r.events.push({ type: 'llm', seat, ok: false, ms: res.ms, text: `${UI.SEAT_NAMES[seat]}大模型调用失败（${res.error}），改用本地 AI` });
    }
    logLocalTurn(r, seat, hand, AI.playTurn(r, seat), 'llm-fallback', { error: res.ok ? '操作执行失败' : String(res.error || '') });
  }

  /** 别人出牌后、没有人类选项时：替有碰杠选项的 AI 座位做决定（大模型或本地），再结算。 */
  function resolveAiClaims() {
    const r = round;
    const needsLlm = aiClaimSeats(r).some(s => llmSeat(s).enabled);
    if (!needsLlm) {
      const choices = AI.claimChoices(r, [HUMAN]);
      logClaims(r, choices, {});
      return r.resolveClaims(choices);
    }
    return (async () => {
      const choices = await collectClaimChoices(r);
      if (r !== round || r.result) return;
      const from = r.events.length;
      r.resolveClaims(choices);
      finishAct(r, from);
    })();
  }

  /** 记录碰杠决定；llmRes[seat] 有值表示这家问了大模型（成功 / 失败）。 */
  function logClaims(r, choices, llmRes) {
    const tile = r.lastDiscard && r.lastDiscard.tile;
    for (const k of Object.keys(choices)) {
      const seat = Number(k);
      const lr = llmRes[seat];
      const src = !lr ? 'local' : lr.ok ? 'llm' : 'llm-fallback';
      const sit = AI.situation(r, seat);
      logAi(r, seat, 'claim', src, choices[k], {
        hand: sortedHand(r, seat), tile,
        hurry: sit.hurry, threat: sit.threat,
        ...(lr && lr.ok && lr.local !== choices[k] ? { diff: true, local: lr.local } : {}),
        ...(lr && lr.ok && lr.reason !== undefined ? { reason: lr.reason } : {}),
        ...(lr && !lr.ok ? { error: String(lr.error || '') } : {}),
      });
    }
  }

  function aiClaimSeats(r) {
    return Object.keys(r.claimOptions()).map(Number).filter(s => s !== HUMAN);
  }

  /**
   * 有碰杠选项的 AI 座位的决定：启用了大模型的座位各自问自己的模型（并行），失败的座位退回本地 AI；
   * 没启用的座位直接用本地 AI。返回 { 座位: 'pung'|'kong'|'pass' }。
   */
  async function collectClaimChoices(r) {
    const seats = aiClaimSeats(r);
    if (!seats.length) return {};
    const llmSeats = seats.filter(s => llmSeat(s).enabled);
    if (!llmSeats.length) return AI.claimChoices(r, [HUMAN]);
    const ctrl = new AbortController();
    llmAbort = ctrl;
    setStatus(`${llmSeats.map(s => UI.SEAT_NAMES[s]).join('、')}（大模型）思考中……`);
    let results;
    try {
      results = await Promise.all(llmSeats.map(async s => ({ s, res: await LLM.decide({ round: r, seat: s, config: llmSeat(s), advice: llmAdvice(r, s), signal: ctrl.signal }) })));
    } finally {
      if (llmAbort === ctrl) llmAbort = null;
    }
    if (ctrl.signal.aborted || r !== round || r.phase !== 'claim') return {};
    // 先全部按本地 AI 的决定填好，再把大模型成功的座位覆盖掉；失败的座位保持本地 AI 的决定。
    const choices = AI.claimChoices(r, [HUMAN]);
    const llmRes = {};
    for (const { s, res } of results) {
      llmRes[s] = { ok: res.ok, error: res.error, local: choices[s], reason: res.ok && res.action ? res.action.reason : undefined };
      if (res.ok) {
        r.events.push({ type: 'llm', seat: s, ok: true, action: res.action, ms: res.ms, text: llmDecisionText(r, s, res) });
        choices[s] = res.action.type;
      } else {
        r.events.push({ type: 'llm', seat: s, ok: false, ms: res.ms, text: `${UI.SEAT_NAMES[s]}大模型调用失败（${res.error}），改用本地 AI` });
      }
    }
    logClaims(r, choices, llmRes);
    return choices;
  }

  // ---------- 渲染 ----------

  function render() {
    UI.renderInfo(round, match, $('info'));
    UI.renderWalls(round, [0, 1, 2, 3].map(s => $('wall' + s)));
    for (let s = 1; s < 4; s++) UI.renderSeat(round, s, $('seat' + s), { reveal: settings.reveal || !!round.result });
    UI.renderSeat(round, HUMAN, $('seat0'), { handNode: humanHand() });
    UI.renderLog(round, $('log'));
    $('actions').replaceChildren();
    $('hint').replaceChildren();
    $('hint').hidden = true;
  }

  /** 人类手牌：排好序，刚摸到的牌单独放在最右边。轮到自己出牌时可以点击。 */
  function humanHand(acceptable = []) {
    const p = round.players[HUMAN];
    const ctx = round.ctx;
    const canDiscard = !round.result && round.phase === 'turn' && round.current === HUMAN;
    const sorted = UI.sortHand(p.hand, ctx);
    let drawn = null;
    if (canDiscard && round.lastDraw && round.lastDraw.seat === HUMAN && round.lastDraw.tile) {
      const i = sorted.lastIndexOf(round.lastDraw.tile);
      if (i >= 0) drawn = sorted.splice(i, 1)[0];
    }
    const make = (t, isNew) => UI.tile(t, {
      ctx, isNew, highlight: acceptable.includes(t),
      onclick: canDiscard ? () => act(() => trainer.discard(round, t)) : undefined,
    });
    // 有推荐时其余手牌稍微变暗，推荐的牌不靠颜色也能一眼认出来（条子是绿色，和桌面、牌背同色系）。
    return el('div', { class: 'hand mine' + (acceptable.length ? ' hinting' : '') }, sorted.map(t => make(t, false)), drawn ? el('span', { class: 'gap' }) : null, drawn ? make(drawn, true) : null);
  }

  function button(text, onclick, cls = '') {
    // 按钮本身给一声轻触；随后的碰杠/自摸/落牌由 act() 按事件再放对应的那一声
    return el('button', { type: 'button', class: cls, onclick: () => { Sound.play('click'); onclick(); }, text });
  }

  function showHint(lines) {
    if (!settings.hint) return;
    $('hint').replaceChildren(
      el('div', { class: 'hint-title' }, el('span', { class: 'hint-dot', 'aria-hidden': 'true' }), 'AI 建议'),
      ...lines.map(l => (l instanceof Node ? l : el('div', { class: 'hint-line', text: l }))));
    $('hint').hidden = false;
  }

  function turnActionText(a) {
    if (a.type === 'win') return '推荐自摸';
    if (a.type === 'fourJokerKong') return `推荐发动 4 癞子杠（8 张里摸到能胡的牌的概率约 ${UI.pct(a.decision.probability)}，超过 50% 就冲刺 ×8）`;
    if (a.type === 'addKong' || a.type === 'concealedKong') return `推荐${kongText(a, round.wall.remaining)}`;
    if (a.type === 'discard' && a.holdKong) return `推荐${holdText(a.holdKong)}`;
    return null;
  }

  function showTurn() {
    const opt = round.turnOptions();
    const buttons = [];
    // 先记录决定（与 AI 推荐对比），再执行。
    const decide = (chosen, fn) => () => act(() => { trainer.recordDecision(round, chosen); fn(); });
    if (opt.win) {
      buttons.push(button(`自摸（${opt.win.name}，${opt.score.payText}）`, decide({ type: 'win' }, () => round.declareWin(HUMAN)), 'primary'));
    }
    if (opt.fourJokerKong) {
      buttons.push(button('4 癞子杠：取上层 8 张', decide({ type: 'fourJokerKong' }, () => round.fourJokerKong(HUMAN, 'top')), 'special'));
      buttons.push(button('4 癞子杠：取下层 8 张', decide({ type: 'fourJokerKong' }, () => round.fourJokerKong(HUMAN, 'bottom')), 'special'));
    }
    for (const k of opt.concealedKongs) buttons.push(button(`暗杠 ${Tiles.tileName(k)}`, decide({ type: 'concealedKong', key: k }, () => round.concealedKong(HUMAN, k))));
    for (const k of opt.addKongs) buttons.push(button(`补杠 ${Tiles.tileName(k)}`, decide({ type: 'addKong', key: k }, () => round.addKong(HUMAN, k))));
    $('actions').replaceChildren(...buttons);

    const src = round.lastDraw.source;
    const drawnText = round.lastDraw.tile
      ? `${src === 'replacement' ? '杠后补牌' : src === 'deal' ? '开局' : '摸到'} ${Tiles.tileName(round.lastDraw.tile)}，`
      : '碰牌后，';
    setStatus(`轮到你：${drawnText}${buttons.length ? '选择操作，或' : ''}点一张牌打出`);

    if (!settings.hint) return;
    const h = trainer.hint(round);
    const lines = [];
    const a = AI.chooseTurnAction(round, HUMAN);
    const special = turnActionText(a);
    if (special) lines.push(special);
    lines.push(UI.hintPick(h.acceptable, round.ctx));
    lines.push(h.text);
    if (h.acceptable.length > 1) lines.push(`同样好：${h.acceptable.map(Tiles.tileName).join('、')}`);
    for (const e of h.top.slice(1)) lines.push('· ' + e.text);
    showHint(lines);
    UI.renderSeat(round, HUMAN, $('seat0'), { handNode: humanHand(h.acceptable) });
  }

  function showClaim(opt) {
    const { seat, tile } = round.lastDiscard;
    claimBusy = false;
    const choose = c => {
      if (claimBusy) return;
      const r = round;
      trainer.recordDecision(r, { type: c });
      if (!aiClaimSeats(r).some(s => llmSeat(s).enabled)) return act(() => {
        const choices = AI.claimChoices(r, [HUMAN]);
        choices[HUMAN] = c;
        r.resolveClaims(choices);
      });
      // 还有别的座位能碰杠、且那一家启用了大模型：先问大模型，拿到结果再和人类的选择一起结算。
      claimBusy = true;
      for (const b of $('actions').querySelectorAll('button')) b.disabled = true;
      setStatus('等待其他玩家（大模型）决定是否碰杠……');
      act(async () => {
        const choices = await collectClaimChoices(r);
        claimBusy = false;
        if (r !== round || r.result) return;
        choices[HUMAN] = c;
        const from = r.events.length;
        r.resolveClaims(choices);
        finishAct(r, from);
      });
    };
    const buttons = [button(`碰 ${Tiles.tileName(tile)}`, () => choose('pung'), 'primary')];
    if (opt.kong) buttons.push(button(`明杠 ${Tiles.tileName(tile)}`, () => choose('kong'), 'primary'));
    buttons.push(button('过', () => choose('pass')));
    $('actions').replaceChildren(...buttons);
    setStatus(`${UI.SEAT_NAMES[seat]}打出 ${Tiles.tileName(tile)}：可以${opt.kong ? '碰或明杠' : '碰'}（不能吃，不能点炮）`);
    showHint([`推荐：${claimAdvice(round, HUMAN)}`]);
  }

  // ---------- 结算后复盘（提示词 1225 建议） ----------

  /** 关掉结算窗口：桌面保留本局全部出牌（牌河 + 行牌记录），其余三家手牌亦已亮出。 */
  function closeResult() {
    if (!round || !round.result) return;
    reviewing = true;
    step();
  }

  function reopenResult() {
    reviewing = false;
    step();
  }

  function showReview() {
    $('result').hidden = true;
    $('actions').replaceChildren(
      button('查看结算', reopenResult),
      button('下一局', newRound, 'primary'));
    setStatus(`${round.result.type === 'win' ? '本局结束' : '流局'} · 复盘中：桌面保留本局全部出牌，点「查看结算」可重新打开结算窗口`);
  }

  // ---------- 设置 ----------

  function bindSettings() {
    const hint = $('opt-hint');
    const reveal = $('opt-reveal');
    const sound = $('opt-sound');
    const delay = $('opt-delay');
    hint.checked = settings.hint;
    reveal.checked = settings.reveal;
    sound.checked = settings.sound;
    delay.value = String(settings.delay);
    Sound.setEnabled(settings.sound);
    sound.addEventListener('change', () => {
      settings.sound = sound.checked;
      localStorage.setItem('sc.sound', settings.sound ? '1' : '0');
      Sound.setEnabled(settings.sound);
      if (settings.sound) Sound.play('draw'); // 打开时给一声确认，顺便解锁音频
    });
    hint.addEventListener('change', () => {
      settings.hint = hint.checked;
      localStorage.setItem('sc.hint', settings.hint ? '1' : '0');
      // 只在等人类操作时重画；AI 行动中的话下一步自然会用新设置。
      if (isHumanWaiting()) step();
    });
    reveal.addEventListener('change', () => {
      settings.reveal = reveal.checked;
      localStorage.setItem('sc.reveal', settings.reveal ? '1' : '0');
      for (let s = 1; s < 4; s++) UI.renderSeat(round, s, $('seat' + s), { reveal: settings.reveal || !!round.result });
    });
    delay.addEventListener('change', () => {
      settings.delay = Number(delay.value);
      localStorage.setItem('sc.aiDelay', delay.value);
    });
    const theme = $('opt-theme');
    theme.checked = settings.theme;
    theme.addEventListener('change', () => {
      settings.theme = theme.checked;
      localStorage.setItem('sc.theme', settings.theme ? 'denno' : 'huiyun');
      applyTheme();
    });
    $('btn-new').addEventListener('click', () => {
      if (confirm('重新开始对局？累计分数会清零（训练曲线历史保留）。')) newMatch();
    });
  }

  // ---------- 大模型设置面板（提示词 1225 建议第 2 条） ----------
  // 两个视图：① 三家各自的配置（标签页）；② 自定义供应商编辑（像 WorkBuddy：名称、接口格式、地址、Key、模型列表）。
  // 打开面板时把已保存配置复制成草稿（三家 + 自定义供应商列表），点「保存」才写回本机。

  const NEW_CP = '__new_custom__';

  function updateLlmButton() {
    const b = $('btn-llm');
    if (!b) return;
    const on = LLM.enabledSeats(llmConfig);
    b.textContent = on.length === 0 ? '大模型：关' : on.length === 3 ? '大模型：开' : `大模型：开 ${on.length}/3`;
    b.classList.toggle('on', on.length > 0);
    b.title = on.length
      ? '大模型已启用：' + on.map(s => `${UI.SEAT_NAMES[s]} ${llmSeat(s).label} · ${llmSeat(s).model}`).join('；') + '。三家可分别配置，点此修改或关闭'
      : '配置其他三家 AI 是否接入大模型（默认关闭，使用本地 AI；三家可分别配置供应商和模型，也可以新增自定义供应商）';
  }

  const draftCustom = id => (llmDraft ? llmDraft.custom.find(c => c.id === id) : null);

  function renderLlmTabs() {
    if (!llmDraft) return;
    for (const b of $('llm-panel').querySelectorAll('.llm-tab')) {
      const s = Number(b.dataset.seat);
      b.classList.toggle('on', s === llmTab);
      b.setAttribute('aria-selected', s === llmTab ? 'true' : 'false');
      b.textContent = `${UI.SEAT_NAMES[s]} · ${llmDraft.seats[s].enabled ? '大模型' : '本地'}`;
    }
  }

  /** 供应商下拉框：内置服务商 + 自定义供应商 + 「＋ 新增自定义供应商」。 */
  function renderProviderOptions(selected) {
    const builtIn = el('optgroup', { label: '内置服务商' }, LLM.PROVIDERS.map(p => el('option', { value: p.id, text: p.label })));
    const custom = el('optgroup', { label: '自定义供应商' },
      (llmDraft ? llmDraft.custom : []).map(c => el('option', { value: c.id, text: `${c.name}（${c.format === 'anthropic' ? 'Anthropic' : 'OpenAI 兼容'}）` })),
      el('option', { value: NEW_CP, text: '＋ 新增自定义供应商…' }));
    $('llm-provider').replaceChildren(builtIn, custom);
    $('llm-provider').value = selected;
  }

  /** 按当前选中的供应商切换表单：自定义供应商的地址和 Key 在供应商里维护，这里只选模型。 */
  function showProviderNote() {
    const id = $('llm-provider').value;
    const cp = draftCustom(id);
    $('llm-cp-edit').hidden = !cp;
    $('llm-base-row').hidden = !!cp;
    $('llm-key-row').hidden = !!cp;
    const list = $('llm-model-list');
    if (cp) {
      $('llm-provider-note').textContent = `自定义供应商：${cp.baseUrl || '（还没填接口地址）'} · ${cp.format === 'anthropic' ? 'Anthropic 格式' : 'OpenAI 兼容格式'} · ${cp.apiKey ? '已填 Key' : '无 Key'}。地址和 Key 点「编辑」修改；模型可从下拉提示里选，也可直接输入。`;
      list.replaceChildren(...cp.models.map(m => el('option', { value: m })));
      return;
    }
    const p = LLM.providerById(id);
    $('llm-provider-note').textContent = p.note;
    $('llm-key').placeholder = p.id === 'ollama' ? '本地 Ollama 不需要' : p.needsKey ? 'sk-…（必填）' : '可留空';
    list.replaceChildren(...(p.model ? [el('option', { value: p.model })] : []));
  }

  function setTestResult(state) {
    llmTestState[llmTab] = state;
    $('llm-test-result').className = state.cls;
    $('llm-test-result').textContent = state.text;
  }

  /** 把某一家的草稿填进表单。 */
  function writeSeatForm(cfg) {
    $('llm-enabled').checked = cfg.enabled;
    renderProviderOptions(cfg.provider);
    $('llm-base').value = cfg.baseUrl;
    $('llm-model').value = cfg.model;
    $('llm-key').value = cfg.apiKey;
    $('llm-timeout').value = String(Math.round(cfg.timeoutMs / 1000));
    showProviderNote();
    const st = llmTestState[llmTab];
    $('llm-test-result').className = st.cls;
    $('llm-test-result').textContent = st.text;
  }

  /** 把表单读成这一家的配置（不改草稿）。 */
  function readSeatForm() {
    return LLM.normalizeSeatConfig({
      enabled: $('llm-enabled').checked,
      provider: $('llm-provider').value,
      baseUrl: $('llm-base').value,
      model: $('llm-model').value,
      apiKey: $('llm-key').value,
      timeoutMs: Number($('llm-timeout').value) * 1000,
    }, llmDraft ? llmDraft.custom : []);
  }

  function saveSeatForm() {
    if (llmDraft && $('llm-provider').value !== NEW_CP) llmDraft.seats[llmTab] = readSeatForm();
  }

  /** 切换到另一家：先把当前表单写回草稿。 */
  function gotoTab(seat) {
    if (!llmDraft || seat === llmTab) return;
    saveSeatForm();
    llmTab = seat;
    renderLlmTabs();
    writeSeatForm(llmDraft.seats[llmTab]);
  }

  function fillLlmForm() {
    const saved = LLM.normalizeConfig(llmConfig);
    llmDraft = { seats: saved.seats, custom: saved.custom };
    for (const s of LLM.SEATS) llmTestState[s] = { cls: 'llm-test', text: '' };
    llmTab = 1;
    showSeatView();
    renderLlmTabs();
    writeSeatForm(llmDraft.seats[llmTab]);
  }

  function openLlmPanel() {
    fillLlmForm();
    $('llm-panel').hidden = false;
    $('llm-enabled').focus();
  }

  function closeLlmPanel() {
    $('llm-panel').hidden = true;
    cpEditing = null;
  }

  /** 某一家配置不合法：跳到那一家的标签页并把原因显示在面板里。 */
  function showSeatError(seat, text) {
    if (seat !== llmTab) {
      llmTab = seat;
      renderLlmTabs();
      writeSeatForm(llmDraft.seats[llmTab]);
    }
    setTestResult({ cls: 'llm-test bad', text });
  }

  function llmSaveSummary() {
    const on = LLM.enabledSeats(llmConfig);
    if (!on.length) return '已关闭大模型：其他三家使用本地 AI';
    return `已启用大模型：${on.map(s => `${UI.SEAT_NAMES[s]}（${llmSeat(s).label} · ${llmSeat(s).model}）`).join('；')}；其余座位用本地 AI。你的提示仍用本地算法`;
  }

  // ----- 自定义供应商编辑视图 -----

  /** 正在编辑的自定义供应商：{ id | null（新增）, returnTo: 之前选中的供应商 }。 */
  let cpEditing = null;

  function showSeatView() {
    $('llm-seat-view').hidden = false;
    $('llm-seat-foot').hidden = false;
    $('llm-cp-view').hidden = true;
    $('llm-cp-foot').hidden = true;
    $('llm-title').textContent = '大模型设置（其他三家 AI · 可分别配置）';
  }

  function openCustomEditor(id, returnTo) {
    saveSeatForm();
    const cp = id ? draftCustom(id) : null;
    cpEditing = { id: cp ? cp.id : null, returnTo };
    $('llm-cp-title').textContent = cp ? `编辑自定义供应商「${cp.name}」` : '新增自定义供应商';
    $('llm-title').textContent = '自定义供应商';
    $('llm-cp-name').value = cp ? cp.name : '';
    $('llm-cp-format').value = cp ? cp.format : 'openai';
    $('llm-cp-base').value = cp ? cp.baseUrl : '';
    $('llm-cp-key').value = cp ? cp.apiKey : '';
    $('llm-cp-models').value = cp ? cp.models.join('\n') : '';
    $('llm-cp-delete').hidden = !cp;
    updateCpPlaceholders();
    $('llm-test-result').className = 'llm-test';
    $('llm-test-result').textContent = '';
    $('llm-seat-view').hidden = true;
    $('llm-seat-foot').hidden = true;
    $('llm-cp-view').hidden = false;
    $('llm-cp-foot').hidden = false;
    $('llm-cp-name').focus();
  }

  function updateCpPlaceholders() {
    const f = LLM.FORMATS.find(x => x.id === $('llm-cp-format').value) || LLM.FORMATS[0];
    $('llm-cp-base').placeholder = f.basePlaceholder;
    $('llm-cp-models').placeholder = `每行一个模型名，${f.modelPlaceholder}`;
  }

  function readCustomForm() {
    return LLM.normalizeCustomProvider({
      id: cpEditing && cpEditing.id ? cpEditing.id : undefined,
      name: $('llm-cp-name').value,
      format: $('llm-cp-format').value,
      baseUrl: $('llm-cp-base').value,
      apiKey: $('llm-cp-key').value,
      models: $('llm-cp-models').value,
    }, llmDraft.custom.length);
  }

  function cpMessage(cls, text) {
    $('llm-test-result').className = cls;
    $('llm-test-result').textContent = text;
  }

  /** 回到三家配置页：selectId 是要给当前这一家选中的供应商（新增成功时选中新供应商）。 */
  function backToSeatView(selectId) {
    const cfg = llmDraft.seats[llmTab];
    const keep = selectId && (draftCustom(selectId) || LLM.PROVIDERS.some(p => p.id === selectId));
    if (keep && cfg.provider !== selectId) {
      const cp = draftCustom(selectId);
      llmDraft.seats[llmTab] = { ...cfg, provider: selectId, model: cp ? cp.models[0] || '' : cfg.model };
    } else if (!draftCustom(cfg.provider) && LLM.isCustomId(cfg.provider)) {
      llmDraft.seats[llmTab] = LLM.defaultSeatConfig();
    }
    cpEditing = null;
    showSeatView();
    renderLlmTabs();
    writeSeatForm(llmDraft.seats[llmTab]);
  }

  function confirmCustom() {
    const cp = readCustomForm();
    if (!$('llm-cp-name').value.trim()) return cpMessage('llm-test bad', '请填写供应商名称。');
    if (!/^https?:\/\//i.test(cp.baseUrl)) return cpMessage('llm-test bad', '请填写接口地址（以 http:// 或 https:// 开头）。');
    if (/[^\x21-\x7e]/.test(cp.apiKey)) return cpMessage('llm-test bad', 'API Key 里有中文、全角或其他非英文字符，请重新复制一次 Key。');
    if (!cp.models.length) return cpMessage('llm-test bad', '请至少填写一个模型名（可点「获取模型列表」自动填）。');
    if (llmDraft.custom.some(c => c.id !== cp.id && c.name === cp.name)) return cpMessage('llm-test bad', '已经有同名的自定义供应商，请换个名称。');
    const i = llmDraft.custom.findIndex(c => c.id === cp.id);
    if (i >= 0) llmDraft.custom[i] = cp;
    else {
      if (llmDraft.custom.length >= LLM.MAX_CUSTOM) return cpMessage('llm-test bad', `最多保存 ${LLM.MAX_CUSTOM} 个自定义供应商。`);
      llmDraft.custom.push(cp);
    }
    // 其他座位如果用的是这个供应商、但模型已不在列表里，换成列表第一个
    for (const s of LLM.SEATS) {
      const c = llmDraft.seats[s];
      if (c.provider === cp.id && c.model && !cp.models.includes(c.model)) llmDraft.seats[s] = { ...c, model: cp.models[0] };
    }
    llmTestState[llmTab] = { cls: 'llm-test ok', text: `自定义供应商「${cp.name}」已${i >= 0 ? '更新' : '添加'}，点「保存」后生效。` };
    backToSeatView(cp.id);
  }

  function deleteCustom() {
    if (!cpEditing || !cpEditing.id) return;
    const cp = draftCustom(cpEditing.id);
    const users = LLM.SEATS.filter(s => llmDraft.seats[s].provider === cpEditing.id);
    const tip = users.length ? `\n正在使用它的 ${users.map(s => UI.SEAT_NAMES[s]).join('、')} 会恢复为默认（关闭大模型）。` : '';
    if (!confirm(`删除自定义供应商「${cp ? cp.name : ''}」？${tip}`)) return;
    llmDraft.custom = llmDraft.custom.filter(c => c.id !== cpEditing.id);
    for (const s of users) llmDraft.seats[s] = LLM.defaultSeatConfig();
    llmTestState[llmTab] = { cls: 'llm-test', text: '已删除自定义供应商，点「保存」后生效。' };
    backToSeatView(null);
  }

  async function fetchCustomModels() {
    const btn = $('llm-cp-fetch');
    const cp = readCustomForm();
    if (!/^https?:\/\//i.test(cp.baseUrl)) return cpMessage('llm-test bad', '请先填写接口地址。');
    btn.disabled = true;
    cpMessage('llm-test', '正在获取模型列表……');
    try {
      const res = await LLM.listModels({ config: LLM.customProviderConfig(cp, 'x') });
      if (!res.ok) return cpMessage('llm-test bad', `获取失败：${res.error}。也可以手动填写模型名。`);
      const merged = LLM.parseModels([...LLM.parseModels($('llm-cp-models').value), ...res.models]);
      $('llm-cp-models').value = merged.join('\n');
      cpMessage('llm-test ok', `获取到 ${res.models.length} 个模型（${res.ms} ms），已合并进列表。不需要的可以删掉，只留常用的几个。`);
    } finally {
      btn.disabled = false;
    }
  }

  async function testCustom() {
    const btn = $('llm-cp-test');
    const cp = readCustomForm();
    if (!cp.models.length) return cpMessage('llm-test bad', '请先填写至少一个模型名。');
    btn.disabled = true;
    cpMessage('llm-test', `测试中（模型 ${cp.models[0]}）……`);
    try {
      const res = await LLM.testConnection({ config: LLM.customProviderConfig(cp, cp.models[0], Number($('llm-timeout').value) * 1000 || undefined) });
      cpMessage(res.ok ? 'llm-test ok' : 'llm-test bad', res.ok ? `连接成功（${res.ms} ms），模型 ${cp.models[0]} 回复：${res.reply}` : `连接失败：${res.error}`);
    } finally {
      btn.disabled = false;
    }
  }

  function bindLlmSettings() {
    const panel = $('llm-panel');
    const provider = $('llm-provider');
    $('llm-cp-format').replaceChildren(...LLM.FORMATS.map(f => el('option', { value: f.id, text: f.label })));
    $('llm-cp-format').addEventListener('change', updateCpPlaceholders);
    let lastProvider = 'ollama';
    provider.addEventListener('focus', () => { lastProvider = provider.value; });
    provider.addEventListener('change', () => {
      if (provider.value === NEW_CP) {
        provider.value = lastProvider;
        openCustomEditor(null, lastProvider);
        return;
      }
      const cp = draftCustom(provider.value);
      if (cp) {
        $('llm-model').value = cp.models[0] || '';
      } else {
        const p = LLM.providerById(provider.value);
        $('llm-base').value = p.baseUrl;
        $('llm-model').value = p.model;
      }
      lastProvider = provider.value;
      showProviderNote();
      setTestResult({ cls: 'llm-test', text: '' });
    });
    $('llm-cp-edit').addEventListener('click', () => openCustomEditor(provider.value, provider.value));
    $('llm-cp-back').addEventListener('click', () => backToSeatView(null));
    $('llm-cp-done').addEventListener('click', confirmCustom);
    $('llm-cp-delete').addEventListener('click', deleteCustom);
    $('llm-cp-fetch').addEventListener('click', fetchCustomModels);
    $('llm-cp-test').addEventListener('click', testCustom);

    for (const b of panel.querySelectorAll('.llm-tab')) b.addEventListener('click', () => gotoTab(Number(b.dataset.seat)));
    $('btn-llm').addEventListener('click', openLlmPanel);
    $('llm-close-x').addEventListener('click', closeLlmPanel);
    $('llm-cancel').addEventListener('click', closeLlmPanel);
    panel.addEventListener('click', e => { if (e.target === panel) closeLlmPanel(); });

    // 把这一家的配置复制到另外两家（常见用法：三家都用同一个模型）
    $('llm-copy').addEventListener('click', () => {
      if (!llmDraft) return;
      const c = readSeatForm();
      for (const s of LLM.SEATS) if (s !== llmTab) llmDraft.seats[s] = { ...c };
      renderLlmTabs();
      setTestResult({ cls: 'llm-test ok', text: `已把「${UI.SEAT_NAMES[llmTab]}」的配置复制到另外两家，点「保存」后生效。` });
    });

    $('llm-save').addEventListener('click', () => {
      saveSeatForm();
      for (const s of LLM.SEATS) {
        const c = LLM.effectiveConfig(llmDraft.seats[s], llmDraft.custom);
        if (!c.enabled) continue;
        if (!c.model) return showSeatError(s, '启用前请先填写模型名称。');
        if (!/^https?:\/\//i.test(c.baseUrl)) return showSeatError(s, c.custom ? `自定义供应商「${c.label}」还没填接口地址，点「编辑」补上。` : '启用前请先填写接口地址（以 http:// 或 https:// 开头）。');
        if (c.needsKey && !c.apiKey) return showSeatError(s, `这一家选的是「${c.label}」，需要填写 API Key。`);
      }
      llmConfig = LLM.saveConfig(localStorage, llmDraft);
      updateLlmButton();
      closeLlmPanel();
      setStatus(llmSaveSummary());
    });

    $('llm-test').addEventListener('click', async () => {
      const btn = $('llm-test');
      const tab = llmTab;
      const c = LLM.effectiveConfig({ ...readSeatForm(), enabled: true }, llmDraft.custom);
      setTestResult({ cls: 'llm-test', text: '测试中……' });
      btn.disabled = true;
      try {
        const res = await LLM.testConnection({ config: c });
        const state = res.ok
          ? { cls: 'llm-test ok', text: `连接成功（${res.ms} ms），模型回复：${res.reply}` }
          : { cls: 'llm-test bad', text: `连接失败：${res.error}` };
        llmTestState[tab] = state;
        if (tab === llmTab && !$('llm-seat-view').hidden) {
          $('llm-test-result').className = state.cls;
          $('llm-test-result').textContent = state.text;
        }
      } finally {
        btn.disabled = false;
      }
    });
    updateLlmButton();
  }

  function isHumanWaiting() {
    if (round.result) return false;
    if (round.phase === 'claim') return !!round.claimOptions()[HUMAN];
    return round.current === HUMAN;
  }

  document.addEventListener('DOMContentLoaded', () => {
    bindSettings();
    bindLlmSettings();
    bindLogPanel();
    // Esc：先关大模型设置，再关结算窗口（复盘）
    document.addEventListener('keydown', e => {
      if (e.key !== 'Escape') return;
      if (!$('llm-panel').hidden && !$('llm-cp-view').hidden) backToSeatView(null);
      else if (!$('llm-panel').hidden) closeLlmPanel();
      else if (!$('log-panel').hidden) closeLogPanel();
      else if (!$('result').hidden) closeResult();
    });
    newMatch();
  });
})(typeof self !== 'undefined' ? self : globalThis);
