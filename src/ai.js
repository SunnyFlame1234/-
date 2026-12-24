/**
 * AI：向听数、有效进张、出牌推荐、碰杠和 4 癞子杠决策。
 * 只看自己的手牌和桌面上看得见的牌（各家弃牌、碰杠、癞子指示牌），不偷看别人的手牌。
 */
(function (root, factory) {
  const isNode = typeof module === 'object' && module.exports;
  const api = isNode
    ? factory(require('./tiles.js'), require('./winCheck.js'), require('./game.js'))
    : factory(root.SCTiles, root.SCWinCheck, root.SCGame);
  if (isNode) module.exports = api;
  else root.SCAI = api;
})(typeof self !== 'undefined' ? self : globalThis, function (Tiles, WinCheck, Game) {
  'use strict';

  const DRAW_CANDIDATES = [...Tiles.FACES, Tiles.ZHONG];
  /** 4 癞子杠：8 张里至少摸到一张能胡的牌的概率超过这个值才发动（正好等于不发动）。 */
  const FOUR_JOKER_THRESHOLD = 0.5;

  // ---------- 向听数 ----------

  const suitMemo = new Map();

  function pareto(list) {
    return list.filter(a => !list.some(b => b !== a && b[0] >= a[0] && b[1] >= a[1] && b[2] >= a[2]
      && (b[0] > a[0] || b[1] > a[1] || b[2] > a[2])));
  }

  /** 一门花色（9 个计数）所有拆法的 [面子数, 搭子数, 对子数]，只保留不被别的拆法全面压过的。 */
  function decomposeSuit(c) {
    const key = c.join('');
    if (suitMemo.has(key)) return suitMemo.get(key);
    const i = c.findIndex(n => n > 0);
    if (i < 0) {
      suitMemo.set(key, [[0, 0, 0]]);
      return suitMemo.get(key);
    }
    const out = new Map();
    const tryMove = (cells, gain) => {
      for (const k of cells) c[k]--;
      for (const [m, t, p] of decomposeSuit(c)) {
        const r = [m + gain[0], t + gain[1], p + gain[2]];
        out.set(r.join(','), r);
      }
      for (const k of cells) c[k]++;
    };
    if (c[i] >= 3) tryMove([i, i, i], [1, 0, 0]);
    if (i <= 6 && c[i + 1] && c[i + 2]) tryMove([i, i + 1, i + 2], [1, 0, 0]);
    if (c[i] >= 2) tryMove([i, i], [0, 0, 1]);
    if (i <= 7 && c[i + 1]) tryMove([i, i + 1], [0, 1, 0]);
    if (i <= 6 && c[i + 2]) tryMove([i, i + 2], [0, 1, 0]);
    tryMove([i], [0, 0, 0]);
    const result = pareto([...out.values()]);
    suitMemo.set(key, result);
    return result;
  }

  /**
   * 向听数：还差几张牌听牌。听牌为 0，已经胡牌为 -1。
   * tiles 可以是 3n+1 张（出牌后）或 3n+2 张（摸牌后），n = 4 - 碰杠数。
   * 每张癞子按能补上一个缺口计算；红中（不是癞子时）按代牌牌面计算。
   */
  function shanten(tiles, meldCount, ctx) {
    const need = 4 - meldCount;
    const { counts, jokers } = WinCheck.countTiles(tiles, ctx);
    const suits = [0, 1, 2].map(s => decomposeSuit(counts.slice(s * 9, s * 9 + 9)));
    let best = 0;
    for (const a of suits[0]) for (const b of suits[1]) for (const d of suits[2]) {
      const m = Math.min(a[0] + b[0] + d[0], need);
      const t = a[1] + b[1] + d[1];
      const p = a[2] + b[2] + d[2];
      const withoutPair = 2 * m + Math.min(t + p, need - m);
      const withPair = p > 0 ? 2 * m + Math.min(t + p - 1, need - m) + 1 : 0;
      best = Math.max(best, withoutPair, withPair);
    }
    const cap = tiles.length % 3 === 2 ? 2 * need + 1 : 2 * need;
    return 2 * need - Math.min(cap, best + jokers);
  }

  // ---------- 看得见的牌和有效进张 ----------

  /** 某个座位看得见的牌：自己的手牌、各家弃牌、各家碰杠、癞子指示牌。 */
  function visibleCounts(round, seat) {
    const seen = new Map();
    const add = t => seen.set(t, (seen.get(t) || 0) + 1);
    round.players[seat].hand.forEach(add);
    for (const p of round.players) {
      p.discards.forEach(add);
      p.melds.forEach(m => m.tiles.forEach(add));
    }
    if (round.setup.indicator) add(round.setup.indicator.tile);
    return seen;
  }

  function unseen(tile, seen) {
    return Math.max(0, 4 - (seen.get(tile) || 0));
  }

  /** 3n+1 张手牌的有效进张：摸到后向听数变小的牌，按还没看见的张数计。 */
  function effectiveDraws(hand, meldCount, ctx, seen) {
    const s = shanten(hand, meldCount, ctx);
    let count = 0;
    const kinds = [];
    for (const x of DRAW_CANDIDATES) {
      const u = unseen(x, seen);
      if (u === 0) continue;
      if (shanten([...hand, x], meldCount, ctx) < s) {
        count += u;
        kinds.push(x);
      }
    }
    return { shanten: s, count, kinds };
  }

  function edgeDistance(tile, ctx) {
    const face = Tiles.effectiveFace(tile, ctx);
    return face === Tiles.ZHONG ? 5 : Math.abs(Tiles.valueOf(face) - 5);
  }

  /** 排序：向听数少优先 → 不打癞子优先 → 有效进张多优先 → 先打边张 → 按牌名。 */
  function compareDiscards(a, b) {
    return a.shanten - b.shanten
      || a.isJoker - b.isJoker
      || b.ukeire - a.ukeire
      || b.edge - a.edge
      || (a.tile < b.tile ? -1 : a.tile > b.tile ? 1 : 0);
  }

  /** 推荐结果的三项指标相同，就算一样好。 */
  function sameQuality(a, b) {
    return a.shanten === b.shanten && a.isJoker === b.isJoker && a.ukeire === b.ukeire;
  }

  function describe(e) {
    const s = e.shanten <= 0 ? '听牌' : `${e.shanten} 向听`;
    return `${s}，有效进张 ${e.ukeire} 张（${e.kinds.length} 种）${e.isJoker ? '，打出了癞子' : ''}`;
  }

  /**
   * 评估手里每一种牌打出去之后的情况，按推荐顺序排列。
   * @returns {{tile, shanten, ukeire, kinds, isJoker, edge, text}[]}
   */
  function analyzeDiscards({ hand, melds = [], ctx, seen }) {
    const list = [];
    for (const tile of new Set(hand)) {
      const rest = hand.slice();
      rest.splice(rest.indexOf(tile), 1);
      const eff = effectiveDraws(rest, melds.length, ctx, seen);
      const e = { tile, shanten: eff.shanten, ukeire: eff.count, kinds: eff.kinds, isJoker: Tiles.isJoker(tile, ctx), edge: edgeDistance(tile, ctx) };
      e.text = `打${Tiles.tileName(tile)}：${describe(e)}`;
      list.push(e);
    }
    return list.sort(compareDiscards);
  }

  function analyzeForSeat(round, seat) {
    const p = round.players[seat];
    return analyzeDiscards({ hand: p.hand, melds: p.melds, ctx: round.ctx, seen: visibleCounts(round, seat) });
  }

  // ---------- 决策 ----------

  function withoutMaterial(hand, key, ctx, n) {
    const rest = hand.slice();
    let left = n;
    for (let i = rest.length - 1; i >= 0 && left > 0; i--) {
      if (!Tiles.isJoker(rest[i], ctx) && Game.keyOf(rest[i], ctx) === key) {
        rest.splice(i, 1);
        left--;
      }
    }
    return rest;
  }

  /** 1 - C(U-W, k) / C(U, k)：从 U 张没看见的牌里取 k 张，至少有一张是 W 张能胡的牌之一。 */
  function atLeastOne(U, W, k) {
    if (W <= 0 || k <= 0) return 0;
    if (U - W < k) return 1;
    let none = 1;
    for (let i = 0; i < k; i++) none *= (U - W - i) / (U - i);
    return 1 - none;
  }

  /** 4 癞子杠是否发动：估算取到的牌里有能胡的牌的概率。 */
  function fourJokerDecision(round, seat) {
    const p = round.players[seat];
    const ctx = round.ctx;
    const rest = p.hand.filter(t => !Tiles.isJoker(t, ctx));
    const melds = [...p.melds, { kind: 'kong', tile: ctx.joker, concealed: true, fourJoker: true }];
    const seen = visibleCounts(round, seat);
    const winningTiles = [];
    let W = 0;
    let U = 0;
    for (const x of DRAW_CANDIDATES) {
      const u = unseen(x, seen);
      U += u;
      if (u && WinCheck.evaluateWin({ concealed: [...rest, x], melds, winTile: x, ctx })) {
        winningTiles.push(x);
        W += u;
      }
    }
    const k = Math.min(8, round.wall.remaining);
    const probability = atLeastOne(U, W, k);
    return { declare: probability > FOUR_JOKER_THRESHOLD, probability, winningTiles };
  }

  /**
   * 轮到自己时的决定。
   * @returns {{type: 'win'} | {type: 'fourJokerKong', layer} | {type: 'addKong'|'concealedKong', key} | {type: 'discard', tile, analysis}}
   */
  function chooseTurnAction(round, seat) {
    const opt = round.turnOptions();
    if (!opt || opt.seat !== seat) throw new Error(`现在不是座位 ${seat} 行动`);
    // 4 张癞子加听牌的手牌本身就能胡，所以先判断 4 癞子杠，否则永远轮不到它。
    // 没摸到能胡的牌只是流局，概率超过 50% 时期望得分远高于直接自摸（×8 对 ×1）。
    // 用户确认（需求文档 2.4 第 3 条）：满足条件就冲刺 ×8，即使放弃一手已经能胡的牌。
    if (opt.fourJokerKong) {
      const d = fourJokerDecision(round, seat);
      // AI 固定取上层（用户确认）。
      if (d.declare) return { type: 'fourJokerKong', layer: 'top', decision: d };
    }
    if (opt.win) return { type: 'win' };
    const analysis = analyzeForSeat(round, seat);
    if (opt.addKongs.length) return { type: 'addKong', key: opt.addKongs[0] };
    const p = round.players[seat];
    for (const key of opt.concealedKongs) {
      const after = withoutMaterial(p.hand, key, round.ctx, 4);
      if (shanten(after, p.melds.length + 1, round.ctx) <= analysis[0].shanten) return { type: 'concealedKong', key };
    }
    return { type: 'discard', tile: analysis[0].tile, analysis };
  }

  /** 别人出牌后的决定：碰后向听数变少才碰；杠后向听数不变差就杠。 */
  function chooseClaim(round, seat) {
    const opt = round.claimOptions()[seat];
    if (!opt) return 'pass';
    const p = round.players[seat];
    const ctx = round.ctx;
    const key = Game.keyOf(round.lastDiscard.tile, ctx);
    const now = shanten(p.hand, p.melds.length, ctx);
    if (opt.kong && shanten(withoutMaterial(p.hand, key, ctx, 3), p.melds.length + 1, ctx) <= now) return 'kong';
    if (opt.pung) {
      const after = withoutMaterial(p.hand, key, ctx, 2);
      let best = Infinity;
      for (const t of new Set(after)) {
        const rest = after.slice();
        rest.splice(rest.indexOf(t), 1);
        best = Math.min(best, shanten(rest, p.melds.length + 1, ctx));
      }
      if (best < now) return 'pung';
    }
    return 'pass';
  }

  /** 给有碰杠选项的 AI 座位做决定；skipSeats 里的座位（例如人类玩家）不管。 */
  function claimChoices(round, skipSeats = []) {
    const choices = {};
    for (const s of Object.keys(round.claimOptions())) {
      if (!skipSeats.includes(Number(s))) choices[s] = chooseClaim(round, Number(s));
    }
    return choices;
  }

  /** 让 AI 执行一次自己的回合。 */
  function playTurn(round, seat) {
    const a = chooseTurnAction(round, seat);
    if (a.type === 'win') round.declareWin(seat);
    else if (a.type === 'fourJokerKong') round.fourJokerKong(seat, a.layer);
    else if (a.type === 'addKong') round.addKong(seat, a.key);
    else if (a.type === 'concealedKong') round.concealedKong(seat, a.key);
    else round.discard(seat, a.tile);
    return a;
  }

  return {
    FOUR_JOKER_THRESHOLD,
    shanten, visibleCounts, effectiveDraws, analyzeDiscards, analyzeForSeat, compareDiscards, sameQuality, describe,
    fourJokerDecision, chooseTurnAction, chooseClaim, claimChoices, playTurn, atLeastOne,
  };
});