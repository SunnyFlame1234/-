/**
 * 启动和行牌控制：人类玩家坐座位 0，另外三家是 AI。
 * 每次状态变化后调用 step()：轮到 AI 就延时替它行动，轮到人类就显示可选操作并等待点击。
 */
(function (root) {
  'use strict';
  const { SCTiles: Tiles, SCGame: Game, SCAI: AI, SCTrainer: { Trainer }, SCUI: UI } = root;
  const HUMAN = 0;
  const $ = id => document.getElementById(id);
  const { el } = UI;

  const settings = {
    hint: localStorage.getItem('sc.hint') !== '0',
    reveal: localStorage.getItem('sc.reveal') === '1',
    // 提示词 1224 建议第 5 条：其他玩家每人出牌 5 秒。换了新的存储键，旧版存的 0.6 秒不再生效。
    delay: Number(localStorage.getItem('sc.aiDelay') || 5000),
  };
  /** 别人打出牌后等 AI 决定碰杠的时间。只是给人看清刚打出的牌，不算进每手的 5 秒。 */
  const CLAIM_DELAY = 500;

  let match;
  let round;
  let trainer;
  let timer = null;
  let ticker = null;
  let settled = false;
  /** 整场对局累计的出牌正确率（每局的 Trainer 只管本局）。 */
  const emptyTotals = () => ({ rounds: 0, correct: 0, total: 0, decisionCorrect: 0, decisionTotal: 0 });
  let totals = emptyTotals();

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
    $('result').hidden = true;
    step();
  }

  function stopTimers() {
    clearTimeout(timer);
    clearInterval(ticker);
    timer = ticker = null;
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

  /** 执行一个会改变局面的操作，然后继续行牌。规则层报错时显示出来，不让界面卡住。 */
  function act(fn) {
    try {
      fn();
    } catch (err) {
      console.error(err);
      setStatus('出错：' + err.message, true);
      return;
    }
    step();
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
        render();
      }
      setStatus(round.result.type === 'win' ? '本局结束' : '流局');
      UI.renderResult(round, match, trainer.summary(), $('result'), newRound, totals);
      return;
    }
    if (round.phase === 'claim') {
      const opts = round.claimOptions();
      if (opts[HUMAN]) return showClaim(opts[HUMAN]);
      setStatus(`${UI.SEAT_NAMES[round.lastDiscard.seat]}打出 ${Tiles.tileName(round.lastDiscard.tile)}，等待碰杠……`);
      return later(() => round.resolveClaims(AI.claimChoices(round, [HUMAN])), CLAIM_DELAY);
    }
    if (round.current === HUMAN) return showTurn();
    later(() => AI.playTurn(round, round.current), settings.delay, `${UI.SEAT_NAMES[round.current]}思考中……`);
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
    return el('button', { type: 'button', class: cls, onclick, text });
  }

  function showHint(lines) {
    if (!settings.hint) return;
    $('hint').replaceChildren(...lines.map(l => (l instanceof Node ? l : el('div', { text: l }))));
    $('hint').hidden = false;
  }

  function turnActionText(a) {
    const name = t => Tiles.tileName(t);
    if (a.type === 'win') return '推荐自摸';
    if (a.type === 'fourJokerKong') return `推荐发动 4 癞子杠（8 张里摸到能胡的牌的概率约 ${UI.pct(a.decision.probability)}，超过 50% 就冲刺 ×8）`;
    if (a.type === 'addKong') return `推荐补杠 ${name(a.key)}`;
    if (a.type === 'concealedKong') return `推荐暗杠 ${name(a.key)}`;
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
    const choose = c => act(() => {
      const choices = AI.claimChoices(round, [HUMAN]);
      choices[HUMAN] = c;
      trainer.recordDecision(round, { type: c });
      round.resolveClaims(choices);
    });
    const buttons = [button(`碰 ${Tiles.tileName(tile)}`, () => choose('pung'), 'primary')];
    if (opt.kong) buttons.push(button(`明杠 ${Tiles.tileName(tile)}`, () => choose('kong'), 'primary'));
    buttons.push(button('过', () => choose('pass')));
    $('actions').replaceChildren(...buttons);
    setStatus(`${UI.SEAT_NAMES[seat]}打出 ${Tiles.tileName(tile)}：可以${opt.kong ? '碰或明杠' : '碰'}（不能吃，不能点炮）`);
    const c = AI.chooseClaim(round, HUMAN);
    showHint([`推荐：${{ pung: '碰', kong: '明杠', pass: '过' }[c]}（${c === 'pass' ? '碰杠后向听数不会变好' : '碰杠后向听数变少或不变差'}）`]);
  }

  // ---------- 设置 ----------

  function bindSettings() {
    const hint = $('opt-hint');
    const reveal = $('opt-reveal');
    const delay = $('opt-delay');
    hint.checked = settings.hint;
    reveal.checked = settings.reveal;
    delay.value = String(settings.delay);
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
    $('btn-new').addEventListener('click', () => {
      if (confirm('重新开始对局？累计分数会清零。')) newMatch();
    });
  }

  function isHumanWaiting() {
    if (round.result) return false;
    if (round.phase === 'claim') return !!round.claimOptions()[HUMAN];
    return round.current === HUMAN;
  }

  document.addEventListener('DOMContentLoaded', () => {
    bindSettings();
    newMatch();
  });
})(typeof self !== 'undefined' ? self : globalThis);
