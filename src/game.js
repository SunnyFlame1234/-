/**
 * 行牌流程：摸牌、出牌、碰、明杠、补杠、暗杠、4 癞子杠、自摸、流局，以及庄家轮换。
 *
 * 只能自摸，不能吃，不能点炮：别人打出的牌只给碰和明杠两个选项。
 * 座位 seat + 1 是下家，行牌按 0→1→2→3 的方向轮流。
 * 连杠计数：同一玩家连续开杠时累加；换人或正常摸牌后清零。
 */
(function (root, factory) {
  const isNode = typeof module === 'object' && module.exports;
  const api = isNode
    ? factory(require('./tiles.js'), require('./wall.js'), require('./winCheck.js'), require('./scoring.js'), require('./fourJoker.js'))
    : factory(root.SCTiles, root.SCWall, root.SCWinCheck, root.SCScoring, root.SCFourJoker);
  if (isNode) module.exports = api;
  else root.SCGame = api;
})(typeof self !== 'undefined' ? self : globalThis, function (Tiles, Wall, WinCheck, Scoring, FourJoker) {
  'use strict';

  const SEATS = 4;
  const next = seat => (seat + 1) % SEATS;

  /** 碰杠时按牌面配对：红中（不是癞子时）当癞子那张牌的牌面。手里的癞子不拿来碰杠。 */
  function keyOf(tile, ctx) {
    return Tiles.effectiveFace(tile, ctx);
  }

  function materialCount(hand, key, ctx) {
    return hand.filter(t => !Tiles.isJoker(t, ctx) && keyOf(t, ctx) === key).length;
  }

  function takeMaterial(hand, key, ctx, n) {
    const out = [];
    for (let i = hand.length - 1; i >= 0 && out.length < n; i--) {
      if (!Tiles.isJoker(hand[i], ctx) && keyOf(hand[i], ctx) === key) out.push(hand.splice(i, 1)[0]);
    }
    if (out.length < n) throw new Error(`手里 ${Tiles.tileName(key)} 不够 ${n} 张`);
    return out;
  }

  function removeOne(hand, tile) {
    const i = hand.indexOf(tile);
    if (i < 0) throw new Error(`手里没有 ${Tiles.tileName(tile)}`);
    hand.splice(i, 1);
  }

  /**
   * 一局结束后的庄家：只有庄家自己胡才连庄（连庄数 +1）；闲家胡或流局都由庄家的下家接庄，回到第 1 庄
   * （需求文档 2.5 第 2 条）。
   */
  function nextDealerState({ dealer, dealerStreak }, result) {
    if (!result) throw new Error('本局还没结束');
    if (result.type === 'win' && result.winner === dealer) return { dealer, dealerStreak: dealerStreak + 1 };
    return { dealer: next(dealer), dealerStreak: 1 };
  }

  class Round {
    /**
     * @param {object} [p]
     * @param {number} [p.dealer]
     * @param {number} [p.dealerStreak] 本局庄家是第几庄
     * @param {() => number} [p.rng]
     * @param {[number, number]} [p.dice] 起牌骰子
     * @param {string[]} [p.tiles] 摆好的牌墙
     * @param {() => [number, number]} [p.rollDice] 杠后补牌掷骰子，测试时可固定
     */
    constructor({ dealer = 0, dealerStreak = 1, rng = Math.random, dice, tiles, rollDice } = {}) {
      const setup = Wall.setupRound({ dealer, rng, dice, tiles });
      this.wall = setup.wall;
      this.ctx = setup.ctx;
      this.setup = {
        dice: setup.dice,
        startWallSeat: setup.startWallSeat,
        startWallName: setup.startWallName,
        skipStacks: setup.skipStacks,
        indicator: setup.indicator,
      };
      this.rollDice = rollDice || (() => Wall.rollDice(rng));
      this.dealer = dealer;
      this.dealerStreak = dealerStreak;
      this.players = setup.hands.map(hand => ({ hand, melds: [], discards: [] }));
      this.events = [{ type: 'setup', dealer, ...this.setup }];
      this.result = null;
      this.lastDiscard = null;
      this.claims = null;
      // 庄家开局 14 张，相当于刚摸完牌，最后发的一张当作摸到的牌。
      const hand = this.players[dealer].hand;
      this.beginTurn(dealer, { tile: hand[hand.length - 1], source: 'deal' });
      this.kongChain = 0;
    }

    beginTurn(seat, draw) {
      this.current = seat;
      this.phase = 'turn';
      this.lastDraw = { seat, ...draw };
      this.discardOnly = draw.source === 'pung';
    }

    assertTurn(seat) {
      if (this.result) throw new Error('本局已结束');
      if (this.phase !== 'turn' || seat !== this.current) throw new Error(`现在不是座位 ${seat} 行动`);
    }

    /**
     * 当前玩家摸牌后能做什么。
     * 碰牌后没有摸牌，不能自摸，也不能发动 4 癞子杠；但可以马上暗杠或补杠（用户确认，需求文档 2.6）。
     */
    turnOptions() {
      if (this.result || this.phase !== 'turn') return null;
      const seat = this.current;
      const { hand, melds } = this.players[seat];
      const discards = [...new Set(hand)];
      const keys = [...new Set(hand.filter(t => !Tiles.isJoker(t, this.ctx)).map(t => keyOf(t, this.ctx)))];
      const concealedKongs = keys.filter(k => materialCount(hand, k, this.ctx) === 4);
      const addKongs = melds.filter(m => m.kind === 'pung' && materialCount(hand, m.tile, this.ctx) > 0).map(m => m.tile);
      if (this.discardOnly) return { seat, win: null, score: null, concealedKongs, addKongs, fourJokerKong: false, discards };

      const win = WinCheck.evaluateWin({ concealed: hand, melds, winTile: this.lastDraw.tile, ctx: this.ctx });
      const score = win
        ? Scoring.scoreWin({ win, melds, dealerStreak: this.dealerStreak, winnerIsDealer: seat === this.dealer, kongChain: this.kongChain })
        : null;
      return {
        seat,
        win,
        score,
        concealedKongs,
        addKongs,
        fourJokerKong: FourJoker.canDeclareFourJokerKong({ concealed: hand, melds, ctx: this.ctx }),
        discards,
      };
    }

    /** 自摸胡牌（含杠上开花）。 */
    declareWin(seat) {
      this.assertTurn(seat);
      const opt = this.turnOptions();
      if (!opt.win) throw new Error('这手牌不能胡');
      const kongChain = this.kongChain;
      return this.finish({
        type: 'win',
        winner: seat,
        winTile: this.lastDraw.tile,
        source: this.lastDraw.source,
        kongChain,
        win: opt.win,
        score: opt.score,
        deltas: Scoring.settleSelfDraw(seat, this.dealer, opt.score),
      });
    }

    discard(seat, tile) {
      this.assertTurn(seat);
      const p = this.players[seat];
      removeOne(p.hand, tile);
      p.discards.push(tile);
      this.lastDiscard = { seat, tile };
      this.events.push({ type: 'discard', seat, tile });

      const key = keyOf(tile, this.ctx);
      const claims = {};
      for (let k = 1; k < SEATS; k++) {
        const s = (seat + k) % SEATS;
        const n = materialCount(this.players[s].hand, key, this.ctx);
        if (n >= 2) claims[s] = { pung: true, kong: n >= 3 };
      }
      if (Object.keys(claims).length === 0) return this.advance(next(seat));
      this.phase = 'claim';
      this.claims = claims;
      return null;
    }

    /** 别人出牌后各家的选项：只有碰和明杠，没有吃，也没有点炮胡。 */
    claimOptions() {
      return this.phase === 'claim' ? JSON.parse(JSON.stringify(this.claims)) : {};
    }

    /**
     * @param {Object<number, 'pung'|'kong'|'pass'>} choices 每个有选项的座位的决定，没写的当作过
     * 明杠优先于碰；同类按出牌者之后的顺序。
     */
    resolveClaims(choices = {}) {
      if (this.result) throw new Error('本局已结束');
      if (this.phase !== 'claim') throw new Error('现在没有可以碰杠的牌');
      const { seat: from, tile } = this.lastDiscard;
      for (const [s, c] of Object.entries(choices)) {
        if (c === 'pass') continue;
        if (c !== 'pung' && c !== 'kong') throw new Error(`不支持的操作: ${c}（不能吃，不能点炮）`);
        if (!this.claims[s] || !this.claims[s][c]) throw new Error(`座位 ${s} 不能${c === 'pung' ? '碰' : '杠'}`);
      }
      const order = [1, 2, 3].map(k => (from + k) % SEATS);
      const taker = ['kong', 'pung'].map(c => order.find(s => choices[s] === c)).find(s => s !== undefined);
      this.claims = null;
      if (taker === undefined) return this.advance(next(from));

      const kind = choices[taker];
      const p = this.players[taker];
      const key = keyOf(tile, this.ctx);
      const used = takeMaterial(p.hand, key, this.ctx, kind === 'kong' ? 3 : 2);
      this.players[from].discards.pop();
      p.melds.push({ kind, tile: key, tiles: [tile, ...used], concealed: false, from });
      this.events.push({ type: kind, seat: taker, tile, from });
      this.kongChain = 0;
      if (kind === 'pung') {
        this.beginTurn(taker, { tile: null, source: 'pung' });
        return null;
      }
      this.current = taker;
      return this.afterKong(taker);
    }

    concealedKong(seat, key) {
      this.assertTurn(seat);
      if (!this.turnOptions().concealedKongs.includes(key)) throw new Error(`不能暗杠 ${key}`);
      const p = this.players[seat];
      p.melds.push({ kind: 'kong', tile: key, tiles: takeMaterial(p.hand, key, this.ctx, 4), concealed: true });
      this.events.push({ type: 'concealedKong', seat, tile: key });
      return this.afterKong(seat);
    }

    /** 补杠：碰过的牌自己摸到第 4 张，按明杠计。 */
    addKong(seat, key) {
      this.assertTurn(seat);
      if (!this.turnOptions().addKongs.includes(key)) throw new Error(`不能补杠 ${key}`);
      const p = this.players[seat];
      const meld = p.melds.find(m => m.kind === 'pung' && m.tile === key);
      meld.tiles.push(...takeMaterial(p.hand, key, this.ctx, 1));
      meld.kind = 'kong';
      meld.added = true;
      meld.concealed = false;
      this.events.push({ type: 'addKong', seat, tile: key });
      return this.afterKong(seat);
    }

    afterKong(seat) {
      this.kongChain++;
      const dice = this.rollDice();
      const r = this.wall.drawReplacement(dice);
      if (r === null) return this.finishDrawn('wallExhausted', '牌墙摸完，流局');
      if (r.skipped) {
        this.events.push({ type: 'replacementSkipped', seat, dice, liveStacks: r.liveStacks });
        return this.advance(next(seat));
      }
      this.players[seat].hand.push(r.tile);
      this.events.push({ type: 'draw', seat, tile: r.tile, source: 'replacement', dice, countFromTail: r.countFromTail });
      this.beginTurn(seat, { tile: r.tile, source: 'replacement' });
      return null;
    }

    /**
     * 4 癞子杠：亮出 4 张癞子，从牌墙末尾选上层或下层取 8 张。
     * 有能胡的牌按 ×8 结算，否则流局。不论哪种，本局结束。
     */
    fourJokerKong(seat, layer) {
      this.assertTurn(seat);
      if (!this.turnOptions().fourJokerKong) throw new Error('不能发动 4 癞子杠');
      const p = this.players[seat];
      const drawn = this.wall.takeEight(layer).map(x => x.tile);
      this.events.push({ type: 'fourJokerKong', seat, layer, tiles: drawn });
      if (!drawn.length) return this.finishDrawn('wallExhausted', '牌墙已空，4 癞子杠没有牌可取，流局');
      const r = FourJoker.resolveFourJokerKong({
        concealed: p.hand, melds: p.melds, ctx: this.ctx, drawnTiles: drawn,
        dealerStreak: this.dealerStreak, winnerIsDealer: seat === this.dealer,
      });
      p.hand = p.hand.filter(t => !Tiles.isJoker(t, this.ctx));
      p.melds = r.melds;
      if (r.outcome !== 'win') return this.finishDrawn('fourJokerMiss', r.reason, { drawnTiles: drawn });
      p.hand.push(r.winTile);
      return this.finish({
        type: 'win', winner: seat, winTile: r.winTile, source: 'fourJokerKong', kongChain: this.kongChain + 1,
        fourJokerKong: true, drawnTiles: drawn, win: r.win, score: r.score,
        deltas: Scoring.settleSelfDraw(seat, this.dealer, r.score),
      });
    }

    /** 轮到 seat 正常摸牌，连杠清零。牌墙摸完则流局。 */
    advance(seat) {
      this.kongChain = 0;
      const r = this.wall.draw();
      if (r === null) return this.finishDrawn('wallExhausted', '牌墙摸完，流局');
      this.players[seat].hand.push(r.tile);
      this.events.push({ type: 'draw', seat, tile: r.tile, source: 'wall' });
      this.beginTurn(seat, { tile: r.tile, source: 'wall' });
      return null;
    }

    finishDrawn(reason, message, extra = {}) {
      return this.finish({ type: 'drawn', reason, message, deltas: Scoring.settleDrawnGame(), ...extra });
    }

    finish(result) {
      this.result = result;
      this.phase = 'ended';
      this.claims = null;
      this.events.push({ type: 'end', ...result });
      return result;
    }
  }

  /** 多局对局：累计分数，处理庄家轮换和连庄。 */
  class Match {
    constructor({ startDealer = 0, rng = Math.random } = {}) {
      this.rng = rng;
      this.dealer = startDealer;
      this.dealerStreak = 1;
      this.scores = new Array(SEATS).fill(0);
      this.rounds = [];
    }

    newRound(options = {}) {
      const round = new Round({ rng: this.rng, ...options, dealer: this.dealer, dealerStreak: this.dealerStreak });
      this.rounds.push(round);
      return round;
    }

    finishRound(round) {
      if (!round.result) throw new Error('本局还没结束');
      round.result.deltas.forEach((d, s) => { this.scores[s] += d; });
      Object.assign(this, nextDealerState(this, round.result));
      return { dealer: this.dealer, dealerStreak: this.dealerStreak, scores: this.scores.slice() };
    }
  }

  return { SEATS, keyOf, nextDealerState, Round, Match };
});