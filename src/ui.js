/**
 * 界面渲染：只负责把一局的状态画成 DOM，不改变规则状态。
 * 行牌控制在 main.js。浏览器专用，用普通 <script> 加载（双击 index.html 不能用 ES 模块）。
 *
 * 深化版（2026-12-24）：对外 API 与旧版完全一致（SCUI 的 13 个成员），
 * 只重写 DOM 结构与类名，规则层（tiles / wall / winCheck / scoring / game / ai / trainer）不动。
 * 主题「徽韵」：徽墨底、舒席（竹编）绿呢桌面、象牙牌面、墨玉牌背、鎏金点缀。
 */
(function (root) {
  'use strict';
  const Tiles = root.SCTiles;

  /** 座位 0 是人类玩家；seat + 1 是下家（右手边）。 */
  const SEAT_NAMES = ['你', '下家', '对家', '上家'];
  /** 头像里的单字，避免只靠名字区分四家。 */
  const SEAT_GLYPHS = ['我', '下', '对', '上'];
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

  /**
   * 图形化牌面（Q2 已确认）：
   *   万子 = 汉字数字 +「萬」；筒子 = 圆点阵；条子 = 竹节阵（1 条画幺鸡）；红中 = 朱印「中」。
   *   第 8 轮起筒 / 条的点数与配色按真牌重排（见下方 DOT_LAYOUT / BAMBOO_LAYOUT）。
   * 全部纯 CSS 画，不引入图片；尺寸由 style.css 的 --tw / --th 驱动，缩放时等比。
   */
  const NUMERALS = ['', '一', '二', '三', '四', '五', '六', '七', '八', '九'];

  /**
   * 第 8 轮：筒子 / 条子的点数排列与配色改按真牌重排
   * （对照中文维基「麻雀牌」标准牌图 MJt6/7/8 与实物比例，见 docs/UI深化设计.md 4.3）。
   * 坐标：x = 0–100（牌面宽度的 %），y = 0–140（与 x 同单位的纵向坐标，牌面高宽比约 1.40）；
   * 元件尺寸单位 c = 牌面宽度的 1%（CSS cqw），换牌尺寸时整张牌面等比缩放。
   */
  const FACE_H = 140;

  /**
   * 筒子圆点：d = 圆点直径（c）；items = [x, y, 色 b 蓝 / g 绿 / r 红, 附加类]。
   * 1 大同心圆；2 上绿下蓝；3 蓝红绿斜线；4 两蓝两绿对角；5 四角 + 红心；
   * 6 上 2 绿 + 下 4 红；7 上 3 绿斜线 + 下 4 红；8 两列四排全蓝；9 蓝 / 红 / 绿三行。
   */
  const DOT_LAYOUT = {
    1: { d: 86, items: [[50, 70, 'b', 'big']] },
    2: { d: 26, items: [[50, 34, 'g'], [50, 106, 'b']] },
    3: { d: 24, items: [[24, 26, 'b'], [50, 70, 'r'], [76, 114, 'g']] },
    4: { d: 26, items: [[26, 32, 'b'], [74, 32, 'g'], [26, 108, 'g'], [74, 108, 'b']] },
    5: { d: 26, items: [[26, 32, 'b'], [74, 32, 'g'], [50, 70, 'r'], [26, 108, 'g'], [74, 108, 'b']] },
    6: { d: 26, items: [[32, 26, 'g'], [68, 26, 'g'], [32, 84, 'r'], [68, 84, 'r'], [32, 114, 'r'], [68, 114, 'r']] },
    7: { d: 26, items: [[22, 22, 'g'], [49, 40, 'g'], [76, 58, 'g'], [32, 87, 'r'], [68, 87, 'r'], [32, 117, 'r'], [68, 117, 'r']] },
    8: { d: 26, items: [[33, 22, 'b'], [67, 22, 'b'], [33, 54, 'b'], [67, 54, 'b'], [33, 86, 'b'], [67, 86, 'b'], [33, 118, 'b'], [67, 118, 'b']] },
    9: { d: 21, items: [[22, 26, 'b'], [50, 26, 'b'], [78, 26, 'b'], [22, 70, 'r'], [50, 70, 'r'], [78, 70, 'r'], [22, 114, 'g'], [50, 114, 'g'], [78, 114, 'g']] },
  };

  /**
   * 条子竹节：w / h = 竹节宽高（c）；items = [x, y, 旋转角°, 色 g 绿 / r 红]。
   * 2 / 4 四角；3 上一下二；5 四角 + 红心；6 上三下三；7 上 1 红 + 中 3 + 下 3；
   * 8 上半「倒 M」（竖、\、/、竖）+ 下半「M」（竖、/、\、竖）；9 中列红。1 条另画幺鸡。
   */
  const BAMBOO_LAYOUT = {
    2: { w: 18, h: 58, items: [[50, 34], [50, 106]] },
    3: { w: 17, h: 50, items: [[50, 33], [27, 98], [73, 98]] },
    4: { w: 17, h: 50, items: [[26, 33], [74, 33], [26, 107], [74, 107]] },
    5: { w: 15, h: 46, items: [[20, 34], [80, 34], [50, 70, 0, 'r'], [20, 106], [80, 106]] },
    6: { w: 16, h: 54, items: [[18, 34], [50, 34], [82, 34], [18, 106], [50, 106], [82, 106]] },
    7: { w: 14, h: 40, items: [[50, 24, 0, 'r'], [16, 70], [50, 70], [84, 70], [16, 114], [50, 114], [84, 114]] },
    8: {
      w: 12, h: 58, items: [
        // 上半「倒 M」＝W 形：左竖 + 左斜 \ + 右斜 / + 右竖
        [12, 35, 0], [36.5, 36, -24], [63.5, 36, 24], [88, 35, 0],
        // 下半「M」形：左竖 + 左斜 / + 右斜 \ + 右竖
        [12, 105, 0], [36.5, 104, 24], [63.5, 104, -24], [88, 105, 0],
      ],
    },
    9: { w: 13, h: 42, items: [[16, 24], [50, 24, 0, 'r'], [84, 24], [16, 70], [50, 70, 0, 'r'], [84, 70], [16, 114], [50, 114, 0, 'r'], [84, 114]] },
  };

  /** 筒子牌面：按 DOT_LAYOUT 绝对定位铺圆点。 */
  function dotFace(v) {
    const L = DOT_LAYOUT[v];
    return el('span', { class: 'face face-dots', 'data-v': String(v) },
      L.items.map(([x, y, tone, extra]) => el('i', {
        class: 'dot' + (tone === 'r' ? ' red' : tone === 'g' ? ' green' : '') + (extra ? ' ' + extra : ''),
        style: `--x:${x};--y:${+(y / FACE_H * 100).toFixed(2)};--d:${L.d}`,
      })));
  }

  /** 条子牌面（2–9 条）：按 BAMBOO_LAYOUT 绝对定位铺竹节，--rot 为竹节旋转角。 */
  function bambooFace(v) {
    const L = BAMBOO_LAYOUT[v];
    return el('span', { class: 'face face-bamboo', 'data-v': String(v) },
      L.items.map(([x, y, rot, tone]) => el('i', {
        class: 'stick' + (tone === 'r' ? ' red' : ''),
        style: `--x:${x};--y:${+(y / FACE_H * 100).toFixed(2)};--w:${L.w};--h:${L.h};--rot:${rot || 0}`,
      })));
  }

  /** 1 条：幺鸡（一只简化的鸟，纯 CSS 形状）。 */
  function birdFace() {
    return el('span', { class: 'face face-bamboo bird-face', 'data-v': '1' },
      el('i', { class: 'bird' },
        el('b', { class: 'b-tail' }), el('b', { class: 'b-body' }), el('b', { class: 'b-wing' }),
        el('b', { class: 'b-head' }), el('b', { class: 'b-eye' }), el('b', { class: 'b-beak' })));
  }

  function graphicalFace(t) {
    if (t === Tiles.ZHONG) return el('span', { class: 'face face-zhong' }, el('b', { class: 'zhong-char', text: '中' }));
    const s = Tiles.suitOf(t);
    const v = Tiles.valueOf(t);
    if (s === 'w') return [el('span', { class: 'face face-num', text: NUMERALS[v] }), el('span', { class: 'sub sub-wan', text: '萬' })];
    if (s === 'b') return dotFace(v);
    return v === 1 ? birdFace() : bambooFace(v);
  }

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
    const subZ = isZ && ctx && !joker ? '=' + Tiles.tileName(ctx.joker) : '';
    const title = opts.title || Tiles.tileName(t) + (joker ? '（癞子）' : '') + (opts.highlight ? '（推荐打出）' : '');
    const tag = opts.onclick ? 'button' : 'span';
    return el(tag, { class: cls.join(' '), title, 'aria-label': title, onclick: opts.onclick, type: opts.onclick ? 'button' : undefined },
      graphicalFace(t),
      subZ ? el('span', { class: 'sub sub-zhong', text: subZ }) : null,
      joker ? el('span', { class: 'joker-tag', text: '癞' }) : null);
  }

  /** 一颗骰子：九宫格点位，CSS 按 data-v 只显示对应的点。 */
  function die(v) {
    return el('span', { class: 'die', 'data-v': String(v), title: `${v} 点`, 'aria-label': `${v} 点` },
      [0, 0, 0, 0, 0, 0, 0, 0, 0].map(() => el('i')));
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
      el('span', { class: 'meld-tiles' }, tiles.map((t, i) =>
        tile(t, { ctx, small: true, back: m.concealed && !m.fourJoker && (i === 0 || i === 3) }))));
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
      // 大模型的决定由 main.js 生成文字（成功：下家（大模型）决定：打出 5万；失败：下家大模型调用失败（…），改用本地 AI）。
      case 'llm': return e.text;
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
    return el('div', { class: 'info-row info-kong-row' },
      el('span', { class: 'info-label', text: '杠后骰子' }),
      die(e.dice[0]), die(e.dice[1]),
      el('span', { class: 'info-note', text: rest }));
  }

  /** 牌池中央的局面信息：局数/庄家、起牌骰子、癞子、杠后骰子、牌墙余量、累计分。 */
  function renderInfo(round, match, root) {
    const s = round.setup;
    const remainPct = Math.max(0, Math.min(100, Math.round(round.wall.remaining / 112 * 100)));
    // replaceChildren 会把 null 当成文字 "null" 显示；本局没杠过时 kongDiceLine 返回 null，要先滤掉。
    root.replaceChildren(...[
      el('div', { class: 'info-head' },
        el('span', { class: 'info-round', text: `第 ${match.rounds.length} 局` }),
        el('span', { class: 'info-dealer' }, '庄家 ', el('b', { text: SEAT_NAMES[round.dealer] }), ` · 第 ${round.dealerStreak} 庄`)),
      el('div', { class: 'info-row info-dice-row' },
        el('span', { class: 'info-label', text: '起牌骰子' }),
        die(s.dice[0]), die(s.dice[1]),
        el('span', { class: 'info-note', text: `→ 从${SEAT_NAMES[s.startWallSeat]}牌墙起 · 留 ${s.skipStacks} 墩` })),
      el('div', { class: 'info-row info-joker-row' },
        el('span', { class: 'info-label', text: '翻开' }),
        tile(s.indicator.tile, { ctx: round.ctx, small: true }),
        el('span', { class: 'info-arrow', text: '→' }),
        el('span', { class: 'info-label info-label-joker', text: '癞子' }),
        tile(round.ctx.joker, { ctx: round.ctx, small: true }),
        round.ctx.joker === Tiles.ZHONG ? null : el('span', { class: 'info-note', text: `红中当 ${Tiles.tileName(round.ctx.joker)} 用` })),
      kongDiceLine(round),
      el('div', { class: 'info-wall' },
        el('span', { class: 'info-label', text: '牌墙剩' }),
        el('b', { class: 'info-wall-num', text: round.wall.remaining }),
        el('span', { class: 'info-wall-unit', text: '张' }),
        el('span', { class: 'wall-gauge', title: '牌墙余量' }, el('i', { style: `width:${remainPct}%` }))),
      el('div', { class: 'scores' }, SEAT_NAMES.map((name, i) =>
        el('span', { class: 'score' + (match.scores[i] < 0 ? ' neg' : match.scores[i] > 0 ? ' pos' : '') },
          el('span', { class: 'score-name', text: name }),
          el('span', { class: 'score-val', text: (match.scores[i] > 0 ? '+' : '') + match.scores[i] })))),
    ].filter(Boolean));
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
    const isTurn = round.current === seat && !round.result;
    if (root && root.classList) {
      root.classList.toggle('is-turn', isTurn);
      root.classList.toggle('is-dealer', round.dealer === seat);
      root.classList.toggle('is-claim', isTurn && round.phase === 'claim');
    }
    const head = el('div', { class: 'seat-head' },
      el('span', { class: 'avatar', 'aria-hidden': 'true', text: SEAT_GLYPHS[seat] }),
      el('span', { class: 'seat-name', text: SEAT_NAMES[seat] }),
      round.dealer === seat ? el('span', { class: 'badge dealer', text: '庄' }) : null,
      isTurn ? el('span', { class: 'badge turn', text: round.phase === 'claim' ? '刚出牌' : '行动中' }) : null);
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
    root.replaceChildren(...lines.map((t, i) => el('div', { class: 'log-line' + (i === lines.length - 1 ? ' latest' : ''), text: t })));
    root.scrollTop = root.scrollHeight;
  }

  function pct(x) {
    return x === null ? '—' : (x * 100).toFixed(0) + '%';
  }

  /** 准确率统计卡：环形进度 + 分数。 */
  function statCard(label, correct, total, accuracy) {
    const p = accuracy === null ? 0 : Math.round(accuracy * 100);
    return el('div', { class: 'stat-card' },
      el('div', { class: 'stat-ring', style: `--p:${p}` }, el('span', { class: 'stat-ring-val', text: pct(accuracy) })),
      el('div', { class: 'stat-text' },
        el('div', { class: 'stat-label', text: label }),
        el('div', { class: 'stat-detail', text: `${correct} / ${total}` })));
  }

  function reviewTable(headers, rows) {
    return el('div', { class: 'review-wrap' },
      el('table', { class: 'review' },
        el('thead', {}, el('tr', {}, headers.map(h => el('th', { text: h })))),
        el('tbody', {}, rows)));
  }

  /* ---------- Q5 训练曲线与常错牌型 ---------- */

  const SVG_NS = 'http://www.w3.org/2000/svg';
  /** 曲线最多取最近 20 局（main.js 里历史最多存 30 局）。 */
  const TREND_ROUNDS = 20;

  /** SVG 元素（HTML 的 el() 只能建 HTML 命名空间的节点）。 */
  function svg(tag, attrs = {}, ...children) {
    const node = document.createElementNS(SVG_NS, tag);
    for (const [k, v] of Object.entries(attrs)) {
      if (v === undefined || v === null || v === false) continue;
      if (k === 'text') node.textContent = v;
      else node.setAttribute(k, v === true ? '' : v);
    }
    for (const c of children.flat()) {
      if (c === null || c === undefined || c === false) continue;
      node.append(c);
    }
    return node;
  }

  /** 从历史里取最近 20 局，整理成画图用的点。 */
  function trendPoints(history) {
    return history.slice(-TREND_ROUNDS).map((h, i) => ({
      seq: typeof h.seq === 'number' ? h.seq : i + 1,
      n: h.n,
      acc: typeof h.acc === 'number' ? h.acc : null,
      dacc: typeof h.dacc === 'number' ? h.dacc : null,
      correct: h.correct, total: h.total,
      dCorrect: h.dCorrect, dTotal: h.dTotal,
    }));
  }

  function average(arr) {
    const xs = arr.filter(v => v !== null && v !== undefined);
    return xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null;
  }

  function trendLabel(pts) {
    const accs = pts.map(p => p.acc).filter(v => v !== null);
    const daccs = pts.map(p => p.dacc).filter(v => v !== null);
    let s = `近 ${pts.length} 局训练曲线：出牌正确率平均 ${pct(average(accs))}`;
    if (accs.length) s += `，从 ${pct(accs[0])} 到 ${pct(accs[accs.length - 1])}`;
    if (daccs.length) s += `；决策正确率平均 ${pct(average(daccs))}`;
    return s;
  }

  /**
   * 折线图：出牌正确率（鎏金实线）+ 决策正确率（米白虚线），Y 轴 0–100%。
   * viewBox 与实际像素 1:1（由 mountTrend 按容器宽度传入 w/h），所以文字不会被拉伸。
   */
  function trendSvg(pts, w, h) {
    const L = 34, R = 12, T = 14, B = 18;
    const iw = Math.max(20, w - L - R);
    const ih = Math.max(16, h - T - B);
    const x = i => (pts.length <= 1 ? L + iw / 2 : L + iw * i / (pts.length - 1));
    const y = v => T + ih * (1 - v);
    const root = svg('svg', {
      class: 'trend-svg', width: w, height: h, viewBox: `0 0 ${w} ${h}`,
      role: 'img', 'aria-label': trendLabel(pts),
    });

    for (const v of [1, 0.5, 0]) {
      root.append(svg('line', { class: 'trend-grid' + (v === 0 ? ' base' : ''), x1: L, x2: w - R, y1: y(v), y2: y(v) }));
      root.append(svg('text', { class: 'trend-axis', x: L - 7, y: y(v) + 3.5, 'text-anchor': 'end', text: Math.round(v * 100) + '%' }));
    }
    const first = pts[0], last = pts[pts.length - 1];
    root.append(svg('text', { class: 'trend-axis', x: x(0), y: h - 4, 'text-anchor': pts.length <= 1 ? 'middle' : 'start', text: '第 ' + first.seq + ' 局' }));
    if (pts.length > 1) {
      root.append(svg('text', { class: 'trend-axis', x: x(pts.length - 1), y: h - 4, 'text-anchor': 'end', text: '第 ' + last.seq + ' 局' }));
    }

    // 折线：遇到 null（这一局没有可统计的手数）断开，不硬连
    const line = (key, cls) => {
      let d = '';
      pts.forEach((p, i) => {
        const v = p[key];
        if (v === null) return;
        const prev = i > 0 ? pts[i - 1][key] : null;
        d += (prev === null ? 'M' : 'L') + x(i).toFixed(1) + ' ' + y(v).toFixed(1) + ' ';
      });
      return svg('path', { class: 'trend-line ' + cls, d: d.trim(), fill: 'none' });
    };
    if (pts.some(p => p.dacc !== null)) root.append(line('dacc', 'dacc'));
    if (pts.some(p => p.acc !== null)) root.append(line('acc', 'acc'));

    // 数据点：悬停出 <title> 提示；决策线与出牌线重合时不再叠一个点
    pts.forEach((p, i) => {
      const tip = `第 ${p.seq} 局（本场第 ${p.n} 局）`
        + (p.acc !== null ? ` · 出牌正确率 ${pct(p.acc)}（${p.correct}/${p.total}）` : '')
        + (p.dacc !== null ? ` · 决策正确率 ${pct(p.dacc)}（${p.dCorrect}/${p.dTotal}）` : '');
      if (p.dacc !== null && p.dacc !== p.acc) {
        root.append(svg('circle', { class: 'trend-dot dacc', cx: x(i).toFixed(1), cy: y(p.dacc).toFixed(1), r: 2.6 }, svg('title', { text: tip })));
      }
      if (p.acc !== null) {
        root.append(svg('circle', { class: 'trend-dot acc', cx: x(i).toFixed(1), cy: y(p.acc).toFixed(1), r: 3.6 }, svg('title', { text: tip })));
      }
    });
    return root;
  }

  /** 把图按容器实际宽度画出来；容器变宽变窄（窗口缩放）时重画。 */
  function mountTrend(plot, pts) {
    let lastW = 0;
    const draw = () => {
      const w = Math.max(240, Math.round(plot.clientWidth || 620));
      if (w === lastW) return;
      lastW = w;
      plot.replaceChildren(trendSvg(pts, w, w < 460 ? 132 : 164));
    };
    draw();
    if (typeof ResizeObserver === 'function') new ResizeObserver(draw).observe(plot);
  }

  /** 常错牌型：按「打出的牌」聚合最近 20 局，打错次数最多（其次错误率最高）的前 3 种。 */
  function mistakeList(history) {
    const map = new Map();
    for (const h of history.slice(-TREND_ROUNDS)) {
      for (const row of h.discards || []) {
        if (!Array.isArray(row)) continue;
        const chosen = row[0], ok = row[1], rec = row[2];
        let m = map.get(chosen);
        if (!m) { m = { tile: chosen, n: 0, wrong: 0, rec: new Map() }; map.set(chosen, m); }
        m.n++;
        if (!ok) {
          m.wrong++;
          if (typeof rec === 'string') m.rec.set(rec, (m.rec.get(rec) || 0) + 1);
        }
      }
    }
    return [...map.values()]
      .filter(m => m.wrong > 0)
      .sort((a, b) => b.wrong - a.wrong || (b.wrong / b.n) - (a.wrong / a.n) || String(a.tile).localeCompare(String(b.tile)))
      .slice(0, 3)
      .map(m => ({
        tile: m.tile, n: m.n, wrong: m.wrong,
        recs: [...m.rec.entries()].sort((a, b) => b[1] - a[1]).slice(0, 2).map(e => e[0]),
      }));
  }

  /** 结算面板里的「训练曲线 + 常错牌型」区块；返回节点与曲线点，等挂到 DOM 后再画图。 */
  function trendSection(history, ctx, onClear) {
    const pts = trendPoints(history);
    const accs = pts.map(p => p.acc).filter(v => v !== null);
    const daccs = pts.map(p => p.dacc).filter(v => v !== null);
    const head = el('div', { class: 'trend-head' },
      el('h3', { class: 'section-title', text: pts.length ? `训练曲线 · 近 ${pts.length} 局` : '训练曲线' }),
      pts.length && typeof onClear === 'function'
        ? el('button', { class: 'link-btn', type: 'button', title: '清空保存在本机浏览器里的训练历史', onclick: onClear, text: '清空历史' })
        : null);
    const node = el('section', { class: 'result-section result-trend' }, head);

    if (!pts.length) {
      node.append(el('p', { class: 'trend-empty', text: '还没有完成的对局。打完一局后，这里会画出你的出牌正确率与决策正确率曲线。' }));
      return { node, pts };
    }

    node.append(el('div', { class: 'trend-plot' }));
    const lastAcc = accs.length ? accs[accs.length - 1] : null;
    node.append(el('div', { class: 'trend-legend' },
      el('span', { class: 'trend-key' }, el('i', { class: 'lg lg-acc', 'aria-hidden': 'true' }), '出牌正确率'),
      daccs.length ? el('span', { class: 'trend-key' }, el('i', { class: 'lg lg-dacc', 'aria-hidden': 'true' }), '决策正确率') : null,
      el('span', { class: 'trend-avg', text: `近 ${pts.length} 局平均：出牌 ${pct(average(accs))}${daccs.length ? ` · 决策 ${pct(average(daccs))}` : ''}${lastAcc !== null ? ` · 最近 ${pct(lastAcc)}` : ''}` })));
    node.append(el('p', { class: 'trend-note', text: '曲线保留最近 20 局，历史存在本机浏览器（最多 30 局），刷新或重新开始对局都不会丢。' }));

    const top = mistakeList(history);
    node.append(el('h3', { class: 'section-title trend-sub', text: '常错牌型 Top 3' }));
    if (!top.length) {
      node.append(el('p', { class: 'trend-empty', text: `近 ${pts.length} 局没有打错的牌，继续保持。` }));
    } else {
      const rows = top.map(m => {
        const recTiles = m.recs.length
          ? m.recs.map(t => tile(t, { ctx, small: true }))
          : [el('span', { class: 'mk-none', text: '—' })];
        return el('tr', {},
          el('td', { class: 'mk-tile' }, tile(m.tile, { ctx, small: true }), el('span', { class: 'mk-name', text: Tiles.tileName(m.tile) })),
          el('td', { text: String(m.n) }),
          el('td', { class: 'mk-wrong', text: String(m.wrong) }),
          el('td', { class: 'mk-rate', text: pct((m.n - m.wrong) / m.n) }),
          el('td', {}, el('span', { class: 'mk-rec' }, recTiles)));
      });
      node.append(el('div', { class: 'mistake-wrap' },
        el('table', { class: 'mistake-table' },
          el('thead', {}, el('tr', {}, ['牌型', '你打过', '打错', '正确率', '当时推荐'].map(h => el('th', { text: h })))),
          el('tbody', {}, rows))));
    }
    return { node, pts };
  }

  /** 结算面板：胡牌拆法和得分（或流局原因）、分数变化、本局出牌正确率和每一手的推荐与理由。 */
  /** 提示词 1227 建议：结算时写下对各家出牌的想法 / 问题 / 建议，随本局记录一起保存、导出。 */
  function noteSection(totals) {
    const n = totals && totals.note;
    if (!n) return null;
    const area = el('textarea', {
      class: 'note-input', id: 'round-note', rows: 3, maxlength: 2000,
      placeholder: '对哪家哪一手出牌有想法、疑问或建议？写在这里，随本局记录一起保存（可留空）',
    });
    area.value = n.get();
    area.addEventListener('input', () => n.set(area.value));
    area.addEventListener('blur', () => n.flush());
    const l = totals.log;
    return el('section', { class: 'result-section result-note' },
      el('h3', { text: '我的想法（记录给开发者分析）' }),
      area,
      l ? el('div', { class: 'note-foot' },
        el('span', { class: 'note-status', id: 'note-status', text: `已记录 ${l.count} / 上限 ${l.cap} 局，其中 ${l.unexported} 局未导出` }),
        el('button', { class: 'secondary', type: 'button', id: 'note-log', onclick: l.onOpen, text: '记录管理 / 导出' })) : null);
  }

  function renderResult(round, match, summary, root, onNext, totals = null, onClose = null) {
    const r = round.result;
    const ctx = round.ctx;
    const hero = [];
    const detail = [];
    const isWin = r.type === 'win';

    if (isWin) {
      const p = round.players[r.winner];
      hero.push(
        el('div', { class: 'hero-kicker', text: r.winner === 0 ? '自摸 · 本局你赢' : '自摸 · 本局结束' }),
        el('h2', { class: 'hero-title' }, `${SEAT_NAMES[r.winner]}自摸 `, el('span', { class: 'hero-tile' }, tile(r.winTile, { ctx, isNew: true }))),
        el('div', { class: 'result-hand' },
          el('div', { class: 'hand' }, sortHand(p.hand, ctx).map(t => tile(t, { ctx, isNew: t === r.winTile }))),
          el('div', { class: 'melds' }, p.melds.map(m => meldView(m, ctx)))),
        el('div', { class: 'win-badge' },
          el('span', { class: 'win-name', text: r.win.name }),
          el('span', { class: 'win-mult', text: `× ${r.score.multiplier}` }),
          el('span', { class: 'win-total', text: `+${r.score.total}` })));
      if (r.fourJokerKong) detail.push(el('p', { class: 'result-line', text: `4 癞子杠取出：${tileList(r.drawnTiles, ctx)}` }));
      detail.push(el('p', { class: 'result-line', text: `拆法：${r.win.name}${r.win.winTileIsJoker ? `（癞子当 ${Tiles.tileName(r.win.winFace)}）` : ''}` }));
      detail.push(el('ul', { class: 'score-log' }, r.score.log.map(l => el('li', { text: l }))));
    } else {
      hero.push(
        el('div', { class: 'hero-kicker', text: '本局结束' }),
        el('h2', { class: 'hero-title', text: '流局' }),
        el('p', { class: 'hero-sub', text: r.message }));
      if (r.drawnTiles) detail.push(el('p', { class: 'result-line', text: `4 癞子杠取出：${tileList(r.drawnTiles, ctx)}` }));
    }

    const deltas = el('div', { class: 'deltas' }, SEAT_NAMES.map((n, i) =>
      el('span', { class: 'delta' + (r.deltas[i] < 0 ? ' neg' : r.deltas[i] > 0 ? ' pos' : '') },
        el('span', { class: 'delta-name', text: n }),
        el('span', { class: 'delta-val', text: (r.deltas[i] > 0 ? '+' : '') + r.deltas[i] }))));
    const nextDealer = el('p', { class: 'next-dealer' }, '下一局庄家：', el('b', { text: SEAT_NAMES[match.dealer] }), `（第 ${match.dealerStreak} 庄）`);

    // 训练统计
    const stats = [];
    stats.push(el('div', { class: 'stat-row' },
      statCard('出牌正确率', summary.correct, summary.total, summary.accuracy),
      statCard('碰杠 / 自摸决策正确率', summary.decisions.correct, summary.decisions.total, summary.decisions.accuracy)));
    if (totals) {
      stats.push(el('p', { class: 'totals-line', text: `本次对局累计（${totals.rounds} 局）：出牌 ${totals.correct} / ${totals.total}（${pct(totals.total ? totals.correct / totals.total : null)}） · 决策 ${totals.decisionCorrect} / ${totals.decisionTotal}（${pct(totals.decisionTotal ? totals.decisionCorrect / totals.decisionTotal : null)}）` }));
    }
    // Q5：训练曲线（近 20 局）与常错牌型 Top 3，数据来自 main.js 维护并持久化的 history
    const trend = totals && Array.isArray(totals.history) ? trendSection(totals.history, ctx, totals.clearHistory) : null;
    const reviews = [];
    if (summary.entries.length) {
      const near = summary.near || 0;
      reviews.push(el('h3', { class: 'section-title', text: `出牌正确率：${summary.correct} / ${summary.total}（${pct(summary.accuracy)}）${near ? `，其中 ${near} 手与推荐差距很小` : ''}` }));
      reviews.push(reviewTable(['#', '你打', '推荐', '', '理由'], summary.entries.map(e =>
        el('tr', { class: e.correct ? 'ok' : e.close ? 'near' : 'bad' },
          el('td', { text: e.index }),
          el('td', {}, tile(e.chosen, { ctx, small: true })),
          el('td', { class: 'rec-cell' }, e.acceptable.map(t => tile(t, { ctx, small: true }))),
          el('td', { class: 'mark', text: e.correct ? '✓' : e.close ? '≈' : '✗', title: e.correct ? '与推荐一致' : e.close ? '差距很小：向听数相同，进张 / 胡牌期望和推荐接近，按正确计' : '与推荐不一致' }),
          el('td', { class: 'reason', text: e.close && !e.correct ? `${e.reason}（差距很小）` : e.reason })))));
    }
    const d = summary.decisions;
    if (d) {
      reviews.push(el('h3', { class: 'section-title', text: `碰杠/自摸决策正确率：${d.correct} / ${d.total}（${pct(d.accuracy)}）` }));
      if (d.entries.length) {
        reviews.push(reviewTable(['#', '你的决定', '推荐', '', '理由'], d.entries.map(e =>
          el('tr', { class: e.correct ? 'ok' : 'bad' },
            el('td', { text: e.index }),
            el('td', { text: e.chosen }),
            el('td', { text: e.recommended }),
            el('td', { class: 'mark', text: e.correct ? '✓' : '✗' }),
            el('td', { class: 'reason', text: e.reason })))));
      }
    }

    // 提示词 1225 建议：结算窗口可以关掉，关掉后桌面保留本局全部出牌记录，方便复盘。
    const closeX = onClose ? el('button', { class: 'result-close', type: 'button', title: '关闭结算，看桌面复盘（Esc）', 'aria-label': '关闭结算窗口', onclick: onClose, text: '×' }) : null;
    const card = el('div', { class: 'result-card' + (isWin ? ' is-win' : ' is-drawn') },
      el('div', { class: 'result-hero' }, closeX, hero),
      el('div', { class: 'result-body' },
        detail.length ? el('section', { class: 'result-section result-detail' }, detail) : null,
        el('section', { class: 'result-section result-delta' }, deltas, nextDealer),
        el('section', { class: 'result-section result-stats' }, stats),
        trend ? trend.node : null,
        reviews.length ? el('section', { class: 'result-section result-review' }, reviews) : null),
      noteSection(totals),
      el('div', { class: 'result-foot' },
        onClose ? el('button', { class: 'secondary', type: 'button', onclick: onClose, text: '关闭，看桌面复盘' }) : null,
        el('button', { class: 'primary', type: 'button', onclick: onNext, text: '下一局' })));
    // 点卡片外的暗幕也能关
    root.onclick = onClose ? (e => { if (e.target === root) onClose(); }) : null;
    root.replaceChildren(card);
    root.hidden = false;
    root.scrollTop = 0;
    // 图要按容器实际宽度画，所以等卡片挂进 DOM 之后再画
    if (trend && trend.pts.length) {
      const plot = card.querySelector('.trend-plot');
      if (plot) mountTrend(plot, trend.pts);
    }
  }

  root.SCUI = { SEAT_NAMES, el, tile, hintPick, sortHand, meldView, eventText, renderInfo, renderWalls, renderSeat, renderLog, renderResult, pct };
})(typeof self !== 'undefined' ? self : globalThis);
