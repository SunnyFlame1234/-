/**
 * 训练统计：每次人类玩家出牌前，用 AI 的评估算出推荐打法，和实际出的牌对比。
 * 实际出的牌与推荐的第一张在向听数、是否打癞子、有效进张三项上都相同，就算正确。
 */
(function (root, factory) {
  const isNode = typeof module === 'object' && module.exports;
  const api = isNode ? factory(require('./tiles.js'), require('./ai.js')) : factory(root.SCTiles, root.SCAI);
  if (isNode) module.exports = api;
  else root.SCTrainer = api;
})(typeof self !== 'undefined' ? self : globalThis, function (Tiles, AI) {
  'use strict';

  class Trainer {
    constructor({ seat = 0 } = {}) {
      this.seat = seat;
      this.entries = [];
    }

    /** 实时提示：现在该打哪张，以及前几种打法的对比。 */
    hint(round) {
      const analysis = AI.analyzeForSeat(round, this.seat);
      const best = analysis[0];
      return {
        recommended: best.tile,
        acceptable: analysis.filter(e => AI.sameQuality(e, best)).map(e => e.tile),
        text: `推荐${best.text}`,
        top: analysis.slice(0, 3),
      };
    }

    /** 在 round.discard 之前调用，记录这一手。 */
    recordDiscard(round, tile) {
      if (round.current !== this.seat || round.phase !== 'turn') throw new Error('现在不是训练玩家出牌');
      const hand = round.players[this.seat].hand;
      if (!hand.includes(tile)) throw new Error(`手里没有 ${Tiles.tileName(tile)}`);
      const analysis = AI.analyzeForSeat(round, this.seat);
      const best = analysis[0];
      const chosen = analysis.find(e => e.tile === tile);
      const correct = AI.sameQuality(chosen, best);
      const entry = {
        index: this.entries.length + 1,
        hand: hand.slice().sort(),
        chosen: tile,
        recommended: best.tile,
        acceptable: analysis.filter(e => AI.sameQuality(e, best)).map(e => e.tile),
        correct,
        chosenEval: chosen,
        bestEval: best,
        reason: correct
          ? `与推荐一致。${chosen.text}`
          : `推荐${best.text}；你${chosen.text}`,
      };
      this.entries.push(entry);
      return entry;
    }

    /** 记录并出牌。 */
    discard(round, tile) {
      const entry = this.recordDiscard(round, tile);
      round.discard(this.seat, tile);
      return entry;
    }

    summary() {
      const total = this.entries.length;
      const correct = this.entries.filter(e => e.correct).length;
      return { total, correct, accuracy: total ? correct / total : null, entries: this.entries.slice() };
    }

    reset() {
      this.entries = [];
    }
  }

  return { Trainer };
});