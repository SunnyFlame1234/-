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

  const DECISION_NAMES = {
    pung: '碰', kong: '明杠', pass: '过', win: '自摸', fourJokerKong: '4 癞子杠',
    addKong: '补杠', concealedKong: '暗杠', discard: '不杠，直接出牌',
  };

  function decisionText(d) {
    // 经验第 1、4 条：有杠但还没到「杠后必胡」→ 推荐先不杠。
    if (d.holdKong) return `先不杠 ${Tiles.tileName(d.holdKong.key)}，等杠后必胡再杠`;
    return DECISION_NAMES[d.type] + (d.key ? ' ' + Tiles.tileName(d.key) : '');
  }

  class Trainer {
    constructor({ seat = 0 } = {}) {
      this.seat = seat;
      this.entries = [];
      this.decisions = [];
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
        melds: round.players[this.seat].melds.map(m => ({ kind: m.kind, tile: m.tile })),
        chosen: tile,
        recommended: best.tile,
        acceptable: analysis.filter(e => AI.sameQuality(e, best)).map(e => e.tile),
        correct,
        // 接近推荐：向听数相同、进张和期望都差不多。正确率仍按 correct 算，这里只给复盘看
        close: correct || AI.closeEnough(chosen, best),
        chosenStats: chosen && { shanten: chosen.shanten, ukeire: chosen.ukeire, waits: chosen.waitCount, value: chosen.value },
        bestStats: { shanten: best.shanten, ukeire: best.ukeire, waits: best.waitCount, value: best.value },
        chosenEval: chosen,
        bestEval: best,
        reason: correct
          ? `与推荐一致。${chosen.text}`
          : `推荐${best.text}；你${chosen.text}`,
      };
      this.entries.push(entry);
      return entry;
    }

    /**
     * 在执行操作之前调用，记录碰/杠/过、自摸、暗杠、补杠、4 癞子杠这类决定，与 AI 推荐对比。
     * 单独统计为"决策正确率"，不并入出牌正确率。
     * 轮到自己时只有存在自摸/杠/4 癞子杠选项才记录（此时直接出牌也算一次"不杠"的决定）；
     * 别人出牌后只有自己能碰杠时才记录。
     * @param {{type: 'pung'|'kong'|'pass'|'win'|'fourJokerKong'|'addKong'|'concealedKong'|'discard', key?: string}} chosen
     * @returns {object|null} 记录的条目；没有可选决定时返回 null
     */
    recordDecision(round, chosen) {
      let recommended;
      let claim;
      if (round.phase === 'claim') {
        if (!round.claimOptions()[this.seat]) return null;
        recommended = { type: AI.chooseClaim(round, this.seat) };
        const d = round.lastDiscard;
        claim = { tile: d && d.tile, from: d && d.seat, hand: round.players[this.seat].hand.slice().sort() };
      } else {
        if (round.current !== this.seat || round.phase !== 'turn') throw new Error('现在不是训练玩家行动');
        const opt = round.turnOptions();
        if (!(opt.win || opt.fourJokerKong || opt.concealedKongs.length || opt.addKongs.length)) return null;
        const a = AI.chooseTurnAction(round, this.seat);
        recommended = a.holdKong ? { type: 'discard', holdKong: a.holdKong } : a.key ? { type: a.type, key: a.key } : { type: a.type };
      }
      const correct = chosen.type === recommended.type && (!recommended.key || recommended.key === chosen.key);
      const entry = {
        index: this.decisions.length + 1,
        chosen: decisionText(chosen),
        recommended: decisionText(recommended),
        correct,
        ...(claim ? { claim } : {}),
        reason: correct ? '与推荐一致' : `推荐${decisionText(recommended)}`,
      };
      this.decisions.push(entry);
      return entry;
    }

    /** 记录并出牌。 */
    discard(round, tile) {
      this.recordDecision(round, { type: 'discard' });
      const entry = this.recordDiscard(round, tile);
      round.discard(this.seat, tile);
      return entry;
    }

    summary() {
      const total = this.entries.length;
      // 差距很小（close）的也算正确，另外单独统计 near 手数给复盘显示
      const correct = this.entries.filter(e => e.close).length;
      const near = this.entries.filter(e => !e.correct && e.close).length;
      const dTotal = this.decisions.length;
      const dCorrect = this.decisions.filter(e => e.correct).length;
      return {
        total, correct, near, accuracy: total ? correct / total : null, entries: this.entries.slice(),
        decisions: { total: dTotal, correct: dCorrect, accuracy: dTotal ? dCorrect / dTotal : null, entries: this.decisions.slice() },
      };
    }

    reset() {
      this.entries = [];
      this.decisions = [];
    }
  }

  return { Trainer };
});