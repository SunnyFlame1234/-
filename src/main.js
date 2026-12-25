/**
 * 启动和行牌控制：人类玩家坐座位 0，另外三家是 AI。
 * 每次状态变化后调用 step()：轮到 AI 就延时替它行动，轮到人类就显示可选操作并等待点击。
 */
(function (root) {
  'use strict';
  const { SCTiles: Tiles, SCGame: Game, SCAI: AI, SCTrainer: { Trainer }, SCUI: UI, SCAudio: Sound, SCLLM: LLM } = root;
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
        render();
      }
      setStatus(round.result.type === 'win' ? '本局结束' : '流局');
      totals.history = history;
      totals.clearHistory = clearHistory;
      if (reviewing) return showReview();
      UI.renderResult(round, match, trainer.summary(), $('result'), newRound, totals, closeResult);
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
    return AI.playTurn(r, seat);
  }

  /**
   * 给大模型的「本地算法分析」：本地 AI 精确算好的推荐和前几个候选（向听数、有效进张）。
   * 大模型在这个基础上判断，牌效率不会出低级错误；它主要负责读牌、防守和碰杠取舍。
   */
  function llmAdvice(r, seat) {
    const lines = [];
    if (r.phase === 'turn') {
      const a = AI.chooseTurnAction(r, seat);
      if (a.type === 'win') return ['推荐：自摸。能胡就胡，除非 4 癞子杠的期望更高。'];
      if (a.type === 'fourJokerKong') return [`推荐：发动 4 癞子杠（8 张里有能胡的牌的概率约 ${Math.round(a.decision.probability * 100)}%，超过 50% 就冲刺 ×8）。`];
      if (a.type === 'addKong') return [a.kongReady
        ? `推荐：补杠 ${Tiles.tileName(a.key)}（杠完就听牌，补牌有机会杠上开花 ×4）。`
        : `推荐：补杠 ${Tiles.tileName(a.key)}（牌墙只剩 ${r.wall.remaining} 张，抓紧开杠）。`];
      if (a.type === 'concealedKong') return [a.kongReady
        ? `推荐：暗杠 ${Tiles.tileName(a.key)}（杠完就听牌，补牌有机会杠上开花 ×4）。`
        : `推荐：暗杠 ${Tiles.tileName(a.key)}（杠后向听数不比打出最好的牌差；牌墙只剩 ${r.wall.remaining} 张，抓紧开杠）。`];
      const best = a.analysis[0];
      const good = a.analysis.filter(e => AI.sameQuality(e, best));
      // 经验第 1 条：现在开杠还没听牌 → 先留着，等听牌再杠（杠上开花）。
      if (a.holdKong) lines.push(`先不杠 ${Tiles.tileName(a.holdKong.key)}：现在${a.holdKong.type === 'addKong' ? '补杠' : '暗杠'}还没听牌，先留着等听牌再杠（追求杠上开花 ×4 / ×8 / ×12）。`);
      lines.push(`推荐打：${good.map(e => `${Tiles.tileName(e.tile)}（${AI.describe(e)}）`).join('；')}。这些打出后效果一样好。`);
      for (const e of a.analysis.slice(good.length, good.length + 3)) lines.push(e.text);
      return lines;
    }
    const c = AI.chooseClaim(r, seat);
    return [`推荐：${claimAdvice(r, seat)}。`];
  }

  /**
   * 别人出牌后「碰 / 明杠 / 过」的推荐说法。
   * 经验第 1 条：手里有一刻、别人打出第 4 张但杠完还没听牌时，推荐先碰，把第 4 张留着等听牌再补杠。
   */
  function claimAdvice(r, seat) {
    const c = AI.chooseClaim(r, seat);
    const opt = r.claimOptions()[seat] || {};
    if (c === 'pung') return opt.kong ? '碰（先不杠：把第 4 张留在手里，等听牌再补杠，追求杠上开花）' : '碰（碰后向听数变少或不变差）';
    if (c === 'kong') return '明杠（杠完补一张，有机会杠上开花）';
    return '过（碰杠后向听数不会变好）';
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
    if (res.ok) {
      r.events.push({ type: 'llm', seat, ok: true, action: res.action, ms: res.ms, text: llmDecisionText(r, seat, res) });
      try {
        LLM.applyTurnAction(r, seat, res.action);
        return;
      } catch (err) {
        r.events.push({ type: 'llm', seat, ok: false, ms: res.ms, text: `${UI.SEAT_NAMES[seat]}大模型选的操作执行失败（${err.message}），改用本地 AI` });
      }
    } else {
      r.events.push({ type: 'llm', seat, ok: false, ms: res.ms, text: `${UI.SEAT_NAMES[seat]}大模型调用失败（${res.error}），改用本地 AI` });
    }
    AI.playTurn(r, seat);
  }

  /** 别人出牌后、没有人类选项时：替有碰杠选项的 AI 座位做决定（大模型或本地），再结算。 */
  function resolveAiClaims() {
    const r = round;
    const needsLlm = aiClaimSeats(r).some(s => llmSeat(s).enabled);
    if (!needsLlm) return r.resolveClaims(AI.claimChoices(r, [HUMAN]));
    return (async () => {
      const choices = await collectClaimChoices(r);
      if (r !== round || r.result) return;
      const from = r.events.length;
      r.resolveClaims(choices);
      finishAct(r, from);
    })();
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
    for (const { s, res } of results) {
      if (res.ok) {
        r.events.push({ type: 'llm', seat: s, ok: true, action: res.action, ms: res.ms, text: llmDecisionText(r, s, res) });
        choices[s] = res.action.type;
      } else {
        r.events.push({ type: 'llm', seat: s, ok: false, ms: res.ms, text: `${UI.SEAT_NAMES[s]}大模型调用失败（${res.error}），改用本地 AI` });
      }
    }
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
    const name = t => Tiles.tileName(t);
    if (a.type === 'win') return '推荐自摸';
    if (a.type === 'fourJokerKong') return `推荐发动 4 癞子杠（8 张里摸到能胡的牌的概率约 ${UI.pct(a.decision.probability)}，超过 50% 就冲刺 ×8）`;
    if (a.type === 'addKong') return a.kongReady ? `推荐补杠 ${name(a.key)}（杠完就听牌，补牌有机会杠上开花）` : `推荐补杠 ${name(a.key)}（牌墙所剩不多，抓紧开杠）`;
    if (a.type === 'concealedKong') return a.kongReady ? `推荐暗杠 ${name(a.key)}（杠完就听牌，补牌有机会杠上开花）` : `推荐暗杠 ${name(a.key)}（杠后不会变慢；牌墙所剩不多，抓紧开杠）`;
    if (a.type === 'discard' && a.holdKong) return `推荐先不杠 ${name(a.holdKong.key)}：现在杠了还没听牌，先留着，等听牌再杠（追求杠上开花）`;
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
    // Esc：先关大模型设置，再关结算窗口（复盘）
    document.addEventListener('keydown', e => {
      if (e.key !== 'Escape') return;
      if (!$('llm-panel').hidden && !$('llm-cp-view').hidden) backToSeatView(null);
      else if (!$('llm-panel').hidden) closeLlmPanel();
      else if (!$('result').hidden) closeResult();
    });
    newMatch();
  });
})(typeof self !== 'undefined' ? self : globalThis);
