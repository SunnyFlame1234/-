/**
 * AI：向听数、有效进张、出牌推荐、碰杠和 4 癞子杠决策。
 * 只看自己的手牌和桌面上看得见的牌（各家弃牌、碰杠、癞子指示牌），不偷看别人的手牌。
 *
 * 舒城麻将经验（提示词「舒城麻将游戏经验」）：
 *   1. 有杠的机会时等「杠后必胡」再开杠，追求杠上开花；没听牌一律不杠。
 *   2. 庄家胡了就连庄，连庄分越滚越大——听牌价值里计入连庄分。
 *   3. 胡牌效率和胡牌大小综合考虑——听牌时按「能胡的张数 × 每张能得的分」比较。
 *   4. 能凑成「杠后无论摸什么牌都胡」时先等；对手提前胡牌的机会大就不等。
 *   5. 对手连庄多或可能胡大牌时快速胡牌（先比能胡张数，听牌就杠）。
 *
 * 1226 实测 40 局总结：
 *   1. 碰牌不只看向听数：比较「碰 / 不碰」的综合期望分（听牌概率、胡牌概率、对对胡等大牌可能），期望更大就碰。
 *   2. 有机会杠开、或 100% 杠开时，可以舍弃手里已经能自摸的小胡。
 *   3. 不为了快一点听牌而无谓拆三张一样的牌：比较期望分，不划算就留着。
 *   4. 对手有大牌（有杠 / 两副以上碰杠 / 庄家连庄多）时快速胡牌。
 */
(function (root, factory) {
  const isNode = typeof module === 'object' && module.exports;
  const api = isNode
    ? factory(require('./tiles.js'), require('./winCheck.js'), require('./game.js'), require('./scoring.js'))
    : factory(root.SCTiles, root.SCWinCheck, root.SCGame, root.SCScoring);
  if (isNode) module.exports = api;
  else root.SCAI = api;
})(typeof self !== 'undefined' ? self : globalThis, function (Tiles, WinCheck, Game, Scoring) {
  'use strict';

  const DRAW_CANDIDATES = [...Tiles.FACES, Tiles.ZHONG];
  /** 4 癞子杠：8 张里至少摸到一张能胡的牌的概率超过这个值才发动（正好等于不发动）。 */
  const FOUR_JOKER_THRESHOLD = 0.5;
  /** 牌墙剩余不超过这么多张时，听牌就杠（来不及再等必胡）。没听牌即使牌墙将尽也不杠。 */
  const LATE_WALL = 16;
  /** 对手庄家连庄达到这个数就进入快胡模式（经验第 5 条）。 */
  const HURRY_STREAK = 2;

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

  /**
   * 排序：向听数少优先 → 不打癞子优先 → 听牌时价值高优先
   * （平时比胡牌期望分 = 张数 × 分数，经验第 3 条；快胡模式比能胡的张数，经验第 5 条）
   * → 有效进张多优先 → 先打边张 → 按牌名。
   */
  function compareDiscards(a, b, hurry = false) {
    return a.shanten - b.shanten
      || (a.breaksKong ? 1 : 0) - (b.breaksKong ? 1 : 0)
      || a.isJoker - b.isJoker
      || (a.evOk === false ? 1 : 0) - (b.evOk === false ? 1 : 0)
      || (a.breaksTriplet ? 1 : 0) - (b.breaksTriplet ? 1 : 0)
      || (hurry ? (b.waitCount || 0) - (a.waitCount || 0) : (b.value || 0) - (a.value || 0))
      || (hurry ? (b.value || 0) - (a.value || 0) : 0)
      || b.ukeire - a.ukeire
      || b.edge - a.edge
      || (a.tile < b.tile ? -1 : a.tile > b.tile ? 1 : 0);
  }

  /** 推荐结果的各项指标相同，就算一样好（听牌时还要胡牌期望分相同）。 */
  function sameQuality(a, b, hurry = false) {
    return a.shanten === b.shanten && !!a.breaksKong === !!b.breaksKong && a.isJoker === b.isJoker && a.ukeire === b.ukeire
      && (a.evOk === false) === (b.evOk === false) && !!a.breaksTriplet === !!b.breaksTriplet
      && (a.value || 0) === (b.value || 0) && (!hurry || (a.waitCount || 0) === (b.waitCount || 0));
  }

  /**
   * 两个打法差距是否小到可忽略：向听数相同，没听牌时进张不少于推荐的 90%；
   * 听牌时进张不少于 90%、胡牌期望不低于 92%（1227 数据：进张更多但期望略低被判错，训练信号有噪声）。
   * 拆杠牌 / 拆刻子 / 打癞子 / 明显更差（evOk=false）不算接近。
   */
  function closeEnough(a, b) {
    if (!a || !b || a.shanten !== b.shanten) return false;
    if (a.breaksKong || a.breaksTriplet || a.isJoker || a.evOk === false) return false;
    if (a.shanten > 0) return a.ukeire >= b.ukeire * 0.9;
    return (a.waitCount || 0) >= (b.waitCount || 0) * 0.9 && (a.value || 0) >= (b.value || 0) * 0.92;
  }

  function describe(e) {
    const s = e.shanten <= 0 ? '听牌' : `${e.shanten} 向听`;
    let text = `${s}，有效进张 ${e.ukeire} 张（${e.kinds.length} 种）`;
    if (e.shanten === 0 && e.waits && e.waits.length) {
      const best = Math.max(...e.waits.map(w => w.total));
      text += `，胡牌期望 ${e.value} 分（最大一手 ${best} 分）`;
    }
    return text + (e.breaksKong ? '，拆掉了留着开杠的牌' : '') + (e.breaksTriplet ? '，拆了三张一样的牌' : '') + (e.isJoker ? '，打出了癞子' : '');
  }

  /**
   * 听牌后每种能胡的牌：剩几张、胡了是什么牌型、一共能得几分（含杠分、连庄分；不算杠开倍数）。
   * value = Σ 剩余张数 × 得分，用来综合比较胡牌效率和胡牌大小。
   */
  function tenpaiValue(rest, melds, ctx, seen, scoring) {
    const waits = [];
    let value = 0;
    for (const x of DRAW_CANDIDATES) {
      const u = unseen(x, seen);
      if (!u) continue;
      const win = WinCheck.evaluateWin({ concealed: [...rest, x], melds, winTile: x, ctx });
      if (!win) continue;
      const score = Scoring.scoreWin({ win, melds, dealerStreak: scoring.dealerStreak, winnerIsDealer: scoring.isDealer, kongChain: scoring.kongChain || 0 });
      waits.push({ tile: x, count: u, name: win.name, total: score.total });
      value += u * score.total;
    }
    return { waits, value, waitCount: waits.reduce((s, w) => s + w.count, 0) };
  }

  // ---------- 综合期望分（1226 实测总结第 1、3 条） ----------

  /** 还没看见的、可能摸到的牌一共多少张（至少 1，防除零）。 */
  function totalUnseen(seen) {
    let u = 0;
    for (const x of DRAW_CANDIDATES) u += unseen(x, seen);
    return u || 1;
  }

  /** 二项分布 P(X ≥ need)：k 次摸牌里每次以概率 p 摸到想要的牌，至少摸到 need 次。 */
  function tailProb(p, k, need) {
    if (need <= 0) return 1;
    if (p <= 0 || k < need) return 0;
    if (p >= 1) return 1;
    let term = Math.pow(1 - p, k);
    let cdf = 0;
    for (let i = 0; i < need; i++) {
      cdf += term;
      term *= ((k - i) / (i + 1)) * (p / (1 - p));
    }
    return Math.max(0, 1 - cdf);
  }

  /** 手里成刻 / 成对的牌足够凑对对胡（碰杠全是刻子，只要手牌也是刻子加将）。 */
  function pungish(rest, melds, ctx) {
    const { counts } = WinCheck.countTiles(rest, ctx);
    let t = 0;
    let pr = 0;
    for (const c of counts) {
      if (c >= 3) t++;
      else if (c === 2) pr++;
    }
    return pr >= 1 && t + pr >= 4 - melds.length;
  }

  /** 没听牌时，胡牌大概能得多少分：对对胡苗头按 3 分底数，否则按鸡胡 1 分底数。 */
  function typicalScore(rest, melds, ctx, scoring) {
    const win = pungish(rest, melds, ctx) ? { name: '对对胡', baseScore: 3 } : { name: '鸡胡', baseScore: 1 };
    return Scoring.scoreWin({ win, melds, dealerStreak: scoring.dealerStreak, winnerIsDealer: scoring.isDealer, kongChain: 0 }).total;
  }

  /** 没听牌时估算：最后一步听牌的牌平均有多少张能胡（两面听约 8 张、单吊约 3 张，取中间）。 */
  const TYPICAL_WAIT = 6;

  /**
   * 这手牌（打出一张后）还能胡到多少分的期望：「剩下几次摸牌里胡到的概率」×「胡了能得的分」。
   * 听牌：每次摸牌胡的概率 = 能胡的张数 / 没看见的牌，分数取各听牌的平均；
   * 没听牌：先要摸够 向听数 次有用的牌（约 向听数 ÷ 有效进张概率 次摸牌）才听牌，
   *   剩下的摸牌里再以典型听牌张数去胡；分数按对对胡苗头估计。
   */
  function handEv(eff, rest, melds, ctx, seen, scoring, tp) {
    const k = Math.max(1, scoring.turns || 1);
    const U = totalUnseen(seen);
    if (eff.shanten <= 0) {
      if (!tp || !tp.waitCount) return 0;
      return (1 - Math.pow(1 - Math.min(1, tp.waitCount / U), k)) * (tp.value / tp.waitCount);
    }
    const p = Math.min(1, eff.count / U);
    if (p <= 0) return 0;
    const remain = k - eff.shanten / p;
    if (remain <= 0) return 0;
    return (1 - Math.pow(1 - TYPICAL_WAIT / U, remain)) * typicalScore(rest, melds, ctx, scoring);
  }

  /** 给定 3n+1 张手牌的综合期望分（碰牌决定用）。 */
  function evOfHand(rest, melds, ctx, seen, scoring) {
    const eff = effectiveDraws(rest, melds.length, ctx, seen);
    const tp = eff.shanten <= 0 ? tenpaiValue(rest, melds, ctx, seen, scoring) : null;
    return handEv(eff, rest, melds, ctx, seen, scoring, tp);
  }

  /** 剩余牌墙里自己大约还能摸几次牌。 */
  function turnsLeft(round) {
    return Math.max(1, Math.floor(round.wall.remaining / 4));
  }

  /**
   * 评估手里每一种牌打出去之后的情况，按推荐顺序排列。
   * @returns {{tile, shanten, ukeire, kinds, isJoker, edge, text}[]}
   */
  function analyzeDiscards({ hand, melds = [], ctx, seen, scoring = null, kongKeys = null, hurry = false }) {
    const list = [];
    const tripleKeys = new Set();
    const keyCounts = new Map();
    for (const t of hand) {
      if (Tiles.isJoker(t, ctx)) continue;
      const k = Game.keyOf(t, ctx);
      keyCounts.set(k, (keyCounts.get(k) || 0) + 1);
    }
    for (const [k, n] of keyCounts) if (n === 3) tripleKeys.add(k);
    for (const tile of new Set(hand)) {
      const rest = hand.slice();
      rest.splice(rest.indexOf(tile), 1);
      const eff = effectiveDraws(rest, melds.length, ctx, seen);
      const e = { tile, shanten: eff.shanten, ukeire: eff.count, kinds: eff.kinds, isJoker: Tiles.isJoker(tile, ctx), edge: edgeDistance(tile, ctx) };
      // 经验第 1 条：能杠的牌先留着等「杠后必胡」再杠，出牌时尽量别拆（快胡模式除外）
      if (kongKeys && !hurry && !e.isJoker && kongKeys.has(Game.keyOf(tile, ctx))) e.breaksKong = true;
      // 1226 第 3 条：三张一样的牌（已成刻）别无谓拆
      if (!e.isJoker && tripleKeys.has(Game.keyOf(tile, ctx))) e.breaksTriplet = true;
      if (scoring && eff.shanten === 0) Object.assign(e, tenpaiValue(rest, melds, ctx, seen, scoring));
      if (scoring) e.ev = handEv(eff, rest, melds, ctx, seen, scoring, e.waits ? e : null);
      e.text = `打${Tiles.tileName(tile)}：${describe(e)}`;
      list.push(e);
    }
    if (scoring) {
      // 同样向听数里，综合期望分比最好的低 5% 以上的算「次一等」（没听牌时才比，听牌时仍按胡牌期望分）
      const groupBest = new Map();
      for (const e of list) if (e.shanten > 0) groupBest.set(e.shanten, Math.max(groupBest.get(e.shanten) || 0, e.ev));
      for (const e of list) e.evOk = e.shanten <= 0 || e.ev >= groupBest.get(e.shanten) * 0.95;
    }
    list.sort((a, b) => compareDiscards(a, b, hurry));
    // 1226 第 3 条：推荐的打法要拆三张一样的牌，而「留着刻子、慢一向听」的期望分更高 → 改推荐留着刻子
    const top = list[0];
    if (scoring && !hurry && top && top.breaksTriplet) {
      const alt = list.find(e => !e.breaksTriplet && !e.breaksKong && !e.isJoker && e.shanten === top.shanten + 1 && e.ev >= top.ev);
      if (alt) {
        list.splice(list.indexOf(alt), 1);
        list.unshift(alt);
        alt.text += '（不拆三张一样的牌，综合期望更高）';
      }
    }
    return list;
  }

  function scoringOf(round, seat) {
    return { dealerStreak: round.dealerStreak, isDealer: seat === round.dealer, turns: turnsLeft(round) };
  }

  function analyzeForSeat(round, seat) {
    const p = round.players[seat];
    const sit = situation(round, seat);
    const opt = round.phase === 'turn' && round.current === seat ? round.turnOptions() : null;
    const kongKeys = opt && (opt.concealedKongs.length || opt.addKongs.length) ? new Set([...opt.concealedKongs, ...opt.addKongs]) : null;
    return analyzeDiscards({
      hand: p.hand, melds: p.melds, ctx: round.ctx, seen: visibleCounts(round, seat),
      scoring: scoringOf(round, seat), kongKeys, hurry: sit.hurry,
    });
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
    if (opt.win) {
      // 1226 第 2 条：有机会杠开、或 100% 杠开，可以舍弃手里已经能自摸的小胡
      const alt = kongOverWin(round, seat, opt);
      return alt || { type: 'win' };
    }
    const analysis = analyzeForSeat(round, seat);
    const p = round.players[seat];
    const ctx = round.ctx;
    const seen = visibleCounts(round, seat);
    const sit = situation(round, seat);
    const late = round.wall.remaining <= LATE_WALL;
    // 经验第 1、4 条：没听牌一律不杠；杠后必胡立刻杠；听牌但非必胡时，
    // 对手威胁低且还差 1 张就能凑成必胡 → 先等，否则现在杠。
    const holds = [];
    const consider = (key, kind) => {
      const st = kongAfterState(p.hand, p.melds, ctx, seen, key, kind);
      if (!st.ready) { holds.push({ type: kind, key }); return false; }
      if (st.universal) return { kong: true, kongReady: true, kongUniversal: true };
      const urgent = sit.hurry || sit.threat === 'high' || late;
      if (!urgent && oneStepToUniversal(round, seat, key, kind, analysis)) {
        holds.push({ type: kind, key, waitUniversal: true });
        return false;
      }
      return { kong: true, kongReady: true, kongUniversal: false };
    };
    for (const key of opt.addKongs) {
      const r = consider(key, 'addKong');
      if (r && r.kong) return { type: 'addKong', key, kongReady: r.kongReady, kongUniversal: r.kongUniversal };
    }
    for (const key of opt.concealedKongs) {
      const after = withoutMaterial(p.hand, key, ctx, 4);
      if (shanten(after, p.melds.length + 1, ctx) > analysis[0].shanten) continue; // 杠了反而拖慢，不杠
      const r = consider(key, 'concealedKong');
      if (r && r.kong) return { type: 'concealedKong', key, kongReady: r.kongReady, kongUniversal: r.kongUniversal };
    }
    // 先不杠：出牌排序里已经把「拆掉能杠的牌」排到后面；
    // 快胡模式下排序不保护能杠的牌，但既然这一手决定先留杠，就不能把那张能补杠 / 暗杠的牌打掉
    // （否则会出现「碰 9 条后又打 9 条」这种自相矛盾的操作）。
    const held = new Set(holds.map(h => h.key));
    const pick = held.size ? (analysis.find(e => !held.has(Game.keyOf(e.tile, ctx))) || analysis[0]) : analysis[0];
    // 把实际推荐挪到 analysis[0]，让人工提示、大模型的「本地算法分析」、行牌记录的理由都和实际打法一致
    if (pick !== analysis[0]) {
      analysis.splice(analysis.indexOf(pick), 1);
      analysis.unshift(pick);
    }
    const out = { type: 'discard', tile: pick.tile, analysis, situation: sit };
    if (holds.length) out.holdKong = holds[0];
    return out;
  }

  /**
   * 杠完补一张牌，每种还可能摸到的牌都能胡 → 「杠后必胡」（必得杠上开花）。
   * 「听牌」用向听数判断；「必胡」用牌型完整判断（canFormSets），两者口径不同，分开算。
   * @returns {{ready: boolean, universal: boolean, missing: string[]}}
   */
  function kongAfterState(hand, melds, ctx, seen, key, kind) {
    const after = withoutMaterial(hand, key, ctx, kind === 'concealedKong' ? 4 : kind === 'kong' ? 3 : 1);
    const meldCount = melds.length + (kind === 'addKong' ? 0 : 1);
    const ready = shanten(after, meldCount, ctx) <= 0;
    const missing = [];
    let any = false;
    for (const x of DRAW_CANDIDATES) {
      if (!unseen(x, seen)) continue;
      if (winsWith(after, ctx, x)) any = true;
      else missing.push(x);
    }
    return { ready, universal: any && missing.length === 0, missing };
  }

  /** 摸到 x 后牌型是否完整（不依赖「胡的是哪一张」）。 */
  function winsWith(tiles, ctx, x) {
    const { counts, jokers } = WinCheck.countTiles([...tiles, x], ctx);
    return WinCheck.canFormSets(counts, jokers, true, false);
  }

  /** 杠之后的碰杠列表（补杠把原来的碰升级成杠，暗杠 / 明杠新增一组）。 */
  function meldsAfterKong(melds, key, kind) {
    if (kind === 'addKong') {
      return melds.map(m => (m.kind === 'pung' && m.tile === key ? { ...m, kind: 'kong', added: true, concealed: false } : m));
    }
    return [...melds, { kind: 'kong', tile: key, concealed: kind === 'concealedKong' }];
  }

  /**
   * 杠完补一张牌的胡牌情况：p 是补到能胡的牌的概率，ev 是补一张牌的期望得分（含杠上开花倍数）。
   * universal：每一种还可能补到的牌都能胡（100% 杠开）。
   */
  function kongBloom(round, seat, key, kind) {
    const p = round.players[seat];
    const ctx = round.ctx;
    const after = withoutMaterial(p.hand, key, ctx, kind === 'concealedKong' ? 4 : 1);
    const melds = meldsAfterKong(p.melds, key, kind);
    const seen = visibleCounts(round, seat);
    const U = totalUnseen(seen);
    let W = 0;
    let V = 0;
    let all = true;
    for (const x of DRAW_CANDIDATES) {
      const u = unseen(x, seen);
      if (!u) continue;
      const win = WinCheck.evaluateWin({ concealed: [...after, x], melds, winTile: x, ctx });
      if (!win) { all = false; continue; }
      const sc = Scoring.scoreWin({ win, melds, dealerStreak: round.dealerStreak, winnerIsDealer: seat === round.dealer, kongChain: round.kongChain + 1 });
      W += u;
      V += u * sc.total;
    }
    return { p: W / U, ev: V / U, universal: all && W > 0 };
  }

  /**
   * 手里已经能自摸时，要不要改成开杠赌杠上开花（1226 实测第 2 条）：
   * 杠后 100% 胡，且杠开的期望分比现在直接自摸高 → 杠；
   * 不是 100% 时，杠开的概率 ≥ 40% 且期望分高出 20% 才杠；对手有大牌（快胡模式）时不赌。
   */
  function kongOverWin(round, seat, opt) {
    const sit = situation(round, seat);
    const winTotal = opt.score.total;
    let best = null;
    const check = (key, kind) => {
      const b = kongBloom(round, seat, key, kind);
      const ok = b.universal ? b.ev > winTotal : (!sit.hurry && b.p >= 0.4 && b.ev > winTotal * 1.2);
      if (ok && (!best || b.ev > best.bloom.ev)) {
        best = { type: kind, key, kongReady: true, kongUniversal: b.universal, abandonWin: true, bloom: b, winTotal };
      }
    };
    for (const key of opt.addKongs) check(key, 'addKong');
    for (const key of opt.concealedKongs) check(key, 'concealedKong');
    return best;
  }

  /** 等「杠后必胡」时，下一手摸到能凑成必胡的牌的概率至少要有这么高，否则不值得为它等。 */
  const WAIT_UNIVERSAL_MIN = 0.05;

  /**
   * 还差 1 张就能凑成「杠后必胡」：打出某张牌后，下一手摸到某种牌，杠完就必胡。
   * 只看向听数最好的几种打法，只预判一层；能凑成必胡的牌占没看见的牌的比例要 ≥ WAIT_UNIVERSAL_MIN（经验第 4 条）。
   */
  function oneStepToUniversal(round, seat, key, kind, analysis) {
    const p = round.players[seat];
    const ctx = round.ctx;
    const seen = visibleCounts(round, seat);
    const U = totalUnseen(seen);
    for (const e of analysis.filter(x => x.shanten === analysis[0].shanten).slice(0, 4)) {
      if (!e.isJoker && Game.keyOf(e.tile, ctx) === key) continue; // 要留着杠牌
      const rest = p.hand.slice();
      rest.splice(rest.indexOf(e.tile), 1);
      let good = 0;
      for (const x of e.kinds) {
        if (kongAfterState([...rest, x], p.melds, ctx, seen, key, kind).universal) good += unseen(x, seen);
      }
      if (good / U >= WAIT_UNIVERSAL_MIN) return true;
    }
    return false;
  }

  /**
   * 局面判断（只用公开信息，经验第 4、5 条）。
   * @returns {{threat: 'low'|'mid'|'high', hurry: boolean, reasons: string[]}}
   */
  function situation(round, seat) {
    let score = 0;
    const reasons = [];
    const dealer = round.players[round.dealer];
    const dealerMelds = dealer ? dealer.melds.length : 0;
    const dealerKongs = dealer && dealer.melds.some(m => m.kind === 'kong');
    if (round.dealer !== seat && round.dealerStreak >= 3) { score += 3; reasons.push(`对手庄家已连 ${round.dealerStreak} 庄`); }
    else if (round.dealer !== seat && round.dealerStreak >= HURRY_STREAK) { score += 1; reasons.push(`对手庄家已连 ${round.dealerStreak} 庄`); }
    let maxMelds = 0;
    let oppKongs = false;
    for (let s = 0; s < 4; s++) {
      if (s === seat) continue;
      const ms = round.players[s].melds;
      maxMelds = Math.max(maxMelds, ms.length);
      if (ms.some(m => m.kind === 'kong')) oppKongs = true;
    }
    if (maxMelds >= 2) { score += 3; reasons.push(`对手已有 ${maxMelds} 副碰杠`); }
    else if (maxMelds === 1) score += 1;
    if (oppKongs) { score += 1; reasons.push('对手有杠'); }
    const threat = score >= 3 ? 'high' : score >= 1 ? 'mid' : 'low';
    const hurry = (round.dealer !== seat && round.dealerStreak >= HURRY_STREAK) || oppKongs || maxMelds >= 2;
    return { threat, hurry, reasons, dealerMelds, dealerKongs };
  }

  /** 杠完补一张牌就胡（杠上开花）的概率估计：杠完听牌时，能胡的牌占没看见的牌的比例。 */
  function kongBloomChance(round, seat, key, kind) {
    const p = round.players[seat];
    const ctx = round.ctx;
    const after = withoutMaterial(p.hand, key, ctx, kind === 'concealedKong' ? 4 : 1);
    const meldCount = p.melds.length + (kind === 'concealedKong' ? 1 : 0);
    if (shanten(after, meldCount, ctx) > 0) return 0;
    const seen = visibleCounts(round, seat);
    let U = 0;
    let W = 0;
    for (const x of DRAW_CANDIDATES) {
      const u = unseen(x, seen);
      U += u;
      if (u && shanten([...after, x], meldCount, ctx) < 0) W += u;
    }
    return U ? W / U : 0;
  }

  /**
   * 别人出牌后的决定。
   * 1226 第 1 条：碰牌不只看向听数——比较「碰（再打出最合适的一张）」和「不碰」的综合期望分
   * （听牌概率、胡牌概率、对对胡等大牌可能），碰了期望更大就碰。
   * 经验第 1、4 条：手里已有一刻、别人打出第 4 张时——杠完没听牌不杠；杠后必胡或杠完听牌才明杠。
   */
  function chooseClaim(round, seat) {
    const opt = round.claimOptions()[seat];
    if (!opt) return 'pass';
    const p = round.players[seat];
    const ctx = round.ctx;
    const key = Game.keyOf(round.lastDiscard.tile, ctx);
    const seen = visibleCounts(round, seat);
    const scoring = scoringOf(round, seat);
    const sit = situation(round, seat);
    // 碰了值不值：向听数变少就碰（老规则）；向听数没变少，但碰后（再打出最合适的一张）综合期望分
    // 比不碰高，也碰（1226 第 1 条；快胡模式持平也碰）。
    // 1227 第 3 局：手里有一刻、别人打出第 4 张、杠完没听牌时，碰也不亏——碰用掉手里 2 张，
    // 第 3 张留在手里，之后随时可以补杠（杠开）。只要碰了向听数不变差、牌墙还够，就先碰，把补杠留到杠后必胡 / 听牌。
    const pungKeepsKong = () => {
      if (round.wall.remaining < LATE_WALL) return false;
      const now = shanten(p.hand, p.melds.length, ctx);
      const melds2 = [...p.melds, { kind: 'pung', tile: key, concealed: false }];
      const after = withoutMaterial(p.hand, key, ctx, 2);
      for (const t of new Set(after)) {
        if (Game.keyOf(t, ctx) === key) continue; // 留着的第 3 张不打出
        const rest = after.slice();
        rest.splice(rest.indexOf(t), 1);
        if (shanten(rest, melds2.length, ctx) <= now) return true;
      }
      return false;
    };
    const pungWorth = () => {
      const now = shanten(p.hand, p.melds.length, ctx);
      const ev0 = evOfHand(p.hand, p.melds, ctx, seen, scoring);
      const melds2 = [...p.melds, { kind: 'pung', tile: key, concealed: false }];
      const after = withoutMaterial(p.hand, key, ctx, 2);
      let bestEv = 0;
      let bestShanten = Infinity;
      for (const t of new Set(after)) {
        const rest = after.slice();
        rest.splice(rest.indexOf(t), 1);
        bestShanten = Math.min(bestShanten, shanten(rest, melds2.length, ctx));
        bestEv = Math.max(bestEv, evOfHand(rest, melds2, ctx, seen, scoring));
      }
      return bestShanten < now || bestEv > ev0 * (sit.hurry ? 1 : 1.05) + 1e-9;
    };
    if (opt.kong) {
      const st = kongAfterState(p.hand, p.melds, ctx, seen, key, 'kong');
      if (!st.ready) return pungWorth() || pungKeepsKong() ? 'pung' : 'pass'; // 没听牌不明杠，先碰留着补杠
      return 'kong';
    }
    return opt.pung && pungWorth() ? 'pung' : 'pass';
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
    FOUR_JOKER_THRESHOLD, LATE_WALL, HURRY_STREAK, kongBloomChance, kongBloom, tenpaiValue, kongAfterState, situation,
    evOfHand, handEv, tailProb,
    shanten, visibleCounts, effectiveDraws, analyzeDiscards, analyzeForSeat, compareDiscards, sameQuality, closeEnough, describe,
    fourJokerDecision, chooseTurnAction, chooseClaim, claimChoices, playTurn, atLeastOne,
  };
});