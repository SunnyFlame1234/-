/**
 * 界面渲染：只负责把一局的状态画成 DOM，不改变规则状态。
 * 行牌控制在 main.js。浏览器专用，用普通 <script> 加载（双击 index.html 不能用 ES 模块）。
 */
(function (root) {
  'use strict';
  const Tiles = root.SCTiles;

  /** 座位 0 是人类玩家；seat + 1 是下家（右手边）。 */
  const SEAT_NAMES = ['你', '下家', '对家', '上家'];
  const SUIT_CLASS = { w: 'wan', t: 'tiao', b: 'tong' };

  function el(tag, attrs = {}, ...children) {
    const node = document.createElement(tag);
    for (const [k, v] of Object.entries(attrs)) {
      if (v === undefined || v === null || v === false) continue;
      if (k === 'class') node.className = v;
      else if (k === 'text') node.textContent = v;
      else if (k.startsWith('on')) node.addEventListener(k.slice(2), v);
      else node.setAttribute(k, v === true ? '' : v);
    }
    for (const c of children.flat()) {
      if (c === null || c === undefined || c === false) continue;
      node.append(c instanceof Node ? c : document.createTextNode(String(c)));
    }
    return node;
  }

  /** 牌面用汉字数字，和实物麻将一样上面是数字、下面是花色（参考 3DChinese-Mahjong 的牌面）。 */
  const NUMERALS = ['', '一', '二', '三', '四', '五', '六', '七', '八', '九'];

  /**
   * 一张牌。opts: {ctx, small, back, onclick, highlight, title, isNew}
   * 癞子加金框和角标“癞”；红中（不是癞子时）下方注明代哪张牌。
   * 推荐的牌（highlight）不只靠颜色区分：抬高、浅粉底、双圈、上方“推荐”标签，见 style.css。
   */
  function tile(t, opts = {}) {
    if (opts.back) return el('span', { class: 'tile back' + (opts.small ? ' small' : '') });
    const ctx = opts.ctx;
    const isZ = t === Tiles.ZHONG;
    const joker = !!(ctx && Tiles.isJoker(t, ctx));
    const cls = ['tile', isZ ? 'zhong' : SUIT_CLASS[Tiles.suitOf(t)]];
    if (opts.small) cls.push('small');
    if (joker) cls.push('joker');
    if (opts.highlight) cls.push('recommend');
    if (opts.isNew) cls.push('new');
    if (opts.onclick) cls.push('clickable');
    let sub = isZ ? '' : Tiles.SUIT_NAMES[Tiles.suitOf(t)];
    if (isZ && ctx && !joker) sub = '=' + Tiles.tileName(ctx.joker);
    const title = opts.title || Tiles.tileName(t) + (joker ? '（癞子）' : '') + (opts.highlight ? '（推荐打出）' : '');
    const tag = opts.onclick ? 'button' : 'span';
    return el(tag, { class: cls.join(' '), title, 'aria-label': title, onclick: opts.onclick, type: opts.onclick ? 'button' : undefined },
      el('span', { class: 'face', text: isZ ? '中' : NUMERALS[Tiles.valueOf(t)] }),
      sub ? el('span', { class: 'sub', text: sub }) : null,
      joker ? el('span', { class: 'joker-tag', text: '癞' }) : null);
  }

  /** 提示框里“推荐打出”那一行：直接画出推荐的牌，不用对照文字去手牌里找。 */
  function hintPick(tiles, ctx) {
    return el('div', { class: 'hint-pick' },
      el('span', { class: 'hint-pick-label', text: '推荐打出' }),
      tiles.map(t => tile(t, { ctx, small: true })));
  }

  function sortHand(hand, ctx) {
    const order = t => (Tiles.isJoker(t, ctx) ? -1 : t === Tiles.ZHONG ? 27 : Tiles.faceIndex(t));
    return hand.slice().sort((a, b) => order(a) - order(b));
  }

  function meldView(m, ctx) {
    const tiles = m.tiles || [m.tile, m.tile, m.tile, m.tile];
    const label = m.fourJoker ? '4 癞子杠' : m.kind === 'pung' ? '碰' : m.added ? '补杠' : m.concealed ? '暗杠' : '明杠';
    return el('span', { class: 'meld' },
      el('span', { class: 'meld-label', text: label }),
      tiles.map((t, i) => tile(t, { ctx, small: true, back: m.concealed && !m.fourJoker && (i === 0 || i === 3) })));
  }

  function tileList(tiles, ctx) {
    return tiles.map(t => Tiles.tileName(t) + (ctx && Tiles.isJoker(t, ctx) ? '(癞)' : '')).join(' ');
  }

  /** 一条事件的文字。 */
  function eventText(e, round) {
    const n = s => SEAT_NAMES[s];
    const name = t => Tiles.tileName(t);
    switch (e.type) {
      case 'setup':
        return `庄家 ${n(e.dealer)} 掷骰子 ${e.dice[0]}、${e.dice[1]}（和 ${e.dice[0] + e.dice[1]}），从庄家的${e.startWallName}（${n(e.startWallSeat)}）牌墙起牌，顺时针留 ${e.skipStacks} 墩。翻开 ${name(e.indicator.tile)}，癞子是 ${name(e.indicator.joker)}。`;
      case 'draw':
        if (e.source === 'replacement') return `${n(e.seat)}杠后掷骰子 ${e.dice[0]}、${e.dice[1]}，从末尾倒数第 ${e.countFromTail} 墩补牌${e.seat === 0 ? '：' + name(e.tile) : ''}`;
        return null; // 正常摸牌不刷屏
      case 'discard': return `${n(e.seat)}打出 ${name(e.tile)}`;
      case 'pung': return `${n(e.seat)}碰 ${n(e.from)}的 ${name(e.tile)}`;
      case 'kong': return `${n(e.seat)}明杠 ${n(e.from)}的 ${name(e.tile)}`;
      case 'concealedKong': return `${n(e.seat)}暗杠${e.seat === 0 ? ' ' + name(e.tile) : ''}`;
      case 'addKong': return `${n(e.seat)}补杠 ${name(e.tile)}`;
      case 'replacementSkipped':
        return `${n(e.seat)}杠后掷骰子 ${e.dice[0]}、${e.dice[1]}（和 ${e.dice[0] + e.dice[1]}），牌墙只剩 ${e.liveStacks} 墩，不补牌也不出牌，轮到下家`;
      case 'fourJokerKong':
        return `${n(e.seat)}发动 4 癞子杠，取${e.layer === 'top' ? '上' : '下'}层 ${e.tiles.length} 张：${tileList(e.tiles, round.ctx)}`;
      // 结束事件是 {type: 'end', ...result}，type 被结果覆盖成 'win' 或 'drawn'。
      case 'win': return `${n(e.winner)}自摸 ${name(e.winTile)}，${e.score.payText}`;
      case 'drawn': return `流局：${e.message}`;
      default: return null;
    }
  }

  /** 最近一次杠后补牌的骰子（说明书：开杠后直接掷骰子，从牌堆倒着按点数拿牌）。本局还没有杠过就不显示。 */
  function kongDiceLine(round) {
    const e = round.events.slice().reverse().find(x =>
      (x.type === 'draw' && x.source === 'replacement') || x.type === 'replacementSkipped');
    if (!e) return null;
    const sum = e.dice[0] + e.dice[1];
    const rest = e.type === 'replacementSkipped'
      ? `（和 ${sum}）牌墙只剩 ${e.liveStacks} 墩，${SEAT_NAMES[e.seat]}不补牌、跳过`
      : ` → ${SEAT_NAMES[e.seat]}从末尾倒数第 ${e.countFromTail} 墩补牌`;
    return el('div', {}, '杠后骰子 ', el('b', { class: 'dice', text: `${e.dice[0]} · ${e.dice[1]}` }), rest);
  }

  function renderInfo(round, match, root) {
    const s = round.setup;
    root.replaceChildren(
      el('div', {}, `第 ${match.rounds.length} 局 · 庄家 `, el('b', { text: SEAT_NAMES[round.dealer] }), `（第 ${round.dealerStreak} 庄）`),
      el('div', {}, `骰子 `, el('b', { class: 'dice', text: `${s.dice[0]} · ${s.dice[1]}` }),
        ` → 从${SEAT_NAMES[s.startWallSeat]}的牌墙起牌，留 ${s.skipStacks} 墩`),
      el('div', {}, '翻开 ', tile(s.indicator.tile, { small: true }), ' 癞子 ', tile(round.ctx.joker, { small: true, ctx: round.ctx }),
        round.ctx.joker === Tiles.ZHONG ? '' : `，红中当 ${Tiles.tileName(round.ctx.joker)} 用（不是癞子）`),
      kongDiceLine(round),
      el('div', {}, `牌墙剩 `, el('b', { text: round.wall.remaining }), ' 张'),
      el('div', { class: 'scores' }, '累计分：', SEAT_NAMES.map((name, i) =>
        el('span', { class: 'score' + (match.scores[i] < 0 ? ' neg' : '') }, `${name} ${match.scores[i]}`))),
    );
  }

  /**
   * 四面牌墙，画在牌桌中央四周：roots[seat] 是这一家面前那面墙的容器。
   * 每墩画成上下两张扣着的牌背，摸一张少一张；翻开的指示牌正面朝上；
   * 下一张要摸的墩金色高亮，开局起牌处有小圆点，末尾虚线框，杠后补牌刚取走的墩橙色闪烁。
   * 墩的排列方向由 CSS 决定：抓牌顺时针，屏幕上是 下→左→上→右。
   */
  function renderWalls(round, roots) {
    const snap = round.wall.snapshot();
    snap.forEach((stacks, seat) => {
      const root = roots[seat];
      if (!root) return;
      root.title = `${SEAT_NAMES[seat]}面前的牌墙`;
      root.replaceChildren(...stacks.map(st => {
        const n = (st.top !== null) + (st.bottom !== null);
        const cls = ['stack', 'h' + n];
        const notes = [`${n} 张`];
        if (st.isNext) { cls.push('next'); notes.push('下一张从这里摸'); }
        if (st.isHead) { cls.push('head'); notes.push('开局起牌处'); }
        if (st.isTail) { cls.push('tail'); notes.push('末尾：杠后补牌从这里倒数'); }
        if (st.justTaken) { cls.push('taken'); notes.push('刚从这里补牌'); }
        const faceUp = st.isIndicator && st.top !== null;
        if (faceUp) notes.push(`指示牌 ${Tiles.tileName(st.top)}`);
        const layer = (which, tileId) => {
          if (tileId === null) return null;
          if (which === 'top' && faceUp) {
            const isZ = tileId === Tiles.ZHONG;
            return el('i', { class: 'lyr top up ' + (isZ ? 'zhong' : SUIT_CLASS[Tiles.suitOf(tileId)]) },
              isZ ? '中' : NUMERALS[Tiles.valueOf(tileId)] + Tiles.SUIT_NAMES[Tiles.suitOf(tileId)]);
          }
          return el('i', { class: 'lyr ' + which });
        };
        return el('span', { class: cls.join(' '), title: notes.join('，') }, layer('bottom', st.bottom), layer('top', st.top));
      }));
    });
  }

  /** 一家的区域：手牌（别人的扣着）、碰杠。弃牌画在牌墙里面这一家面前（#disc0–3），没有就画在座位里。 */
  function renderSeat(round, seat, root, { reveal = false, handNode = null } = {}) {
    const p = round.players[seat];
    const ctx = round.ctx;
    const head = el('div', { class: 'seat-head' },
      el('b', { text: SEAT_NAMES[seat] }),
      round.dealer === seat ? el('span', { class: 'badge dealer', text: '庄' }) : null,
      round.current === seat && !round.result ? el('span', { class: 'badge turn', text: round.phase === 'claim' ? '刚出牌' : '行动中' }) : null);
    const hand = handNode || el('div', { class: 'hand' },
      reveal ? sortHand(p.hand, ctx).map(t => tile(t, { ctx, small: true })) : p.hand.map(() => tile(null, { back: true, small: true })));
    const melds = el('div', { class: 'melds' }, p.melds.map(m => meldView(m, ctx)));
    const last = round.lastDiscard && round.lastDiscard.seat === seat && round.phase === 'claim';
    const discards = el('div', { class: 'discards' }, p.discards.map((t, i) => {
      const node = tile(t, { ctx, small: true });
      if (last && i === p.discards.length - 1) node.classList.add('last');
      return node;
    }));
    const pond = typeof document !== 'undefined' && document.getElementById('disc' + seat);
    if (pond) {
      pond.replaceChildren(...discards.childNodes);
      pond.title = `${SEAT_NAMES[seat]}打出的牌`;
      root.replaceChildren(head, hand, melds);
    } else {
      root.replaceChildren(head, hand, melds, discards);
    }
  }

  function renderLog(round, root) {
    const lines = round.events.map(e => eventText(e, round)).filter(Boolean);
    root.replaceChildren(...lines.map(t => el('div', { text: t })));
    root.scrollTop = root.scrollHeight;
  }

  function pct(x) {
    return x === null ? '—' : (x * 100).toFixed(0) + '%';
  }

  /** 结算面板：胡牌拆法和得分（或流局原因）、分数变化、本局出牌正确率和每一手的推荐与理由。 */
  function renderResult(round, match, summary, root, onNext, totals = null) {
    const r = round.result;
    const ctx = round.ctx;
    const parts = [];
    if (r.type === 'win') {
      parts.push(el('h2', { text: `${SEAT_NAMES[r.winner]}自摸 ${Tiles.tileName(r.winTile)}` }));
      const p = round.players[r.winner];
      parts.push(el('div', { class: 'hand' }, sortHand(p.hand, ctx).map(t => tile(t, { ctx, isNew: t === r.winTile }))),
        el('div', { class: 'melds' }, p.melds.map(m => meldView(m, ctx))));
      if (r.fourJokerKong) parts.push(el('p', { text: `4 癞子杠取出：${tileList(r.drawnTiles, ctx)}` }));
      parts.push(el('p', { text: `拆法：${r.win.name}${r.win.winTileIsJoker ? `（癞子当 ${Tiles.tileName(r.win.winFace)}）` : ''}` }));
      parts.push(el('ul', {}, r.score.log.map(l => el('li', { text: l }))));
    } else {
      parts.push(el('h2', { text: '流局' }), el('p', { text: r.message }));
      if (r.drawnTiles) parts.push(el('p', { text: `4 癞子杠取出：${tileList(r.drawnTiles, ctx)}` }));
    }
    parts.push(el('p', { class: 'deltas' }, '本局：', SEAT_NAMES.map((n, i) =>
      el('span', { class: 'score' + (r.deltas[i] < 0 ? ' neg' : '') }, `${n} ${r.deltas[i] > 0 ? '+' : ''}${r.deltas[i]}`))));
    parts.push(el('p', {}, `下一局庄家：${SEAT_NAMES[match.dealer]}（第 ${match.dealerStreak} 庄）`));

    parts.push(el('h3', { text: `出牌正确率：${summary.correct} / ${summary.total}（${pct(summary.accuracy)}）` }));
    if (totals) {
      parts.push(el('p', { text: `本次对局累计（${totals.rounds} 局）：${totals.correct} / ${totals.total}（${pct(totals.total ? totals.correct / totals.total : null)}）` }));
    }
    if (summary.entries.length) {
      parts.push(el('table', { class: 'review' },
        el('thead', {}, el('tr', {}, ['#', '你打', '推荐', '', '理由'].map(h => el('th', { text: h })))),
        el('tbody', {}, summary.entries.map(e => el('tr', { class: e.correct ? 'ok' : 'bad' },
          el('td', { text: e.index }),
          el('td', {}, tile(e.chosen, { ctx, small: true })),
          el('td', {}, e.acceptable.map(t => tile(t, { ctx, small: true }))),
          el('td', { text: e.correct ? '✓' : '✗' }),
          el('td', { text: e.reason }))))));
    }
    const d = summary.decisions;
    if (d) {
      parts.push(el('h3', { text: `碰杠/自摸决策正确率：${d.correct} / ${d.total}（${pct(d.accuracy)}）` }));
      if (totals) {
        parts.push(el('p', { text: `本次对局累计：${totals.decisionCorrect} / ${totals.decisionTotal}（${pct(totals.decisionTotal ? totals.decisionCorrect / totals.decisionTotal : null)}）` }));
      }
      if (d.entries.length) {
        parts.push(el('table', { class: 'review' },
          el('thead', {}, el('tr', {}, ['#', '你的决定', '推荐', '', '理由'].map(h => el('th', { text: h })))),
          el('tbody', {}, d.entries.map(e => el('tr', { class: e.correct ? 'ok' : 'bad' },
            el('td', { text: e.index }),
            el('td', { text: e.chosen }),
            el('td', { text: e.recommended }),
            el('td', { text: e.correct ? '✓' : '✗' }),
            el('td', { text: e.reason }))))));
      }
    }
    parts.push(el('button', { class: 'primary', type: 'button', onclick: onNext, text: '下一局' }));
    root.replaceChildren(...parts);
    root.hidden = false;
  }

  root.SCUI = { SEAT_NAMES, el, tile, hintPick, sortHand, meldView, eventText, renderInfo, renderWalls, renderSeat, renderLog, renderResult, pct };
})(typeof self !== 'undefined' ? self : globalThis);
