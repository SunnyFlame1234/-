/**
 * 牌墙：四面牌墙、掷骰子起牌和留墩、末尾翻癞子、杠后从末尾倒数补牌、4 癞子杠取 8 张。
 *
 * 座位 0–3 按行牌顺序排列：seat + 1 是下家（右手边），行牌逆时针。
 * 每家面前一面牌墙，14 墩，每墩上下两张，共 56 墩围成一圈。
 * 抓牌顺时针，即从选中的牌墙往上家（seat + 3）的牌墙方向推进。
 * "头"是正常摸牌的一端，"尾"是与摸牌方向相反的一端。
 */
(function (root, factory) {
  const isNode = typeof module === 'object' && module.exports;
  const api = factory(isNode ? require('./tiles.js') : root.SCTiles);
  if (isNode) module.exports = api;
  else root.SCWall = api;
})(typeof self !== 'undefined' ? self : globalThis, function (Tiles) {
  'use strict';

  const SEATS = 4;
  const STACKS_PER_WALL = 14;
  const RING = SEATS * STACKS_PER_WALL;
  const RELATIVE_NAMES = ['自家', '下家', '对家', '上家'];

  function rollDie(rng = Math.random) {
    return 1 + Math.floor(rng() * 6);
  }

  function rollDice(rng = Math.random) {
    return [rollDie(rng), rollDie(rng)];
  }

  function checkDice(dice) {
    if (!Array.isArray(dice) || dice.length !== 2 || !dice.every(d => Number.isInteger(d) && d >= 1 && d <= 6)) {
      throw new Error(`骰子点数无效: ${dice}`);
    }
  }

  /** 1、5、9 自家；2、6、10 下家；3、7、11 对家；4、8、12 上家。返回相对庄家的偏移 0–3。 */
  function relativeWallForSum(sum) {
    return (sum - 1) % SEATS;
  }

  /** 顺时针方向上，各家牌墙在 56 墩圈里的起点：自家之后是上家的牌墙。 */
  function ringStartOfSeat(seat) {
    return ((SEATS - seat) % SEATS) * STACKS_PER_WALL;
  }

  function seatOfRing(ringIndex) {
    return (SEATS - Math.floor(ringIndex / STACKS_PER_WALL)) % SEATS;
  }

  function shuffle(tiles, rng = Math.random) {
    const a = tiles.slice();
    for (let i = a.length - 1; i > 0; i--) {
      const j = Math.floor(rng() * (i + 1));
      [a[i], a[j]] = [a[j], a[i]];
    }
    return a;
  }

  class Wall {
    /**
     * @param {string[]} tiles 112 张牌，按圈序摆放：第 k 墩的上层是 tiles[2k]，下层是 tiles[2k+1]
     * @param {object} p
     * @param {number} p.dealer 庄家座位
     * @param {[number, number]} p.dice 起牌骰子
     */
    constructor(tiles, { dealer, dice }) {
      if (tiles.length !== RING * 2) throw new Error(`牌墙应有 ${RING * 2} 张，实际 ${tiles.length}`);
      if (!(Number.isInteger(dealer) && dealer >= 0 && dealer < SEATS)) throw new Error(`庄家座位无效: ${dealer}`);
      checkDice(dice);

      this.stacks = Array.from({ length: RING }, (_, k) => ({ top: tiles[2 * k], bottom: tiles[2 * k + 1] }));
      this.dealer = dealer;
      this.dice = dice.slice();
      const sum = dice[0] + dice[1];
      const relative = relativeWallForSum(sum);
      this.startWallSeat = (dealer + relative) % SEATS;
      this.startWallName = RELATIVE_NAMES[relative];
      this.skipStacks = Math.min(dice[0], dice[1]);
      this.headRing = (ringStartOfSeat(this.startWallSeat) + this.skipStacks) % RING;
      this.indicator = null;
      /** 最近一次从末尾方向取牌（杠后补牌、4 癞子杠）动过的墩，给界面高亮用。 */
      this.lastTailTake = null;
    }

    /** 从头往尾的第 i 墩（0 起）在圈里的位置。 */
    ringAt(i) {
      return (this.headRing + i) % RING;
    }

    get remaining() {
      return this.stacks.reduce((n, s) => n + (s.top !== null) + (s.bottom !== null), 0);
    }

    /** 从头到尾、还有牌的墩，按圈里的位置列出。 */
    liveStacks() {
      const list = [];
      for (let i = 0; i < RING; i++) {
        const r = this.ringAt(i);
        const s = this.stacks[r];
        if (s.top !== null || s.bottom !== null) list.push(r);
      }
      return list;
    }

    takeFrom(ring, layer) {
      const s = this.stacks[ring];
      const tile = s[layer];
      if (tile === null) throw new Error(`第 ${ring} 墩${layer === 'top' ? '上' : '下'}层没有牌`);
      s[layer] = null;
      return { tile, ring, layer, seat: seatOfRing(ring) };
    }

    /** 正常摸牌：从头摸，先上后下。牌墙摸完返回 null。 */
    draw() {
      const live = this.liveStacks();
      if (!live.length) return null;
      const ring = live[0];
      this.lastTailTake = null;
      return this.takeFrom(ring, this.stacks[ring].top !== null ? 'top' : 'bottom');
    }

    /** 发牌：每人轮流抓 4 张，抓 3 轮，再每人 1 张，最后庄家多抓 1 张。庄家 14 张，闲家 13 张。 */
    deal() {
      if (this.remaining !== RING * 2) throw new Error('牌墙已经动过，不能再发牌');
      const hands = Array.from({ length: SEATS }, () => []);
      const order = Array.from({ length: SEATS }, (_, k) => (this.dealer + k) % SEATS);
      const give = (seat, n) => {
        for (let i = 0; i < n; i++) hands[seat].push(this.draw().tile);
      };
      for (let round = 0; round < 3; round++) for (const seat of order) give(seat, 4);
      for (const seat of order) give(seat, 1);
      give(this.dealer, 1);
      return hands;
    }

    /**
     * 翻癞子：翻开牌墙末尾那一墩的上层。指示牌留在原位，后面仍可被摸到。
     * 返回 {tile, ring, seat, joker}。
     */
    revealIndicator() {
      if (this.indicator) throw new Error('癞子已经翻过');
      const live = this.liveStacks();
      const ring = live[live.length - 1];
      const tile = this.stacks[ring].top;
      if (tile === null) throw new Error('末尾一墩的上层没有牌，不能翻癞子');
      this.indicator = { tile, ring, seat: seatOfRing(ring), joker: Tiles.jokerFromIndicator(tile) };
      return { ...this.indicator };
    }

    /**
     * 杠后补牌：掷 2 颗骰子，从牌墙末尾倒着数到第"点数和"墩（只数还有牌的墩），
     * 取这一墩的上层，上层已被拿走就取下层。
     * 剩下的墩数比点数和少时不补牌，返回 {skipped: true, ...}：开杠的玩家这一轮不补牌也不出牌，轮到下家。
     * 牌墙摸完返回 null。
     */
    drawReplacement(dice) {
      checkDice(dice);
      const live = this.liveStacks();
      if (!live.length) return null;
      const n = dice[0] + dice[1];
      if (live.length < n) return { skipped: true, tile: null, dice: dice.slice(), countFromTail: n, liveStacks: live.length };
      const ring = live[live.length - n];
      const taken = this.takeFrom(ring, this.stacks[ring].top !== null ? 'top' : 'bottom');
      this.lastTailTake = [ring];
      return { ...taken, skipped: false, dice: dice.slice(), countFromTail: n };
    }

    /**
     * 4 癞子杠：从牌墙末尾起倒着取 8 张，玩家选上层（'top'）或下层（'bottom'）。
     * 选中的那一层不够 8 张时，用另一层从末尾起补足；整面牌墙不足 8 张时取剩下的全部。
     */
    takeEight(layer) {
      if (layer !== 'top' && layer !== 'bottom') throw new Error(`只能选上层或下层: ${layer}`);
      const other = layer === 'top' ? 'bottom' : 'top';
      const fromTail = this.liveStacks().reverse();
      const picked = [];
      for (const want of [layer, other]) {
        for (const ring of fromTail) {
          if (picked.length === 8) break;
          if (this.stacks[ring][want] !== null) picked.push(this.takeFrom(ring, want));
        }
      }
      this.lastTailTake = [...new Set(picked.map(x => x.ring))];
      return picked;
    }

    /**
     * 给界面用：每家牌墙 14 墩（顺时针顺序）的当前状态。
     * isHead 开局摸牌起点；isNext 下一张正常摸牌的墩；isTail 末尾（杠后补牌从这里倒数）；
     * isIndicator 翻开的指示牌所在墩；justTaken 刚从末尾方向取走牌的墩（杠后补牌、4 癞子杠），下一次正常摸牌后清除。
     */
    snapshot() {
      const live = this.liveStacks();
      const next = live.length ? live[0] : -1;
      const tail = live.length ? live[live.length - 1] : -1;
      const justTaken = new Set(this.lastTailTake || []);
      return Array.from({ length: SEATS }, (_, seat) => {
        const start = ringStartOfSeat(seat);
        return Array.from({ length: STACKS_PER_WALL }, (_, k) => {
          const ring = start + k;
          const s = this.stacks[ring];
          return {
            ring,
            top: s.top,
            bottom: s.bottom,
            isHead: ring === this.headRing,
            isNext: ring === next,
            isTail: ring === tail,
            isIndicator: !!this.indicator && this.indicator.ring === ring,
            justTaken: justTaken.has(ring),
          };
        });
      });
    }
  }

  /**
   * 开局：洗牌、砌墙、庄家掷骰子、发牌、翻癞子。
   * @param {object} p
   * @param {number} p.dealer
   * @param {() => number} [p.rng] 随机数（0–1），测试时可固定
   * @param {[number, number]} [p.dice] 指定骰子点数，不指定就掷
   * @param {string[]} [p.tiles] 指定摆好的 112 张牌，不指定就洗牌
   */
  function setupRound({ dealer, rng = Math.random, dice, tiles } = {}) {
    const usedTiles = tiles || shuffle(Tiles.createTileSet(), rng);
    const usedDice = dice || rollDice(rng);
    const wall = new Wall(usedTiles, { dealer, dice: usedDice });
    const hands = wall.deal();
    const indicator = wall.revealIndicator();
    return {
      wall,
      hands,
      dice: usedDice.slice(),
      startWallSeat: wall.startWallSeat,
      startWallName: wall.startWallName,
      skipStacks: wall.skipStacks,
      indicator,
      ctx: Tiles.makeContext(indicator.joker),
    };
  }

  return {
    SEATS, STACKS_PER_WALL, RING, RELATIVE_NAMES,
    rollDie, rollDice, relativeWallForSum, ringStartOfSeat, seatOfRing, shuffle,
    Wall, setupRound,
  };
});